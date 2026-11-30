import { Router } from 'express';
import { q } from '../db.js';
import { h, perm, range, branchScope } from '../lib/http.js';
import { r2 } from '../lib/money.js';
import { openItems, sysAccount } from '../services/accounts.js';
import { profitAndLoss } from './accounting.js';

export const reportsRouter = Router();

/** SQL fragment + params restricting a table alias to a branch (or all). */
const scope = (alias: string, branch: number | null) => (branch ? { sql: `AND ${alias}.branch_id = ?`, p: [branch] } : { sql: '', p: [] as number[] });

reportsRouter.get('/dashboard', perm('dashboard.view'), h((req) => {
  const { from, to } = range(req);
  const branch = branchScope(req);
  const s = scope('s', branch);
  const pl = profitAndLoss(from, to, branch);

  const sales = q.get<{ bills: number; total: number; gross: number; disc: number; due: number }>(
    `SELECT COUNT(*) bills, COALESCE(SUM(total),0) total, COALESCE(SUM(subtotal),0) gross, COALESCE(SUM(item_discount + bill_discount),0) disc, COALESCE(SUM(due),0) due
       FROM sales s WHERE s.status = 'posted' AND s.date BETWEEN ? AND ? ${s.sql}`, from, to, ...s.p,
  )!;
  const rs = scope('r', branch);
  const returns = q.get<{ n: number; t: number }>(`SELECT COUNT(*) n, COALESCE(SUM(total),0) t FROM sale_returns r WHERE r.date BETWEEN ? AND ? ${rs.sql}`, from, to, ...rs.p)!;

  // Previous period of the same length, for the trend arrow.
  const days = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1);
  const pFrom = new Date(Date.parse(from) - days * 864e5).toISOString().slice(0, 10);
  const pTo = new Date(Date.parse(from) - 864e5).toISOString().slice(0, 10);
  const prev = q.get<{ total: number }>(`SELECT COALESCE(SUM(total),0) total FROM sales s WHERE s.status = 'posted' AND s.date BETWEEN ? AND ? ${s.sql}`, pFrom, pTo, ...s.p)!;

  const trend = q.all<{ date: string; total: number; bills: number }>(
    `SELECT s.date, ROUND(SUM(total),2) total, COUNT(*) bills FROM sales s WHERE s.status = 'posted' AND s.date BETWEEN ? AND ? ${s.sql} GROUP BY s.date ORDER BY s.date`, from, to, ...s.p,
  );
  const byMethod = q.all<{ name: string; kind: string; amount: number }>(
    `SELECT pm.name, pm.kind, ROUND(SUM(sp.amount),2) amount FROM sale_payments sp JOIN sales s ON s.id = sp.sale_id JOIN payment_methods pm ON pm.id = sp.payment_method_id
      WHERE s.status = 'posted' AND s.date BETWEEN ? AND ? ${s.sql} GROUP BY pm.id ORDER BY amount DESC`, from, to, ...s.p,
  );
  const change = q.get<{ c: number }>(`SELECT COALESCE(SUM(change_given),0) c FROM sales s WHERE s.status = 'posted' AND s.date BETWEEN ? AND ? ${s.sql}`, from, to, ...s.p)!.c;
  const methods = byMethod.map((m) => (m.kind === 'cash' ? { ...m, amount: r2(m.amount - change) } : m));
  if (sales.due > 0) methods.push({ name: 'Credit (udhaar)', kind: 'credit', amount: r2(sales.due) });

  const topProducts = q.all(
    `SELECT p.id, p.name, ROUND(SUM(si.qty - si.returned_qty),3) qty, ROUND(SUM((si.qty - si.returned_qty) * si.net_unit),2) revenue,
            ROUND(SUM((si.qty - si.returned_qty) * (si.net_unit - si.unit_cost)),2) profit
       FROM sale_items si JOIN sales s ON s.id = si.sale_id JOIN products p ON p.id = si.product_id
      WHERE s.status = 'posted' AND s.date BETWEEN ? AND ? ${s.sql} GROUP BY p.id ORDER BY revenue DESC LIMIT 8`, from, to, ...s.p,
  );
  const byCategory = q.all(
    `SELECT COALESCE(c.name, 'Uncategorised') name, ROUND(SUM((si.qty - si.returned_qty) * si.net_unit),2) revenue
       FROM sale_items si JOIN sales s ON s.id = si.sale_id JOIN products p ON p.id = si.product_id LEFT JOIN categories c ON c.id = p.category_id
      WHERE s.status = 'posted' AND s.date BETWEEN ? AND ? ${s.sql} GROUP BY c.id ORDER BY revenue DESC`, from, to, ...s.p,
  );
  const cashiers = q.all(
    `SELECT u.name, COUNT(*) bills, ROUND(SUM(s.total),2) total FROM sales s JOIN users u ON u.id = s.user_id
      WHERE s.status = 'posted' AND s.date BETWEEN ? AND ? ${s.sql} GROUP BY u.id ORDER BY total DESC`, from, to, ...s.p,
  );
  const recent = q.all(
    `SELECT s.id, s.sale_no, s.channel, s.customer_name, s.total, s.due, s.status, s.created_at, u.name cashier FROM sales s JOIN users u ON u.id = s.user_id
      WHERE 1=1 ${s.sql} ORDER BY s.created_at DESC, s.id DESC LIMIT 8`, ...s.p,
  );

  const whScope = branch ? 'AND w.branch_id = ?' : '';
  const stock = q.get<{ value: number; low: number; out: number; skus: number }>(
    `SELECT ROUND(COALESCE(SUM(x.qty * p.avg_cost),0),2) value,
            SUM(CASE WHEN x.qty > 0 AND x.qty <= p.alert_qty THEN 1 ELSE 0 END) low,
            SUM(CASE WHEN x.qty <= 0 THEN 1 ELSE 0 END) out, COUNT(*) skus
       FROM products p LEFT JOIN (SELECT s.product_id, SUM(s.qty) qty FROM stock s JOIN warehouses w ON w.id = s.warehouse_id WHERE 1=1 ${whScope} GROUP BY s.product_id) x ON x.product_id = p.id
      WHERE p.active = 1`, ...(branch ? [branch] : []),
  )!;

  const receivables = q.get<{ t: number }>("SELECT ROUND(COALESCE(SUM(l.debit - l.credit),0),2) t FROM journal_lines l JOIN customers c ON c.account_id = l.account_id")!.t;
  const payables = q.get<{ t: number }>("SELECT ROUND(COALESCE(SUM(l.credit - l.debit),0),2) t FROM journal_lines l JOIN vendors v ON v.account_id = l.account_id")!.t;
  const liquidity = q.all<{ name: string; balance: number }>(
    `SELECT pm.name, ROUND(COALESCE((SELECT SUM(debit - credit) FROM journal_lines WHERE account_id = pm.account_id),0),2) balance
       FROM payment_methods pm WHERE pm.active = 1 GROUP BY pm.account_id ORDER BY pm.sort`,
  );
  const expenses = q.all(
    `SELECT a.name, ROUND(SUM(l.debit - l.credit),2) amount FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id JOIN accounts a ON a.id = l.account_id
      WHERE a.type = 'expense' AND a.system_key IS NULL AND e.date BETWEEN ? AND ? ${branch ? 'AND e.branch_id = ?' : ''} GROUP BY a.id HAVING amount <> 0 ORDER BY amount DESC`,
    from, to, ...(branch ? [branch] : []),
  );

  return {
    from, to, branch,
    kpi: {
      grossSales: r2(sales.gross), discounts: r2(sales.disc), returns: r2(returns.t), returnsCount: returns.n, netSales: pl.netSales,
      bills: sales.bills, avgBill: sales.bills ? r2(sales.total / sales.bills) : 0, billed: r2(sales.total), prevBilled: r2(prev.total),
      cogs: pl.cogs, grossProfit: pl.grossProfit, margin: pl.margin, expenses: pl.totalExpenses, netProfit: pl.netProfit,
      creditSales: r2(sales.due), receivables, payables, stockValue: stock.value, lowStock: stock.low ?? 0, outOfStock: stock.out ?? 0, skus: stock.skus,
    },
    trend, methods, topProducts, byCategory, cashiers, recent, liquidity, expenses,
  };
}));

reportsRouter.get('/reports/daily-sales', perm('reports.view'), h((req) => {
  const { from, to } = range(req);
  const s = scope('s', branchScope(req));
  const rows = q.all<Record<string, number | string>>(
    `SELECT s.date, COUNT(*) bills, ROUND(SUM(subtotal),2) gross, ROUND(SUM(item_discount + bill_discount),2) discount, ROUND(SUM(tax_total + ait_total),2) tax,
            ROUND(SUM(freight),2) freight, ROUND(SUM(total),2) total, ROUND(SUM(due),2) credit, ROUND(SUM(cogs_total),2) cogs,
            ROUND(COALESCE((SELECT SUM(r.total) FROM sale_returns r WHERE r.date = s.date AND r.branch_id = s.branch_id),0),2) returns
       FROM sales s WHERE s.status = 'posted' AND s.date BETWEEN ? AND ? ${s.sql} GROUP BY s.date ORDER BY s.date DESC`, from, to, ...s.p,
  );
  return rows.map((r) => ({ ...r, net: r2(Number(r.total) - Number(r.returns)) }));
}));

reportsRouter.get('/reports/sales-by-category', perm('reports.view'), h((req) => {
  const { from, to } = range(req);
  const s = scope('s', branchScope(req));
  return q.all(
    `SELECT COALESCE(c.name,'Uncategorised') category, COALESCE(sc.name,'—') subcategory, ROUND(SUM(si.qty - si.returned_qty),3) qty,
            ROUND(SUM((si.qty - si.returned_qty) * si.net_unit),2) revenue, ROUND(SUM((si.qty - si.returned_qty) * si.unit_cost),2) cost
       FROM sale_items si JOIN sales s ON s.id = si.sale_id JOIN products p ON p.id = si.product_id
       LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN categories sc ON sc.id = p.subcategory_id
      WHERE s.status = 'posted' AND s.date BETWEEN ? AND ? ${s.sql} GROUP BY c.id, sc.id ORDER BY revenue DESC`, from, to, ...s.p,
  );
}));

reportsRouter.get('/reports/product-performance', perm('reports.view'), h((req) => {
  const { from, to } = range(req);
  const s = scope('s', branchScope(req));
  return q.all(
    `SELECT p.id, p.sku, p.name, COALESCE(c.name,'') category, p.avg_cost, p.retail_price,
            (SELECT COALESCE(SUM(qty),0) FROM stock WHERE product_id = p.id) stock,
            COALESCE(x.qty,0) qty, COALESCE(x.revenue,0) revenue, COALESCE(x.cost,0) cost, ROUND(COALESCE(x.revenue,0) - COALESCE(x.cost,0),2) profit
       FROM products p LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN (SELECT si.product_id, ROUND(SUM(si.qty - si.returned_qty),3) qty, ROUND(SUM((si.qty - si.returned_qty) * si.net_unit),2) revenue,
                         ROUND(SUM((si.qty - si.returned_qty) * si.unit_cost),2) cost
                    FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE s.status = 'posted' AND s.date BETWEEN ? AND ? ${s.sql} GROUP BY si.product_id) x ON x.product_id = p.id
      WHERE p.active = 1 ORDER BY revenue DESC, p.name`, from, to, ...s.p,
  );
}));

function aging(kind: 'customers' | 'vendors') {
  const parties = q.all<{ id: number; code: string; name: string; phone: string | null; account_id: number; credit_limit?: number }>(`SELECT id, code, name, phone, account_id ${kind === 'customers' ? ', credit_limit' : ''} FROM ${kind} ORDER BY name`);
  const today = Date.now();
  const rows = parties.map((p) => {
    const { items, advance } = openItems(p.account_id, kind === 'customers' ? 'debit' : 'credit');
    const b = { b0: 0, b30: 0, b60: 0, b90: 0 };
    for (const it of items) {
      const age = Math.floor((today - Date.parse(it.date)) / 864e5);
      if (age <= 30) b.b0 += it.remaining; else if (age <= 60) b.b30 += it.remaining; else if (age <= 90) b.b60 += it.remaining; else b.b90 += it.remaining;
    }
    const total = r2(b.b0 + b.b30 + b.b60 + b.b90 - advance);
    return { ...p, b0: r2(b.b0), b30: r2(b.b30), b60: r2(b.b60), b90: r2(b.b90), advance, total, oldest: items[0]?.date ?? null };
  }).filter((r) => Math.abs(r.total) >= 0.005);
  const totals = rows.reduce((t, r) => ({ b0: t.b0 + r.b0, b30: t.b30 + r.b30, b60: t.b60 + r.b60, b90: t.b90 + r.b90, total: t.total + r.total }), { b0: 0, b30: 0, b60: 0, b90: 0, total: 0 });
  return { rows: rows.sort((a, b) => b.total - a.total), totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, r2(v)])) };
}

reportsRouter.get('/reports/receivables-aging', perm('reports.view', 'customers.view'), h(() => aging('customers')));
reportsRouter.get('/reports/payables-aging', perm('reports.view', 'vendors.view'), h(() => aging('vendors')));

reportsRouter.get('/reports/register-sessions', perm('reports.view', 'pos.register'), h((req) => {
  const { from, to } = range(req);
  const s = scope('r', branchScope(req));
  return q.all(
    `SELECT r.id, r.opened_at, r.closed_at, r.opening_cash, r.expected_cash, r.counted_cash, r.variance, r.status, r.notes, u.name cashier, b.name branch,
            (SELECT COUNT(*) FROM sales WHERE session_id = r.id AND status = 'posted') bills, (SELECT ROUND(COALESCE(SUM(total),0),2) FROM sales WHERE session_id = r.id AND status = 'posted') total
       FROM register_sessions r JOIN users u ON u.id = r.user_id JOIN branches b ON b.id = r.branch_id
      WHERE date(r.opened_at) BETWEEN ? AND ? ${s.sql} ORDER BY r.id DESC`, from, to, ...s.p,
  );
}));

reportsRouter.get('/reports/tax', perm('reports.view'), h((req) => {
  const { from, to } = range(req);
  const s = scope('s', branchScope(req));
  return q.all(
    `SELECT s.id, s.sale_no, s.date, s.customer_name, c.gst_status, c.filer_status, ROUND(s.total - s.tax_total - s.ait_total - s.freight, 2) taxable, s.tax_total, s.ait_total, s.total
       FROM sales s LEFT JOIN customers c ON c.id = s.customer_id WHERE s.status = 'posted' AND (s.tax_total > 0 OR s.ait_total > 0) AND s.date BETWEEN ? AND ? ${s.sql} ORDER BY s.date DESC`,
    from, to, ...s.p,
  );
}));

/** Integrity self-check: proves stock cache = movements and ledger balances. Shown on the settings page. */
reportsRouter.get('/system/integrity', perm('settings.manage', 'accounting.view'), h(() => {
  const unbalanced = q.all('SELECT e.entry_no, ROUND(SUM(l.debit),2) d, ROUND(SUM(l.credit),2) c FROM journal_entries e JOIN journal_lines l ON l.entry_id = e.id GROUP BY e.id HAVING ABS(SUM(l.debit) - SUM(l.credit)) > 0.005');
  const stockDrift = q.all('SELECT s.product_id, s.warehouse_id, s.qty, ROUND(COALESCE((SELECT SUM(m.qty) FROM stock_movements m WHERE m.product_id = s.product_id AND m.warehouse_id = s.warehouse_id),0),3) moved FROM stock s WHERE ABS(s.qty - COALESCE((SELECT SUM(m.qty) FROM stock_movements m WHERE m.product_id = s.product_id AND m.warehouse_id = s.warehouse_id),0)) > 0.0005');
  const tb = q.get<{ d: number; c: number }>('SELECT ROUND(COALESCE(SUM(debit),0),2) d, ROUND(COALESCE(SUM(credit),0),2) c FROM journal_lines')!;
  const invGl = q.get<{ b: number }>('SELECT ROUND(COALESCE(SUM(debit - credit),0),2) b FROM journal_lines WHERE account_id = ?', sysAccount('inventory'))!.b;
  const invStock = q.get<{ v: number }>('SELECT ROUND(COALESCE(SUM(m.qty * m.unit_cost),0),2) v FROM stock_movements m')!.v;
  return { journals: { unbalanced, ok: unbalanced.length === 0 }, trialBalance: { ...tb, ok: Math.abs(tb.d - tb.c) < 0.005 }, stock: { drift: stockDrift, ok: stockDrift.length === 0 }, inventory: { gl: invGl, movementsAtCost: invStock } };
}));
