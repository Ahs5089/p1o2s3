import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Printer, Undo2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useLookups } from '@/lib/hooks';
import { date, money, qty as fq, shiftDate, todayLocal } from '@/lib/format';
import { Badge, Card, DataTable, DateRange, ErrorState, Field, Input, KeyVal, Loading, Modal, NumberInput, PageHeader, Select, Spinner, Toggle, monthRange, useToast, type Range } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Send goods back to the vendor against one GRN. */
export function PurchaseReturnModal({ grn, onClose, onDone }: { grn: any; onClose: () => void; onDone: (id: number) => void }) {
  const { data: lk } = useLookups();
  const toast = useToast();
  const qc = useQueryClient();
  const open = grn.items.filter((i: any) => i.qty - i.returned_qty > 0.0005);
  const [qtys, setQtys] = useState<Record<number, number>>({});
  const [retDate, setRetDate] = useState(todayLocal());
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState(false);
  const [methodId, setMethodId] = useState<number | ''>('');
  const [amount, setAmount] = useState(0);
  const [busy, setBusy] = useState(false);
  const billed = grn.status === 'invoiced';
  const total = r2(open.reduce((s: number, i: any) => s + (qtys[i.id] ?? 0) * i.unit_cost, 0));
  const method = methodId || lk?.paymentMethods.find((m) => m.kind === 'cash')?.id || lk?.paymentMethods[0]?.id;
  const valid = total > 0 && (!refund || (amount > 0 && amount <= total + 0.004 && !!method));

  return (
    <Modal open onClose={onClose} size="xl" title={`Return to ${grn.vendor}`} subtitle={`Against ${grn.grn_no} · goods leave ${grn.warehouse} at the received cost`} footer={<>
      <div className="mr-auto text-sm text-ink-600">Return value <b className="text-ink-900">Rs {money(total, { decimals: true })}</b></div>
      <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn btn-danger" disabled={busy || !valid} onClick={async () => {
        setBusy(true);
        try {
          const r = await api.post<{ id: number; prNo: string }>('/purchase-returns', {
            grnId: grn.id, date: retDate, reason: reason || null,
            items: open.filter((i: any) => (qtys[i.id] ?? 0) > 0).map((i: any) => ({ grnItemId: i.id, qty: qtys[i.id] })),
            refund: refund ? { methodId: Number(method), amount } : null,
          });
          toast.success(`${r.prNo} posted`, billed ? 'Debit note raised on the vendor account.' : 'The vendor bill for this GRN will be lower.');
          qc.invalidateQueries({ queryKey: ['grn'] });
          onDone(r.id);
        } catch (e) { toast.error(e); } finally { setBusy(false); }
      }}>{busy ? <Spinner /> : <Undo2 className="h-4 w-4" />}Post return</button>
    </>}>
      <div className="mb-3 rounded-lg bg-ink-50 p-3 text-sm text-ink-700">
        {billed
          ? 'This GRN is already billed, so the return is posted as a debit note: the amount you owe this vendor goes down.'
          : 'No vendor bill has been entered for this GRN yet, so the bill will be raised net of what you return here.'}
      </div>
      <div className="overflow-x-auto rounded-lg border border-ink-200">
      <table className="table">
        <thead><tr><th>Item</th><th className="num">Received</th><th className="num">Already returned</th><th className="num">Unit cost</th><th className="num">Return qty</th><th className="num">Value</th></tr></thead>
        <tbody>{open.map((i: any) => {
          const left = Math.round((i.qty - i.returned_qty) * 1000) / 1000;
          return (
            <tr key={i.id}>
              <td><div className="font-medium">{i.name}</div><div className="text-xs text-ink-500">{i.sku}</div></td>
              <td className="num">{fq(i.qty)} {i.uom}</td>
              <td className="num">{i.returned_qty > 0 ? fq(i.returned_qty) : '—'}</td>
              <td className="num">{money(i.unit_cost, { decimals: true })}</td>
              <td className="num"><NumberInput className="w-24 text-right" value={qtys[i.id] ?? 0} min={0} max={left} onChange={(v) => setQtys((s) => ({ ...s, [i.id]: Math.min(Math.max(0, v || 0), left) }))} />
                <button type="button" className="mt-0.5 text-[11px] text-brand-700 hover:underline" onClick={() => setQtys((s) => ({ ...s, [i.id]: left }))}>All {fq(left)}</button></td>
              <td className="num font-medium">{money((qtys[i.id] ?? 0) * i.unit_cost, { decimals: true })}</td>
            </tr>
          );
        })}</tbody>
      </table>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <Field label="Return date"><Input type="date" value={retDate} min={grn.date} max={todayLocal()} onChange={(e) => setRetDate(e.target.value)} /></Field>
        <Field label="Reason" className="md:col-span-2"><Input value={reason} maxLength={300} placeholder="Damaged, expired, wrong item…" onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
      {billed && (
        <div className="mt-4 rounded-lg border border-ink-200 p-3">
          <Toggle checked={refund} onChange={(v) => { setRefund(v); if (v) setAmount(total); }} label="Vendor refunded money now" hint="Leave off if the vendor will adjust it against future bills." />
          {refund && lk && (
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <Field label="Received into"><Select value={method ?? ''} onChange={(e) => setMethodId(Number(e.target.value))}>{lk.paymentMethods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
              <Field label="Amount" hint={`Up to Rs ${money(total, { decimals: true })}`}><NumberInput className="text-right" value={amount} min={0} max={total} onChange={setAmount} /></Field>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

export function PurchaseReturns() {
  const [range, setRange] = useState<Range>({ ...monthRange(), from: shiftDate(todayLocal(), -89) });
  const nav = useNavigate();
  const { data, isLoading } = useQuery({ queryKey: ['purchase-returns', range], queryFn: () => api.get<any[]>('/purchase-returns', range) });
  return (
    <div>
      <PageHeader title="Purchase returns" subtitle="Goods sent back to vendors. Start a return from the GRN the goods came in on." actions={<>
        <DateRange value={range} onChange={setRange} />
        <Link className="btn btn-secondary" to="/purchasing/grns"><Undo2 className="h-4 w-4" /> Pick a GRN</Link>
      </>} />
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => nav(`/purchasing/returns/${r.id}`)} exportName="purchase-returns"
          empty="No purchase returns in this period."
          columns={[
            { key: 'no', header: 'Return', cell: (r) => <span className="font-medium">{r.pr_no}</span>, value: (r) => r.pr_no },
            { key: 'date', header: 'Date', cell: (r) => date(r.date), value: (r) => r.date },
            { key: 'vendor', header: 'Vendor', cell: (r) => r.vendor, value: (r) => r.vendor },
            { key: 'grn', header: 'GRN', cell: (r) => r.grn_no, value: (r) => r.grn_no },
            { key: 'type', header: 'Settled', cell: (r) => r.settled_against === 'payable' ? <Badge tone="blue">Debit note</Badge> : <Badge tone="gray">Before bill</Badge>, value: (r) => r.settled_against },
            { key: 'reason', header: 'Reason', className: 'wrap', cell: (r) => r.reason ?? '—', value: (r) => r.reason },
            { key: 'refund', header: 'Refunded', num: true, cell: (r) => (r.refund_amount ? money(r.refund_amount) : '—'), value: (r) => r.refund_amount },
            { key: 'total', header: 'Value', num: true, cell: (r) => <span className="font-medium">{money(r.total)}</span>, value: (r) => r.total, footer: data?.length ? money(data.reduce((t, x) => t + x.total, 0)) : undefined },
          ]} />
      </Card>
    </div>
  );
}

export function PurchaseReturnDetail() {
  const { id } = useParams();
  const { data: r, isLoading, error, refetch } = useQuery({ queryKey: ['purchase-return', id], queryFn: () => api.get<any>(`/purchase-returns/${id}`) });
  if (isLoading) return <Loading />;
  if (error || !r) return <ErrorState error={error} retry={refetch} />;
  return (
    <div>
      <PageHeader title={<span className="flex items-center gap-2">{r.pr_no} {r.settled_against === 'payable' ? <Badge tone="blue">Debit note</Badge> : <Badge tone="gray">Returned before bill</Badge>}</span>} subtitle={`${r.vendor} · ${date(r.date)} · from ${r.warehouse}`} actions={<>
        <button className="btn btn-secondary" onClick={() => window.open(`/print/pr/${r.id}`, '_blank', 'width=900,height=1000')}><Printer className="h-4 w-4" /> Print</button>
        <Link className="btn btn-secondary" to={`/vendors/${r.vendor_id}`}>Vendor account</Link>
      </>} />
      <div className="grid gap-5 xl:grid-cols-3">
        <Card pad={false} className="xl:col-span-2">
          <table className="table">
            <thead><tr><th>Item</th><th className="num">Qty returned</th><th className="num">Unit cost</th><th className="num">Value</th></tr></thead>
            <tbody>{r.items.map((i: any) => <tr key={i.id}><td><div className="font-medium">{i.name}</div><div className="text-xs text-ink-500">{i.sku}</div></td><td className="num">{fq(i.qty)} {i.uom}</td><td className="num">{money(i.unit_cost, { decimals: true })}</td><td className="num font-medium">{money(i.qty * i.unit_cost, { decimals: true })}</td></tr>)}</tbody>
            <tfoot><tr className="bg-ink-50 font-semibold"><td colSpan={3} className="px-3 py-2.5 text-right">Total</td><td className="num px-3">Rs {money(r.total, { decimals: true })}</td></tr></tfoot>
          </table>
        </Card>
        <Card title="Details"><KeyVal cols={1} items={[
          ['GRN', <Link className="text-brand-700 hover:underline" to={`/purchasing/grns/${r.grn_id}`}>{r.grn_no}</Link>],
          ['Reason', r.reason],
          ['Accounting', r.settled_against === 'payable' ? 'Vendor balance reduced (debit note)' : 'Vendor bill reduced before it was entered'],
          ['Refund received', r.refund_amount ? `Rs ${money(r.refund_amount)} · ${r.refund_method}` : 'None'],
          ['Posted by', r.created_by],
        ]} /></Card>
      </div>
    </div>
  );
}
