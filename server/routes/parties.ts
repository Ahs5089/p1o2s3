import { Router } from 'express';
import { z } from 'zod';
import { q } from '../db.js';
import { h, parse, ctxOf, perm, str } from '../lib/http.js';
import { notFound } from '../lib/errors.js';
import { createCustomer, updateCustomer, createVendor, updateVendor } from '../services/masters.js';
import { openItems } from '../services/accounts.js';

export const partiesRouter = Router();

const opt = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));

const customerSchema = z.object({
  code: opt(20),
  name: z.string().trim().min(2).max(120),
  phone: opt(30),
  email: z.string().trim().email().max(120).nullable().optional().or(z.literal('')).transform((v) => v || null),
  contact_person: opt(80),
  cnic: z.string().trim().regex(/^\d{5}-?\d{7}-?\d$/, 'CNIC format 12345-1234567-1').nullable().optional().or(z.literal('')).transform((v) => v || null),
  address: opt(300),
  city: opt(60),
  credit_limit: z.number().min(0).max(1e10).optional(),
  opening_balance: z.number().min(-1e10).max(1e10).optional(),
  gst_status: z.enum(['none', 'registered', 'unregistered']).optional(),
  filer_status: z.enum(['none', 'filer', 'non_filer']).optional(),
  active: z.boolean().optional(),
});

const vendorSchema = z.object({
  code: opt(20),
  name: z.string().trim().min(2).max(120),
  phone: opt(30),
  email: z.string().trim().email().max(120).nullable().optional().or(z.literal('')).transform((v) => v || null),
  contact_person: opt(80),
  address: opt(300),
  city: opt(60),
  opening_balance: z.number().min(-1e10).max(1e10).optional(),
  active: z.boolean().optional(),
});

function ledger(accountId: number, nature: 'debit' | 'credit') {
  let running = 0;
  const rows = q.all<{ id: number; date: string; entry_no: string; narration: string; source_type: string | null; source_id: number | null; source_no: string | null; debit: number; credit: number; memo: string | null }>(
    `SELECT e.id, e.date, e.entry_no, e.narration, e.source_type, e.source_id, e.source_no, l.debit, l.credit, l.memo
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id WHERE l.account_id = ? ORDER BY e.date, e.id, l.id`,
    accountId,
  ).map((r) => {
    running = Math.round((running + (nature === 'debit' ? r.debit - r.credit : r.credit - r.debit)) * 100) / 100;
    return { ...r, balance: running };
  });
  return rows;
}

// ───────── Customers ─────────
partiesRouter.get('/customers', perm('customers.view', 'pos.sell'), h((req) => {
  const search = str(req.query.search);
  const where = ['1=1'];
  const params: string[] = [];
  if (search) { where.push('(c.name LIKE ? OR c.phone LIKE ? OR c.code LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
  if (req.query.status === 'active') where.push('c.active = 1');
  if (req.query.status === 'due') where.push('(SELECT COALESCE(SUM(debit - credit),0) FROM journal_lines WHERE account_id = c.account_id) > 0.004');
  return q.all(
    `SELECT c.*, (SELECT ROUND(COALESCE(SUM(debit - credit),0), 2) FROM journal_lines WHERE account_id = c.account_id) balance,
            (SELECT MAX(date) FROM sales s WHERE s.customer_id = c.id AND s.status = 'posted') last_sale
       FROM customers c WHERE ${where.join(' AND ')} ORDER BY c.name LIMIT 1000`, ...params,
  );
}));

partiesRouter.get('/customers/:id', perm('customers.view'), h((req) => {
  const c = q.get<Record<string, any>>('SELECT * FROM customers WHERE id = ?', Number(req.params.id));
  if (!c) throw notFound('Customer');
  const lines = ledger(c.account_id, 'debit');
  const sales = q.all("SELECT id, sale_no, channel, date, total, due, returned_total, status FROM sales WHERE customer_id = ? ORDER BY date DESC, id DESC LIMIT 100", c.id);
  const stats = q.get("SELECT COUNT(*) bills, COALESCE(SUM(total),0) billed, COALESCE(SUM(returned_total),0) returned FROM sales WHERE customer_id = ? AND status = 'posted'", c.id);
  const open = openItems(c.account_id, 'debit');
  return { ...c, balance: lines.at(-1)?.balance ?? 0, ledger: lines, sales, stats, open };
}));

partiesRouter.post('/customers', perm('customers.manage', 'pos.sell'), h((req) => {
  const ctx = ctxOf(req);
  const body = parse(customerSchema, req.body);
  // Cashiers may quick-register a customer at the counter but not set balances or credit.
  if (!ctx.permissions.has('customers.manage')) { body.opening_balance = 0; body.credit_limit = 0; }
  return { id: createCustomer(ctx, body) };
}));
partiesRouter.put('/customers/:id', perm('customers.manage'), h((req) => {
  updateCustomer(ctxOf(req), Number(req.params.id), parse(customerSchema, req.body));
  return { ok: true };
}));

// ───────── Vendors ─────────
partiesRouter.get('/vendors', perm('vendors.view', 'purchasing.view'), h((req) => {
  const search = str(req.query.search);
  const where = ['1=1'];
  const params: string[] = [];
  if (search) { where.push('(v.name LIKE ? OR v.phone LIKE ? OR v.code LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
  return q.all(
    `SELECT v.*, (SELECT ROUND(COALESCE(SUM(credit - debit),0), 2) FROM journal_lines WHERE account_id = v.account_id) balance,
            (SELECT MAX(date) FROM grns g WHERE g.vendor_id = v.id) last_purchase
       FROM vendors v WHERE ${where.join(' AND ')} ORDER BY v.name LIMIT 1000`, ...params,
  );
}));

partiesRouter.get('/vendors/:id', perm('vendors.view'), h((req) => {
  const v = q.get<Record<string, any>>('SELECT * FROM vendors WHERE id = ?', Number(req.params.id));
  if (!v) throw notFound('Vendor');
  const lines = ledger(v.account_id, 'credit');
  const invoices = q.all('SELECT pi.id, pi.pi_no, pi.date, pi.due_date, pi.total, pi.paid_now, g.grn_no FROM purchase_invoices pi JOIN grns g ON g.id = pi.grn_id WHERE pi.vendor_id = ? ORDER BY pi.date DESC LIMIT 100', v.id);
  const orders = q.all('SELECT id, po_no, date, status, total FROM purchase_orders WHERE vendor_id = ? ORDER BY date DESC LIMIT 50', v.id);
  const open = openItems(v.account_id, 'credit');
  return { ...v, balance: lines.at(-1)?.balance ?? 0, ledger: lines, invoices, orders, open };
}));

partiesRouter.post('/vendors', perm('vendors.manage'), h((req) => ({ id: createVendor(ctxOf(req), parse(vendorSchema, req.body)) })));
partiesRouter.put('/vendors/:id', perm('vendors.manage'), h((req) => {
  updateVendor(ctxOf(req), Number(req.params.id), parse(vendorSchema, req.body));
  return { ok: true };
}));
