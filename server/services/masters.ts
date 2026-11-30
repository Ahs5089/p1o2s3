import { q, tx } from '../db.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { r2, today } from '../lib/money.js';
import { audit } from '../lib/audit.js';
import type { Ctx } from '../lib/context.js';
import { createSubAccount, sysAccount } from './accounts.js';
import { postJournal } from './posting.js';
import { createAdjustment } from './inventory.js';
import { mainWarehouse } from './stock.js';

export interface CustomerInput {
  code?: string | null; name: string; phone?: string | null; email?: string | null; contact_person?: string | null; cnic?: string | null;
  address?: string | null; city?: string | null; credit_limit?: number; opening_balance?: number;
  gst_status?: 'none' | 'registered' | 'unregistered'; filer_status?: 'none' | 'filer' | 'non_filer'; active?: boolean;
}

function uniqueCode(table: 'customers' | 'vendors', code: string | null | undefined, exceptId?: number) {
  if (!code) return;
  const row = q.get<{ id: number }>(`SELECT id FROM ${table} WHERE code = ?`, code);
  if (row && row.id !== exceptId) throw conflict('DUPLICATE', `Code ${code} is already used`);
}

function openingEntry(ctx: Ctx, accountId: number, amount: number, nature: 'debit' | 'credit', label: string, sourceType: string, sourceId: number, date = today()) {
  if (Math.abs(amount) < 0.005) return;
  // A positive opening balance follows the account's nature (customer owes us / we owe vendor).
  const natural = amount > 0 ? nature : nature === 'debit' ? 'credit' : 'debit';
  const a = r2(Math.abs(amount));
  postJournal({
    date, branchId: ctx.branchId, userId: ctx.userId, narration: `Opening balance — ${label}`, sourceType, sourceId,
    lines: natural === 'debit'
      ? [{ accountId, debit: a, memo: 'Opening balance' }, { accountId: sysAccount('opening_equity'), credit: a }]
      : [{ accountId: sysAccount('opening_equity'), debit: a }, { accountId, credit: a, memo: 'Opening balance' }],
  });
}

export function createCustomer(ctx: Ctx, input: CustomerInput, date?: string) {
  return tx(() => {
    uniqueCode('customers', input.code);
    const accountId = createSubAccount('ar', input.name.trim());
    const { id } = q.run(
      `INSERT INTO customers(code, name, phone, email, contact_person, cnic, address, city, credit_limit, opening_balance, gst_status, filer_status, account_id)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      input.code || null, input.name.trim(), input.phone, input.email, input.contact_person, input.cnic, input.address, input.city,
      r2(input.credit_limit ?? 0), r2(input.opening_balance ?? 0), input.gst_status ?? 'none', input.filer_status ?? 'none', accountId,
    );
    if (!input.code) q.run('UPDATE customers SET code = ? WHERE id = ?', `C-${String(id).padStart(4, '0')}`, id);
    openingEntry(ctx, accountId, input.opening_balance ?? 0, 'debit', input.name, 'customer_opening', id, date);
    audit(ctx, 'create', 'customer', id, input.name);
    return id;
  });
}

export function updateCustomer(ctx: Ctx, id: number, input: CustomerInput) {
  return tx(() => {
    const c = q.get<{ account_id: number }>('SELECT account_id FROM customers WHERE id = ?', id);
    if (!c) throw notFound('Customer');
    uniqueCode('customers', input.code, id);
    q.run(
      `UPDATE customers SET code = COALESCE(?, code), name = ?, phone = ?, email = ?, contact_person = ?, cnic = ?, address = ?, city = ?, credit_limit = ?,
        gst_status = ?, filer_status = ?, active = ? WHERE id = ?`,
      input.code || null, input.name.trim(), input.phone, input.email, input.contact_person, input.cnic, input.address, input.city, r2(input.credit_limit ?? 0),
      input.gst_status ?? 'none', input.filer_status ?? 'none', input.active === false ? 0 : 1, id,
    );
    q.run('UPDATE accounts SET name = ? WHERE id = ?', input.name.trim(), c.account_id);
    audit(ctx, 'update', 'customer', id, input.name);
  });
}

export interface VendorInput {
  code?: string | null; name: string; phone?: string | null; email?: string | null; contact_person?: string | null;
  address?: string | null; city?: string | null; opening_balance?: number; active?: boolean;
}

export function createVendor(ctx: Ctx, input: VendorInput, date?: string) {
  return tx(() => {
    uniqueCode('vendors', input.code);
    const accountId = createSubAccount('ap', input.name.trim());
    const { id } = q.run(
      'INSERT INTO vendors(code, name, phone, email, contact_person, address, city, opening_balance, account_id) VALUES(?,?,?,?,?,?,?,?,?)',
      input.code || null, input.name.trim(), input.phone, input.email, input.contact_person, input.address, input.city, r2(input.opening_balance ?? 0), accountId,
    );
    if (!input.code) q.run('UPDATE vendors SET code = ? WHERE id = ?', `V-${String(id).padStart(4, '0')}`, id);
    openingEntry(ctx, accountId, input.opening_balance ?? 0, 'credit', input.name, 'vendor_opening', id, date);
    audit(ctx, 'create', 'vendor', id, input.name);
    return id;
  });
}

export function updateVendor(ctx: Ctx, id: number, input: VendorInput) {
  return tx(() => {
    const v = q.get<{ account_id: number }>('SELECT account_id FROM vendors WHERE id = ?', id);
    if (!v) throw notFound('Vendor');
    uniqueCode('vendors', input.code, id);
    q.run(
      'UPDATE vendors SET code = COALESCE(?, code), name = ?, phone = ?, email = ?, contact_person = ?, address = ?, city = ?, active = ? WHERE id = ?',
      input.code || null, input.name.trim(), input.phone, input.email, input.contact_person, input.address, input.city, input.active === false ? 0 : 1, id,
    );
    q.run('UPDATE accounts SET name = ? WHERE id = ?', input.name.trim(), v.account_id);
    audit(ctx, 'update', 'vendor', id, input.name);
  });
}

export interface ProductInput {
  sku: string; barcode?: string | null; name: string; name_ur?: string | null; category_id?: number | null; subcategory_id?: number | null;
  brand_id?: number | null; uom_id?: number | null; pack_size?: number; retail_price: number; trade_price?: number; purchase_price?: number;
  discount?: number; discount_type?: 'fixed' | 'percent'; alert_qty?: number; show_on_pos?: boolean; allow_negative?: boolean; active?: boolean;
  opening_qty?: number;
}

function checkProductUnique(input: ProductInput, exceptId?: number) {
  const s = q.get<{ id: number }>('SELECT id FROM products WHERE sku = ?', input.sku.trim());
  if (s && s.id !== exceptId) throw conflict('DUPLICATE', `SKU ${input.sku} already exists`);
  if (input.barcode) {
    const b = q.get<{ id: number }>('SELECT id FROM products WHERE barcode = ?', input.barcode.trim());
    if (b && b.id !== exceptId) throw conflict('DUPLICATE', `Barcode ${input.barcode} is already used by another product`);
  }
  if (input.subcategory_id) {
    const sc = q.get<{ parent_id: number | null }>('SELECT parent_id FROM categories WHERE id = ?', input.subcategory_id);
    if (!sc || sc.parent_id !== input.category_id) throw badRequest('Subcategory does not belong to the chosen category');
  }
}

export function createProduct(ctx: Ctx, input: ProductInput) {
  return tx(() => {
    checkProductUnique(input);
    const cost = r2(input.purchase_price ?? 0);
    const { id } = q.run(
      `INSERT INTO products(sku, barcode, name, name_ur, category_id, subcategory_id, brand_id, uom_id, pack_size, retail_price, trade_price, purchase_price, avg_cost,
         discount, discount_type, alert_qty, show_on_pos, allow_negative, active)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      input.sku.trim(), input.barcode?.trim() || null, input.name.trim(), input.name_ur || null, input.category_id, input.subcategory_id, input.brand_id, input.uom_id,
      input.pack_size ?? 1, r2(input.retail_price), r2(input.trade_price ?? input.retail_price), cost, cost, r2(input.discount ?? 0), input.discount_type ?? 'fixed',
      input.alert_qty ?? 0, input.show_on_pos !== false, !!input.allow_negative, input.active !== false,
    );
    audit(ctx, 'create', 'product', id, `${input.sku} ${input.name}`);
    if (input.opening_qty && input.opening_qty > 0) {
      q.run('UPDATE products SET avg_cost = 0 WHERE id = ?', id);
      createAdjustment(ctx, { warehouseId: mainWarehouse(ctx.branchId), reason: 'Opening stock', items: [{ productId: id, qtyChange: input.opening_qty, unitCost: cost }] });
    }
    return id;
  });
}

export function updateProduct(ctx: Ctx, id: number, input: ProductInput) {
  return tx(() => {
    if (!q.get('SELECT 1 FROM products WHERE id = ?', id)) throw notFound('Product');
    checkProductUnique(input, id);
    q.run(
      `UPDATE products SET sku = ?, barcode = ?, name = ?, name_ur = ?, category_id = ?, subcategory_id = ?, brand_id = ?, uom_id = ?, pack_size = ?, retail_price = ?,
         trade_price = ?, purchase_price = ?, discount = ?, discount_type = ?, alert_qty = ?, show_on_pos = ?, allow_negative = ?, active = ? WHERE id = ?`,
      input.sku.trim(), input.barcode?.trim() || null, input.name.trim(), input.name_ur || null, input.category_id, input.subcategory_id, input.brand_id, input.uom_id,
      input.pack_size ?? 1, r2(input.retail_price), r2(input.trade_price ?? input.retail_price), r2(input.purchase_price ?? 0), r2(input.discount ?? 0),
      input.discount_type ?? 'fixed', input.alert_qty ?? 0, input.show_on_pos !== false, !!input.allow_negative, input.active !== false, id,
    );
    audit(ctx, 'update', 'product', id, `${input.sku} ${input.name}`);
  });
}

export function createPaymentMethod(ctx: Ctx, input: { name: string; code: string; kind: 'cash' | 'bank' | 'wallet' | 'card'; opening_balance?: number }) {
  return tx(() => {
    if (q.get('SELECT 1 FROM payment_methods WHERE name = ? OR code = ?', input.name, input.code)) throw conflict('DUPLICATE', 'Name or code already used');
    const accountId = input.kind === 'cash' ? sysAccount('cash') : createSubAccount('bank', input.name);
    const sort = (q.get<{ m: number }>('SELECT COALESCE(MAX(sort),0) m FROM payment_methods')!.m) + 1;
    const { id } = q.run('INSERT INTO payment_methods(name, code, kind, account_id, sort) VALUES(?,?,?,?,?)', input.name, input.code.toUpperCase(), input.kind, accountId, sort);
    if (input.opening_balance && input.kind !== 'cash') openingEntry(ctx, accountId, input.opening_balance, 'debit', input.name, 'method_opening', id);
    audit(ctx, 'create', 'payment_method', id, input.name);
    return id;
  });
}
