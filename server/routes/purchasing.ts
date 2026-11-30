import { Router } from 'express';
import { z } from 'zod';
import { q } from '../db.js';
import { h, parse, ctxOf, perm, str, range, num } from '../lib/http.js';
import { notFound } from '../lib/errors.js';
import { seesCost } from '../lib/context.js';
import { createPurchaseOrder, cancelPurchaseOrder, createGrn, createPurchaseInvoice, createPurchaseReturn, returnedBeforeBill } from '../services/purchasing.js';
import { createTransfer, createAdjustment, ADJUSTMENT_REASONS } from '../services/inventory.js';

export const purchasingRouter = Router();

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const line = z.object({ productId: z.number().int(), qty: z.number().positive().max(1e7), unitCost: z.number().min(0).max(1e10), poItemId: z.number().int().optional() });

// ───────── Purchase orders ─────────
purchasingRouter.get('/purchase-orders', perm('purchasing.view'), h((req) => {
  const ctx = ctxOf(req);
  const { from, to } = range(req);
  const status = str(req.query.status);
  return q.all(
    `SELECT po.id, po.po_no, po.date, po.expected_date, po.status, po.total, v.name vendor, v.id vendor_id,
            (SELECT COUNT(*) FROM purchase_order_items i WHERE i.po_id = po.id) items
       FROM purchase_orders po JOIN vendors v ON v.id = po.vendor_id
      WHERE po.branch_id = ? AND po.date BETWEEN ? AND ? ${status ? 'AND po.status = ?' : ''} ORDER BY po.id DESC LIMIT 500`,
    ctx.branchId, from, to, ...(status ? [status] : []),
  );
}));

purchasingRouter.get('/purchase-orders/open', perm('purchasing.view'), h((req) =>
  q.all("SELECT po.id, po.po_no, po.date, v.name vendor, po.vendor_id FROM purchase_orders po JOIN vendors v ON v.id = po.vendor_id WHERE po.branch_id = ? AND po.status IN ('sent','partial') ORDER BY po.id DESC", ctxOf(req).branchId)));

purchasingRouter.get('/purchase-orders/:id', perm('purchasing.view'), h((req) => {
  const po = q.get<Record<string, unknown>>(
    'SELECT po.*, v.name vendor, v.phone vendor_phone, v.address vendor_address, u.name created_by, b.name branch FROM purchase_orders po JOIN vendors v ON v.id = po.vendor_id JOIN users u ON u.id = po.user_id JOIN branches b ON b.id = po.branch_id WHERE po.id = ?',
    Number(req.params.id),
  );
  if (!po) throw notFound('Purchase order');
  const items = q.all('SELECT i.*, p.name, p.sku, p.pack_size, u.symbol uom FROM purchase_order_items i JOIN products p ON p.id = i.product_id LEFT JOIN uoms u ON u.id = p.uom_id WHERE i.po_id = ?', po.id as number);
  const grns = q.all('SELECT id, grn_no, date, total, status FROM grns WHERE po_id = ?', po.id as number);
  return { ...po, items, grns };
}));

purchasingRouter.post('/purchase-orders', perm('purchasing.manage'), h((req) => {
  const b = parse(z.object({ vendorId: z.number().int(), date: date.optional(), expectedDate: date.nullable().optional(), notes: z.string().max(500).nullable().optional(), items: z.array(line).min(1).max(300) }), req.body);
  return createPurchaseOrder(ctxOf(req), b);
}));
purchasingRouter.post('/purchase-orders/:id/cancel', perm('purchasing.manage'), h((req) => { cancelPurchaseOrder(ctxOf(req), Number(req.params.id)); return { ok: true }; }));

// ───────── GRN ─────────
purchasingRouter.get('/grns', perm('purchasing.view'), h((req) => {
  const ctx = ctxOf(req);
  const { from, to } = range(req);
  const status = str(req.query.status);
  return q.all(
    `SELECT g.id, g.grn_no, g.date, g.status, g.total, g.vendor_invoice_no, v.name vendor, w.name warehouse, po.po_no
       FROM grns g JOIN vendors v ON v.id = g.vendor_id JOIN warehouses w ON w.id = g.warehouse_id LEFT JOIN purchase_orders po ON po.id = g.po_id
      WHERE g.branch_id = ? AND g.date BETWEEN ? AND ? ${status ? 'AND g.status = ?' : ''} ORDER BY g.id DESC LIMIT 500`,
    ctx.branchId, from, to, ...(status ? [status] : []),
  );
}));

purchasingRouter.get('/grns/:id', perm('purchasing.view'), h((req) => {
  const g = q.get<Record<string, unknown>>(
    `SELECT g.*, v.name vendor, v.phone vendor_phone, w.name warehouse, po.po_no, u.name created_by, b.name branch, pi.id pi_id, pi.pi_no
       FROM grns g JOIN vendors v ON v.id = g.vendor_id JOIN warehouses w ON w.id = g.warehouse_id LEFT JOIN purchase_orders po ON po.id = g.po_id
       JOIN users u ON u.id = g.user_id JOIN branches b ON b.id = g.branch_id LEFT JOIN purchase_invoices pi ON pi.grn_id = g.id WHERE g.id = ?`,
    Number(req.params.id),
  );
  if (!g) throw notFound('GRN');
  const items = q.all('SELECT i.*, p.name, p.sku, p.pack_size, u.symbol uom, poi.qty ordered_qty FROM grn_items i JOIN products p ON p.id = i.product_id LEFT JOIN uoms u ON u.id = p.uom_id LEFT JOIN purchase_order_items poi ON poi.id = i.po_item_id WHERE i.grn_id = ?', g.id as number);
  const returns = q.all('SELECT id, pr_no, date, total, settled_against, refund_amount FROM purchase_returns WHERE grn_id = ? ORDER BY id', g.id as number);
  return { ...g, items, returns, returned_before_bill: returnedBeforeBill(g.id as number) };
}));

purchasingRouter.post('/grns', perm('purchasing.manage'), h((req) => {
  const b = parse(z.object({
    poId: z.number().int().nullable().optional(), vendorId: z.number().int(), warehouseId: z.number().int(), date: date.optional(),
    vendorInvoiceNo: z.string().max(60).nullable().optional(), notes: z.string().max(500).nullable().optional(), items: z.array(line).min(1).max(300),
  }), req.body);
  return createGrn(ctxOf(req), b);
}));

// ───────── Purchase invoices ─────────
purchasingRouter.get('/purchase-invoices', perm('purchasing.view'), h((req) => {
  const ctx = ctxOf(req);
  const { from, to } = range(req);
  return q.all(
    `SELECT pi.id, pi.pi_no, pi.date, pi.due_date, pi.total, pi.paid_now, pi.vendor_ref, v.name vendor, g.grn_no, g.id grn_id
       FROM purchase_invoices pi JOIN vendors v ON v.id = pi.vendor_id JOIN grns g ON g.id = pi.grn_id
      WHERE pi.branch_id = ? AND pi.date BETWEEN ? AND ? ORDER BY pi.id DESC LIMIT 500`,
    ctx.branchId, from, to,
  );
}));

purchasingRouter.get('/purchase-invoices/:id', perm('purchasing.view'), h((req) => {
  const pi = q.get<Record<string, unknown>>(
    `SELECT pi.*, v.name vendor, v.phone vendor_phone, g.grn_no, g.date grn_date, w.name warehouse, pm.name method, u.name created_by, b.name branch
       FROM purchase_invoices pi JOIN vendors v ON v.id = pi.vendor_id JOIN grns g ON g.id = pi.grn_id JOIN warehouses w ON w.id = g.warehouse_id
       LEFT JOIN payment_methods pm ON pm.id = pi.payment_method_id JOIN users u ON u.id = pi.user_id JOIN branches b ON b.id = pi.branch_id WHERE pi.id = ?`,
    Number(req.params.id),
  );
  if (!pi) throw notFound('Purchase invoice');
  const items = q.all('SELECT i.*, p.name, p.sku, p.pack_size, u.symbol uom FROM grn_items i JOIN products p ON p.id = i.product_id LEFT JOIN uoms u ON u.id = p.uom_id WHERE i.grn_id = ?', pi.grn_id as number);
  return { ...pi, items, returned_before_bill: returnedBeforeBill(pi.grn_id as number) };
}));

purchasingRouter.post('/purchase-invoices', perm('purchasing.manage'), h((req) => {
  const b = parse(z.object({
    grnId: z.number().int(), date: date.optional(), dueDate: date.nullable().optional(), vendorRef: z.string().max(60).nullable().optional(),
    payNow: z.object({ methodId: z.number().int(), amount: z.number().min(0) }).nullable().optional(),
  }), req.body);
  return createPurchaseInvoice(ctxOf(req), b);
}));

// ───────── Purchase returns (debit notes) ─────────
purchasingRouter.get('/purchase-returns', perm('purchasing.view'), h((req) => {
  const ctx = ctxOf(req);
  const { from, to } = range(req);
  return q.all(
    `SELECT r.id, r.pr_no, r.date, r.total, r.settled_against, r.refund_amount, r.reason, v.name vendor, g.grn_no, g.id grn_id,
            (SELECT COUNT(*) FROM purchase_return_items i WHERE i.return_id = r.id) items
       FROM purchase_returns r JOIN vendors v ON v.id = r.vendor_id JOIN grns g ON g.id = r.grn_id
      WHERE r.branch_id = ? AND r.date BETWEEN ? AND ? ORDER BY r.id DESC LIMIT 500`,
    ctx.branchId, from, to,
  );
}));

purchasingRouter.get('/purchase-returns/:id', perm('purchasing.view'), h((req) => {
  const r = q.get<Record<string, unknown>>(
    `SELECT r.*, v.name vendor, v.phone vendor_phone, v.address vendor_address, g.grn_no, g.date grn_date, w.name warehouse, pm.name refund_method, u.name created_by, b.name branch
       FROM purchase_returns r JOIN vendors v ON v.id = r.vendor_id JOIN grns g ON g.id = r.grn_id JOIN warehouses w ON w.id = r.warehouse_id
       LEFT JOIN payment_methods pm ON pm.id = r.refund_method_id JOIN users u ON u.id = r.user_id JOIN branches b ON b.id = r.branch_id WHERE r.id = ?`,
    Number(req.params.id),
  );
  if (!r) throw notFound('Purchase return');
  const items = q.all('SELECT i.*, p.name, p.sku, p.pack_size, u.symbol uom FROM purchase_return_items i JOIN products p ON p.id = i.product_id LEFT JOIN uoms u ON u.id = p.uom_id WHERE i.return_id = ?', r.id as number);
  return { ...r, items };
}));

purchasingRouter.post('/purchase-returns', perm('purchasing.manage'), h((req) => {
  const b = parse(z.object({
    grnId: z.number().int(), date: date.optional(), reason: z.string().max(300).nullable().optional(),
    items: z.array(z.object({ grnItemId: z.number().int(), qty: z.number().min(0).max(1e7) })).min(1).max(300),
    refund: z.object({ methodId: z.number().int(), amount: z.number().min(0).max(1e10) }).nullable().optional(),
  }), req.body);
  return createPurchaseReturn(ctxOf(req), b);
}));

// ───────── Inventory ─────────
purchasingRouter.get('/stock', perm('inventory.view'), h((req) => {
  const ctx = ctxOf(req);
  const wh = num(req.query.warehouseId);
  const search = str(req.query.search);
  const filter = str(req.query.filter);
  const where = ['p.active = 1'];
  const params: (string | number)[] = [];
  if (search) { where.push('(p.name LIKE ? OR p.sku LIKE ? OR p.barcode = ?)'); params.push(`%${search}%`, `%${search}%`, search); }
  const scope = wh ? 'w.id = ?' : 'w.branch_id = ?';
  const scopeParam = wh ?? ctx.branchId;
  type StockRow = { id: number; sku: string; name: string; alert_qty: number; avg_cost: number; retail_price: number; category: string; uom: string; allow_negative: number; qty: number };
  const rows = q.all<StockRow>(
    `SELECT p.id, p.sku, p.name, p.alert_qty, p.avg_cost, p.retail_price, p.pack_size, c.name category, u.symbol uom, p.allow_negative,
            (SELECT COALESCE(SUM(s.qty),0) FROM stock s JOIN warehouses w ON w.id = s.warehouse_id WHERE s.product_id = p.id AND ${scope}) qty
       FROM products p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN uoms u ON u.id = p.uom_id
      WHERE ${where.join(' AND ')} ORDER BY p.name`, scopeParam, ...params,
  ).map((r) => ({ ...r, value: Math.round(r.qty * r.avg_cost * 100) / 100 }));
  const filtered = filter === 'low' ? rows.filter((r) => r.qty <= r.alert_qty && r.qty > 0) : filter === 'out' ? rows.filter((r) => r.qty <= 0) : rows;
  const byWh = q.all('SELECT s.product_id, s.warehouse_id, s.qty FROM stock s JOIN warehouses w ON w.id = s.warehouse_id WHERE w.branch_id = ? AND s.qty <> 0', ctx.branchId);
  return { rows: seesCost(ctx) ? filtered : filtered.map((r) => ({ ...r, avg_cost: null, value: null })), byWarehouse: byWh };
}));

purchasingRouter.get('/stock/ledger', perm('inventory.view'), h((req) => {
  const ctx = ctxOf(req);
  const { from, to } = range(req);
  const pid = num(req.query.productId);
  const wh = num(req.query.warehouseId);
  const where = ['date(m.created_at) BETWEEN ? AND ?', 'w.branch_id = ?'];
  const params: (string | number)[] = [from, to, ctx.branchId];
  if (pid) { where.push('m.product_id = ?'); params.push(pid); }
  if (wh) { where.push('m.warehouse_id = ?'); params.push(wh); }
  return q.all(
    `SELECT m.id, m.created_at, m.qty, ${seesCost(ctx) ? 'm.unit_cost' : 'NULL unit_cost'}, m.balance_after, m.ref_type, m.ref_id, m.ref_no, m.note, p.name product, p.sku, w.name warehouse, u.name user
       FROM stock_movements m JOIN products p ON p.id = m.product_id JOIN warehouses w ON w.id = m.warehouse_id LEFT JOIN users u ON u.id = m.user_id
      WHERE ${where.join(' AND ')} ORDER BY m.created_at DESC, m.id DESC LIMIT 1000`, ...params,
  );
}));

purchasingRouter.get('/adjustments', perm('inventory.view'), h((req) => {
  const ctx = ctxOf(req);
  const { from, to } = range(req);
  return q.all(
    `SELECT a.id, a.adj_no, a.date, a.reason, a.notes, a.value, w.name warehouse, u.name user, (SELECT COUNT(*) FROM stock_adjustment_items i WHERE i.adjustment_id = a.id) items
       FROM stock_adjustments a JOIN warehouses w ON w.id = a.warehouse_id JOIN users u ON u.id = a.user_id WHERE a.branch_id = ? AND a.date BETWEEN ? AND ? ORDER BY a.id DESC`,
    ctx.branchId, from, to,
  );
}));
purchasingRouter.get('/adjustments/reasons', perm('inventory.view'), h(() => ADJUSTMENT_REASONS));
purchasingRouter.get('/adjustments/:id', perm('inventory.view'), h((req) => {
  const a = q.get<Record<string, unknown>>('SELECT a.*, w.name warehouse, u.name user FROM stock_adjustments a JOIN warehouses w ON w.id = a.warehouse_id JOIN users u ON u.id = a.user_id WHERE a.id = ?', Number(req.params.id));
  if (!a) throw notFound('Adjustment');
  return { ...a, items: q.all('SELECT i.*, p.name, p.sku FROM stock_adjustment_items i JOIN products p ON p.id = i.product_id WHERE i.adjustment_id = ?', a.id as number) };
}));
purchasingRouter.post('/adjustments', perm('inventory.adjust'), h((req) => {
  const b = parse(z.object({
    warehouseId: z.number().int(), date: date.optional(), reason: z.enum(ADJUSTMENT_REASONS).refine((r) => r !== 'Opening stock', 'Opening stock is entered on the product form'),
    notes: z.string().max(500).nullable().optional(), items: z.array(z.object({ productId: z.number().int(), qtyChange: z.number().refine((n) => n !== 0, 'Quantity cannot be zero') })).min(1).max(300),
  }), req.body);
  return createAdjustment(ctxOf(req), b);
}));

purchasingRouter.get('/transfers', perm('inventory.view'), h((req) => {
  const ctx = ctxOf(req);
  const { from, to } = range(req);
  return q.all(
    `SELECT t.id, t.transfer_no, t.date, t.notes, wf.name from_wh, wt.name to_wh, u.name user, (SELECT COUNT(*) FROM stock_transfer_items i WHERE i.transfer_id = t.id) items
       FROM stock_transfers t JOIN warehouses wf ON wf.id = t.from_warehouse_id JOIN warehouses wt ON wt.id = t.to_warehouse_id JOIN users u ON u.id = t.user_id
      WHERE (wf.branch_id = ? OR wt.branch_id = ?) AND t.date BETWEEN ? AND ? ORDER BY t.id DESC`,
    ctx.branchId, ctx.branchId, from, to,
  );
}));
purchasingRouter.get('/transfers/:id', perm('inventory.view'), h((req) => {
  const t = q.get<Record<string, unknown>>('SELECT t.*, wf.name from_wh, wt.name to_wh, u.name user FROM stock_transfers t JOIN warehouses wf ON wf.id = t.from_warehouse_id JOIN warehouses wt ON wt.id = t.to_warehouse_id JOIN users u ON u.id = t.user_id WHERE t.id = ?', Number(req.params.id));
  if (!t) throw notFound('Transfer');
  return { ...t, items: q.all('SELECT i.*, p.name, p.sku FROM stock_transfer_items i JOIN products p ON p.id = i.product_id WHERE i.transfer_id = ?', t.id as number) };
}));
purchasingRouter.post('/transfers', perm('inventory.transfer', 'pos.sell'), h((req) => {
  const b = parse(z.object({
    fromWarehouseId: z.number().int(), toWarehouseId: z.number().int(), date: date.optional(), notes: z.string().max(500).nullable().optional(),
    items: z.array(z.object({ productId: z.number().int(), qty: z.number().positive() })).min(1).max(300),
  }), req.body);
  const ctx = ctxOf(req);
  // A cashier may only pull stock INTO their own counter godown (POS auto-transfer).
  if (!ctx.permissions.has('inventory.transfer')) {
    const main = q.get<{ id: number }>('SELECT id FROM warehouses WHERE branch_id = ? AND is_main = 1', ctx.branchId);
    if (b.toWarehouseId !== main?.id) throw notFound('Godown');
    b.notes = b.notes ?? 'POS auto-transfer';
  }
  return createTransfer(ctx, b);
}));
