import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FilePlus2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTime, money } from '@/lib/format';
import { Badge, Card, DataTable, DateRange, PageHeader, SearchBox, Tabs, monthRange, useDebounced, type Range } from '@/components/ui';

export interface SaleRow { id: number; sale_no: string; channel: 'pos' | 'invoice'; date: string; created_at: string; customer_name: string; total: number; paid: number; due: number; returned_total: number; status: string; cashier: string; methods: string | null }

export function SaleStatus({ s }: { s: Pick<SaleRow, 'status' | 'due' | 'returned_total'> }) {
  if (s.status === 'cancelled') return <Badge tone="red">Cancelled</Badge>;
  return <span className="flex gap-1">{s.due > 0 ? <Badge tone="amber">Credit</Badge> : <Badge tone="green">Paid</Badge>}{s.returned_total > 0 && <Badge tone="gray">Returned</Badge>}</span>;
}

export function SalesList() {
  const [range, setRange] = useState<Range>(monthRange());
  const [tab, setTab] = useState<'all' | 'pos' | 'invoice' | 'credit' | 'cancelled'>('all');
  const [search, setSearch] = useState('');
  const deb = useDebounced(search);
  const nav = useNavigate();
  const { can } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ['sales', range, tab, deb],
    queryFn: () => api.get<{ rows: SaleRow[]; total: number; sum: number; due: number }>('/sales', {
      ...range, search: deb, pageSize: 200,
      channel: tab === 'pos' || tab === 'invoice' ? tab : undefined, status: tab === 'credit' ? 'credit' : tab === 'cancelled' ? 'cancelled' : undefined,
    }),
  });
  return (
    <div>
      <PageHeader title="Sales & receipts" subtitle={data ? `${data.total} documents · Rs ${money(data.sum)} billed · Rs ${money(data.due)} on credit` : ' '}
        actions={can('sales.invoice') && <button className="btn btn-primary" onClick={() => nav('/sales/invoice/new')}><FilePlus2 className="h-4 w-4" /> New sale invoice</button>} />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Tabs value={tab} onChange={setTab} items={[{ value: 'all', label: 'All' }, { value: 'pos', label: 'POS receipts' }, { value: 'invoice', label: 'Invoices' }, { value: 'credit', label: 'On credit' }, { value: 'cancelled', label: 'Cancelled' }]} />
        <SearchBox value={search} onChange={setSearch} placeholder="Receipt no. or customer" className="w-64" />
        <div className="ml-auto"><DateRange value={range} onChange={setRange} /></div>
      </div>
      <Card pad={false}>
        <DataTable rows={data?.rows} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => nav(`/sales/${r.id}`)} exportName="sales"
          columns={[
            { key: 'no', header: 'Document', cell: (r) => <span className="font-medium">{r.sale_no}</span>, value: (r) => r.sale_no },
            { key: 'type', header: 'Type', cell: (r) => (r.channel === 'pos' ? <Badge>POS</Badge> : <Badge tone="violet">Invoice</Badge>), value: (r) => r.channel },
            { key: 'date', header: 'Date & time', cell: (r) => <span className="text-ink-600">{dateTime(r.created_at)}</span>, value: (r) => r.created_at },
            { key: 'cust', header: 'Customer', cell: (r) => r.customer_name, value: (r) => r.customer_name },
            { key: 'by', header: 'By', cell: (r) => <span className="text-ink-500">{r.cashier}</span>, value: (r) => r.cashier },
            { key: 'pay', header: 'Paid by', cell: (r) => <span className="text-xs text-ink-500">{r.methods ?? '—'}</span>, value: (r) => r.methods ?? '' },
            { key: 'total', header: 'Total', num: true, cell: (r) => <span className="font-medium">{money(r.total)}</span>, value: (r) => r.total },
            { key: 'due', header: 'Credit', num: true, cell: (r) => (r.due > 0 ? <span className="text-amber-700">{money(r.due)}</span> : '—'), value: (r) => r.due },
            { key: 'status', header: 'Status', cell: (r) => <SaleStatus s={r} />, value: (r) => r.status },
          ]} />
      </Card>
    </div>
  );
}
