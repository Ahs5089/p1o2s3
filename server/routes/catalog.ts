import { Router } from 'express';
import { z } from 'zod';
import { q, getSetting } from '../db.js';
import { h, parse, ctxOf, perm, str, num, paging } from '../lib/http.js';
import { seesCost } from '../lib/context.js';

const stripCost = <T extends Record<string, unknown>>(r: T) => ({ ...r, purchase_price: null, avg_cost: null });
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { createProduct, updateProduct } from '../services/masters.js';
import { planProductImport, commitProductImport, PRODUCT_IMPORT_COLUMNS } from '../services/importer.js';
import { mainWarehouse } from '../services/stock.js';
import { DEFAULT_TAX } from '../services/sales.js';

export const catalogRouter = Router();

/** Everything forms need for dropdowns, in one call. */
catalogRouter.get('/lookups', perm(), h((req) => {
  const ctx = ctxOf(req);
  return {
    branches: q.all('SELECT id, code, name FROM branches WHERE active = 1 ORDER BY is_main DESC, name'),
    warehouses: q.all('SELECT w.id, w.name, w.branch_id, w.is_main, b.name branch FROM warehouses w JOIN branches b ON b.id = w.branch_id WHERE w.active = 1 ORDER BY b.is_main DESC, w.is_main DESC, w.name'),
    categories: q.all('SELECT id, name, parent_id FROM categories WHERE active = 1 ORDER BY name'),
    brands: q.all('SELECT id, name FROM brands WHERE active = 1 ORDER BY name'),
    uoms: q.all('SELECT id, name, symbol FROM uoms ORDER BY name'),
    paymentMethods: q.all('SELECT id, name, code, kind FROM payment_methods WHERE active = 1 ORDER BY sort, name'),
    expenseAccounts: q.all("SELECT id, code, name FROM accounts WHERE type = 'expense' AND is_postable = 1 AND active = 1 AND system_key IS NULL ORDER BY code"),
    postableAccounts: q.all('SELECT id, code, name, type FROM accounts WHERE is_postable = 1 AND active = 1 ORDER BY code'),
    customers: q.all('SELECT id, code, name, phone, credit_limit, gst_status, filer_status FROM customers WHERE active = 1 ORDER BY name'),
    vendors: q.all('SELECT id, code, name, phone FROM vendors WHERE active = 1 ORDER BY name'),
    taxRates: { ...DEFAULT_TAX, ...getSetting('tax_rates', {}) },
    currentWarehouseId: mainWarehouse(ctx.branchId),
  };
}));

// ── Simple masters: categories, brands, uoms ──
const masterSchemas = {
  categories: z.object({ name: z.string().trim().min(1).max(80), parent_id: z.number().int().nullable().optional(), active: z.boolean().optional() }),
  brands: z.object({ name: z.string().trim().min(1).max(80), active: z.boolean().optional() }),
  uoms: z.object({ name: z.string().trim().min(1).max(40), symbol: z.string().trim().min(1).max(10) }),
};

catalogRouter.get('/categories', perm(), h(() =>
  q.all(`SELECT c.*, p.name parent_name, (SELECT COUNT(*) FROM products x WHERE x.category_id = c.id OR x.subcategory_id = c.id) products
           FROM categories c LEFT JOIN categories p ON p.id = c.parent_id ORDER BY COALESCE(p.name, c.name), c.parent_id IS NOT NULL, c.name`)));
catalogRouter.get('/brands', perm(), h(() => q.all('SELECT b.*, (SELECT COUNT(*) FROM products p WHERE p.brand_id = b.id) products FROM brands b ORDER BY name')));
catalogRouter.get('/uoms', perm(), h(() => q.all('SELECT u.*, (SELECT COUNT(*) FROM products p WHERE p.uom_id = u.id) products FROM uoms u ORDER BY name')));

for (const table of ['categories', 'brands', 'uoms'] as const) {
  catalogRouter.post(`/${table}`, perm('products.manage'), h((req) => {
    const body = parse(masterSchemas[table], req.body) as Record<string, unknown>;
    if (table === 'categories') {
      const pid = body.parent_id as number | null | undefined;
      if (pid && q.get<{ parent_id: number | null }>('SELECT parent_id FROM categories WHERE id = ?', pid)?.parent_id) throw badRequest('Subcategories can only sit under a top-level category');
      if (q.get('SELECT 1 FROM categories WHERE name = ? AND COALESCE(parent_id, 0) = ?', body.name as string, pid ?? 0)) throw conflict('DUPLICATE', 'That name already exists here');
      const { id } = q.run('INSERT INTO categories(name, parent_id) VALUES(?, ?)', body.name as string, pid ?? null);
      audit(ctxOf(req), 'create', 'category', id, body.name as string);
      return { id };
    }
    try {
      const { id } = table === 'brands' ? q.run('INSERT INTO brands(name) VALUES(?)', body.name as string) : q.run('INSERT INTO uoms(name, symbol) VALUES(?, ?)', body.name as string, body.symbol as string);
      audit(ctxOf(req), 'create', table.slice(0, -1), id, body.name as string);
      return { id };
    } catch (e) {
      if (String(e).includes('UNIQUE')) throw conflict('DUPLICATE', 'That name already exists');
      throw e;
    }
  }));
  catalogRouter.put(`/${table}/:id`, perm('products.manage'), h((req) => {
    const id = Number(req.params.id);
    const body = parse(masterSchemas[table], req.body) as Record<string, unknown>;
    if (!q.get(`SELECT 1 FROM ${table} WHERE id = ?`, id)) throw notFound();
    if (table === 'categories') q.run('UPDATE categories SET name = ?, active = ? WHERE id = ?', body.name as string, body.active !== false, id);
    else if (table === 'brands') q.run('UPDATE brands SET name = ?, active = ? WHERE id = ?', body.name as string, body.active !== false, id);
    else q.run('UPDATE uoms SET name = ?, symbol = ? WHERE id = ?', body.name as string, body.symbol as string, id);
    audit(ctxOf(req), 'update', table.slice(0, -1), id, body.name as string);
    return { ok: true };
  }));
}

// ── Products ──
const productSchema = z.object({
  sku: z.string().trim().min(1).max(40),
  barcode: z.string().trim().max(40).nullable().optional(),
  name: z.string().trim().min(1).max(120),
  name_ur: z.string().trim().max(120).nullable().optional(),
  category_id: z.number().int().nullable().optional(),
  subcategory_id: z.number().int().nullable().optional(),
  brand_id: z.number().int().nullable().optional(),
  uom_id: z.number().int().nullable().optional(),
  pack_size: z.number().positive().max(100000).optional(),
  retail_price: z.number().min(0),
  trade_price: z.number().min(0).optional(),
  purchase_price: z.number().min(0).optional(),
  discount: z.number().min(0).optional(),
  discount_type: z.enum(['fixed', 'percent']).optional(),
  alert_qty: z.number().min(0).optional(),
  show_on_pos: z.boolean().optional(),
  allow_negative: z.boolean().optional(),
  active: z.boolean().optional(),
  opening_qty: z.number().min(0).optional(),
});

const PRODUCT_COLS = `p.id, p.sku, p.barcode, p.name, p.name_ur, p.category_id, p.subcategory_id, p.brand_id, p.uom_id, p.pack_size, p.retail_price, p.trade_price,
  p.purchase_price, p.avg_cost, p.discount, p.discount_type, p.alert_qty, p.show_on_pos, p.allow_negative, p.active,
  c.name category, sc.name subcategory, br.name brand, u.symbol uom`;
const PRODUCT_JOINS = 'LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN categories sc ON sc.id = p.subcategory_id LEFT JOIN brands br ON br.id = p.brand_id LEFT JOIN uoms u ON u.id = p.uom_id';

catalogRouter.get('/products', perm('products.view', 'pos.sell', 'purchasing.view', 'sales.invoice'), h((req) => {
  const ctx = ctxOf(req);
  const { pageSize, offset, page } = paging(req, 500);
  const search = str(req.query.search);
  const cat = num(req.query.category);
  const status = str(req.query.status);
  const where: string[] = ['1=1'];
  const params: (string | number)[] = [];
  if (search) { where.push('(p.name LIKE ? OR p.sku LIKE ? OR p.barcode = ?)'); params.push(`%${search}%`, `%${search}%`, search); }
  if (cat) { where.push('(p.category_id = ? OR p.subcategory_id = ?)'); params.push(cat, cat); }
  if (status === 'active') where.push('p.active = 1');
  if (status === 'inactive') where.push('p.active = 0');
  const total = q.get<{ n: number }>(`SELECT COUNT(*) n FROM products p WHERE ${where.join(' AND ')}`, ...params)!.n;
  const rows = q.all(
    `SELECT ${PRODUCT_COLS},
       (SELECT COALESCE(SUM(s.qty),0) FROM stock s JOIN warehouses w ON w.id = s.warehouse_id WHERE s.product_id = p.id AND w.branch_id = ?) branch_stock,
       (SELECT COALESCE(SUM(s.qty),0) FROM stock s WHERE s.product_id = p.id) total_stock
       FROM products p ${PRODUCT_JOINS} WHERE ${where.join(' AND ')} ORDER BY p.name LIMIT ? OFFSET ?`,
    ctx.branchId, ...params, pageSize, offset,
  ) as Record<string, unknown>[];
  return { rows: seesCost(ctx) ? rows : rows.map(stripCost), total, page, pageSize };
}));

catalogRouter.get('/products/:id', perm('products.view'), h((req) => {
  const id = Number(req.params.id);
  const p = q.get(`SELECT ${PRODUCT_COLS} FROM products p ${PRODUCT_JOINS} WHERE p.id = ?`, id);
  if (!p) throw notFound('Product');
  const stock = q.all('SELECT w.id warehouse_id, w.name warehouse, b.name branch, COALESCE(s.qty, 0) qty FROM warehouses w JOIN branches b ON b.id = w.branch_id LEFT JOIN stock s ON s.warehouse_id = w.id AND s.product_id = ? WHERE w.active = 1 ORDER BY b.is_main DESC, w.is_main DESC', id);
  const ctx = ctxOf(req);
  const movements = q.all<Record<string, unknown>>('SELECT m.*, w.name warehouse, u.name user FROM stock_movements m JOIN warehouses w ON w.id = m.warehouse_id LEFT JOIN users u ON u.id = m.user_id WHERE m.product_id = ? ORDER BY m.created_at DESC, m.id DESC LIMIT 50', id);
  if (!seesCost(ctx)) return { ...stripCost(p as Record<string, unknown>), stock, movements: movements.map((m) => ({ ...m, unit_cost: null })) };
  return { ...p, stock, movements };
}));

catalogRouter.post('/products', perm('products.manage'), h((req) => ({ id: createProduct(ctxOf(req), parse(productSchema, req.body)) })));
catalogRouter.put('/products/:id', perm('products.manage'), h((req) => {
  const body = parse(productSchema.omit({ opening_qty: true }), req.body);
  updateProduct(ctxOf(req), Number(req.params.id), body);
  return { ok: true };
}));

// ───────── Product import (CSV / Excel parsed in the browser) ─────────
const importCell = z.union([z.string().max(500), z.number(), z.null()]);
const importBody = z.object({
  rows: z.array(z.partialRecord(z.enum(PRODUCT_IMPORT_COLUMNS.map((c) => c.key) as [string, ...string[]]), importCell)).min(1).max(3000),
  updateExisting: z.boolean().default(false),
});
catalogRouter.get('/products-import/columns', perm('products.manage'), h(() => PRODUCT_IMPORT_COLUMNS));
catalogRouter.post('/products-import/preview', perm('products.manage'), h((req) => {
  const b = parse(importBody, req.body);
  const plan = planProductImport(b.rows, { updateExisting: b.updateExisting });
  return { summary: plan.summary, rows: plan.rows.map(({ input: _i, ...r }) => r) };
}));
catalogRouter.post('/products-import/commit', perm('products.manage'), h((req) => {
  const b = parse(importBody, req.body);
  return commitProductImport(ctxOf(req), b.rows, { updateExisting: b.updateExisting });
}));
