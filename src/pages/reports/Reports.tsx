import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { date, money, qty as fq } from '@/lib/format';
import { Badge, Card, DataTable, DateRange, PageHeader, cx, monthRange, type Range } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
const REPORTS = [
  { key: 'daily', label: 'Daily sales summary', group: 'Sales', ranged: true },
  { key: 'category', label: 'Sales by category', group: 'Sales', ranged: true },
  { key: 'products', label: 'Product performance', group: 'Sales', ranged: true },
  { key: 'tax', label: 'Sales tax & AIT register', group: 'Sales', ranged: true },
  { key: 'receivables', label: 'Receivables aging', group: 'Parties' },
  { key: 'payables', label: 'Payables aging', group: 'Parties' },
] as const;
type Key = (typeof REPORTS)[number]['key'];

const MORE = [['Register sessions', '/sales/registers'], ['Stock levels & valuation', '/inventory/stock'], ['Stock ledger', '/inventory/ledger'], ['Profit & loss', '/accounting/profit-loss'], ['Balance sheet', '/accounting/balance-sheet'], ['Trial balance', '/accounting/trial-balance']] as const;
const sum = (rows: any[] | undefined, k: string) => money(rows?.reduce((s, r) => s + Number(r[k] ?? 0), 0) ?? 0);

export function Reports() {
  const [sp, setSp] = useSearchParams();
  const key = (sp.get('tab') as Key) ?? 'daily';
  const report = REPORTS.find((r) => r.key === key) ?? REPORTS[0];
  const [range, setRange] = useState<Range>(monthRange());
  const [branch, setBranch] = useState('');
  const { me } = useAuth();
  const nav = useNavigate();
  const url = { daily: '/reports/daily-sales', category: '/reports/sales-by-category', products: '/reports/product-performance', tax: '/reports/tax', receivables: '/reports/receivables-aging', payables: '/reports/payables-aging' }[key];
  const { data, isLoading } = useQuery({ queryKey: ['report', key, range, branch], queryFn: () => api.get<any>(url, { ...range, branch: branch || undefined }) });
  const rows: any[] | undefined = Array.isArray(data) ? data : data?.rows;

  return (
    <div className="grid gap-5 lg:grid-cols-[14rem_1fr]">
      <label className="no-print block lg:hidden">
        <span className="label">Report</span>
        <select className="input h-10" value={key} aria-label="Choose report" onChange={(e) => (e.target.value.startsWith('/') ? nav(e.target.value) : setSp({ tab: e.target.value }))}>
          {['Sales', 'Parties'].map((g) => <optgroup key={g} label={g}>{REPORTS.filter((r) => r.group === g).map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</optgroup>)}
          <optgroup label="More">{MORE.map(([l, to]) => <option key={to} value={to}>{l}</option>)}</optgroup>
        </select>
      </label>
      <nav className="no-print hidden space-y-4 lg:block" aria-label="Reports">
        {['Sales', 'Parties'].map((g) => (
          <div key={g}>
            <div className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-ink-500">{g}</div>
            {REPORTS.filter((r) => r.group === g).map((r) => (
              <button key={r.key} onClick={() => setSp({ tab: r.key })} className={cx('block w-full rounded-md px-2.5 py-1.5 text-left text-sm', r.key === key ? 'bg-brand-50 font-medium text-brand-800' : 'text-ink-700 hover:bg-ink-100')}>{r.label}</button>
            ))}
          </div>
        ))}
        <div>
          <div className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-ink-500">More</div>
          {MORE.map(([l, to]) => (
            <button key={to} onClick={() => nav(to)} className="block w-full rounded-md px-2.5 py-1.5 text-left text-sm text-ink-700 hover:bg-ink-100">{l} →</button>
          ))}
        </div>
      </nav>
      <div className="min-w-0">
        <PageHeader title={report.label} subtitle={'ranged' in report ? `${date(range.from)} – ${date(range.to)}` : 'Open balances today, oldest bills settled first (FIFO)'} actions={<>
          {'ranged' in report && me?.user.home_branch_id === null && me.branches.length > 1 && (
            <select className="input h-8 w-auto text-xs" value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch"><option value="">Current branch</option><option value="all">All branches</option>{me.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          )}
          {'ranged' in report && <DateRange value={range} onChange={setRange} />}
          <button className="btn btn-secondary no-print" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</button>
        </>} />
        <Card pad={false}>
          {key === 'daily' && <DataTable rows={rows} loading={isLoading} rowKey={(r) => r.date} exportName="daily-sales" columns={[
            { key: 'date', header: 'Date', cell: (r) => date(r.date), value: (r) => r.date },
            { key: 'bills', header: 'Bills', num: true, cell: (r) => r.bills, value: (r) => r.bills, footer: sum(rows, 'bills') },
            { key: 'gross', header: 'Gross', num: true, cell: (r) => money(r.gross), value: (r) => r.gross, footer: sum(rows, 'gross') },
            { key: 'disc', header: 'Discounts', num: true, cell: (r) => money(r.discount), value: (r) => r.discount, footer: sum(rows, 'discount') },
            { key: 'tax', header: 'Tax', num: true, cell: (r) => money(r.tax), value: (r) => r.tax, footer: sum(rows, 'tax') },
            { key: 'total', header: 'Billed', num: true, cell: (r) => money(r.total), value: (r) => r.total, footer: sum(rows, 'total') },
            { key: 'ret', header: 'Returns', num: true, cell: (r) => money(r.returns), value: (r) => r.returns, footer: sum(rows, 'returns') },
            { key: 'net', header: 'Net', num: true, cell: (r) => <b>{money(r.net)}</b>, value: (r) => r.net, footer: sum(rows, 'net') },
            { key: 'credit', header: 'On credit', num: true, cell: (r) => money(r.credit), value: (r) => r.credit, footer: sum(rows, 'credit') },
            { key: 'cogs', header: 'Cost of goods', num: true, cell: (r) => money(r.cogs), value: (r) => r.cogs, footer: sum(rows, 'cogs') },
          ]} />}
          {key === 'category' && <DataTable rows={rows} loading={isLoading} rowKey={(r) => `${r.category}-${r.subcategory}`} exportName="sales-by-category" columns={[
            { key: 'cat', header: 'Category', cell: (r) => <span className="font-medium">{r.category}</span>, value: (r) => r.category },
            { key: 'sub', header: 'Subcategory', cell: (r) => r.subcategory, value: (r) => r.subcategory },
            { key: 'qty', header: 'Qty sold', num: true, cell: (r) => fq(r.qty), value: (r) => r.qty },
            { key: 'rev', header: 'Net revenue', num: true, cell: (r) => money(r.revenue), value: (r) => r.revenue, footer: sum(rows, 'revenue') },
            { key: 'cost', header: 'Cost', num: true, cell: (r) => money(r.cost), value: (r) => r.cost, footer: sum(rows, 'cost') },
            { key: 'gp', header: 'Gross profit', num: true, cell: (r) => money(r.revenue - r.cost), value: (r) => r.revenue - r.cost },
            { key: 'm', header: 'Margin', num: true, cell: (r) => (r.revenue ? `${(((r.revenue - r.cost) / r.revenue) * 100).toFixed(1)}%` : '—'), value: (r) => (r.revenue ? (r.revenue - r.cost) / r.revenue : 0) },
          ]} />}
          {key === 'products' && <DataTable rows={rows} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => nav(`/products/${r.id}`)} exportName="product-performance" columns={[
            { key: 'sku', header: 'SKU', cell: (r) => <span className="text-ink-500">{r.sku}</span>, value: (r) => r.sku },
            { key: 'name', header: 'Product', cell: (r) => <span className="font-medium">{r.name}</span>, value: (r) => r.name },
            { key: 'cat', header: 'Category', cell: (r) => r.category, value: (r) => r.category },
            { key: 'qty', header: 'Qty sold', num: true, cell: (r) => fq(r.qty), value: (r) => r.qty },
            { key: 'rev', header: 'Revenue', num: true, cell: (r) => money(r.revenue), value: (r) => r.revenue, footer: sum(rows, 'revenue') },
            { key: 'profit', header: 'Gross profit', num: true, cell: (r) => <span className={r.profit < 0 ? 'text-red-600' : ''}>{money(r.profit)}</span>, value: (r) => r.profit, footer: sum(rows, 'profit') },
            { key: 'stock', header: 'In stock', num: true, cell: (r) => fq(r.stock), value: (r) => r.stock },
            { key: 'cover', header: 'Days of cover', num: true, cell: (r) => { const days = Math.max(1, (Date.parse(range.to) - Date.parse(range.from)) / 864e5 + 1); const perDay = r.qty / days; return perDay > 0 ? Math.round(r.stock / perDay) : '—'; } },
          ]} />}
          {key === 'tax' && <DataTable rows={rows} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => nav(`/sales/${r.id}`)} exportName="tax-register" columns={[
            { key: 'no', header: 'Invoice', cell: (r) => <span className="font-medium">{r.sale_no}</span>, value: (r) => r.sale_no },
            { key: 'date', header: 'Date', cell: (r) => date(r.date), value: (r) => r.date },
            { key: 'cust', header: 'Customer', cell: (r) => r.customer_name, value: (r) => r.customer_name },
            { key: 'st', header: 'Status', cell: (r) => <span className="flex gap-1"><Badge>{r.gst_status}</Badge><Badge>{r.filer_status?.replace('_', '-')}</Badge></span>, value: (r) => `${r.gst_status}/${r.filer_status}` },
            { key: 'taxable', header: 'Taxable value', num: true, cell: (r) => money(r.taxable, { decimals: true }), value: (r) => r.taxable, footer: sum(rows, 'taxable') },
            { key: 'gst', header: 'Sales tax', num: true, cell: (r) => money(r.tax_total, { decimals: true }), value: (r) => r.tax_total, footer: sum(rows, 'tax_total') },
            { key: 'ait', header: 'AIT', num: true, cell: (r) => money(r.ait_total, { decimals: true }), value: (r) => r.ait_total, footer: sum(rows, 'ait_total') },
            { key: 'total', header: 'Invoice total', num: true, cell: (r) => money(r.total, { decimals: true }), value: (r) => r.total, footer: sum(rows, 'total') },
          ]} />}
          {(key === 'receivables' || key === 'payables') && <DataTable rows={rows} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => nav(`/${key === 'receivables' ? 'customers' : 'vendors'}/${r.id}`)} exportName={`${key}-aging`} columns={[
            { key: 'name', header: key === 'receivables' ? 'Customer' : 'Vendor', cell: (r) => <div><div className="font-medium">{r.name}</div><div className="text-xs text-ink-500">{r.code} · {r.phone}</div></div>, value: (r) => r.name },
            { key: 'b0', header: '0–30 days', num: true, cell: (r) => (r.b0 ? money(r.b0) : '—'), value: (r) => r.b0, footer: money(data?.totals?.b0) },
            { key: 'b30', header: '31–60', num: true, cell: (r) => (r.b30 ? <span className="text-amber-700">{money(r.b30)}</span> : '—'), value: (r) => r.b30, footer: money(data?.totals?.b30) },
            { key: 'b60', header: '61–90', num: true, cell: (r) => (r.b60 ? <span className="text-orange-700">{money(r.b60)}</span> : '—'), value: (r) => r.b60, footer: money(data?.totals?.b60) },
            { key: 'b90', header: '90+', num: true, cell: (r) => (r.b90 ? <span className="font-semibold text-red-600">{money(r.b90)}</span> : '—'), value: (r) => r.b90, footer: money(data?.totals?.b90) },
            { key: 'adv', header: 'Advance', num: true, cell: (r) => (r.advance ? money(-r.advance) : '—'), value: (r) => -r.advance },
            { key: 'total', header: 'Total due', num: true, cell: (r) => <b>{money(r.total)}</b>, value: (r) => r.total, footer: money(data?.totals?.total) },
            ...(key === 'receivables' ? [{ key: 'limit', header: 'Credit limit', num: true, cell: (r: any) => (r.credit_limit ? <span className={r.total > r.credit_limit ? 'font-semibold text-red-600' : ''}>{money(r.credit_limit)}</span> : '—'), value: (r: any) => r.credit_limit }] : []),
          ]} />}
        </Card>
      </div>
    </div>
  );
}
