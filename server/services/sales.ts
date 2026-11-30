import { q, tx, getSetting } from '../db.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { r2, r3, sum, today, nowIso } from '../lib/money.js';
import { nextDocNo } from '../lib/numbering.js';
import { audit } from '../lib/audit.js';
import type { Ctx } from '../lib/context.js';
import { sysAccount, accountBalance } from './accounts.js';
import { postJournal, reverseJournal, type JLine } from './posting.js';
import { moveStock, mainWarehouse, assertWarehouse, getProduct, currentCost } from './stock.js';

export interface SaleItemInput {
  productId: number;
  qty: number;
  unitPrice: number;
  discountType?: 'fixed' | 'percent';
  /** fixed = amount per unit; percent = % of line gross */
  discountValue?: number;
}

export interface SaleInput {
  channel: 'pos' | 'invoice';
  date?: string;
  at?: string;
  dueDate?: string | null;
  customerId?: number | null;
  customerName?: string | null;
  warehouseId?: number;
  items: SaleItemInput[];
  billDiscountType?: 'fixed' | 'percent';
  billDiscountValue?: number;
  freight?: number;
  applyTax?: boolean;
  payments: { methodId: number; amount: number }[];
  notes?: string | null;
  printLang?: 'en' | 'ur';
  /** Invoice created from a quotation, sale order or delivery challan. */
  sourceDocId?: number | null;
}

export interface TaxRates {
  gst_registered: number;
  gst_unregistered: number;
  ait_filer: number;
  ait_non_filer: number;
}

export const DEFAULT_TAX: TaxRates = { gst_registered: 18, gst_unregistered: 22, ait_filer: 0.5, ait_non_filer: 2.5 };

/** Stamp for movements: use the real time for today's documents, midday for back-dated ones. */
export function stampFor(date: string, at?: string) {
  if (at) return at;
  return date === today() ? nowIso() : `${date} 12:00:00`;
}

export function customerBalance(customerId: number): number {
  const c = q.get<{ account_id: number }>('SELECT account_id FROM customers WHERE id = ?', customerId);
  return c ? accountBalance(c.account_id) : 0;
}

export function openSession(ctx: Ctx) {
  return q.get<{ id: number; opening_cash: number; opened_at: string }>(
    "SELECT id, opening_cash, opened_at FROM register_sessions WHERE user_id = ? AND branch_id = ? AND status = 'open'",
    ctx.userId, ctx.branchId,
  );
}

interface Calculated {
  lines: {
    productId: number; qty: number; unitPrice: number; discount: number; taxRate: number; taxAmount: number;
    aitRate: number; aitAmount: number; lineTotal: number; netUnit: number; taxUnit: number; net: number;
  }[];
  subtotal: number;
  itemDiscount: number;
  billDiscount: number;
  freight: number;
  taxTotal: number;
  aitTotal: number;
  netRevenue: number;
  total: number;
}

/** Pure pricing maths shared by the API and the UI preview. */
export function calculateSale(input: Pick<SaleInput, 'items' | 'billDiscountType' | 'billDiscountValue' | 'freight'>, tax?: { gstRate: number; aitRate: number }): Calculated {
  if (!input.items.length) throw badRequest('Add at least one item');
  const pre = input.items.map((it) => {
    const qty = r3(it.qty);
    if (!(qty > 0)) throw badRequest('Quantities must be greater than zero');
    if (!(it.unitPrice >= 0)) throw badRequest('Prices cannot be negative');
    const gross = r2(qty * it.unitPrice);
    const dv = Math.max(0, it.discountValue ?? 0);
    const disc = Math.min(gross, r2(it.discountType === 'percent' ? (gross * dv) / 100 : qty * dv));
    return { it, qty, gross, disc, net: r2(gross - disc) };
  });
  const subtotal = r2(sum(pre, (p) => p.gross));
  const itemDiscount = r2(sum(pre, (p) => p.disc));
  const netGoods = r2(subtotal - itemDiscount);
  const bv = Math.max(0, input.billDiscountValue ?? 0);
  const billDiscount = Math.min(netGoods, r2(input.billDiscountType === 'percent' ? (netGoods * bv) / 100 : bv));
  const freight = r2(Math.max(0, input.freight ?? 0));

  // Spread the bill discount over lines pro rata; the last line absorbs rounding.
  let allocated = 0;
  const lines = pre.map((p, i) => {
    const share = i === pre.length - 1 ? r2(billDiscount - allocated) : netGoods > 0 ? r2((billDiscount * p.net) / netGoods) : 0;
    allocated = r2(allocated + share);
    const net = r2(p.net - share);
    const taxRate = tax?.gstRate ?? 0;
    const aitRate = tax?.aitRate ?? 0;
    const taxAmount = r2((net * taxRate) / 100);
    const aitAmount = r2((net * aitRate) / 100);
    return {
      productId: p.it.productId, qty: p.qty, unitPrice: r2(p.it.unitPrice), discount: p.disc,
      taxRate, taxAmount, aitRate, aitAmount, net,
      lineTotal: r2(net + taxAmount + aitAmount),
      netUnit: p.qty ? net / p.qty : 0,
      taxUnit: p.qty ? (taxAmount + aitAmount) / p.qty : 0,
    };
  });
  const netRevenue = r2(sum(lines, (l) => l.net));
  const taxTotal = r2(sum(lines, (l) => l.taxAmount));
  const aitTotal = r2(sum(lines, (l) => l.aitAmount));
  const total = r2(netRevenue + taxTotal + aitTotal + freight);
  return { lines, subtotal, itemDiscount, billDiscount, freight, taxTotal, aitTotal, netRevenue, total };
}

export function taxFor(customerId: number | null | undefined, apply: boolean | undefined) {
  if (!apply || !customerId) return undefined;
  const c = q.get<{ gst_status: string; filer_status: string }>('SELECT gst_status, filer_status FROM customers WHERE id = ?', customerId);
  if (!c) return undefined;
  const rates = { ...DEFAULT_TAX, ...getSetting<Partial<TaxRates>>('tax_rates', {}) };
  const gstRate = c.gst_status === 'registered' ? rates.gst_registered : c.gst_status === 'unregistered' ? rates.gst_unregistered : 0;
  const aitRate = c.filer_status === 'filer' ? rates.ait_filer : c.filer_status === 'non_filer' ? rates.ait_non_filer : 0;
  return { gstRate, aitRate };
}

export function createSale(ctx: Ctx, input: SaleInput) {
  return tx(() => {
    const date = input.date ?? today();
    if (input.date && input.date !== today() && input.channel === 'pos' && !getSetting<boolean>('pos_backdate_enabled', false)) {
      throw badRequest('Back-dated POS sales are disabled in settings');
    }
    const at = stampFor(date, input.at);

    // Source document (quotation / order / challan) — validated up front.
    let source: { id: number; kind: string; doc_no: string; status: string; customer_id: number; branch_id: number; warehouse_id: number | null; source_id: number | null } | undefined;
    let challanCost: Map<number, { qty: number; cost: number }> | undefined;
    if (input.sourceDocId) {
      if (input.channel !== 'invoice') throw badRequest('Only an invoice can be created from a document');
      source = q.get('SELECT id, kind, doc_no, status, customer_id, branch_id, warehouse_id, source_id FROM sales_docs WHERE id = ?', input.sourceDocId);
      if (!source) throw notFound('Source document');
      if (source.branch_id !== ctx.branchId) throw badRequest('Switch to the branch of the source document');
      if (source.customer_id !== input.customerId) throw badRequest('Customer must match the source document');
      const open = source.kind === 'quotation' ? ['draft', 'sent', 'accepted'] : source.kind === 'order' ? ['pending', 'delivered'] : ['pending_invoice'];
      if (!open.includes(source.status)) throw badRequest(`${source.doc_no} is ${source.status.replace('_', ' ')} and cannot be invoiced`);
      if (source.kind === 'challan') {
        challanCost = new Map(q.all<{ product_id: number; qty: number; unit_cost: number }>('SELECT product_id, qty, unit_cost FROM sales_doc_items WHERE doc_id = ?', source.id)
          .map((r) => [r.product_id, { qty: r.qty, cost: r.unit_cost }]));
        const sent = [...challanCost.entries()].map(([k, v]) => `${k}:${v.qty}`).sort().join();
        const billed = input.items.map((i) => `${i.productId}:${r3(i.qty)}`).sort().join();
        if (sent !== billed) throw badRequest('Invoice lines must match the delivered quantities on the challan');
      }
    }

    const warehouseId = source?.kind === 'challan' ? source.warehouse_id! : input.warehouseId ?? mainWarehouse(ctx.branchId);
    const wh = assertWarehouse(warehouseId);
    if (wh.branch_id !== ctx.branchId) throw badRequest('Godown belongs to another branch');

    let customer: { id: number; name: string; credit_limit: number; account_id: number; active: number } | undefined;
    if (input.customerId) {
      customer = q.get('SELECT id, name, credit_limit, account_id, active FROM customers WHERE id = ?', input.customerId);
      if (!customer) throw notFound('Customer');
      if (!customer.active) throw badRequest('Customer account is suspended');
    }
    if (input.channel === 'invoice' && !customer) throw badRequest('A sale invoice needs a registered customer');

    let sessionId: number | null = null;
    if (input.channel === 'pos') {
      const s = openSession(ctx);
      if (!s) throw conflict('REGISTER_CLOSED', 'Open the register before selling');
      sessionId = s.id;
    }

    const calc = calculateSale(input, taxFor(customer?.id, input.applyTax));

    // ── Payments ──
    const methods = new Map<number, { id: number; kind: string; account_id: number; name: string }>();
    for (const p of input.payments) {
      if (!(p.amount > 0)) throw badRequest('Payment amounts must be greater than zero');
      const m = q.get<{ id: number; kind: string; account_id: number; name: string; active: number }>('SELECT id, kind, account_id, name, active FROM payment_methods WHERE id = ?', p.methodId);
      if (!m || !m.active) throw badRequest('Payment method not available');
      methods.set(m.id, m);
    }
    const tendered = r2(sum(input.payments, (p) => p.amount));
    const change = Math.max(0, r2(tendered - calc.total));
    const cashTendered = r2(sum(input.payments.filter((p) => methods.get(p.methodId)!.kind === 'cash'), (p) => p.amount));
    if (change > 0 && change > cashTendered + 0.001) throw badRequest('Change can only be given from a cash payment — reduce the card / bank amount');
    const paid = r2(tendered - change);
    const due = r2(calc.total - paid);

    if (due > 0.004) {
      if (!customer) throw badRequest('Credit (udhaar) is only allowed for a registered customer — select one or take full payment');
      if (customer.credit_limit > 0) {
        const bal = accountBalance(customer.account_id);
        if (bal + due > customer.credit_limit + 0.004) {
          throw conflict('CREDIT_LIMIT', `Credit limit exceeded: balance ${bal.toFixed(2)} + this bill ${due.toFixed(2)} > limit ${customer.credit_limit.toFixed(2)}`, { balance: bal, due, limit: customer.credit_limit });
        }
      }
    }

    const saleNo = nextDocNo(input.channel === 'pos' ? 'pos' : 'invoice', ctx.branchId, date);
    const { id: saleId } = q.run(
      `INSERT INTO sales(sale_no, channel, branch_id, warehouse_id, customer_id, customer_name, date, due_date, subtotal, item_discount, bill_discount,
        freight, tax_total, ait_total, total, paid, change_given, due, session_id, user_id, notes, print_lang, created_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      saleNo, input.channel, ctx.branchId, warehouseId, customer?.id ?? null, customer?.name ?? (input.customerName?.trim() || 'Walk-in Customer'),
      date, input.dueDate ?? null, calc.subtotal, calc.itemDiscount, calc.billDiscount, calc.freight, calc.taxTotal, calc.aitTotal, calc.total,
      paid, change, due, sessionId, ctx.userId, input.notes ?? null, input.printLang ?? 'en', at,
    );

    // ── Items + stock ──
    let cogs = 0;
    for (const l of calc.lines) {
      const p = getProduct(l.productId);
      if (!p.active) throw badRequest(`${p.name} is inactive`);
      // Goods already left on the delivery challan: take its frozen cost, no second stock movement.
      const cost = challanCost ? challanCost.get(l.productId)!.cost : currentCost(p);
      if (!challanCost) moveStock({ productId: l.productId, warehouseId, qty: -l.qty, unitCost: cost, refType: input.channel === 'pos' ? 'pos_sale' : 'sale_invoice', refId: saleId, refNo: saleNo, userId: ctx.userId, at });
      cogs = r2(cogs + l.qty * cost);
      q.run(
        `INSERT INTO sale_items(sale_id, product_id, qty, unit_price, discount, tax_rate, tax_amount, ait_rate, ait_amount, line_total, net_unit, tax_unit, unit_cost)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        saleId, l.productId, l.qty, l.unitPrice, l.discount, l.taxRate, l.taxAmount, l.aitRate, l.aitAmount, l.lineTotal, l.netUnit, l.taxUnit, cost,
      );
    }

    // ── Payments rows (net of change on the cash line) ──
    let changeLeft = change;
    const jl: JLine[] = [];
    for (const p of input.payments) {
      const m = methods.get(p.methodId)!;
      let amt = p.amount;
      if (m.kind === 'cash' && changeLeft > 0) {
        const use = Math.min(changeLeft, amt);
        amt = r2(amt - use);
        changeLeft = r2(changeLeft - use);
      }
      q.run('INSERT INTO sale_payments(sale_id, payment_method_id, amount) VALUES(?,?,?)', saleId, m.id, r2(p.amount));
      if (amt > 0) jl.push({ accountId: m.account_id, debit: amt, memo: `${m.name} received` });
    }

    // ── Journal: revenue, discounts, tax, freight, receivable, COGS ──
    const discounts = r2(calc.subtotal - calc.netRevenue);
    if (due > 0) jl.push({ accountId: customer!.account_id, debit: due, memo: 'Credit sale' });
    if (discounts > 0) jl.push({ accountId: sysAccount('sales_discounts'), debit: discounts, memo: 'Discounts allowed' });
    jl.push({ accountId: sysAccount('sales'), credit: calc.subtotal, memo: 'Gross sales' });
    if (calc.freight > 0) jl.push({ accountId: sysAccount('freight_income'), credit: calc.freight, memo: 'Freight charged' });
    if (calc.taxTotal > 0) jl.push({ accountId: sysAccount('gst_payable'), credit: calc.taxTotal, memo: 'Sales tax' });
    if (calc.aitTotal > 0) jl.push({ accountId: sysAccount('ait_payable'), credit: calc.aitTotal, memo: 'Advance income tax' });
    if (cogs > 0) {
      jl.push({ accountId: sysAccount('cogs'), debit: cogs, memo: 'Cost of goods sold' });
      jl.push(challanCost
        ? { accountId: sysAccount('gdni'), credit: cogs, memo: `Delivered on ${source!.doc_no}` }
        : { accountId: sysAccount('inventory'), credit: cogs, memo: 'Inventory issued' });
    }
    const je = postJournal({
      date, branchId: ctx.branchId, userId: ctx.userId,
      narration: `${input.channel === 'pos' ? 'POS sale' : 'Sale invoice'} ${saleNo} — ${customer?.name ?? 'Walk-in'}`,
      sourceType: input.channel === 'pos' ? 'pos_sale' : 'sale_invoice', sourceId: saleId, sourceNo: saleNo, lines: jl,
    });
    q.run('UPDATE sales SET journal_entry_id = ?, cogs_total = ?, challan_id = ? WHERE id = ?', je.id, cogs, source?.kind === 'challan' ? source.id : null, saleId);
    if (source) {
      q.run("UPDATE sales_docs SET status = ?, sale_id = ? WHERE id = ?", source.kind === 'quotation' ? 'converted' : 'invoiced', saleId, source.id);
      // An invoiced challan also closes the order it came from.
      if (source.kind === 'challan' && source.source_id) q.run("UPDATE sales_docs SET status = 'invoiced', sale_id = ? WHERE id = ? AND kind = 'order'", saleId, source.source_id);
      q.run('UPDATE sales SET notes = COALESCE(notes, ?) WHERE id = ?', `From ${source.doc_no}`, saleId);
    }
    audit(ctx, 'create', 'sale', saleId, `${saleNo} total ${calc.total.toFixed(2)}${source ? ` from ${source.doc_no}` : ''}`);
    return getSale(saleId);
  });
}

export function getSale(id: number) {
  const sale = q.get<Record<string, any>>(
    `SELECT s.*, c.phone customer_phone, c.address customer_address, u.name cashier, b.name branch_name, b.address branch_address, b.phone branch_phone, w.name warehouse_name
       FROM sales s LEFT JOIN customers c ON c.id = s.customer_id JOIN users u ON u.id = s.user_id
       JOIN branches b ON b.id = s.branch_id JOIN warehouses w ON w.id = s.warehouse_id WHERE s.id = ?`,
    id,
  );
  if (!sale) throw notFound('Sale');
  const items = q.all(
    `SELECT si.*, p.name, p.name_ur, p.sku, p.pack_size, u.symbol uom FROM sale_items si JOIN products p ON p.id = si.product_id
       LEFT JOIN uoms u ON u.id = p.uom_id WHERE si.sale_id = ? ORDER BY si.id`, id,
  );
  const payments = q.all('SELECT sp.amount, pm.name method, pm.kind FROM sale_payments sp JOIN payment_methods pm ON pm.id = sp.payment_method_id WHERE sp.sale_id = ?', id);
  const returns = q.all('SELECT id, return_no, date, total, refund_mode FROM sale_returns WHERE sale_id = ? ORDER BY id', id);
  return { ...sale, items, payments, returns };
}

export interface ReturnInput {
  saleId: number;
  items: { saleItemId: number; qty: number }[];
  refundMode: 'method' | 'credit_note';
  paymentMethodId?: number;
  reason?: string;
  date?: string;
}

export function createReturn(ctx: Ctx, input: ReturnInput) {
  return tx(() => {
    const sale = q.get<{ id: number; sale_no: string; status: string; customer_id: number | null; branch_id: number; warehouse_id: number; channel: string }>('SELECT * FROM sales WHERE id = ?', input.saleId);
    if (!sale) throw notFound('Sale');
    if (sale.status !== 'posted') throw badRequest('Only posted sales can be returned');
    if (sale.branch_id !== ctx.branchId) throw badRequest('Switch to the branch where this sale was made');
    const date = input.date ?? today();
    const at = stampFor(date);
    const lines = input.items.filter((i) => i.qty > 0);
    if (!lines.length) throw badRequest('Enter a return quantity on at least one line');

    let account: number;
    let methodId: number | null = null;
    if (input.refundMode === 'credit_note') {
      if (!sale.customer_id) throw badRequest('Credit note needs a registered customer — refund by cash instead');
      account = q.get<{ account_id: number }>('SELECT account_id FROM customers WHERE id = ?', sale.customer_id)!.account_id;
    } else {
      const m = q.get<{ id: number; account_id: number; kind: string }>('SELECT id, account_id, kind FROM payment_methods WHERE id = ? AND active = 1', input.paymentMethodId);
      if (!m) throw badRequest('Choose how the refund is paid');
      account = m.account_id;
      methodId = m.id;
    }

    const returnNo = nextDocNo('sale_return', ctx.branchId, date);
    const session = sale.channel === 'pos' ? openSession(ctx) : undefined;
    const { id: returnId } = q.run(
      'INSERT INTO sale_returns(return_no, sale_id, branch_id, date, refund_mode, payment_method_id, total, reason, session_id, user_id) VALUES(?,?,?,?,?,?,0,?,?,?)',
      returnNo, sale.id, ctx.branchId, date, input.refundMode, methodId, input.reason ?? null, session?.id ?? null, ctx.userId,
    );

    let net = 0, gst = 0, ait = 0, cost = 0;
    for (const l of lines) {
      const si = q.get<{ id: number; product_id: number; qty: number; returned_qty: number; net_unit: number; tax_amount: number; ait_amount: number; unit_cost: number }>(
        'SELECT * FROM sale_items WHERE id = ? AND sale_id = ?', l.saleItemId, sale.id,
      );
      if (!si) throw badRequest('Return line does not belong to this sale');
      const qty = r3(l.qty);
      const left = r3(si.qty - si.returned_qty);
      if (qty > left + 0.0005) throw badRequest(`Only ${left} left to return on one of the lines`);
      const lineNet = r2(qty * si.net_unit);
      const lineGst = r2((si.tax_amount * qty) / si.qty);
      const lineAit = r2((si.ait_amount * qty) / si.qty);
      net = r2(net + lineNet); gst = r2(gst + lineGst); ait = r2(ait + lineAit);
      cost = r2(cost + qty * si.unit_cost);
      q.run('UPDATE sale_items SET returned_qty = returned_qty + ? WHERE id = ?', qty, si.id);
      q.run('INSERT INTO sale_return_items(return_id, sale_item_id, product_id, qty, amount, unit_cost) VALUES(?,?,?,?,?,?)', returnId, si.id, si.product_id, qty, r2(lineNet + lineGst + lineAit), si.unit_cost);
      moveStock({ productId: si.product_id, warehouseId: sale.warehouse_id, qty, unitCost: si.unit_cost, updateCost: true, refType: 'sale_return', refId: returnId, refNo: returnNo, userId: ctx.userId, at });
    }
    const total = r2(net + gst + ait);
    // Cash cannot be refunded from an empty drawer.
    if (methodId && q.get<{ kind: string }>('SELECT kind FROM payment_methods WHERE id = ?', methodId)?.kind === 'cash') {
      const available = session ? registerSummary(session.id).expected_cash_now : accountBalance(account);
      if (total > available + 0.004) throw badRequest(`Not enough cash ${session ? 'in the drawer' : 'in hand'} for this refund: Rs ${available.toFixed(2)} available, Rs ${total.toFixed(2)} needed. Refund by bank or as a credit note.`);
    }
    q.run('UPDATE sale_returns SET total = ? WHERE id = ?', total, returnId);
    q.run('UPDATE sales SET returned_total = returned_total + ? WHERE id = ?', total, sale.id);

    const jl: JLine[] = [{ accountId: sysAccount('sales_returns'), debit: net, memo: 'Goods returned' }];
    if (gst > 0) jl.push({ accountId: sysAccount('gst_payable'), debit: gst, memo: 'Sales tax reversed' });
    if (ait > 0) jl.push({ accountId: sysAccount('ait_payable'), debit: ait, memo: 'AIT reversed' });
    jl.push({ accountId: account, credit: total, memo: input.refundMode === 'credit_note' ? 'Credit note' : 'Refund paid' });
    if (cost > 0) {
      jl.push({ accountId: sysAccount('inventory'), debit: cost, memo: 'Stock returned' });
      jl.push({ accountId: sysAccount('cogs'), credit: cost, memo: 'COGS reversed' });
    }
    const je = postJournal({ date, branchId: ctx.branchId, userId: ctx.userId, narration: `Sale return ${returnNo} against ${sale.sale_no}`, sourceType: 'sale_return', sourceId: returnId, sourceNo: returnNo, lines: jl });
    q.run('UPDATE sale_returns SET journal_entry_id = ? WHERE id = ?', je.id, returnId);
    audit(ctx, 'create', 'sale_return', returnId, `${returnNo} against ${sale.sale_no}, ${total.toFixed(2)}`);
    return { id: returnId, returnNo, total };
  });
}

export function cancelSale(ctx: Ctx, saleId: number, reason: string) {
  return tx(() => {
    const sale = q.get<{ id: number; sale_no: string; status: string; returned_total: number; journal_entry_id: number; warehouse_id: number; branch_id: number; challan_id: number | null }>('SELECT * FROM sales WHERE id = ?', saleId);
    if (!sale) throw notFound('Sale');
    if (sale.status !== 'posted') throw badRequest('Sale is already cancelled');
    if (sale.returned_total > 0) throw badRequest('This sale has returns — process a return instead of cancelling');
    if (!reason?.trim()) throw badRequest('A reason is required to cancel');
    const date = today();
    const at = stampFor(date);
    const items = q.all<{ product_id: number; qty: number; unit_cost: number }>('SELECT product_id, qty, unit_cost FROM sale_items WHERE sale_id = ?', saleId);
    // An invoice raised from a challan never moved stock — the challan did. Re-open the challan instead.
    if (sale.challan_id) {
      q.run("UPDATE sales_docs SET status = 'pending_invoice', sale_id = NULL WHERE id = ?", sale.challan_id);
      q.run("UPDATE sales_docs SET status = 'delivered', sale_id = NULL WHERE kind = 'order' AND sale_id = ?", saleId);
    } else {
      for (const it of items) {
        moveStock({ productId: it.product_id, warehouseId: sale.warehouse_id, qty: it.qty, unitCost: it.unit_cost, refType: 'sale_cancel', refId: saleId, refNo: sale.sale_no, userId: ctx.userId, at, force: true });
      }
      q.run("UPDATE sales_docs SET status = CASE kind WHEN 'quotation' THEN 'accepted' ELSE 'pending' END, sale_id = NULL WHERE sale_id = ? AND kind <> 'challan'", saleId);
    }
    reverseJournal(sale.journal_entry_id, date, `Cancellation of ${sale.sale_no}: ${reason}`, ctx.userId);
    q.run("UPDATE sales SET status = 'cancelled', cancel_reason = ?, cancelled_at = ? WHERE id = ?", reason, at, saleId);
    audit(ctx, 'cancel', 'sale', saleId, `${sale.sale_no} cancelled: ${reason}`);
    return getSale(saleId);
  });
}

// ───────────── Register sessions ─────────────

export function openRegister(ctx: Ctx, openingCash: number) {
  return tx(() => {
    if (openSession(ctx)) throw conflict('REGISTER_OPEN', 'You already have an open register in this branch');
    if (!(openingCash >= 0)) throw badRequest('Opening cash cannot be negative');
    const { id } = q.run('INSERT INTO register_sessions(branch_id, user_id, opened_at, opening_cash) VALUES(?,?,?,?)', ctx.branchId, ctx.userId, nowIso(), r2(openingCash));
    audit(ctx, 'open', 'register', id, `Register opened with ${openingCash.toFixed(2)}`);
    return registerSummary(id);
  });
}

export function registerSummary(sessionId: number) {
  const s = q.get<Record<string, any>>('SELECT r.*, u.name cashier, b.name branch FROM register_sessions r JOIN users u ON u.id = r.user_id JOIN branches b ON b.id = r.branch_id WHERE r.id = ?', sessionId);
  if (!s) throw notFound('Register session');
  const byMethod = q.all<{ method: string; kind: string; amount: number }>(
    `SELECT pm.name method, pm.kind, ROUND(SUM(sp.amount), 2) amount FROM sale_payments sp
       JOIN sales sa ON sa.id = sp.sale_id JOIN payment_methods pm ON pm.id = sp.payment_method_id
      WHERE sa.session_id = ? AND sa.status = 'posted' GROUP BY pm.id ORDER BY pm.sort`, sessionId,
  );
  const agg = q.get<{ n: number; total: number; change: number; due: number }>(
    "SELECT COUNT(*) n, COALESCE(SUM(total),0) total, COALESCE(SUM(change_given),0) change, COALESCE(SUM(due),0) due FROM sales WHERE session_id = ? AND status = 'posted'", sessionId,
  )!;
  const cashRefunds = q.get<{ t: number }>(
    "SELECT COALESCE(SUM(r.total),0) t FROM sale_returns r JOIN payment_methods pm ON pm.id = r.payment_method_id WHERE r.session_id = ? AND pm.kind = 'cash'", sessionId,
  )!.t;
  const cashIn = r2(sum(byMethod.filter((m) => m.kind === 'cash'), (m) => m.amount));
  const cashSales = r2(cashIn - agg.change);
  const expected = r2(s.opening_cash + cashSales - cashRefunds);
  return {
    ...s,
    sales_count: agg.n,
    sales_total: r2(agg.total),
    credit_total: r2(agg.due),
    cash_sales: cashSales,
    cash_refunds: r2(cashRefunds),
    expected_cash_now: expected,
    by_method: byMethod.map((m) => (m.kind === 'cash' ? { ...m, amount: r2(m.amount - agg.change) } : m)),
  };
}

export function closeRegister(ctx: Ctx, countedCash: number, notes?: string) {
  return tx(() => {
    const s = openSession(ctx);
    if (!s) throw conflict('REGISTER_CLOSED', 'No open register to close');
    if (!(countedCash >= 0)) throw badRequest('Counted cash cannot be negative');
    const sum0 = registerSummary(s.id);
    const variance = r2(countedCash - sum0.expected_cash_now);
    q.run(
      "UPDATE register_sessions SET status = 'closed', closed_at = ?, counted_cash = ?, expected_cash = ?, variance = ?, notes = ? WHERE id = ?",
      nowIso(), r2(countedCash), sum0.expected_cash_now, variance, notes ?? null, s.id,
    );
    audit(ctx, 'close', 'register', s.id, `Register closed. Expected ${sum0.expected_cash_now.toFixed(2)}, counted ${countedCash.toFixed(2)}, variance ${variance.toFixed(2)}`);
    return registerSummary(s.id);
  });
}
