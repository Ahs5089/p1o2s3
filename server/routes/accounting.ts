import { Router } from 'express';
import { z } from 'zod';
import { q } from '../db.js';
import { h, parse, ctxOf, perm, str, num, range } from '../lib/http.js';
import { badRequest, notFound } from '../lib/errors.js';
import { r2 } from '../lib/money.js';
import { audit } from '../lib/audit.js';
import { createChildAccount } from '../services/accounts.js';
import { receiptVoucher, paymentVoucher, expenseVoucher, journalVoucher } from '../services/vouchers.js';

export const accountingRouter = Router();

type AccRow = { id: number; code: string; name: string; type: string; parent_id: number | null; is_postable: number; system_key: string | null; active: number; debit: number; credit: number };

function accountBalances(opts: { from?: string; to?: string; branchId?: number | null }) {
  const cond: string[] = [];
  const params: (string | number)[] = [];
  if (opts.from) { cond.push('e.date >= ?'); params.push(opts.from); }
  if (opts.to) { cond.push('e.date <= ?'); params.push(opts.to); }
  if (opts.branchId) { cond.push('e.branch_id = ?'); params.push(opts.branchId); }
  return q.all<AccRow>(
    `SELECT a.id, a.code, a.name, a.type, a.parent_id, a.is_postable, a.system_key, a.active,
            COALESCE(SUM(x.debit),0) debit, COALESCE(SUM(x.credit),0) credit
       FROM accounts a LEFT JOIN (
         SELECT l.account_id, l.debit, l.credit FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''}
       ) x ON x.account_id = a.id
      GROUP BY a.id ORDER BY a.code`, ...params,
  );
}

/** Natural-sign balance: assets/expenses debit-positive, the rest credit-positive. */
const natural = (type: string, dr: number, cr: number) => r2(type === 'asset' || type === 'expense' ? dr - cr : cr - dr);

accountingRouter.get('/accounts', perm('accounting.view', 'accounting.post'), h(() => {
  const rows = accountBalances({});
  const map = new Map(rows.map((r) => [r.id, { ...r, balance: natural(r.type, r.debit, r.credit), total: 0, children: [] as number[] }]));
  for (const r of map.values()) if (r.parent_id) map.get(r.parent_id)?.children.push(r.id);
  const roll = (id: number): number => {
    const n = map.get(id)!;
    n.total = r2(n.balance + n.children.reduce((s, c) => s + roll(c), 0));
    return n.total;
  };
  for (const r of map.values()) if (!r.parent_id) roll(r.id);
  return [...map.values()].map(({ children, debit, credit, ...rest }) => ({ ...rest, has_children: children.length > 0 }));
}));

accountingRouter.post('/accounts', perm('accounting.post'), h((req) => {
  const b = parse(z.object({ parentId: z.number().int(), name: z.string().trim().min(2).max(80) }), req.body);
  const parent = q.get<{ system_key: string | null; type: string }>('SELECT system_key, type FROM accounts WHERE id = ?', b.parentId);
  if (!parent) throw notFound('Parent account');
  if (['ar', 'ap'].includes(parent.system_key ?? '')) throw badRequest('Customer and vendor accounts are created automatically from their profiles');
  const id = createChildAccount(b.parentId, b.name);
  audit(ctxOf(req), 'create', 'account', id, b.name);
  return { id };
}));

accountingRouter.get('/ledger', perm('accounting.view'), h((req) => {
  const { from, to } = range(req);
  const accountId = num(req.query.accountId);
  if (!accountId) throw badRequest('Choose an account');
  const acc = q.get<{ id: number; code: string; name: string; type: string; is_postable: number }>('SELECT id, code, name, type, is_postable FROM accounts WHERE id = ?', accountId);
  if (!acc) throw notFound('Account');
  // Include child accounts for header accounts.
  const ids = q.all<{ id: number }>(
    'WITH RECURSIVE t(id) AS (SELECT ? UNION ALL SELECT a.id FROM accounts a JOIN t ON a.parent_id = t.id) SELECT id FROM t', accountId,
  ).map((r) => r.id);
  const ph = ids.map(() => '?').join(',');
  const debitNature = acc.type === 'asset' || acc.type === 'expense';
  const ob = q.get<{ d: number; c: number }>(`SELECT COALESCE(SUM(l.debit),0) d, COALESCE(SUM(l.credit),0) c FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id WHERE l.account_id IN (${ph}) AND e.date < ?`, ...ids, from)!;
  let bal = r2(debitNature ? ob.d - ob.c : ob.c - ob.d);
  const opening = bal;
  const lines = q.all<{ debit: number; credit: number }>(
    `SELECT e.id entry_id, e.entry_no, e.date, e.narration, e.source_type, e.source_id, e.source_no, l.debit, l.credit, l.memo, a.code account_code, a.name account_name
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id JOIN accounts a ON a.id = l.account_id
      WHERE l.account_id IN (${ph}) AND e.date BETWEEN ? AND ? ORDER BY e.date, e.id, l.id`, ...ids, from, to,
  ).map((l) => {
    bal = r2(bal + (debitNature ? l.debit - l.credit : l.credit - l.debit));
    return { ...l, balance: bal };
  });
  return { account: acc, from, to, opening, closing: bal, lines, totals: { debit: r2(lines.reduce((s, l) => s + l.debit, 0)), credit: r2(lines.reduce((s, l) => s + l.credit, 0)) } };
}));

accountingRouter.get('/journals', perm('accounting.view'), h((req) => {
  const { from, to } = range(req);
  const kind = str(req.query.kind);
  const search = str(req.query.search);
  const where = ['e.date BETWEEN ? AND ?'];
  const params: (string | number)[] = [from, to];
  if (kind === 'system') where.push('e.is_system = 1');
  if (kind === 'manual') where.push('e.is_system = 0');
  if (search) { where.push('(e.entry_no LIKE ? OR e.narration LIKE ? OR e.source_no LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
  return q.all(
    `SELECT e.id, e.entry_no, e.date, e.narration, e.source_type, e.source_id, e.source_no, e.is_system, e.reversal_of,
            (SELECT ROUND(SUM(debit),2) FROM journal_lines WHERE entry_id = e.id) amount
       FROM journal_entries e WHERE ${where.join(' AND ')} ORDER BY e.date DESC, e.id DESC LIMIT 1000`, ...params,
  );
}));

accountingRouter.get('/journals/:id', perm('accounting.view', 'sales.view'), h((req) => {
  const e = q.get<Record<string, unknown>>('SELECT e.*, u.name created_by_name, b.name branch FROM journal_entries e LEFT JOIN users u ON u.id = e.created_by LEFT JOIN branches b ON b.id = e.branch_id WHERE e.id = ?', Number(req.params.id));
  if (!e) throw notFound('Journal entry');
  const lines = q.all('SELECT l.*, a.code, a.name FROM journal_lines l JOIN accounts a ON a.id = l.account_id WHERE l.entry_id = ? ORDER BY l.debit DESC, l.id', e.id as number);
  return { ...e, lines };
}));

// ───────── Vouchers ─────────
const vDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
const amount = z.number().positive().max(1e11);
const txt = (n: number) => z.string().trim().max(n).nullable().optional();

accountingRouter.get('/vouchers', perm('accounting.view', 'accounting.post'), h((req) => {
  const ctx = ctxOf(req);
  const { from, to } = range(req);
  const type = str(req.query.type);
  return q.all(
    `SELECT v.id, v.voucher_no, v.type, v.date, v.amount, v.payee, v.narration, v.journal_entry_id, pm.name method, a.name account,
            CASE v.party_type WHEN 'customer' THEN (SELECT name FROM customers WHERE id = v.party_id) WHEN 'vendor' THEN (SELECT name FROM vendors WHERE id = v.party_id) END party, u.name user
       FROM vouchers v LEFT JOIN payment_methods pm ON pm.id = v.payment_method_id LEFT JOIN accounts a ON a.id = v.account_id JOIN users u ON u.id = v.user_id
      WHERE v.branch_id = ? AND v.date BETWEEN ? AND ? ${type ? 'AND v.type = ?' : ''} ORDER BY v.id DESC LIMIT 1000`,
    ctx.branchId, from, to, ...(type ? [type] : []),
  );
}));

accountingRouter.post('/vouchers/receipt', perm('accounting.post'), h((req) =>
  receiptVoucher(ctxOf(req), parse(z.object({ customerId: z.number().int(), methodId: z.number().int(), amount, date: vDate, payee: txt(80), narration: txt(300) }), req.body))));
accountingRouter.post('/vouchers/payment', perm('accounting.post'), h((req) =>
  paymentVoucher(ctxOf(req), parse(z.object({ vendorId: z.number().int(), methodId: z.number().int(), amount, date: vDate, payee: txt(80), narration: txt(300) }), req.body))));
accountingRouter.post('/vouchers/expense', perm('accounting.post'), h((req) =>
  expenseVoucher(ctxOf(req), parse(z.object({ accountId: z.number().int(), methodId: z.number().int(), amount, date: vDate, payee: txt(80), narration: txt(300) }), req.body))));
accountingRouter.post('/vouchers/journal', perm('accounting.post'), h((req) =>
  journalVoucher(ctxOf(req), parse(z.object({
    date: vDate, narration: z.string().trim().min(3).max(300),
    lines: z.array(z.object({ accountId: z.number().int(), debit: z.number().min(0).optional(), credit: z.number().min(0).optional(), memo: z.string().max(120).optional() })).min(2).max(50),
  }), req.body))));

// ───────── Statements ─────────
accountingRouter.get('/statements/trial-balance', perm('accounting.view'), h((req) => {
  const to = range(req).to;
  const rows = accountBalances({ to }).filter((r) => r.is_postable && (r.debit || r.credit)).map((r) => {
    const net = r2(r.debit - r.credit);
    return { id: r.id, code: r.code, name: r.name, type: r.type, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 };
  });
  const totals = { debit: r2(rows.reduce((s, r) => s + r.debit, 0)), credit: r2(rows.reduce((s, r) => s + r.credit, 0)) };
  return { asOf: to, rows, totals, balanced: Math.abs(totals.debit - totals.credit) < 0.005 };
}));

export function profitAndLoss(from: string, to: string, branchId?: number | null) {
  const rows = accountBalances({ from, to, branchId }).filter((r) => r.is_postable && (r.type === 'revenue' || r.type === 'expense'));
  const get = (key: string) => rows.find((r) => r.system_key === key);
  const bal = (r?: AccRow) => (r ? natural(r.type, r.debit, r.credit) : 0);
  const gross = bal(get('sales'));
  const returns = -bal(get('sales_returns'));
  const discounts = -bal(get('sales_discounts'));
  const netSales = r2(gross - returns - discounts);
  const otherIncome = rows.filter((r) => r.type === 'revenue' && !['sales', 'sales_returns', 'sales_discounts'].includes(r.system_key ?? '')).map((r) => ({ code: r.code, name: r.name, amount: bal(r) })).filter((r) => r.amount);
  const cogs = bal(get('cogs'));
  const adjustments = bal(get('inventory_adjustment'));
  const grossProfit = r2(netSales - cogs - adjustments);
  const expenses = rows.filter((r) => r.type === 'expense' && !['cogs', 'inventory_adjustment'].includes(r.system_key ?? '')).map((r) => ({ code: r.code, name: r.name, amount: bal(r) })).filter((r) => r.amount);
  const totalOther = r2(otherIncome.reduce((s, r) => s + r.amount, 0));
  const totalExpenses = r2(expenses.reduce((s, r) => s + r.amount, 0));
  const netProfit = r2(grossProfit + totalOther - totalExpenses);
  return { from, to, gross, returns, discounts, netSales, cogs, adjustments, grossProfit, otherIncome, totalOther, expenses, totalExpenses, netProfit, margin: netSales ? r2((grossProfit / netSales) * 100) : 0 };
}

accountingRouter.get('/statements/profit-loss', perm('accounting.view', 'reports.view'), h((req) => {
  const { from, to } = range(req);
  return profitAndLoss(from, to, num(req.query.branch) ?? null);
}));

accountingRouter.get('/statements/balance-sheet', perm('accounting.view'), h((req) => {
  const to = range(req).to;
  const rows = accountBalances({ to }).filter((r) => r.is_postable && (r.debit || r.credit));
  const section = (type: string) => rows.filter((r) => r.type === type).map((r) => ({ code: r.code, name: r.name, amount: natural(r.type, r.debit, r.credit) })).filter((r) => Math.abs(r.amount) >= 0.005);
  const assets = section('asset');
  const liabilities = section('liability');
  const equity = section('equity');
  const earnings = r2(rows.filter((r) => r.type === 'revenue').reduce((s, r) => s + natural('revenue', r.debit, r.credit), 0) - rows.filter((r) => r.type === 'expense').reduce((s, r) => s + natural('expense', r.debit, r.credit), 0));
  equity.push({ code: '—', name: 'Current period earnings', amount: earnings });
  const tA = r2(assets.reduce((s, r) => s + r.amount, 0));
  const tL = r2(liabilities.reduce((s, r) => s + r.amount, 0));
  const tE = r2(equity.reduce((s, r) => s + r.amount, 0));
  return { asOf: to, assets, liabilities, equity, totals: { assets: tA, liabilities: tL, equity: tE, liabilitiesAndEquity: r2(tL + tE) }, balanced: Math.abs(tA - tL - tE) < 0.01 };
}));
