import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, ArrowRight, Banknote, Boxes, HandCoins, Receipt, ShoppingBag, TrendingUp, Undo2, Wallet } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { compact, dateShort, money, rs, time } from '@/lib/format';
import { Badge, Card, DateRange, Empty, ErrorState, Loading, PageHeader, Stat, monthRange, type Range } from '@/components/ui';

interface Dash {
  kpi: Record<string, number>;
  trend: { date: string; total: number; bills: number }[];
  methods: { name: string; kind: string; amount: number }[];
  topProducts: { id: number; name: string; qty: number; revenue: number; profit: number }[];
  byCategory: { name: string; revenue: number }[];
  cashiers: { name: string; bills: number; total: number }[];
  recent: { id: number; sale_no: string; channel: string; customer_name: string; total: number; due: number; status: string; created_at: string; cashier: string }[];
  liquidity: { name: string; balance: number }[];
  expenses: { name: string; amount: number }[];
}

const BLUE = '#2a78d6';
const axis = { fontSize: 11, fill: '#677285' };

function TipBox({ active, payload, label, fmt }: { active?: boolean; payload?: { value: number; payload: Record<string, unknown> }[]; label?: string; fmt?: (l: string) => string }) {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div className="rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs shadow-lg">
      <div className="font-medium text-ink-500">{fmt ? fmt(String(label)) : label}</div>
      <div className="mt-0.5 text-sm font-semibold text-ink-900">{rs(p.value)}</div>
      {'bills' in p.payload && <div className="text-ink-500">{String(p.payload.bills)} bills</div>}
    </div>
  );
}

function BarList({ rows, value, label }: { rows: { name: string; [k: string]: unknown }[]; value: (r: never) => number; label?: (r: never) => string }) {
  const max = Math.max(1, ...rows.map((r) => value(r as never)));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => {
        const v = value(r as never);
        return (
          <li key={r.name} className="group">
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate text-ink-700">{r.name}</span>
              <span className="shrink-0 font-semibold tabular-nums text-ink-900">{label ? label(r as never) : money(Math.round(v))}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-ink-100">
              <div className="h-full rounded-full" style={{ width: `${Math.max(2, (v / max) * 100)}%`, background: BLUE }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function Dashboard() {
  const [range, setRange] = useState<Range>(monthRange());
  const [branch, setBranch] = useState<string>('');
  const { me, can } = useAuth();
  const nav = useNavigate();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['dashboard', range, branch],
    queryFn: () => api.get<Dash>('/dashboard', { ...range, branch: branch || undefined }),
  });
  const k = data?.kpi;
  const trend = k && k.prevBilled > 0 ? ((k.billed - k.prevBilled) / k.prevBilled) * 100 : null;
  const owner = me?.user.home_branch_id === null;

  return (
    <div>
      <PageHeader
        title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${me?.user.name.split(' ')[0]}`}
        subtitle="Live figures from the ledger and stock — every number here matches the reports."
        actions={<>
          {owner && me && me.branches.length > 1 && (
            <select className="input h-8 w-auto text-xs" value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch">
              <option value="">Current branch</option>
              <option value="all">All branches</option>
              {me.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
          <DateRange value={range} onChange={setRange} />
        </>}
      />
      {isLoading ? <Loading /> : error ? <ErrorState error={error} retry={refetch} /> : data && k && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Sales billed" value={`Rs ${compact(k.billed)}`} icon={<ShoppingBag className="h-4 w-4" />} trend={trend} sub={<span>{k.bills} bills · avg Rs {compact(k.avgBill)}</span>} />
            <Stat label="Gross profit" tone="green" value={`Rs ${compact(k.grossProfit)}`} icon={<TrendingUp className="h-4 w-4" />} sub={<span>{k.margin}% margin on net sales</span>} />
            <Stat label="Net profit" tone={k.netProfit >= 0 ? 'green' : 'red'} value={`Rs ${compact(k.netProfit)}`} icon={<Banknote className="h-4 w-4" />} sub={<span>after Rs {compact(k.expenses)} expenses</span>} />
            <Stat label="Returns & discounts" tone="amber" value={`Rs ${compact(k.returns + k.discounts)}`} icon={<Undo2 className="h-4 w-4" />} sub={<span>{k.returnsCount} returns · Rs {compact(k.discounts)} discounts</span>} />
            <Stat label="Receivables (udhaar)" tone="violet" value={`Rs ${compact(k.receivables)}`} icon={<HandCoins className="h-4 w-4" />} sub={<Link to="/reports?tab=receivables" className="text-brand-600 hover:underline">Aging →</Link>} />
            <Stat label="Payables to vendors" tone="gray" value={`Rs ${compact(k.payables)}`} icon={<Receipt className="h-4 w-4" />} sub={<Link to="/reports?tab=payables" className="text-brand-600 hover:underline">Aging →</Link>} />
            <Stat label="Stock value (at cost)" tone="blue" value={`Rs ${compact(k.stockValue)}`} icon={<Boxes className="h-4 w-4" />} sub={<span>{k.skus} active SKUs</span>} />
            <Stat label="Stock alerts" tone={k.lowStock + k.outOfStock > 0 ? 'red' : 'green'} value={k.lowStock + k.outOfStock} icon={<AlertTriangle className="h-4 w-4" />}
              sub={<Link to="/inventory/stock?filter=low" className="text-brand-600 hover:underline">{k.lowStock} low · {k.outOfStock} out →</Link>} />
          </div>

          <div className="grid gap-5 xl:grid-cols-3">
            <Card title="Daily sales" className="xl:col-span-2" actions={<span className="text-xs text-ink-500">Rs per day, posted sales</span>}>
              {data.trend.length ? (
                <div className="h-64">
                  <ResponsiveContainer>
                    <AreaChart data={data.trend} margin={{ left: 0, right: 8, top: 8 }}>
                      <defs><linearGradient id="g1" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={BLUE} stopOpacity={0.18} /><stop offset="100%" stopColor={BLUE} stopOpacity={0} /></linearGradient></defs>
                      <CartesianGrid stroke="#eef0f4" vertical={false} />
                      <XAxis dataKey="date" tickFormatter={dateShort} tick={axis} tickLine={false} axisLine={{ stroke: '#dde1e8' }} minTickGap={24} />
                      <YAxis tickFormatter={(v) => compact(v)} tick={axis} tickLine={false} axisLine={false} width={48} />
                      <Tooltip content={<TipBox fmt={dateShort} />} cursor={{ stroke: '#8f99a8', strokeDasharray: '3 3' }} />
                      <Area type="monotone" dataKey="total" stroke={BLUE} strokeWidth={2} fill="url(#g1)" activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : <Empty title="No sales in this period" />}
            </Card>
            <Card title="How customers paid">
              {data.methods.length ? <BarList rows={data.methods} value={(r: { amount: number }) => r.amount} /> : <Empty title="No payments yet" />}
            </Card>
          </div>

          <div className="grid gap-5 xl:grid-cols-3">
            <Card title="Top products by revenue" className="xl:col-span-2" pad={false}>
              {data.topProducts.length ? (
                <table className="table">
                  <thead><tr><th>Product</th><th className="num">Qty sold</th><th className="num">Revenue</th><th className="num">Gross profit</th></tr></thead>
                  <tbody>{data.topProducts.map((p) => (
                    <tr key={p.id} className="clickable" onClick={() => nav(`/products/${p.id}`)}>
                      <td className="font-medium">{p.name}</td><td className="num">{money(p.qty)}</td><td className="num">{money(p.revenue)}</td>
                      <td className="num"><span className={p.profit >= 0 ? 'text-emerald-700' : 'text-red-600'}>{money(p.profit)}</span></td>
                    </tr>
                  ))}</tbody>
                </table>
              ) : <Empty title="No product sales yet" />}
            </Card>
            <Card title="Sales by category">
              {data.byCategory.length ? (
                <div className="h-56">
                  <ResponsiveContainer>
                    <BarChart data={data.byCategory} layout="vertical" margin={{ left: 8, right: 16 }}>
                      <XAxis type="number" hide />
                      <YAxis type="category" dataKey="name" tick={axis} width={92} tickLine={false} axisLine={false} />
                      <Tooltip content={<TipBox />} cursor={{ fill: '#f7f8fa' }} />
                      <Bar dataKey="revenue" fill={BLUE} radius={[0, 4, 4, 0]} barSize={14} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <Empty title="No sales yet" />}
            </Card>
          </div>

          <div className="grid gap-5 xl:grid-cols-3">
            <Card title="Recent sales" className="xl:col-span-2" pad={false} actions={can('sales.view') && <Link to="/sales" className="flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline">All sales <ArrowRight className="h-3 w-3" /></Link>}>
              <table className="table">
                <thead><tr><th>Receipt</th><th>Customer</th><th>By</th><th>Time</th><th className="num">Total</th></tr></thead>
                <tbody>{data.recent.map((s) => (
                  <tr key={s.id} className="clickable" onClick={() => nav(`/sales/${s.id}`)}>
                    <td><span className="font-medium">{s.sale_no}</span> {s.channel === 'invoice' && <Badge tone="violet">Invoice</Badge>} {s.status === 'cancelled' && <Badge tone="red">Cancelled</Badge>}</td>
                    <td className="max-w-[12rem] truncate">{s.customer_name}{s.due > 0 && <Badge tone="amber" className="ml-1">Credit</Badge>}</td>
                    <td className="text-ink-500">{s.cashier}</td>
                    <td className="text-ink-500">{dateShort(s.created_at)} {time(s.created_at)}</td>
                    <td className="num font-medium">{money(s.total)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </Card>
            <div className="space-y-5">
              <Card title="Cash & bank balances" actions={<Wallet className="h-4 w-4 text-ink-400" />}>
                <ul className="divide-y divide-ink-100 text-sm">
                  {data.liquidity.map((l) => <li key={l.name} className="flex justify-between py-1.5"><span className="text-ink-600">{l.name}</span><span className="font-semibold tabular-nums">{money(l.balance)}</span></li>)}
                </ul>
              </Card>
              <Card title="Sales by cashier">
                {data.cashiers.length ? <BarList rows={data.cashiers} value={(r: { total: number }) => r.total} label={(r: { total: number; bills: number }) => `${compact(r.total)} · ${r.bills}`} /> : <Empty title="No sales" />}
              </Card>
              {data.expenses.length > 0 && (
                <Card title="Expenses this period">
                  <BarList rows={data.expenses.slice(0, 6)} value={(r: { amount: number }) => r.amount} />
                </Card>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
