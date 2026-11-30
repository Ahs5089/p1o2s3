import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, q, setSetting } from '../server/db.js';
import { initialiseBase } from '../server/setup.js';
import { ALL_PERMISSIONS } from '../server/lib/permissions.js';
import type { Ctx } from '../server/lib/context.js';
import { createProduct, createCustomer, createVendor, createPaymentMethod } from '../server/services/masters.js';
import { createSale, createReturn, cancelSale, openRegister, closeRegister, calculateSale } from '../server/services/sales.js';
import { createGrn, createPurchaseInvoice, createPurchaseOrder, createPurchaseReturn } from '../server/services/purchasing.js';
import { createAdjustment, createTransfer } from '../server/services/inventory.js';
import { receiptVoucher, expenseVoucher, journalVoucher } from '../server/services/vouchers.js';
import { postJournal } from '../server/services/posting.js';
import { accountBalance, sysAccount, openItems } from '../server/services/accounts.js';
import { stockQty } from '../server/services/stock.js';
import { getProduct } from '../server/services/stock.js';
import { AppError } from '../server/lib/errors.js';

let ctx: Ctx;
let cash: number, bank: number, prodA: number, prodB: number, cust: number, vendor: number, wh1: number, wh2: number;

const r = (n: number) => Math.round(n * 100) / 100;
const tb = () => q.get<{ d: number; c: number }>('SELECT ROUND(SUM(debit),2) d, ROUND(SUM(credit),2) c FROM journal_lines')!;
const expectCode = (fn: () => unknown, code: string) => assert.throws(fn, (e: unknown) => e instanceof AppError && e.code === code);

before(() => {
  openDb(':memory:');
  initialiseBase({ storeName: 'Test', branches: [{ code: 'T1', name: 'Test 1', godowns: ['G1', 'G2'] }], owner: { name: 'O', email: 'o@t.pk', password: 'Password1!' } });
  ctx = { userId: 1, userName: 'O', roleSlug: 'owner', branchId: 1, homeBranchId: null, permissions: new Set(ALL_PERMISSIONS) };
  cash = q.get<{ id: number }>("SELECT id FROM payment_methods WHERE code = 'CASH'")!.id;
  bank = createPaymentMethod(ctx, { name: 'Bank', code: 'BK', kind: 'bank', opening_balance: 1_000_000 });
  [wh1, wh2] = q.all<{ id: number }>('SELECT id FROM warehouses ORDER BY id').map((w) => w.id);
  prodA = createProduct(ctx, { sku: 'A', name: 'Alpha', retail_price: 1000, purchase_price: 600 });
  prodB = createProduct(ctx, { sku: 'B', name: 'Beta', retail_price: 250, purchase_price: 100 });
  cust = createCustomer(ctx, { name: 'Cust One', credit_limit: 5000, gst_status: 'registered', filer_status: 'filer' });
  vendor = createVendor(ctx, { name: 'Vendor One', opening_balance: 10_000 });
  createAdjustment(ctx, { warehouseId: wh1, reason: 'Opening stock', items: [{ productId: prodA, qtyChange: 10, unitCost: 600 }, { productId: prodB, qtyChange: 100, unitCost: 100 }] });
});

test('pricing: line + bill discounts, freight, tax after discount', () => {
  const c = calculateSale({ items: [{ productId: 1, qty: 2, unitPrice: 1000, discountType: 'percent', discountValue: 10 }, { productId: 2, qty: 4, unitPrice: 250, discountType: 'fixed', discountValue: 25 }], billDiscountType: 'fixed', billDiscountValue: 100, freight: 50 }, { gstRate: 18, aitRate: 0.5 });
  assert.equal(c.subtotal, 3000);
  assert.equal(c.itemDiscount, 300);
  assert.equal(c.billDiscount, 100);
  assert.equal(c.netRevenue, 2600);
  assert.equal(c.taxTotal, 468);
  assert.equal(c.aitTotal, 13);
  assert.equal(c.total, 3131);
});

test('posting engine refuses unbalanced entries and header accounts', () => {
  expectCode(() => postJournal({ date: '2026-01-01', branchId: 1, narration: 'x', lines: [{ accountId: sysAccount('cash'), debit: 100 }, { accountId: sysAccount('sales'), credit: 90 }] }), 'UNBALANCED_ENTRY');
  const header = q.get<{ id: number }>("SELECT id FROM accounts WHERE code = '1000'")!.id;
  expectCode(() => postJournal({ date: '2026-01-01', branchId: 1, narration: 'x', lines: [{ accountId: header, debit: 1 }, { accountId: sysAccount('sales'), credit: 1 }] }), 'BAD_REQUEST');
});

test('POS requires an open register', () => {
  expectCode(() => createSale(ctx, { channel: 'pos', items: [{ productId: prodB, qty: 1, unitPrice: 250 }], payments: [{ methodId: cash, amount: 250 }] }), 'REGISTER_CLOSED');
});

test('POS cash sale with change posts a balanced entry with COGS and reduces stock', () => {
  openRegister(ctx, 1000);
  const before = stockQty(prodA, wh1);
  const sale = createSale(ctx, { channel: 'pos', items: [{ productId: prodA, qty: 1, unitPrice: 1000 }], payments: [{ methodId: cash, amount: 1500 }] });
  assert.equal(sale.total, 1000);
  assert.equal(sale.change_given, 500);
  assert.equal(sale.due, 0);
  assert.equal(stockQty(prodA, wh1), before - 1);
  const lines = q.all<{ account_id: number; debit: number; credit: number }>('SELECT account_id, debit, credit FROM journal_lines WHERE entry_id = ?', sale.journal_entry_id);
  const dr = lines.reduce((s, l) => s + l.debit, 0), cr = lines.reduce((s, l) => s + l.credit, 0);
  assert.equal(Math.round(dr * 100), Math.round(cr * 100));
  assert.ok(lines.some((l) => l.account_id === sysAccount('cash') && l.debit === 1000), 'cash debited net of change');
  assert.ok(lines.some((l) => l.account_id === sysAccount('cogs') && l.debit === 600), 'COGS posted');
  assert.ok(lines.some((l) => l.account_id === sysAccount('inventory') && l.credit === 600), 'inventory credited');
});

test('change cannot come from a bank payment', () => {
  expectCode(() => createSale(ctx, { channel: 'pos', items: [{ productId: prodB, qty: 1, unitPrice: 250 }], payments: [{ methodId: bank, amount: 300 }] }), 'BAD_REQUEST');
});

test('walk-in customers cannot buy on credit; credit limit is enforced', () => {
  expectCode(() => createSale(ctx, { channel: 'pos', items: [{ productId: prodB, qty: 2, unitPrice: 250 }], payments: [{ methodId: cash, amount: 100 }] }), 'BAD_REQUEST');
  createSale(ctx, { channel: 'pos', customerId: cust, items: [{ productId: prodB, qty: 4, unitPrice: 250 }], payments: [] });
  expectCode(() => createSale(ctx, { channel: 'pos', customerId: cust, items: [{ productId: prodB, qty: 20, unitPrice: 250 }], payments: [] }), 'CREDIT_LIMIT');
});

test('stock guard blocks overselling unless negative stock is allowed', () => {
  expectCode(() => createSale(ctx, { channel: 'pos', items: [{ productId: prodA, qty: 500, unitPrice: 1000 }], payments: [{ methodId: cash, amount: 500000 }] }), 'INSUFFICIENT_STOCK');
  setSetting('allow_negative_global', true);
  const s = createSale(ctx, { channel: 'pos', items: [{ productId: prodB, qty: 1, unitPrice: 250 }], payments: [{ methodId: cash, amount: 250 }] });
  assert.equal(s.status, 'posted');
  setSetting('allow_negative_global', false);
});

test('invoice with tax posts GST and AIT payable', () => {
  const s = createSale(ctx, { channel: 'invoice', customerId: cust, applyTax: true, items: [{ productId: prodB, qty: 4, unitPrice: 250 }], payments: [{ methodId: bank, amount: 1185 }] });
  assert.equal(s.tax_total, 180);
  assert.equal(s.ait_total, 5);
  assert.equal(s.total, 1185);
  assert.equal(accountBalance(sysAccount('gst_payable')), -180);
});

test('return refunds net + tax, restores stock and cannot exceed sold qty', () => {
  const s = createSale(ctx, { channel: 'pos', items: [{ productId: prodB, qty: 3, unitPrice: 250 }], billDiscountType: 'fixed', billDiscountValue: 75, payments: [{ methodId: cash, amount: 675 }] });
  const item = s.items[0] as { id: number };
  const before = stockQty(prodB, wh1);
  const r = createReturn(ctx, { saleId: s.id, items: [{ saleItemId: item.id, qty: 2 }], refundMode: 'method', paymentMethodId: cash });
  assert.equal(r.total, 450);
  assert.equal(stockQty(prodB, wh1), before + 2);
  expectCode(() => createReturn(ctx, { saleId: s.id, items: [{ saleItemId: item.id, qty: 2 }], refundMode: 'method', paymentMethodId: cash }), 'BAD_REQUEST');
});

test('register close computes expected cash and variance', () => {
  const s = closeRegister(ctx, 0);
  assert.ok(s.expected_cash_now > 1000);
  assert.equal(s.variance, -s.expected_cash_now);
  assert.equal(s.status, 'closed');
});

test('cancel reverses the ledger and stock', () => {
  openRegister(ctx, 0);
  const s = createSale(ctx, { channel: 'pos', items: [{ productId: prodA, qty: 2, unitPrice: 1000 }], payments: [{ methodId: cash, amount: 2000 }] });
  const stockBefore = stockQty(prodA, wh1);
  const cashBefore = accountBalance(sysAccount('cash'));
  cancelSale(ctx, s.id, 'Wrong item rung up');
  assert.equal(stockQty(prodA, wh1), stockBefore + 2);
  assert.equal(accountBalance(sysAccount('cash')), cashBefore - 2000);
  closeRegister(ctx, 0);
});

test('purchase cycle: PO → GRN (moving-average) → PI with payment', () => {
  const po = createPurchaseOrder(ctx, { vendorId: vendor, items: [{ productId: prodA, qty: 10, unitCost: 800 }] });
  const poi = q.get<{ id: number }>('SELECT id FROM purchase_order_items WHERE po_id = ?', po.id)!;
  const onHand = q.get<{ t: number }>('SELECT SUM(qty) t FROM stock WHERE product_id = ?', prodA)!.t;
  const oldAvg = q.get<{ avg_cost: number }>('SELECT avg_cost FROM products WHERE id = ?', prodA)!.avg_cost;
  const g = createGrn(ctx, { poId: po.id, vendorId: vendor, warehouseId: wh1, items: [{ productId: prodA, qty: 10, unitCost: 800, poItemId: poi.id }] });
  const avg = q.get<{ avg_cost: number }>('SELECT avg_cost FROM products WHERE id = ?', prodA)!.avg_cost;
  assert.equal(Math.round(avg * 100) / 100, Math.round(((onHand * oldAvg + 8000) / (onHand + 10)) * 100) / 100);
  assert.equal(q.get<{ status: string }>('SELECT status FROM purchase_orders WHERE id = ?', po.id)!.status, 'received');
  assert.equal(accountBalance(sysAccount('grni')), -8000);
  createPurchaseInvoice(ctx, { grnId: g.id, payNow: { methodId: bank, amount: 3000 } });
  assert.equal(accountBalance(sysAccount('grni')), 0);
  const vAcc = q.get<{ account_id: number }>('SELECT account_id FROM vendors WHERE id = ?', vendor)!.account_id;
  assert.equal(-accountBalance(vAcc), 10000 + 8000 - 3000);
  expectCode(() => createPurchaseInvoice(ctx, { grnId: g.id }), 'BAD_REQUEST');
});

test('transfer moves stock without touching the ledger; adjustment posts at cost', () => {
  const je = q.get<{ n: number }>('SELECT COUNT(*) n FROM journal_entries')!.n;
  createTransfer(ctx, { fromWarehouseId: wh1, toWarehouseId: wh2, items: [{ productId: prodB, qty: 5 }] });
  assert.equal(stockQty(prodB, wh2), 5);
  assert.equal(q.get<{ n: number }>('SELECT COUNT(*) n FROM journal_entries')!.n, je);
  const a = createAdjustment(ctx, { warehouseId: wh2, reason: 'Damaged goods', items: [{ productId: prodB, qtyChange: -2 }] });
  assert.ok(a.value < 0);
  assert.ok(accountBalance(sysAccount('inventory_adjustment')) > 0);
});

test('receipt settles the oldest open bill first (FIFO)', () => {
  const acc = q.get<{ account_id: number }>('SELECT account_id FROM customers WHERE id = ?', cust)!.account_id;
  const before = openItems(acc, 'debit');
  receiptVoucher(ctx, { customerId: cust, methodId: cash, amount: 400 });
  const after = openItems(acc, 'debit');
  assert.equal(after.items[0].remaining, before.items[0].remaining - 400);
});

test('expense cannot overdraw cash; journal voucher must balance', () => {
  expectCode(() => expenseVoucher(ctx, { accountId: q.get<{ id: number }>("SELECT id FROM accounts WHERE name = 'Shop Rent'")!.id, methodId: cash, amount: 99_999_999 }), 'BAD_REQUEST');
  expectCode(() => journalVoucher(ctx, { narration: 'bad', lines: [{ accountId: sysAccount('cash'), debit: 10 }, { accountId: sysAccount('sales'), credit: 5 }] }), 'UNBALANCED_ENTRY');
});

test('whole ledger balances and stock cache equals movements', () => {
  const t = tb();
  assert.equal(t.d, t.c);
  const drift = q.all('SELECT 1 FROM stock s WHERE ABS(s.qty - (SELECT COALESCE(SUM(qty),0) FROM stock_movements m WHERE m.product_id = s.product_id AND m.warehouse_id = s.warehouse_id)) > 0.0005');
  assert.equal(drift.length, 0);
  const gl = accountBalance(sysAccount('inventory'));
  const mv = q.get<{ v: number }>('SELECT ROUND(SUM(qty * unit_cost),2) v FROM stock_movements')!.v;
  assert.ok(Math.abs(gl - mv) < 1, `inventory GL ${gl} vs movements ${mv}`);
});

test('document chain: quotation → order → challan (stock out, GDNI) → invoice (COGS, no 2nd stock move) → cancel reopens challan', async () => {
  const { createDoc, setDocStatus, getDoc } = await import('../server/services/documents.js');
  const qn = createDoc(ctx, 'quotation', { customerId: cust, items: [{ productId: prodB, qty: 3, unitPrice: 240 }] });
  setDocStatus(ctx, 'quotation', qn.id, 'sent');
  const so = createDoc(ctx, 'order', { customerId: cust, sourceId: qn.id, items: [{ productId: prodB, qty: 3, unitPrice: 240 }] });
  assert.equal((getDoc('quotation', qn.id) as { status: string }).status, 'converted');
  const before = stockQty(prodB, wh1);
  const dc = createDoc(ctx, 'challan', { customerId: cust, sourceId: so.id, warehouseId: wh1, items: [{ productId: prodB, qty: 3, unitPrice: 240 }] });
  assert.equal(stockQty(prodB, wh1), before - 3);
  const gdni = accountBalance(sysAccount('gdni'));
  assert.ok(gdni > 0);
  const inv = createSale(ctx, { channel: 'invoice', customerId: cust, sourceDocId: dc.id, items: [{ productId: prodB, qty: 3, unitPrice: 240 }], payments: [{ methodId: bank, amount: 720 }] });
  assert.equal(stockQty(prodB, wh1), before - 3, 'invoice from challan must not move stock again');
  assert.equal(accountBalance(sysAccount('gdni')), 0);
  assert.equal((getDoc('challan', dc.id) as { status: string }).status, 'invoiced');
  assert.equal((getDoc('order', so.id) as { status: string }).status, 'invoiced');
  expectCode(() => createSale(ctx, { channel: 'invoice', customerId: cust, sourceDocId: dc.id, items: [{ productId: prodB, qty: 3, unitPrice: 240 }], payments: [] }), 'BAD_REQUEST');
  cancelSale(ctx, inv.id, 'Billing error');
  assert.equal((getDoc('challan', dc.id) as { status: string }).status, 'pending_invoice');
  assert.equal(stockQty(prodB, wh1), before - 3, 'stock stays out — goods are still with the customer');
  assert.ok(Math.abs(accountBalance(sysAccount('gdni')) - gdni) < 0.01);
  setDocStatus(ctx, 'challan', dc.id, 'cancelled');
  assert.equal(stockQty(prodB, wh1), before);
  assert.ok(Math.abs(accountBalance(sysAccount('gdni'))) < 0.01);
});

test('ledger still balances after the document chain', () => {
  const t = tb();
  assert.equal(t.d, t.c);
  const gl = accountBalance(sysAccount('inventory'));
  const mv = q.get<{ v: number }>('SELECT ROUND(SUM(qty * unit_cost),2) v FROM stock_movements')!.v;
  assert.ok(Math.abs(gl - mv) < 1);
});

test('cash refunds cannot exceed the cash in the drawer', () => {
  openRegister(ctx, 0);
  const s = createSale(ctx, { channel: 'pos', items: [{ productId: prodA, qty: 1, unitPrice: 1000 }], payments: [{ methodId: bank, amount: 1000 }] });
  const item = s.items[0] as { id: number };
  // Paid by bank, drawer has Rs 0 — a cash refund must be refused, a bank refund allowed.
  expectCode(() => createReturn(ctx, { saleId: s.id, items: [{ saleItemId: item.id, qty: 1 }], refundMode: 'method', paymentMethodId: cash }), 'BAD_REQUEST');
  const r = createReturn(ctx, { saleId: s.id, items: [{ saleItemId: item.id, qty: 1 }], refundMode: 'method', paymentMethodId: bank });
  assert.equal(r.total, 1000);
  closeRegister(ctx, 0);
});

test('Code 128 table is complete', async () => {
  const { code128 } = await import('../src/lib/code128.js');
  const mods = code128('AB12');
  // start + 4 chars + check = 6 symbols × 11 modules, stop = 13
  assert.equal(mods.reduce((s: number, m: number) => s + m, 0), 6 * 11 + 13);
});

test('purchase return before the bill: stock out at GRN cost, GRNI cleared, bill is net', () => {
  const p = createProduct(ctx, { sku: 'PR1', name: 'Gamma', retail_price: 500, purchase_price: 200 });
  const g = createGrn(ctx, { vendorId: vendor, warehouseId: wh1, items: [{ productId: p, qty: 10, unitCost: 200 }] });
  const gi = q.get<{ id: number }>('SELECT id FROM grn_items WHERE grn_id = ?', g.id)!.id;
  const grni0 = accountBalance(sysAccount('grni'));
  const ret = createPurchaseReturn(ctx, { grnId: g.id, reason: 'Damaged', items: [{ grnItemId: gi, qty: 3 }] });
  assert.match(ret.prNo, /^PR-T1-/);
  assert.equal(stockQty(p, wh1), 7);
  assert.equal(r(accountBalance(sysAccount('grni')) - grni0), 600); // GRNI is a credit balance; debit 600 moves it toward zero
  expectCode(() => createPurchaseReturn(ctx, { grnId: g.id, items: [{ grnItemId: gi, qty: 8 }] }), 'BAD_REQUEST');
  expectCode(() => createPurchaseReturn(ctx, { grnId: g.id, items: [{ grnItemId: gi, qty: 1 }], refund: { methodId: cash, amount: 200 } }), 'BAD_REQUEST');
  const pi = createPurchaseInvoice(ctx, { grnId: g.id });
  assert.equal(q.get<{ total: number }>('SELECT total FROM purchase_invoices WHERE id = ?', pi.id)!.total, 1400);
  assert.equal(r(accountBalance(sysAccount('grni')) - grni0), 2000);
});

test('purchase return after the bill: debit note on vendor, refund received, average re-computed', () => {
  const p = createProduct(ctx, { sku: 'PR2', name: 'Delta', retail_price: 500, purchase_price: 100 });
  createGrn(ctx, { vendorId: vendor, warehouseId: wh1, items: [{ productId: p, qty: 10, unitCost: 100 }] });
  const g = createGrn(ctx, { vendorId: vendor, warehouseId: wh1, items: [{ productId: p, qty: 10, unitCost: 200 }] });
  assert.equal(getProduct(p).avg_cost, 150);
  createPurchaseInvoice(ctx, { grnId: g.id });
  const vAcc = q.get<{ account_id: number }>('SELECT account_id FROM vendors WHERE id = ?', vendor)!.account_id;
  const v0 = accountBalance(vAcc);
  const cash0 = accountBalance(sysAccount('cash'));
  const gi = q.get<{ id: number }>('SELECT id FROM grn_items WHERE grn_id = ?', g.id)!.id;
  createPurchaseReturn(ctx, { grnId: g.id, items: [{ grnItemId: gi, qty: 5 }], refund: { methodId: cash, amount: 400 } });
  assert.equal(stockQty(p, wh1), 15);
  assert.equal(getProduct(p).avg_cost, 133.3333); // (3000 − 1000) / 15
  assert.equal(r(accountBalance(vAcc) - v0), 600); // 1000 debit note − 400 refunded
  assert.equal(r(accountBalance(sysAccount('cash')) - cash0), 400);
  expectCode(() => createPurchaseReturn(ctx, { grnId: g.id, items: [{ grnItemId: gi, qty: 1 }], refund: { methodId: cash, amount: 500 } }), 'BAD_REQUEST');
});

test('ledger, stock cache and inventory GL agree after purchase returns', () => {
  const t = tb();
  assert.equal(t.d, t.c);
  const invGl = q.get<{ b: number }>('SELECT ROUND(SUM(debit - credit),2) b FROM journal_lines WHERE account_id = ?', sysAccount('inventory'))!.b;
  const invMv = q.get<{ v: number }>('SELECT ROUND(SUM(qty * unit_cost),2) v FROM stock_movements')!.v;
  assert.ok(Math.abs(invGl - invMv) < 1, `GL ${invGl} vs movements ${invMv}`);
});

test('product import: preview validates without writing, commit is all-or-nothing', async () => {
  const { planProductImport, commitProductImport } = await import('../server/services/importer.js');
  const before = q.get<{ n: number }>('SELECT COUNT(*) n FROM products')!.n;
  const rows = [
    { sku: 'IMP-1', name: 'Imported One', category: 'Imported Cat', subcategory: 'Sub X', brand: 'NewBrand', retail_price: '1,250', purchase_price: 900, opening_qty: 5 },
    { sku: 'IMP-2', name: 'Imported Two', retail_price: 'abc' },
    { sku: 'imp-1', name: 'Dup', retail_price: 10 },
    { sku: 'A', name: 'Alpha renamed', retail_price: 1100 },
    { sku: '', name: '', retail_price: '' },
  ];
  const plan = planProductImport(rows, { updateExisting: true });
  assert.deepEqual(plan.rows.map((r) => r.action), ['create', 'error', 'error', 'update', 'skip']);
  assert.match(plan.rows[2].errors.join(), /repeats line 2/);
  assert.equal(q.get<{ n: number }>('SELECT COUNT(*) n FROM products')!.n, before);
  expectCode(() => commitProductImport(ctx, rows, { updateExisting: true }), 'BAD_REQUEST');
  assert.equal(q.get<{ n: number }>('SELECT COUNT(*) n FROM products')!.n, before);

  const costA = q.get<{ c: number }>("SELECT purchase_price c FROM products WHERE sku = 'A'")!.c;
  const res = commitProductImport(ctx, [rows[0], rows[3]], { updateExisting: true });
  assert.deepEqual(res, { created: 1, updated: 1, skipped: 0 });
  const p = q.get<{ id: number; retail_price: number; category_id: number; subcategory_id: number; brand_id: number }>("SELECT * FROM products WHERE sku = 'IMP-1'")!;
  assert.equal(p.retail_price, 1250);
  assert.ok(p.category_id && p.subcategory_id && p.brand_id);
  assert.equal(q.get<{ parent_id: number }>('SELECT parent_id FROM categories WHERE id = ?', p.subcategory_id)!.parent_id, p.category_id);
  assert.equal(stockQty(p.id, wh1), 5);
  const a = q.get<{ name: string; retail_price: number; purchase_price: number }>("SELECT name, retail_price, purchase_price FROM products WHERE sku = 'A'")!;
  assert.deepEqual([a.name, a.retail_price, a.purchase_price], ['Alpha renamed', 1100, costA]); // blank cost keeps the old one

  const skip = planProductImport([{ sku: 'A', name: 'x', retail_price: 1 }], { updateExisting: false });
  assert.equal(skip.rows[0].action, 'skip');
  const t = tb();
  assert.equal(t.d, t.c);
});
