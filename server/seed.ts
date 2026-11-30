/**
 * Demo data for presentations. Everything is created through the real
 * services, so the demo ledger, stock and reports are produced by the same
 * code paths as live use. All names are invented.
 */
import { q, setSetting } from './db.js';
import { hashPassword } from './lib/password.js';
import { ALL_PERMISSIONS } from './lib/permissions.js';
import type { Ctx } from './lib/context.js';
import { addDays, today, r2 } from './lib/money.js';
import { initialiseBase } from './setup.js';
import { createCustomer, createVendor, createProduct, createPaymentMethod } from './services/masters.js';
import { createAdjustment, createTransfer } from './services/inventory.js';
import { createSale, createReturn, registerSummary } from './services/sales.js';
import { createPurchaseOrder, createGrn, createPurchaseInvoice, createPurchaseReturn } from './services/purchasing.js';
import { receiptVoucher, paymentVoucher, expenseVoucher, journalVoucher } from './services/vouchers.js';
import { AppError } from './lib/errors.js';

export const DEMO_PASSWORD = 'Demo@12345';

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedDemo({ days = 45 }: { days?: number } = {}) {
  const rand = rng(20261121);
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  const between = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));

  initialiseBase({
    storeName: 'Al-Noor Electronics & Solar',
    branches: [
      { code: 'MO', name: 'Main Outlet — Saddar', phone: '022-2780011', address: 'Shop 12, Rahat Plaza, Saddar, Hyderabad', godowns: ['Saddar Main Godown', 'Saddar Back Store'] },
      { code: 'QA', name: 'Qasimabad Outlet', phone: '022-2650022', address: 'Main Road, Qasimabad, Hyderabad', godowns: ['Qasimabad Godown'] },
    ],
    owner: { name: 'Imran Siddiqui', email: 'owner@demo.pk', password: DEMO_PASSWORD },
  });
  setSetting('store', {
    name: 'Al-Noor Electronics & Solar', tagline: 'Home appliances · Solar systems · Beverages', phone: '022-2780011', email: 'info@alnoor-demo.pk',
    address: 'Shop 12, Rahat Plaza, Saddar, Hyderabad', ntn: '1234567-8', receipt_footer: 'Goods once sold can be returned within 7 days with receipt.',
    receipt_footer_ur: 'رسید کے ساتھ 7 دن میں واپسی ممکن ہے۔ خریداری کا شکریہ!', currency: 'PKR',
  });

  const branchMO = q.get<{ id: number }>("SELECT id FROM branches WHERE code = 'MO'")!.id;
  const branchQA = q.get<{ id: number }>("SELECT id FROM branches WHERE code = 'QA'")!.id;
  const [whMO, whBack] = q.all<{ id: number }>('SELECT id FROM warehouses WHERE branch_id = ? ORDER BY is_main DESC, id', branchMO).map((w) => w.id);
  const whQA = q.get<{ id: number }>('SELECT id FROM warehouses WHERE branch_id = ?', branchQA)!.id;
  const role = (slug: string) => q.get<{ id: number }>('SELECT id FROM roles WHERE slug = ?', slug)!.id;

  const addUser = (name: string, email: string, slug: string, branch: number | null) =>
    q.run('INSERT INTO users(name, email, password_hash, role_id, branch_id) VALUES(?,?,?,?,?)', name, email, hashPassword(DEMO_PASSWORD), role(slug), branch).id;
  const owner = q.get<{ id: number }>("SELECT id FROM users WHERE email = 'owner@demo.pk'")!.id;
  const manager = addUser('Sana Qureshi', 'manager@demo.pk', 'manager', branchMO);
  const cashier = addUser('Ahmed Raza', 'cashier@demo.pk', 'cashier', branchMO);
  const cashierQA = addUser('Bilal Memon', 'cashier.qa@demo.pk', 'cashier', branchQA);
  addUser('Farah Naz', 'accountant@demo.pk', 'accountant', null);

  const ctxFor = (userId: number, branchId: number): Ctx => ({ userId, userName: '', roleSlug: 'owner', branchId, homeBranchId: null, permissions: new Set(ALL_PERMISSIONS) });
  const ownerMO = ctxFor(owner, branchMO);
  const start = addDays(today(), -days - 2);

  // ── Money accounts ──
  const hbl = createPaymentMethod(ownerMO, { name: 'HBL Bank', code: 'HBL', kind: 'bank' });
  const meezan = createPaymentMethod(ownerMO, { name: 'Meezan Bank', code: 'MZN', kind: 'bank' });
  const jazz = createPaymentMethod(ownerMO, { name: 'JazzCash', code: 'JAZZ', kind: 'wallet' });
  createPaymentMethod(ownerMO, { name: 'Easypaisa', code: 'EP', kind: 'wallet' });
  const card = createPaymentMethod(ownerMO, { name: 'Debit / Credit Card', code: 'CARD', kind: 'card' });
  const cash = q.get<{ id: number }>("SELECT id FROM payment_methods WHERE code = 'CASH'")!.id;
  const accOf = (pm: number) => q.get<{ account_id: number }>('SELECT account_id FROM payment_methods WHERE id = ?', pm)!.account_id;
  const capital = q.get<{ id: number }>("SELECT id FROM accounts WHERE code = '3100'")!.id;
  journalVoucher(ownerMO, {
    date: start, narration: 'Owner capital introduced',
    lines: [{ accountId: accOf(cash), debit: 400000 }, { accountId: accOf(hbl), debit: 6000000 }, { accountId: accOf(meezan), debit: 2500000 }, { accountId: capital, credit: 8900000 }],
  });

  // ── Catalog ──
  const uom = (name: string, symbol: string) => q.run('INSERT INTO uoms(name, symbol) VALUES(?,?)', name, symbol).id;
  const pcs = uom('Piece', 'pcs'); const box = uom('Box', 'box'); const ctn = uom('Carton', 'ctn'); const mtr = uom('Meter', 'm'); uom('Kilogram', 'kg');
  const cat = (name: string, parent?: number) => q.run('INSERT INTO categories(name, parent_id) VALUES(?,?)', name, parent ?? null).id;
  const elec = cat('Electronics'); const ac = cat('Air Conditioners', elec); const fridge = cat('Refrigerators & Freezers', elec); const tv = cat('LED TVs', elec); const small = cat('Small Appliances', elec);
  const solar = cat('Solar'); const panels = cat('Solar Panels', solar); const inverters = cat('Inverters', solar); const batt = cat('Batteries', solar);
  const bev = cat('Beverages'); const water = cat('Water', bev); const soft = cat('Soft Drinks', bev);
  const acc = cat('Accessories'); const cables = cat('Cables & Wiring', acc); const fans = cat('Fans & Lights', acc);
  const brand = (n: string) => q.run('INSERT INTO brands(name) VALUES(?)', n).id;
  const B = Object.fromEntries(['Gree', 'Haier', 'Dawlance', 'TCL', 'Orient', 'Inverex', 'Jinko', 'Longi', 'Crown', 'Osaka', 'Nestlé', 'Pepsi', 'Pakistan Cables', 'Philips', 'Royal Fans', 'Anex'].map((n) => [n, brand(n)]));

  type P = [sku: string, name: string, ur: string, c: number, sc: number, b: string, u: number, retail: number, trade: number, cost: number, alert: number, openMO: number, openQA: number, barcode: string];
  const products: P[] = [
    ['AC-GR-15', 'Gree 1.5 Ton DC Inverter AC', 'گری 1.5 ٹن ڈی سی انورٹر اے سی', elec, ac, 'Gree', pcs, 245000, 238000, 214000, 3, 14, 6, '6955000150011'],
    ['AC-HR-10', 'Haier 1 Ton Inverter AC', 'ہائیر 1 ٹن انورٹر اے سی', elec, ac, 'Haier', pcs, 168000, 162000, 146500, 3, 10, 5, '6955000150028'],
    ['AC-TCL-15', 'TCL 1.5 Ton T3 Inverter AC', 'ٹی سی ایل 1.5 ٹن اے سی', elec, ac, 'TCL', pcs, 212000, 206000, 187000, 3, 8, 4, '6955000150035'],
    ['FR-DW-9193', 'Dawlance 9193 Refrigerator', 'ڈاؤلینس فریج 9193', elec, fridge, 'Dawlance', pcs, 152000, 147000, 133000, 2, 9, 4, '6955000150042'],
    ['FR-HR-DF', 'Haier Deep Freezer 320L', 'ہائیر ڈیپ فریزر', elec, fridge, 'Haier', pcs, 118000, 114000, 102500, 2, 7, 3, '6955000150059'],
    ['TV-TCL-55', 'TCL 55" 4K Google TV', 'ٹی سی ایل 55 انچ ٹی وی', elec, tv, 'TCL', pcs, 139000, 135000, 121000, 2, 8, 3, '6955000150066'],
    ['TV-OR-43', 'Orient 43" Smart LED TV', 'اورینٹ 43 انچ ٹی وی', elec, tv, 'Orient', pcs, 74500, 72000, 64800, 3, 30, 12, '6955000150073'],
    ['SA-AN-IRON', 'Anex Dry Iron AG-1015', 'اینکس استری', elec, small, 'Anex', pcs, 4200, 3950, 3350, 10, 40, 20, '6955000150080'],
    ['SA-AN-BLND', 'Anex Blender 3-in-1', 'اینکس بلینڈر', elec, small, 'Anex', pcs, 9800, 9300, 8100, 6, 45, 20, '6955000150097'],
    ['SP-JK-585', 'Jinko Tiger Neo 585W Panel', 'جنکو 585 واٹ سولر پلیٹ', solar, panels, 'Jinko', pcs, 31500, 30500, 27800, 20, 120, 40, '6955000150103'],
    ['SP-LG-550', 'Longi Hi-MO 550W Panel', 'لونگی 550 واٹ سولر پلیٹ', solar, panels, 'Longi', pcs, 29000, 28200, 25600, 20, 90, 30, '6955000150110'],
    ['INV-IX-6K', 'Inverex Nitrox 6kW Hybrid Inverter', 'انوریکس 6 کلو واٹ انورٹر', solar, inverters, 'Inverex', pcs, 268000, 260000, 238000, 2, 8, 3, '6955000150127'],
    ['INV-CR-4K', 'Crown Xavier 4kW Inverter', 'کراؤن 4 کلو واٹ انورٹر', solar, inverters, 'Crown', pcs, 158000, 153000, 139500, 2, 9, 3, '6955000150134'],
    ['BAT-OS-200', 'Osaka 200Ah Tubular Battery', 'اوساکا 200 ایمپئر بیٹری', solar, batt, 'Osaka', pcs, 58500, 56500, 51000, 4, 40, 15, '6955000150141'],
    ['BAT-IX-LI5', 'Inverex 5kWh Lithium Battery', 'انوریکس لیتھیم بیٹری', solar, batt, 'Inverex', pcs, 345000, 335000, 309000, 1, 4, 1, '6955000150158'],
    ['WTR-NS-15', 'Nestlé Pure Life 1.5L', 'نیسلے پانی 1.5 لیٹر', bev, water, 'Nestlé', pcs, 120, 110, 92, 48, 600, 240, '8964000110015'],
    ['WTR-NS-6', 'Nestlé Pure Life 6 × 1.5L Pack', 'نیسلے پانی 6 کا پیک', bev, water, 'Nestlé', box, 690, 650, 540, 20, 150, 60, '8964000110022'],
    ['SD-PP-15', 'Pepsi 1.5L', 'پیپسی 1.5 لیٹر', bev, soft, 'Pepsi', pcs, 230, 215, 182, 48, 480, 200, '8964000110039'],
    ['SD-PP-CTN', 'Pepsi 345ml Can Carton (24)', 'پیپسی کین کارٹن', bev, soft, 'Pepsi', ctn, 3360, 3200, 2780, 10, 60, 20, '8964000110046'],
    ['CBL-PC-7/29', 'Pakistan Cables 7/29 (per meter)', 'پاکستان کیبل 7/29 فی میٹر', acc, cables, 'Pakistan Cables', mtr, 410, 395, 338, 200, 1500, 400, '8964000110053'],
    ['CBL-PC-DC6', 'Solar DC Cable 6mm (per meter)', 'سولر ڈی سی کیبل 6 ملی میٹر', acc, cables, 'Pakistan Cables', mtr, 310, 298, 255, 200, 1800, 500, '8964000110060'],
    ['FAN-RY-56', 'Royal Crescent 56" Ceiling Fan', 'رائل سیلنگ فین', acc, fans, 'Royal Fans', pcs, 13800, 13200, 11650, 8, 45, 15, '8964000110077'],
    ['LGT-PH-18', 'Philips 18W LED Bulb', 'فلپس ایل ای ڈی بلب', acc, fans, 'Philips', pcs, 650, 610, 495, 50, 400, 150, '8964000110084'],
    ['LGT-PH-TUBE', 'Philips 20W LED Tube Light', 'فلپس ٹیوب لائٹ', acc, fans, 'Philips', pcs, 1150, 1090, 905, 30, 180, 60, '8964000110091'],
  ];
  const pid = new Map<string, number>();
  // Units per carton for items that are bought and often sold by the carton.
  const PACKS: Record<string, number> = { 'WTR-NS-15': 6, 'WTR-NS-6': 4, 'SD-PP-15': 6, 'LGT-PH-18': 10, 'LGT-PH-TUBE': 25 };
  for (const [sku, name, ur, c, sc, b, u, retail, trade, cost, alert, , , barcode] of products) {
    pid.set(sku, createProduct(ownerMO, { sku, name, name_ur: ur, category_id: c, subcategory_id: sc, brand_id: B[b], uom_id: u, pack_size: PACKS[sku] ?? 1, retail_price: retail, trade_price: trade, purchase_price: cost, alert_qty: alert, barcode }));
  }
  q.run("UPDATE products SET allow_negative = 1 WHERE sku IN ('CBL-PC-7/29','CBL-PC-DC6')"); // cut-length items sold by meter
  createAdjustment(ownerMO, { warehouseId: whMO, date: start, reason: 'Opening stock', notes: 'Stock count at go-live', items: products.map((p) => ({ productId: pid.get(p[0])!, qtyChange: p[11] * 4, unitCost: p[9] })) });
  createAdjustment(ctxFor(owner, branchQA), { warehouseId: whQA, date: start, reason: 'Opening stock', notes: 'Stock count at go-live', items: products.map((p) => ({ productId: pid.get(p[0])!, qtyChange: p[12] * 4, unitCost: p[9] })) });
  createTransfer(ownerMO, { fromWarehouseId: whMO, toWarehouseId: whBack, date: addDays(start, 1), notes: 'Overflow to back store', items: [{ productId: pid.get('WTR-NS-6')!, qty: 60 }, { productId: pid.get('SD-PP-CTN')!, qty: 25 }] });

  // ── Parties ──
  const vendors = [
    ['Gulf Electronics Distributors', 'Kamran Sheikh', '021-35660011', 'Karachi', 1850000],
    ['SunPower Solar Imports', 'Adeel Khan', '021-34550022', 'Karachi', 950000],
    ['Metro Beverages Agency', 'Naveed Ali', '022-2771003', 'Hyderabad', 0],
    ['Sindh Cables & Lighting', 'Rashid Soomro', '022-2789004', 'Hyderabad', 120000],
  ].map(([name, contact, phone, city, ob]) => createVendor(ownerMO, { name: name as string, contact_person: contact as string, phone: phone as string, city: city as string, opening_balance: ob as number }, start));
  const customers = [
    ['Raza Electronics', 'Ali Raza', '0300-3012345', 'Hyderabad', 1500000, 210000, 'registered', 'filer'],
    ['Hamza Solar Works', 'Hamza Baloch', '0333-2645566', 'Tando Jam', 2500000, 0, 'registered', 'filer'],
    ['Bismillah Traders', 'Haji Yousuf', '0301-3550078', 'Kotri', 800000, 85000, 'unregistered', 'non_filer'],
    ['Green Energy Solutions', 'Sara Ahmed', '0321-3009988', 'Hyderabad', 3000000, 0, 'registered', 'filer'],
    ['Madina General Store', 'Abdul Ghafoor', '0345-3667788', 'Latifabad', 150000, 12000, 'none', 'none'],
    ['Al-Habib Cold Drinks', 'Habib Ullah', '0302-3445566', 'Qasimabad', 200000, 0, 'none', 'none'],
    ['Usman Builders', 'Usman Ghani', '0300-2223344', 'Hyderabad', 1000000, 0, 'unregistered', 'filer'],
    ['Dr. Shazia Memon', '', '0333-2701122', 'Hyderabad', 0, 0, 'none', 'none'],
    ['Faisal Jamali', '', '0311-3305566', 'Jamshoro', 0, 0, 'none', 'none'],
  ].map(([name, contact, phone, city, limit, ob, gst, filer]) =>
    createCustomer(ownerMO, { name: name as string, contact_person: (contact as string) || null, phone: phone as string, city: city as string, credit_limit: limit as number, opening_balance: ob as number, gst_status: gst as 'none', filer_status: filer as 'none' }, start));
  const trade = customers.slice(0, 7);

  // ── Daily trading ──
  setSetting('pos_backdate_enabled', true);
  const retailSkus = ['WTR-NS-15', 'WTR-NS-6', 'SD-PP-15', 'SD-PP-CTN', 'LGT-PH-18', 'LGT-PH-TUBE', 'SA-AN-IRON', 'SA-AN-BLND', 'FAN-RY-56', 'CBL-PC-7/29', 'TV-OR-43', 'BAT-OS-200', 'SP-JK-585'];
  const bigSkus = ['AC-GR-15', 'AC-HR-10', 'AC-TCL-15', 'FR-DW-9193', 'FR-HR-DF', 'TV-TCL-55', 'INV-CR-4K'];
  const solarKit = ['SP-JK-585', 'SP-LG-550', 'INV-IX-6K', 'BAT-OS-200', 'CBL-PC-DC6'];
  const price = (sku: string, tradeRate = false) => { const p = products.find((x) => x[0] === sku)!; return tradeRate ? p[8] : p[7]; };
  const methodsOnline = [hbl, jazz, card, meezan];
  const expenseHead = (name: string) => q.get<{ id: number }>('SELECT id FROM accounts WHERE name = ? AND type = ?', name, 'expense')!.id;
  const ok = <T,>(fn: () => T): T | undefined => { try { return fn(); } catch (e) { if (e instanceof AppError) { if (process.env.DEBUG_SEED) console.log('skip:', e.code, e.message.slice(0, 90)); return undefined; } throw e; } };

  const runRegister = (user: number, branch: number, date: string, sales: number) => {
    const ctx = ctxFor(user, branch);
    const opening = 5000;
    const sid = q.run("INSERT INTO register_sessions(branch_id, user_id, opened_at, opening_cash) VALUES(?,?,?,?)", branch, user, `${date} 10:0${between(0, 9)}:00`, opening).id;
    for (let i = 0; i < sales; i++) {
      const raw = Array.from({ length: between(1, 4) }, () => {
        const big = rand() < 0.12;
        const sku = big ? pick(bigSkus) : pick(retailSkus);
        const qty = sku.startsWith('CBL') ? between(10, 60) : big || price(sku) > 20000 ? 1 : sku.startsWith('WTR-NS-15') || sku.startsWith('SD-PP-15') ? between(2, 12) : between(1, 3);
        return { productId: pid.get(sku)!, qty, unitPrice: price(sku), discountType: 'fixed' as const, discountValue: big && rand() < 0.5 ? 1000 : 0 };
      });
      const lines = raw.filter((l, i) => raw.findIndex((x) => x.productId === l.productId) === i);
      const gross = lines.reduce((s, l) => s + l.qty * (l.unitPrice - l.discountValue), 0);
      const roundOff = gross > 1000 && rand() < 0.3 ? gross % 100 : 0;
      const total = gross - roundOff;
      const r = rand();
      const regCustomer = rand() < 0.15 ? pick(customers.slice(4)) : null;
      let payments: { methodId: number; amount: number }[];
      if (r < 0.62) payments = [{ methodId: cash, amount: total < 5000 ? Math.ceil(total / 500) * 500 : total }];
      else if (r < 0.85) payments = [{ methodId: pick(methodsOnline), amount: total }];
      else if (r < 0.95) { const part = Math.round(total * 0.5); payments = [{ methodId: cash, amount: part }, { methodId: pick(methodsOnline), amount: total - part }]; }
      else payments = regCustomer ? [{ methodId: cash, amount: Math.round(total * 0.4) }] : [{ methodId: cash, amount: total }];
      const t = `${date} ${String(between(10, 20)).padStart(2, '0')}:${String(between(0, 59)).padStart(2, '0')}:${String(between(0, 59)).padStart(2, '0')}`;
      ok(() => createSale(ctx, { channel: 'pos', date, at: t, customerId: regCustomer, items: lines, billDiscountType: 'fixed', billDiscountValue: roundOff, payments, printLang: rand() < 0.3 ? 'ur' : 'en' }));
    }
    const sum0 = registerSummary(sid);
    const variance = rand() < 0.75 ? 0 : pick([-500, -100, 50, 200]);
    q.run("UPDATE register_sessions SET status = 'closed', closed_at = ?, counted_cash = ?, expected_cash = ?, variance = ? WHERE id = ?",
      `${date} 21:${String(between(0, 40)).padStart(2, '0')}:00`, r2(sum0.expected_cash_now + variance), sum0.expected_cash_now, variance, sid);
  };

  for (let d = days; d >= 1; d--) {
    const date = addDays(today(), -d);
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    const busy = dow === 5 || dow === 6 ? 1.4 : dow === 0 ? 0.6 : 1;
    runRegister(cashier, branchMO, date, Math.round(between(5, 9) * busy));
    runRegister(cashierQA, branchQA, date, Math.round(between(3, 6) * busy));

    const mgr = ctxFor(manager, branchMO);
    if (d % 2 === 0) {
      // Wholesale invoice
      const cust = pick(trade);
      const isSolar = rand() < 0.5;
      const skus = isSolar ? solarKit : [pick(bigSkus), pick(bigSkus), pick(retailSkus)];
      const items = [...new Set(skus)].map((sku) => ({
        productId: pid.get(sku)!, unitPrice: price(sku, true), discountType: 'percent' as const, discountValue: pick([0, 0, 1, 2]),
        qty: sku.startsWith('SP-') ? between(8, 20) : sku.startsWith('CBL') ? between(40, 120) : sku.startsWith('BAT') ? between(2, 4) : between(1, 3),
      }));
      const r = rand();
      const total = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);
      // Credit (udhaar), half paid, or mostly paid by bank transfer.
      const payments = r < 0.45 ? [] : [{ methodId: pick([hbl, meezan]), amount: Math.round(total * (r < 0.8 ? 0.5 : 0.9)) }];
      ok(() => createSale(mgr, { channel: 'invoice', date, at: `${date} 15:30:00`, customerId: cust, items, applyTax: true, freight: isSolar ? 3500 : 0, dueDate: addDays(date, 30), payments }));
    }
    if (d % 6 === 3) {
      // Collection from a trade customer
      const cust = pick(trade);
      const bal = q.get<{ b: number }>('SELECT COALESCE(SUM(l.debit - l.credit),0) b FROM journal_lines l JOIN customers c ON c.account_id = l.account_id WHERE c.id = ?', cust)!.b;
      if (bal > 20000) ok(() => receiptVoucher(mgr, { customerId: cust, methodId: pick([hbl, meezan, cash]), amount: Math.round((bal * between(30, 70)) / 100 / 1000) * 1000, date, narration: 'Payment against outstanding bills' }));
    }
    if (d % 4 === 1) {
      // Weekly purchase: PO → GRN → PI
      const vIdx = between(0, 3);
      const vendor = vendors[vIdx];
      const pool = vIdx === 0 ? bigSkus.slice(0, 6).concat(['TV-OR-43', 'SA-AN-IRON']) : vIdx === 1 ? solarKit.concat(['INV-CR-4K']) : vIdx === 2 ? ['WTR-NS-15', 'WTR-NS-6', 'SD-PP-15', 'SD-PP-CTN'] : ['CBL-PC-7/29', 'CBL-PC-DC6', 'LGT-PH-18', 'LGT-PH-TUBE', 'FAN-RY-56'];
      const items = [...new Set(Array.from({ length: between(2, 4) }, () => pick(pool)))].map((sku) => {
        const p = products.find((x) => x[0] === sku)!;
        const qty = sku.startsWith('CBL') ? 500 : p[7] < 2000 ? between(100, 300) : p[7] < 40000 ? between(20, 60) : between(3, 8);
        return { productId: pid.get(sku)!, qty, unitCost: r2(p[9] * (1 + (rand() - 0.4) * 0.03)) };
      });
      const po = createPurchaseOrder(mgr, { vendorId: vendor, date: addDays(date, -2), expectedDate: date, items, notes: 'Weekly replenishment' });
      const poItems = q.all<{ id: number; product_id: number; qty: number; unit_cost: number }>('SELECT id, product_id, qty, unit_cost FROM purchase_order_items WHERE po_id = ?', po.id);
      const grn = createGrn(mgr, { poId: po.id, vendorId: vendor, warehouseId: whMO, date, vendorInvoiceNo: `INV-${between(10000, 99999)}`, items: poItems.map((i) => ({ productId: i.product_id, qty: i.qty, unitCost: i.unit_cost, poItemId: i.id })) });
      // Now and then a damaged unit goes straight back, before the bill is entered.
      const firstLine = q.get<{ id: number; qty: number }>('SELECT id, qty FROM grn_items WHERE grn_id = ? ORDER BY id LIMIT 1', grn.id)!;
      if (rand() < 0.3) ok(() => createPurchaseReturn(mgr, { grnId: grn.id, date, reason: pick(['Damaged in transit', 'Carton crushed', 'Wrong model supplied']), items: [{ grnItemId: firstLine.id, qty: Math.min(firstLine.qty, firstLine.qty > 50 ? 10 : 1) }] }));
      if (d > 3) {
        const grnTotal = q.get<{ total: number }>('SELECT total - COALESCE((SELECT SUM(total) FROM purchase_returns r WHERE r.grn_id = grns.id),0) total FROM grns WHERE id = ?', grn.id)!.total;
        const payNow = rand() < 0.5 ? { methodId: hbl, amount: Math.round(grnTotal * 0.5) } : null;
        ok(() => createPurchaseInvoice(mgr, { grnId: grn.id, date: addDays(date, 1), dueDate: addDays(date, 31), vendorRef: `INV-${between(10000, 99999)}`, payNow }));
        // A faulty unit found after billing goes back as a debit note.
        if (rand() < 0.2) ok(() => createPurchaseReturn(mgr, { grnId: grn.id, date: addDays(date, 1), reason: 'Faulty on testing — debit note', items: [{ grnItemId: firstLine.id, qty: 1 }] }));
      }
    }
    if (d % 9 === 4) {
      const vendor = pick(vendors);
      const bal = q.get<{ b: number }>('SELECT COALESCE(SUM(l.credit - l.debit),0) b FROM journal_lines l JOIN vendors v ON v.account_id = l.account_id WHERE v.id = ?', vendor)!.b;
      if (bal > 50000) ok(() => paymentVoucher(mgr, { vendorId: vendor, methodId: pick([hbl, meezan]), amount: Math.round((bal * 0.4) / 1000) * 1000, date, narration: 'Part payment of outstanding bills' }));
    }
    // Expenses
    if (date.endsWith('-01') || d === days) {
      ok(() => expenseVoucher(mgr, { accountId: expenseHead('Shop Rent'), methodId: hbl, amount: 185000, date, payee: 'Rahat Plaza Management', narration: 'Monthly rent — both outlets' }));
      ok(() => expenseVoucher(mgr, { accountId: expenseHead('Salaries & Wages'), methodId: hbl, amount: 640000, date, payee: 'Staff payroll', narration: 'Monthly salaries' }));
    }
    if (d % 10 === 2) ok(() => expenseVoucher(mgr, { accountId: expenseHead('Electricity & Utilities'), methodId: meezan, amount: between(38, 72) * 1000, date, payee: 'HESCO', narration: 'Electricity bill' }));
    if (rand() < 0.5) ok(() => expenseVoucher(mgr, { accountId: expenseHead('Tea & Refreshments'), methodId: cash, amount: between(4, 12) * 100, date, payee: 'Canteen', narration: 'Tea for staff and customers' }));
    if (d % 8 === 1) ok(() => expenseVoucher(mgr, { accountId: expenseHead('Transport & Fuel'), methodId: cash, amount: between(6, 18) * 1000, date, payee: 'Loader rickshaw', narration: 'Delivery transport' }));
    if (d === 20) ok(() => expenseVoucher(mgr, { accountId: expenseHead('Marketing & Ads'), methodId: meezan, amount: 95000, date, payee: 'Sindh Media', narration: 'Summer AC campaign — banners and Facebook ads' }));

    // Occasional returns
    if (d % 11 === 0) {
      const s = q.get<{ id: number }>("SELECT id FROM sales WHERE channel = 'pos' AND branch_id = ? AND date = ? AND status = 'posted' ORDER BY id LIMIT 1", branchMO, addDays(date, -1));
      if (s) {
        const it = q.get<{ id: number; qty: number }>('SELECT id, qty FROM sale_items WHERE sale_id = ? LIMIT 1', s.id);
        if (it) ok(() => createReturn(ctxFor(cashier, branchMO), { saleId: s.id, date, items: [{ saleItemId: it.id, qty: Math.min(1, it.qty) }], refundMode: 'method', paymentMethodId: cash, reason: pick(['Customer changed mind', 'Defective on arrival', 'Wrong model']) }));
      }
    }
    if (d === 15) ok(() => createAdjustment(mgr, { warehouseId: whMO, date, reason: 'Damaged goods', notes: 'Water bottles leaked in storage', items: [{ productId: pid.get('WTR-NS-15')!, qtyChange: -12 }] }));
  }
  setSetting('pos_backdate_enabled', false);
  setSetting('demo_mode', true);
  console.log(`Demo data ready: ${q.get<{ n: number }>('SELECT COUNT(*) n FROM sales')!.n} sales, ${q.get<{ n: number }>('SELECT COUNT(*) n FROM journal_entries')!.n} journal entries.`);
}
