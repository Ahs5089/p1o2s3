import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { api } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { Badge, Card, DataTable, DateRange, PageHeader, monthRange, type Range } from '@/components/ui';

interface Row { id: number; opened_at: string; closed_at: string | null; opening_cash: number; expected_cash: number | null; counted_cash: number | null; variance: number | null; status: string; notes: string | null; cashier: string; branch: string; bills: number; total: number }

export function Registers() {
  const [range, setRange] = useState<Range>(monthRange());
  const { data, isLoading } = useQuery({ queryKey: ['registers', range], queryFn: () => api.get<Row[]>('/reports/register-sessions', range) });
  const short = data?.reduce((s, r) => s + (r.variance ?? 0), 0) ?? 0;
  return (
    <div>
      <PageHeader title="Register sessions" subtitle={`Opening, closing and cash variance per shift · net variance Rs ${money(short)}`} actions={<DateRange value={range} onChange={setRange} />} />
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id} exportName="register-sessions"
          columns={[
            { key: 'id', header: '#', cell: (r) => r.id, value: (r) => r.id },
            { key: 'cashier', header: 'Cashier', cell: (r) => <span className="font-medium">{r.cashier}</span>, value: (r) => r.cashier },
            { key: 'branch', header: 'Branch', cell: (r) => r.branch, value: (r) => r.branch },
            { key: 'open', header: 'Opened', cell: (r) => dateTime(r.opened_at), value: (r) => r.opened_at },
            { key: 'close', header: 'Closed', cell: (r) => (r.closed_at ? dateTime(r.closed_at) : <Badge tone="green">Open now</Badge>), value: (r) => r.closed_at },
            { key: 'bills', header: 'Bills', num: true, cell: (r) => r.bills, value: (r) => r.bills },
            { key: 'sales', header: 'Sales', num: true, cell: (r) => money(r.total), value: (r) => r.total },
            { key: 'float', header: 'Float', num: true, cell: (r) => money(r.opening_cash), value: (r) => r.opening_cash },
            { key: 'exp', header: 'Expected', num: true, cell: (r) => (r.expected_cash !== null ? money(r.expected_cash) : '—'), value: (r) => r.expected_cash },
            { key: 'count', header: 'Counted', num: true, cell: (r) => (r.counted_cash !== null ? money(r.counted_cash) : '—'), value: (r) => r.counted_cash },
            { key: 'var', header: 'Variance', num: true, cell: (r) => (r.variance === null ? '—' : <span className={r.variance === 0 ? 'text-emerald-700' : r.variance < 0 ? 'font-semibold text-red-600' : 'font-semibold text-amber-700'}>{money(r.variance, { sign: true })}</span>), value: (r) => r.variance },
            { key: 'p', header: '', cell: (r) => <button className="btn btn-ghost btn-sm" onClick={() => window.open(`/print/register/${r.id}`, '_blank', 'width=420,height=720')} aria-label="Print Z-report"><Printer className="h-4 w-4" /></button> },
          ]} />
      </Card>
    </div>
  );
}
