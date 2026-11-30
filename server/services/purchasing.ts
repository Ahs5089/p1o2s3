import { q, tx } from '../db.js';
import { badRequest, notFound } from '../lib/errors.js';
import { r2, r3, sum, today } from '../lib/money.js';
import { nextDocNo } from '../lib/numbering.js';
import { audit } from '../lib/audit.js';
import type { Ctx } from '../lib/context.js';
import { sysAccount, accountBalance } from './accounts.js';
import { postJournal, type JLine } from './posting.js';
import { moveStock, assertWarehouse } from './stock.js';
import { stampFor } from './sales.js';

interface LineIn { productId: number; qty: number; unitCost: number; poItemId?: number }

function vendorOf(id: number) {
  const v = q.get<{ id: number; name: string; account_id: number; active: number }>('SELECT id, name, account_id, active FROM vendors WHERE id = ?', id);
  if (!v) throw notFound('Vendor');
  if (!v.active) throw badRequest('Vendor is inactive');
  return v;
}

function cleanLines(items: LineIn[]) {
  if (!items.length) throw badRequest('Add at least one item');
  return items.map((i) => {
    const qty = r3(i.qty);
    if (!(qty > 0)) throw badRequest('Quantities must be greater than zero');
    if (!(i.unitCost >= 0)) throw badRequest('Cost cannot be negative');
    if (!q.get('SELECT 1 FROM products WHERE id = ?', i.productId)) throw badRequest('Unknown product on a line');
    return { ...i, qty, unitCost: r2(i.unitCost) };
  });
}

export function createPurchaseOrder(ctx: Ctx, input: { vendorId: number; date?: string; expectedDate?: string | null; notes?: string | null; items: LineIn[] }) {
  return tx(() => {
    const v = vendorOf(input.vendorId);
    const lines = cleanLines(input.items);
    const date = input.date ?? today();
    const total = r2(sum(lines, (l) => l.qty * l.unitCost));
    const poNo = nextDocNo('po', ctx.branchId, date);
    const { id } = q.run(
      "INSERT INTO purchase_orders(po_no, vendor_id, branch_id, date, expected_date, status, notes, total, user_id) VALUES(?,?,?,?,?,'sent',?,?,?)",
      poNo, v.id, ctx.branchId, date, input.expectedDate ?? null, input.notes ?? null, total, ctx.userId,
    );
    for (const l of lines) q.run('INSERT INTO purchase_order_items(po_id, product_id, qty, unit_cost) VALUES(?,?,?,?)', id, l.productId, l.qty, l.unitCost);
    audit(ctx, 'create', 'purchase_order', id, `${poNo} to ${v.name}, ${total.toFixed(2)}`);
    return { id, poNo };
  });
}

export function cancelPurchaseOrder(ctx: Ctx, id: number) {
  return tx(() => {
    const po = q.get<{ status: string; po_no: string }>('SELECT status, po_no FROM purchase_orders WHERE id = ?', id);
    if (!po) throw notFound('Purchase order');
    if (!['draft', 'sent'].includes(po.status)) throw badRequest('Only an order with nothing received can be cancelled');
    q.run("UPDATE purchase_orders SET status = 'cancelled' WHERE id = ?", id);
    audit(ctx, 'cancel', 'purchase_order', id, `${po.po_no} cancelled`);
  });
}

/** Goods received: stock in at cost (moving average), Dr Inventory / Cr Goods-Received-Not-Invoiced. */
export function createGrn(ctx: Ctx, input: { poId?: number | null; vendorId: number; warehouseId: number; date?: string; vendorInvoiceNo?: string | null; notes?: string | null; items: LineIn[] }) {
  return tx(() => {
    const v = vendorOf(input.vendorId);
    const wh = assertWarehouse(input.warehouseId);
    if (wh.branch_id !== ctx.branchId) throw badRequest('Receive into a godown of the current branch');
    const lines = cleanLines(input.items);
    const date = input.date ?? today();
    const at = stampFor(date);

    let po: { id: number; vendor_id: number; status: string; po_no: string } | undefined;
    if (input.poId) {
      po = q.get('SELECT id, vendor_id, status, po_no FROM purchase_orders WHERE id = ?', input.poId);
      if (!po) throw notFound('Purchase order');
      if (po.vendor_id !== v.id) throw badRequest('Vendor does not match the purchase order');
      if (!['sent', 'partial'].includes(po.status)) throw badRequest(`Purchase order is ${po.status}`);
    }

    const grnNo = nextDocNo('grn', ctx.branchId, date);
    const total = r2(sum(lines, (l) => l.qty * l.unitCost));
    const { id } = q.run(
      'INSERT INTO grns(grn_no, po_id, vendor_id, branch_id, warehouse_id, date, vendor_invoice_no, notes, total, user_id) VALUES(?,?,?,?,?,?,?,?,?,?)',
      grnNo, po?.id ?? null, v.id, ctx.branchId, wh.id, date, input.vendorInvoiceNo ?? null, input.notes ?? null, total, ctx.userId,
    );
    for (const l of lines) {
      if (l.poItemId) {
        const pi = q.get<{ po_id: number; qty: number; received_qty: number }>('SELECT po_id, qty, received_qty FROM purchase_order_items WHERE id = ?', l.poItemId);
        if (!pi || pi.po_id !== po?.id) throw badRequest('Line does not belong to the purchase order');
        q.run('UPDATE purchase_order_items SET received_qty = received_qty + ? WHERE id = ?', l.qty, l.poItemId);
      }
      q.run('INSERT INTO grn_items(grn_id, po_item_id, product_id, qty, unit_cost) VALUES(?,?,?,?,?)', id, l.poItemId ?? null, l.productId, l.qty, l.unitCost);
      moveStock({ productId: l.productId, warehouseId: wh.id, qty: l.qty, unitCost: l.unitCost, updateCost: true, refType: 'grn', refId: id, refNo: grnNo, userId: ctx.userId, at });
      q.run('UPDATE products SET purchase_price = ? WHERE id = ?', l.unitCost, l.productId);
    }
    if (po) {
      const open = q.get<{ n: number }>('SELECT COUNT(*) n FROM purchase_order_items WHERE po_id = ? AND received_qty < qty - 0.0005', po.id)!.n;
      q.run('UPDATE purchase_orders SET status = ? WHERE id = ?', open ? 'partial' : 'received', po.id);
    }
    if (total > 0) {
      const je = postJournal({
        date, branchId: ctx.branchId, userId: ctx.userId, narration: `Goods received ${grnNo} from ${v.name}`, sourceType: 'grn', sourceId: id, sourceNo: grnNo,
        lines: [{ accountId: sysAccount('inventory'), debit: total, memo: 'Stock received' }, { accountId: sysAccount('grni'), credit: total, memo: 'Awaiting vendor invoice' }],
      });
      q.run('UPDATE grns SET journal_entry_id = ? WHERE id = ?', je.id, id);
    }
    audit(ctx, 'create', 'grn', id, `${grnNo} from ${v.name}, ${total.toFixed(2)}`);
    return { id, grnNo };
  });
}

/** Vendor bill for a GRN: Dr GRNI / Cr vendor AP, plus optional immediate payment. */
export function createPurchaseInvoice(ctx: Ctx, input: { grnId: number; date?: string; dueDate?: string | null; vendorRef?: string | null; payNow?: { methodId: number; amount: number } | null }) {
  return tx(() => {
    const grn = q.get<{ id: number; grn_no: string; vendor_id: number; total: number; status: string; branch_id: number }>('SELECT * FROM grns WHERE id = ?', input.grnId);
    if (!grn) throw notFound('GRN');
    if (grn.status === 'invoiced') throw badRequest('This GRN is already invoiced');
    if (grn.branch_id !== ctx.branchId) throw badRequest('Switch to the branch that received these goods');
    const v = vendorOf(grn.vendor_id);
    const date = input.date ?? today();
    const piNo = nextDocNo('pi', ctx.branchId, date);
    const billTotal = r2(grn.total - returnedBeforeBill(grn.id));
    if (!(billTotal > 0)) throw badRequest('Everything on this GRN was returned, so there is nothing to bill');
    const pay = input.payNow && input.payNow.amount > 0 ? input.payNow : null;
    let method: { id: number; account_id: number; kind: string; name: string } | undefined;
    if (pay) {
      method = q.get('SELECT id, account_id, kind, name FROM payment_methods WHERE id = ? AND active = 1', pay.methodId);
      if (!method) throw badRequest('Payment method not available');
      if (pay.amount > billTotal + 0.004) throw badRequest('Payment is more than the invoice total');
      ensureFunds(method.account_id, pay.amount, method.name);
    }
    const { id } = q.run(
      'INSERT INTO purchase_invoices(pi_no, grn_id, vendor_id, branch_id, date, due_date, vendor_ref, total, paid_now, payment_method_id, user_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      piNo, grn.id, v.id, ctx.branchId, date, input.dueDate ?? null, input.vendorRef ?? null, billTotal, pay ? r2(pay.amount) : 0, method?.id ?? null, ctx.userId,
    );
    const jl: JLine[] = [
      { accountId: sysAccount('grni'), debit: billTotal, memo: `Bill for ${grn.grn_no}` },
      { accountId: v.account_id, credit: billTotal, memo: 'Payable to vendor' },
    ];
    if (pay && method) {
      jl.push({ accountId: v.account_id, debit: r2(pay.amount), memo: 'Paid on invoice' });
      jl.push({ accountId: method.account_id, credit: r2(pay.amount), memo: `${method.name} payment` });
    }
    const je = postJournal({ date, branchId: ctx.branchId, userId: ctx.userId, narration: `Purchase invoice ${piNo} — ${v.name}`, sourceType: 'purchase_invoice', sourceId: id, sourceNo: piNo, lines: jl });
    q.run('UPDATE purchase_invoices SET journal_entry_id = ? WHERE id = ?', je.id, id);
    q.run("UPDATE grns SET status = 'invoiced' WHERE id = ?", grn.id);
    audit(ctx, 'create', 'purchase_invoice', id, `${piNo} for ${grn.grn_no}, ${billTotal.toFixed(2)}`);
    return { id, piNo };
  });
}

/** Cash and bank cannot go below zero when paying out. */
export function ensureFunds(accountId: number, amount: number, label: string) {
  const bal = accountBalance(accountId);
  if (bal + 0.004 < amount) throw badRequest(`Not enough balance in ${label}: available ${bal.toFixed(2)}, needed ${amount.toFixed(2)}`);
}

/** Value of goods sent back on a GRN before its vendor bill was entered (the bill is net of these). */
export function returnedBeforeBill(grnId: number): number {
  return q.get<{ t: number }>("SELECT COALESCE(SUM(total),0) t FROM purchase_returns WHERE grn_id = ? AND settled_against = 'grni'", grnId)!.t;
}

/**
 * Return goods to the vendor against a GRN (debit note). Stock leaves at the
 * GRN cost. Before the bill: Dr GRNI / Cr Inventory, and the bill is reduced.
 * After the bill: Dr Vendor / Cr Inventory, with an optional refund received
 * (Dr Cash/Bank / Cr Vendor).
 */
export function createPurchaseReturn(ctx: Ctx, input: { grnId: number; date?: string; reason?: string | null; items: { grnItemId: number; qty: number }[]; refund?: { methodId: number; amount: number } | null }) {
  return tx(() => {
    const grn = q.get<{ id: number; grn_no: string; vendor_id: number; branch_id: number; warehouse_id: number; status: string; date: string }>('SELECT id, grn_no, vendor_id, branch_id, warehouse_id, status, date FROM grns WHERE id = ?', input.grnId);
    if (!grn) throw notFound('GRN');
    if (grn.branch_id !== ctx.branchId) throw badRequest('Switch to the branch that received these goods');
    const v = q.get<{ id: number; name: string; account_id: number }>('SELECT id, name, account_id FROM vendors WHERE id = ?', grn.vendor_id)!;
    const date = input.date ?? today();
    if (date < grn.date) throw badRequest('A return cannot be dated before the goods were received');
    const at = stampFor(date);

    const seen = new Set<number>();
    const lines = input.items.filter((i) => i.qty > 0).map((i) => {
      if (seen.has(i.grnItemId)) throw badRequest('Each GRN line can appear only once');
      seen.add(i.grnItemId);
      const gi = q.get<{ id: number; grn_id: number; product_id: number; qty: number; returned_qty: number; unit_cost: number; name: string }>(
        'SELECT gi.id, gi.grn_id, gi.product_id, gi.qty, gi.returned_qty, gi.unit_cost, p.name FROM grn_items gi JOIN products p ON p.id = gi.product_id WHERE gi.id = ?', i.grnItemId);
      if (!gi || gi.grn_id !== grn.id) throw badRequest('Line does not belong to this GRN');
      const qty = r3(i.qty);
      const left = r3(gi.qty - gi.returned_qty);
      if (qty > left + 0.0005) throw badRequest(`${gi.name}: only ${left} can still be returned`);
      return { gi, qty };
    });
    if (!lines.length) throw badRequest('Enter a quantity to return on at least one line');

    const total = r2(sum(lines, (l) => l.qty * l.gi.unit_cost));
    const against: 'grni' | 'payable' = grn.status === 'invoiced' ? 'payable' : 'grni';
    const refund = against === 'payable' && input.refund && input.refund.amount > 0 ? input.refund : null;
    if (input.refund && input.refund.amount > 0 && against === 'grni') throw badRequest('Nothing has been billed yet, so there is nothing to refund: the bill will simply be lower');
    let method: { id: number; account_id: number; name: string } | undefined;
    if (refund) {
      if (refund.amount > total + 0.004) throw badRequest('Refund cannot be more than the value returned');
      method = q.get('SELECT id, account_id, name FROM payment_methods WHERE id = ? AND active = 1', refund.methodId);
      if (!method) throw badRequest('Payment method not available');
    }

    const prNo = nextDocNo('purchase_return', ctx.branchId, date);
    const { id } = q.run(
      'INSERT INTO purchase_returns(pr_no, grn_id, vendor_id, branch_id, warehouse_id, date, reason, total, settled_against, refund_amount, refund_method_id, user_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      prNo, grn.id, v.id, ctx.branchId, grn.warehouse_id, date, input.reason ?? null, total, against, refund ? r2(refund.amount) : 0, method?.id ?? null, ctx.userId,
    );
    for (const l of lines) {
      q.run('INSERT INTO purchase_return_items(return_id, grn_item_id, product_id, qty, unit_cost) VALUES(?,?,?,?,?)', id, l.gi.id, l.gi.product_id, l.qty, l.gi.unit_cost);
      q.run('UPDATE grn_items SET returned_qty = returned_qty + ? WHERE id = ?', l.qty, l.gi.id);
      moveStock({ productId: l.gi.product_id, warehouseId: grn.warehouse_id, qty: -l.qty, unitCost: l.gi.unit_cost, updateCost: true, refType: 'purchase_return', refId: id, refNo: prNo, userId: ctx.userId, at, note: input.reason ?? undefined });
    }
    if (total > 0) {
      const jl: JLine[] = [
        { accountId: against === 'grni' ? sysAccount('grni') : v.account_id, debit: total, memo: against === 'grni' ? `Returned before bill on ${grn.grn_no}` : 'Debit note to vendor' },
        { accountId: sysAccount('inventory'), credit: total, memo: 'Stock returned to vendor' },
      ];
      if (refund && method) {
        jl.push({ accountId: method.account_id, debit: r2(refund.amount), memo: `Refund received · ${method.name}` });
        jl.push({ accountId: v.account_id, credit: r2(refund.amount), memo: 'Refund received from vendor' });
      }
      const je = postJournal({ date, branchId: ctx.branchId, userId: ctx.userId, narration: `Purchase return ${prNo} to ${v.name} (${grn.grn_no})`, sourceType: 'purchase_return', sourceId: id, sourceNo: prNo, lines: jl });
      q.run('UPDATE purchase_returns SET journal_entry_id = ? WHERE id = ?', je.id, id);
    }
    audit(ctx, 'create', 'purchase_return', id, `${prNo} to ${v.name} on ${grn.grn_no}, ${total.toFixed(2)}`);
    return { id, prNo };
  });
}
