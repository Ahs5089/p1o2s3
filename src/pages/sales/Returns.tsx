import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { date, money } from '@/lib/format';
import { Badge, Card, DataTable, DateRange, PageHeader, monthRange, type Range } from '@/components/ui';
import { ReturnModal } from '../Pos';

interface Row { id: number; return_no: string; date: string; total: number; refund_mode: string; reason: string | null; sale_no: string; sale_id: number; customer_name: string; method: string | null; user: string }

export function Returns() {
  const [range, setRange] = useState<Range>(monthRange());
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const qc = useQueryClient();
  const { can } = useAuth();
  const { data, isLoading } = useQuery({ queryKey: ['returns', range], queryFn: () => api.get<Row[]>('/returns', range) });
  const total = data?.reduce((s, r) => s + r.total, 0) ?? 0;
  return (
    <div>
      <PageHeader title="Sale returns" subtitle={`${data?.length ?? 0} returns · Rs ${money(total)} refunded or credited`} actions={<>
        <DateRange value={range} onChange={setRange} />
        {can('pos.return') && <button className="btn btn-primary" onClick={() => setOpen(true)}><RotateCcw className="h-4 w-4" /> New return</button>}
      </>} />
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => nav(`/sales/${r.sale_id}`)} exportName="returns"
          columns={[
            { key: 'no', header: 'Return no.', cell: (r) => <span className="font-medium">{r.return_no}</span>, value: (r) => r.return_no },
            { key: 'date', header: 'Date', cell: (r) => date(r.date), value: (r) => r.date },
            { key: 'sale', header: 'Original sale', cell: (r) => r.sale_no, value: (r) => r.sale_no },
            { key: 'cust', header: 'Customer', cell: (r) => r.customer_name, value: (r) => r.customer_name },
            { key: 'mode', header: 'Settled as', cell: (r) => (r.refund_mode === 'credit_note' ? <Badge tone="violet">Credit note</Badge> : <Badge>{r.method}</Badge>), value: (r) => r.method ?? 'credit note' },
            { key: 'reason', className: 'wrap', header: 'Reason', cell: (r) => <span className="text-ink-500">{r.reason ?? '—'}</span>, value: (r) => r.reason },
            { key: 'by', header: 'By', cell: (r) => r.user, value: (r) => r.user },
            { key: 'amt', header: 'Amount', num: true, cell: (r) => <span className="font-medium">{money(r.total, { decimals: true })}</span>, value: (r) => r.total },
          ]} />
      </Card>
      {open && <ReturnModal onClose={() => setOpen(false)} onDone={() => { setOpen(false); qc.invalidateQueries({ queryKey: ['returns'] }); }} />}
    </div>
  );
}
