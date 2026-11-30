import { Router } from 'express';
import { z } from 'zod';
import { q } from '../db.js';
import { h, parse, ctxOf, perm, str, num, range, paging } from '../lib/http.js';
import { notFound } from '../lib/errors.js';
import { seesCost, type Ctx } from '../lib/context.js';

/** Cashiers see what was sold, not what it cost us. */
function redact(ctx: Ctx, sale: ReturnType<typeof getSale>) {
  if (seesCost(ctx)) return sale;
  return { ...sale, cogs_total: null, items: sale.items.map((i) => ({ ...(i as Record<string, unknown>), unit_cost: null })) };
}
import { createSale, getSale, createReturn, cancelSale, openRegister, closeRegister, registerSummary, openSession } from '../services/sales.js';
import { mainWarehouse } from '../services/stock.js';

export const salesRouter = Router();

const itemSchema = z.object({
  productId: z.number().int(),
  qty: z.number().positive().max(1_000_000),
  unitPrice: z.number().min(0).max(1e10),
  discountType: z.enum(['fixed', 'percent']).optional(),
  discountValue: z.number().min(0).optional(),
});

const saleSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  customerId: z.number().int().nullable().optional(),
  customerName: z.string().max(80).nullable().optional(),
  warehouseId: z.number().int().optional(),
  items: z.array(itemSchema).min(1).max(500),
  billDiscountType: z.enum(['fixed', 'percent']).optional(),
  billDiscountValue: z.number().min(0).optional(),
  freight: z.number().min(0).optional(),
  applyTax: z.boolean().optional(),
  payments: z.array(z.object({ methodId: z.number().int(), amount: z.number().positive() })).max(10),
  notes: z.string().max(500).nullable().optional(),
  printLang: z.enum(['en', 'ur']).optional(),
  sourceDocId: z.number().int().nullable().optional(),
});

// ───────── POS ─────────
salesRouter.get('/pos/products', perm('pos.sell', 'sales.invoice'), h((req) => {
  const ctx = ctxOf(req);
  const wh = num(req.query.warehouseId) ?? mainWarehouse(ctx.branchId);
  const search = str(req.query.search);
  const cat = num(req.query.category);
  const where = ['p.active = 1', 'p.show_on_pos = 1'];
  const params: (string | number)[] = [];
  if (search) { where.push('(p.name LIKE ? OR p.sku LIKE ? OR p.barcode = ?)'); params.push(`%${search}%`, `%${search}%`, search); }
  if (cat) { where.push('(p.category_id = ? OR p.subcategory_id = ?)'); params.push(cat, cat); }
  return q.all(
    `SELECT p.id, p.sku, p.barcode, p.name, p.name_ur, p.retail_price, p.trade_price, p.discount, p.discount_type, p.allow_negative, p.category_id, p.pack_size,
            c.name category, u.symbol uom, COALESCE(s.qty, 0) stock, p.alert_qty
       FROM products p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN uoms u ON u.id = p.uom_id
       LEFT JOIN stock s ON s.product_id = p.id AND s.warehouse_id = ?
      WHERE ${where.join(' AND ')} ORDER BY p.name LIMIT 300`,
    wh, ...params,
  );
}));

salesRouter.get('/pos/lookup', perm('pos.sell', 'sales.invoice'), h((req) => {
  const ctx = ctxOf(req);
  const code = str(req.query.code);
  if (!code) throw notFound('Product');
  const p = q.get(
    `SELECT p.id, p.sku, p.barcode, p.name, p.name_ur, p.retail_price, p.trade_price, p.discount, p.discount_type, p.allow_negative, p.pack_size, u.symbol uom, COALESCE(s.qty,0) stock
       FROM products p LEFT JOIN uoms u ON u.id = p.uom_id LEFT JOIN stock s ON s.product_id = p.id AND s.warehouse_id = ?
      WHERE p.active = 1 AND (p.barcode = ? OR p.sku = ?) LIMIT 1`,
    mainWarehouse(ctx.branchId), code, code,
  );
  if (!p) throw notFound(`No product with barcode / SKU "${code}"`);
  return p;
}));

salesRouter.get('/pos/session', perm('pos.sell', 'pos.register'), h((req) => {
  const s = openSession(ctxOf(req));
  return s ? registerSummary(s.id) : null;
}));
salesRouter.post('/pos/session/open', perm('pos.register'), h((req) => openRegister(ctxOf(req), parse(z.object({ openingCash: z.number().min(0) }), req.body).openingCash)));
salesRouter.post('/pos/session/close', perm('pos.register'), h((req) => {
  const b = parse(z.object({ countedCash: z.number().min(0), notes: z.string().max(500).optional() }), req.body);
  return closeRegister(ctxOf(req), b.countedCash, b.notes);
}));
salesRouter.get('/pos/sessions/:id', perm('pos.register', 'reports.view'), h((req) => registerSummary(Number(req.params.id))));

salesRouter.post('/pos/sale', perm('pos.sell'), h((req) => createSale(ctxOf(req), { ...parse(saleSchema, req.body), channel: 'pos' })));

// Held (parked) bills
salesRouter.get('/pos/held', perm('pos.sell'), h((req) => {
  const ctx = ctxOf(req);
  return q.all<{ id: number; label: string; data: string; created_at: string }>('SELECT id, label, data, created_at FROM held_bills WHERE branch_id = ? AND user_id = ? ORDER BY id DESC', ctx.branchId, ctx.userId)
    .map((r) => ({ ...r, data: JSON.parse(r.data) }));
}));
salesRouter.post('/pos/held', perm('pos.sell'), h((req) => {
  const ctx = ctxOf(req);
  const b = parse(z.object({ label: z.string().trim().min(1).max(60), data: z.record(z.string(), z.unknown()) }), req.body);
  return { id: q.run('INSERT INTO held_bills(user_id, branch_id, label, data) VALUES(?,?,?,?)', ctx.userId, ctx.branchId, b.label, JSON.stringify(b.data)).id };
}));
salesRouter.delete('/pos/held/:id', perm('pos.sell'), h((req) => {
  const ctx = ctxOf(req);
  q.run('DELETE FROM held_bills WHERE id = ? AND user_id = ?', Number(req.params.id), ctx.userId);
  return { ok: true };
}));

// ───────── Sales & invoices ─────────
salesRouter.post('/sales/invoice', perm('sales.invoice'), h((req) => createSale(ctxOf(req), { ...parse(saleSchema, req.body), channel: 'invoice' })));

salesRouter.get('/sales', perm('sales.view'), h((req) => {
  const ctx = ctxOf(req);
  const { from, to } = range(req);
  const { page, pageSize, offset } = paging(req);
  const where = ['s.branch_id = ?', 's.date BETWEEN ? AND ?'];
  const params: (string | number)[] = [ctx.branchId, from, to];
  const channel = str(req.query.channel);
  if (channel === 'pos' || channel === 'invoice') { where.push('s.channel = ?'); params.push(channel); }
  const status = str(req.query.status);
  if (status === 'posted' || status === 'cancelled') { where.push('s.status = ?'); params.push(status); }
  if (status === 'credit') where.push("s.due > 0 AND s.status = 'posted'");
  const search = str(req.query.search);
  if (search) { where.push('(s.sale_no LIKE ? OR s.customer_name LIKE ?)'); params.push(`%${search}%`, `%${search}%`); }
  const customer = num(req.query.customerId);
  if (customer) { where.push('s.customer_id = ?'); params.push(customer); }
  // Cashiers see only their own sales.
  if (!ctx.permissions.has('dashboard.view')) { where.push('s.user_id = ?'); params.push(ctx.userId); }
  const W = where.join(' AND ');
  const totals = q.get<{ n: number; total: number; due: number }>(`SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN s.status='posted' THEN s.total END),0) total, COALESCE(SUM(CASE WHEN s.status='posted' THEN s.due END),0) due FROM sales s WHERE ${W}`, ...params)!;
  const rows = q.all(
    `SELECT s.id, s.sale_no, s.channel, s.date, s.created_at, s.customer_name, s.customer_id, s.total, s.paid, s.due, s.returned_total, s.status, u.name cashier,
       (SELECT GROUP_CONCAT(pm.name, ', ') FROM sale_payments sp JOIN payment_methods pm ON pm.id = sp.payment_method_id WHERE sp.sale_id = s.id) methods
       FROM sales s JOIN users u ON u.id = s.user_id WHERE ${W} ORDER BY s.created_at DESC, s.id DESC LIMIT ? OFFSET ?`,
    ...params, pageSize, offset,
  );
  return { rows, total: totals.n, sum: totals.total, due: totals.due, page, pageSize };
}));

salesRouter.get('/sales/by-no/:no', perm('sales.view', 'pos.return'), h((req) => {
  const row = q.get<{ id: number }>('SELECT id FROM sales WHERE sale_no = ? COLLATE NOCASE', req.params.no.trim());
  if (!row) throw notFound(`Receipt ${req.params.no}`);
  return redact(ctxOf(req), getSale(row.id));
}));

salesRouter.get('/sales/:id', perm('sales.view', 'pos.sell'), h((req) => redact(ctxOf(req), getSale(Number(req.params.id)))));

salesRouter.post('/sales/:id/return', perm('pos.return'), h((req) => {
  const b = parse(z.object({
    items: z.array(z.object({ saleItemId: z.number().int(), qty: z.number().min(0) })).min(1),
    refundMode: z.enum(['method', 'credit_note']),
    paymentMethodId: z.number().int().optional(),
    reason: z.string().max(300).optional(),
  }), req.body);
  return createReturn(ctxOf(req), { ...b, saleId: Number(req.params.id) });
}));

salesRouter.post('/sales/:id/cancel', perm('sales.cancel'), h((req) => {
  const b = parse(z.object({ reason: z.string().trim().min(3).max(300) }), req.body);
  return cancelSale(ctxOf(req), Number(req.params.id), b.reason);
}));

salesRouter.get('/returns', perm('sales.view', 'pos.return'), h((req) => {
  const ctx = ctxOf(req);
  const { from, to } = range(req);
  return q.all(
    `SELECT r.id, r.return_no, r.date, r.total, r.refund_mode, r.reason, s.sale_no, s.id sale_id, s.customer_name, pm.name method, u.name user
       FROM sale_returns r JOIN sales s ON s.id = r.sale_id LEFT JOIN payment_methods pm ON pm.id = r.payment_method_id JOIN users u ON u.id = r.user_id
      WHERE r.branch_id = ? AND r.date BETWEEN ? AND ? ORDER BY r.id DESC LIMIT 500`,
    ctx.branchId, from, to,
  );
}));
