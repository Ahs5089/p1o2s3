import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Printer, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { date, money, todayLocal } from '@/lib/format';
import { Card, cx, DataTable, DateRange, Input, Loading, PageHeader, monthRange, type Range } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
const PrintBtn = () => <button className="btn btn-secondary no-print" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</button>;
const Balanced = ({ ok, label }: { ok: boolean; label: string }) => (
  <div className={cx('mb-4 flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium', ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700')}>{ok ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}{label}</div>
);

export function TrialBalance() {
  const [asOf, setAsOf] = useState(todayLocal());
  const { data, isLoading } = useQuery({ queryKey: ['tb', asOf], queryFn: () => api.get<any>('/statements/trial-balance', { to: asOf }) });
  return (
    <div>
      <PageHeader title="Trial balance" subtitle={`As of ${date(asOf)}`} actions={<><Input type="date" className="w-40" value={asOf} onChange={(e) => setAsOf(e.target.value)} /><PrintBtn /></>} />
      {isLoading || !data ? <Loading /> : <>
        <Balanced ok={data.balanced} label={data.balanced ? 'Debits equal credits — the books balance.' : 'Out of balance — investigate immediately.'} />
        <Card pad={false}>
          <DataTable rows={data.rows} rowKey={(r: any) => r.id} exportName="trial-balance"
            columns={[
              { key: 'code', header: 'Code', cell: (r: any) => <span className="text-ink-500">{r.code}</span>, value: (r: any) => r.code },
              { key: 'name', header: 'Account', cell: (r: any) => <Link className="hover:text-brand-700 hover:underline" to={`/accounting/ledger?account=${r.id}`}>{r.name}</Link>, value: (r: any) => r.name },
              { key: 'type', header: 'Type', cell: (r: any) => <span className="capitalize text-ink-500">{r.type}</span>, value: (r: any) => r.type },
              { key: 'dr', header: 'Debit', num: true, cell: (r: any) => (r.debit ? money(r.debit, { decimals: true }) : ''), value: (r: any) => r.debit, footer: money(data.totals.debit, { decimals: true }) },
              { key: 'cr', header: 'Credit', num: true, cell: (r: any) => (r.credit ? money(r.credit, { decimals: true }) : ''), value: (r: any) => r.credit, footer: money(data.totals.credit, { decimals: true }) },
            ]} />
        </Card>
      </>}
    </div>
  );
}

function Row({ label, value, bold, indent, neg, border }: { label: ReactNode; value: number; bold?: boolean; indent?: boolean; neg?: boolean; border?: boolean }) {
  return (
    <div className={cx('flex justify-between py-1.5 text-sm', bold && 'font-semibold', indent && 'pl-5 text-ink-600', border && 'mt-1 border-t border-ink-200 pt-2')}>
      <span>{label}</span><span className="tabular-nums">{neg && value ? `(${money(value, { decimals: true })})` : money(value, { decimals: true })}</span>
    </div>
  );
}

export function ProfitLoss() {
  const [range, setRange] = useState<Range>(monthRange());
  const { data: d, isLoading } = useQuery({ queryKey: ['pl', range], queryFn: () => api.get<any>('/statements/profit-loss', range) });
  return (
    <div>
      <PageHeader title="Profit & loss" subtitle={`${date(range.from)} – ${date(range.to)} · all branches`} actions={<><DateRange value={range} onChange={setRange} /><PrintBtn /></>} />
      {isLoading || !d ? <Loading /> : (
        <Card className="max-w-3xl">
          <div className="text-xs font-semibold uppercase tracking-wide text-ink-500">Revenue</div>
          <Row label="Gross sales" value={d.gross} indent />
          <Row label="Less: sale returns" value={d.returns} indent neg />
          <Row label="Less: discounts allowed" value={d.discounts} indent neg />
          <Row label="Net sales" value={d.netSales} bold border />
          <Row label="Cost of goods sold" value={d.cogs} indent neg />
          {d.adjustments !== 0 && <Row label="Inventory adjustments (shrinkage)" value={d.adjustments} indent neg />}
          <Row label={<span>Gross profit <span className="font-normal text-ink-500">· {d.margin}% margin</span></span>} value={d.grossProfit} bold border />
          {d.otherIncome.length > 0 && <><div className="mt-4 text-xs font-semibold uppercase tracking-wide text-ink-500">Other income</div>{d.otherIncome.map((r: any) => <Row key={r.code} label={r.name} value={r.amount} indent />)}</>}
          <div className="mt-4 text-xs font-semibold uppercase tracking-wide text-ink-500">Operating expenses</div>
          {d.expenses.map((r: any) => <Row key={r.code} label={r.name} value={r.amount} indent />)}
          <Row label="Total expenses" value={d.totalExpenses} bold border />
          <div className={cx('mt-4 flex justify-between rounded-lg px-4 py-3 text-lg font-semibold', d.netProfit >= 0 ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-800')}>
            <span>Net {d.netProfit >= 0 ? 'profit' : 'loss'}</span><span className="tabular-nums">Rs {money(d.netProfit, { decimals: true })}</span>
          </div>
        </Card>
      )}
    </div>
  );
}

export function BalanceSheet() {
  const [asOf, setAsOf] = useState(todayLocal());
  const { data: d, isLoading } = useQuery({ queryKey: ['bs', asOf], queryFn: () => api.get<any>('/statements/balance-sheet', { to: asOf }) });
  const Section = ({ title, rows, total }: { title: string; rows: any[]; total: number }) => (
    <div className="mb-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-ink-500">{title}</div>
      {rows.map((r) => <Row key={r.code + r.name} label={<span><span className="mr-2 text-ink-400">{r.code}</span>{r.name}</span>} value={r.amount} indent />)}
      <Row label={`Total ${title.toLowerCase()}`} value={total} bold border />
    </div>
  );
  return (
    <div>
      <PageHeader title="Balance sheet" subtitle={`As of ${date(asOf)}`} actions={<><Input type="date" className="w-40" value={asOf} onChange={(e) => setAsOf(e.target.value)} /><PrintBtn /></>} />
      {isLoading || !d ? <Loading /> : <>
        <Balanced ok={d.balanced} label={d.balanced ? `Assets (Rs ${money(d.totals.assets)}) = Liabilities + Equity (Rs ${money(d.totals.liabilitiesAndEquity)})` : 'Balance sheet does not balance'} />
        <div className="grid gap-5 lg:grid-cols-2">
          <Card><Section title="Assets" rows={d.assets} total={d.totals.assets} /></Card>
          <Card>
            <Section title="Liabilities" rows={d.liabilities} total={d.totals.liabilities} />
            <Section title="Equity" rows={d.equity} total={d.totals.equity} />
            <Row label="Liabilities + equity" value={d.totals.liabilitiesAndEquity} bold border />
          </Card>
        </div>
      </>}
    </div>
  );
}
