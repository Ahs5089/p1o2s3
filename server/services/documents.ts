import { q, tx } from '../db.js';
import { badRequest, notFound } from '../lib/errors.js';
import { r2, r3, today } from '../lib/money.js';
import { nextDocNo } from '../lib/numbering.js';
import { audit } from '../lib/audit.js';
import type { Ctx } from '../lib/context.js';
import { sysAccount } from './accounts.js';
import { postJournal, reverseJournal } from './posting.js';
import { moveStock, assertWarehouse, getProduct, currentCost, mainWarehouse } from './stock.js';
import { calculateSale, stampFor } from './sales.js';

export type DocKind = 'quotation' | 'order' | 'challan';

/** Allowed status moves per document. 'invoiced'/'converted' are set by the invoice itself. */
const FLOW: Record<DocKind, Record<string, string[]>> = {
  quotation: { draft: ['sent', 'accepted', 'declined'], sent: ['accepted', 'declined'], accepted: ['declined'], declined: ['draft'] },
  order: { pending: ['cancelled'], delivered: [] },
  challan: { pending_invoice: ['cancelled'] },
};
export const INITIAL: Record<DocKind, string> = { quotation: 'draft', order: 'pending', challan: 'pending_invoice' };

export interface DocInput {
  customerId: number;
  date?: string;
  validUntil?: string | null;
  warehouseId?: number;
  notes?: string | null;
  terms?: string | null;
  vehicle?: string | null;
  sourceId?: number | null;
  items: { productId: number; qty: number; unitPrice: number; discountType?: 'fixed' | 'percent'; discountValue?: number }[];
}

export function createDoc(ctx: Ctx, kind: DocKind, input: DocInput) {
  return tx(() => {
    const c = q.get<{ id: number; name: string; active: number }>('SELECT id, name, active FROM customers WHERE id = ?', input.customerId);
    if (!c) throw notFound('Customer');
    if (!c.active) throw badRequest('Customer account is suspended');
    const date = input.date ?? today();
    const calc = calculateSale({ items: input.items });

    let source: { id: number; kind: string; status: string; doc_no: string; customer_id: number } | undefined;
    if (input.sourceId) {
      source = q.get('SELECT id, kind, status, doc_no, customer_id FROM sales_docs WHERE id = ? AND branch_id = ?', input.sourceId, ctx.branchId);
      if (!source) throw notFound('Source document');
      if (source.customer_id !== c.id) throw badRequest('Customer must match the source document');
      const ok = (kind === 'order' && source.kind === 'quotation' && ['draft', 'sent', 'accepted'].includes(source.status))
        || (kind === 'challan' && source.kind === 'order' && source.status === 'pending');
      if (!ok) throw badRequest(`${source.doc_no} cannot be converted to a ${kind}`);
    }

    let warehouseId: number | null = null;
    if (kind === 'challan') {
      warehouseId = input.warehouseId ?? mainWarehouse(ctx.branchId);
      if (assertWarehouse(warehouseId).branch_id !== ctx.branchId) throw badRequest('Dispatch from a godown of this branch');
    }

    const no = nextDocNo(kind, ctx.branchId, date);
    const { id } = q.run(
      `INSERT INTO sales_docs(doc_no, kind, branch_id, warehouse_id, customer_id, date, valid_until, status, notes, terms, vehicle, total, source_id, user_id)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      no, kind, ctx.branchId, warehouseId, c.id, date, input.validUntil ?? null, INITIAL[kind], input.notes ?? null, input.terms ?? null, input.vehicle ?? null, calc.total, source?.id ?? null, ctx.userId,
    );

    let cost = 0;
    const at = stampFor(date);
    for (const it of input.items) {
      const qty = r3(it.qty);
      const p = getProduct(it.productId);
      const unitCost = currentCost(p);
      q.run('INSERT INTO sales_doc_items(doc_id, product_id, qty, unit_price, discount_type, discount_value, unit_cost) VALUES(?,?,?,?,?,?,?)',
        id, p.id, qty, r2(it.unitPrice), it.discountType ?? 'fixed', it.discountValue ?? 0, unitCost);
      if (kind === 'challan') {
        moveStock({ productId: p.id, warehouseId: warehouseId!, qty: -qty, unitCost, refType: 'delivery_challan', refId: id, refNo: no, userId: ctx.userId, at });
        cost = r2(cost + qty * unitCost);
      }
    }
    if (kind === 'challan' && cost > 0) {
      // Goods have left but are not billed yet: park their cost until the invoice.
      const je = postJournal({ date, branchId: ctx.branchId, userId: ctx.userId, narration: `Delivery challan ${no} — ${c.name}`, sourceType: 'delivery_challan', sourceId: id, sourceNo: no,
        lines: [{ accountId: sysAccount('gdni'), debit: cost, memo: 'Delivered, not invoiced' }, { accountId: sysAccount('inventory'), credit: cost, memo: 'Stock dispatched' }] });
      q.run('UPDATE sales_docs SET journal_entry_id = ? WHERE id = ?', je.id, id);
    }
    if (source) q.run('UPDATE sales_docs SET status = ? WHERE id = ?', source.kind === 'quotation' ? 'converted' : 'delivered', source.id);
    audit(ctx, 'create', kind, id, `${no} for ${c.name}, ${calc.total.toFixed(2)}`);
    return { id, docNo: no };
  });
}

export function setDocStatus(ctx: Ctx, kind: DocKind, id: number, status: string) {
  return tx(() => {
    const d = q.get<{ id: number; doc_no: string; status: string; kind: string; journal_entry_id: number | null; warehouse_id: number | null; source_id: number | null }>('SELECT * FROM sales_docs WHERE id = ? AND kind = ?', id, kind);
    if (!d) throw notFound('Document');
    if (!(FLOW[kind][d.status] ?? []).includes(status)) throw badRequest(`${d.doc_no} cannot move from ${d.status.replace('_', ' ')} to ${status}`);
    if (kind === 'challan' && status === 'cancelled') {
      // Goods come back to the godown and the parked cost is reversed.
      const at = stampFor(today());
      for (const it of q.all<{ product_id: number; qty: number; unit_cost: number }>('SELECT product_id, qty, unit_cost FROM sales_doc_items WHERE doc_id = ?', id)) {
        moveStock({ productId: it.product_id, warehouseId: d.warehouse_id!, qty: it.qty, unitCost: it.unit_cost, refType: 'challan_cancel', refId: id, refNo: d.doc_no, userId: ctx.userId, at, force: true });
      }
      if (d.journal_entry_id) reverseJournal(d.journal_entry_id, today(), `Cancellation of ${d.doc_no}`, ctx.userId);
      if (d.source_id) q.run("UPDATE sales_docs SET status = 'pending' WHERE id = ? AND kind = 'order'", d.source_id);
    }
    q.run('UPDATE sales_docs SET status = ? WHERE id = ?', status, id);
    audit(ctx, 'status', kind, id, `${d.doc_no}: ${d.status} → ${status}`);
  });
}

export function getDoc(kind: DocKind, id: number) {
  const d = q.get<Record<string, unknown>>(
    `SELECT d.*, c.name customer_name, c.phone customer_phone, c.address customer_address, w.name warehouse, u.name created_by, b.name branch,
            s.doc_no source_no, s.kind source_kind, sa.sale_no
       FROM sales_docs d JOIN customers c ON c.id = d.customer_id LEFT JOIN warehouses w ON w.id = d.warehouse_id JOIN users u ON u.id = d.user_id
       JOIN branches b ON b.id = d.branch_id LEFT JOIN sales_docs s ON s.id = d.source_id LEFT JOIN sales sa ON sa.id = d.sale_id
      WHERE d.id = ? AND d.kind = ?`, id, kind,
  );
  if (!d) throw notFound('Document');
  const items = q.all<{ qty: number; unit_price: number; discount_type: string; discount_value: number }>(
    'SELECT i.*, p.name, p.sku, p.pack_size, u.symbol uom, (SELECT COALESCE(SUM(qty),0) FROM stock WHERE product_id = p.id AND warehouse_id = ?) stock FROM sales_doc_items i JOIN products p ON p.id = i.product_id LEFT JOIN uoms u ON u.id = p.uom_id WHERE i.doc_id = ? ORDER BY i.id',
    (d.warehouse_id as number | null) ?? 0, id,
  ).map((i) => {
    const gross = i.qty * i.unit_price;
    const disc = Math.min(gross, i.discount_type === 'percent' ? (gross * i.discount_value) / 100 : i.qty * i.discount_value);
    return { ...i, line_total: r2(gross - disc) };
  });
  const children = q.all('SELECT id, kind, doc_no, status, date FROM sales_docs WHERE source_id = ? ORDER BY id', id);
  return { ...d, items, children };
}
