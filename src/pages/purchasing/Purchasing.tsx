import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Ban, FilePlus2, PackageCheck, Printer, Save } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLookups } from '@/lib/hooks';
import { date, money, qty as fq, shiftDate, todayLocal } from '@/lib/format';
import { Badge, Card, ConfirmDialog, DataTable, DateRange, ErrorState, Field, Input, KeyVal, Loading, PageHeader, Select, Spinner, Tabs, Textarea, monthRange, useToast, type Range } from '@/components/ui';
import { LineItems, type Line } from '@/components/LineItems';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const PoStatus = ({ s }: { s: string }) => <Badge tone={({ draft: 'gray', sent: 'blue', partial: 'amber', received: 'green', cancelled: 'red' } as const)[s as 'draft'] ?? 'gray'}>{s}</Badge>;

export function PurchaseOrders() {
  const [range, setRange] = useState<Range>({ ...monthRange(), from: shiftDate(todayLocal(), -59) });
  const [status, setStatus] = useState('');
  const nav = useNavigate();
  const { can } = useAuth();
  const { data, isLoading } = useQuery({ queryKey: ['pos-list', range, status], queryFn: () => api.get<any[]>('/purchase-orders', { ...range, status: status || undefined }) });
  return (
    <div>
      <PageHeader title="Purchase orders" subtitle="Orders placed with vendors. Receive them with a GRN." actions={can('purchasing.manage') && <button className="btn btn-primary" onClick={() => nav('/purchasing/orders/new')}><FilePlus2 className="h-4 w-4" /> New purchase order</button>} />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Tabs value={status} onChange={setStatus} items={[{ value: '', label: 'All' }, { value: 'sent', label: 'Open' }, { value: 'partial', label: 'Partly received' }, { value: 'received', label: 'Received' }, { value: 'cancelled', label: 'Cancelled' }]} />
        <div className="ml-auto"><DateRange value={range} onChange={setRange} /></div>
      </div>
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => nav(`/purchasing/orders/${r.id}`)} exportName="purchase-orders"
          columns={[
            { key: 'no', header: 'PO number', cell: (r) => <span className="font-medium">{r.po_no}</span>, value: (r) => r.po_no },
            { key: 'date', header: 'Date', cell: (r) => date(r.date), value: (r) => r.date },
            { key: 'vendor', header: 'Vendor', cell: (r) => r.vendor, value: (r) => r.vendor },
            { key: 'exp', header: 'Expected', cell: (r) => date(r.expected_date), value: (r) => r.expected_date },
            { key: 'items', header: 'Lines', num: true, cell: (r) => r.items, value: (r) => r.items },
            { key: 'total', header: 'Value', num: true, cell: (r) => <span className="font-medium">{money(r.total)}</span>, value: (r) => r.total },
            { key: 'status', header: 'Status', cell: (r) => <PoStatus s={r.status} />, value: (r) => r.status },
          ]} />
      </Card>
    </div>
  );
}

export function PurchaseOrderNew() {
  const { data: lk } = useLookups();
  const nav = useNavigate();
  const toast = useToast();
  const [vendorId, setVendorId] = useState<number | ''>('');
  const [poDate, setPoDate] = useState(todayLocal());
  const [expected, setExpected] = useState(shiftDate(todayLocal(), 7));
  const [lines, setLines] = useState<Line[]>([]);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  if (!lk) return <Loading />;
  const total = lines.reduce((s, l) => s + l.qty * l.price, 0);
  return (
    <div>
      <PageHeader title="New purchase order" actions={<>
        <button className="btn btn-secondary" onClick={() => nav(-1)}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || !vendorId || !lines.length} onClick={async () => {
          setBusy(true);
          try { const r = await api.post<{ id: number; poNo: string }>('/purchase-orders', { vendorId, date: poDate, expectedDate: expected, notes: notes || null, items: lines.map((l) => ({ productId: l.productId, qty: l.qty, unitCost: l.price })) }); toast.success(`${r.poNo} created`); nav(`/purchasing/orders/${r.id}`, { replace: true }); } catch (e) { toast.error(e); } finally { setBusy(false); }
        }}>{busy ? <Spinner /> : <Save className="h-4 w-4" />} Save order</button>
      </>} />
      <div className="space-y-5">
        <Card><div className="grid gap-4 md:grid-cols-4">
          <Field label="Vendor" required className="md:col-span-2"><Select value={vendorId} onChange={(e) => setVendorId(e.target.value ? Number(e.target.value) : '')}><option value="">— Select vendor —</option>{lk.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field>
          <Field label="Order date"><Input type="date" value={poDate} onChange={(e) => setPoDate(e.target.value)} /></Field>
          <Field label="Expected delivery"><Input type="date" value={expected} min={poDate} onChange={(e) => setExpected(e.target.value)} /></Field>
        </div></Card>
        <Card title="Items" pad={false} actions={<span className="pr-1 text-sm">Order value <b>Rs {money(total, { decimals: true })}</b></span>}>
          <LineItems lines={lines} onChange={setLines} mode="cost" priceLabel="Unit cost" />
        </Card>
        <Card><Field label="Terms / instructions to vendor"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field></Card>
      </div>
    </div>
  );
}

export function PurchaseOrderDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const toast = useToast();
  const [cancel, setCancel] = useState(false);
  const { data: po, isLoading, error, refetch } = useQuery({ queryKey: ['po', id], queryFn: () => api.get<any>(`/purchase-orders/${id}`) });
  if (isLoading) return <Loading />;
  if (error || !po) return <ErrorState error={error} retry={refetch} />;
  const open = ['sent', 'partial'].includes(po.status);
  return (
    <div>
      <PageHeader title={<span className="flex items-center gap-2">{po.po_no} <PoStatus s={po.status} /></span>} subtitle={`${po.vendor} · ${date(po.date)}`} actions={<>
        <button className="btn btn-secondary" onClick={() => window.open(`/print/po/${po.id}`, '_blank', 'width=900,height=1000')}><Printer className="h-4 w-4" /> Print</button>
        {po.status === 'sent' && can('purchasing.manage') && <button className="btn btn-secondary" onClick={() => setCancel(true)}><Ban className="h-4 w-4" /> Cancel</button>}
        {open && can('purchasing.manage') && <button className="btn btn-primary" onClick={() => nav(`/purchasing/grns/new?po=${po.id}`)}><PackageCheck className="h-4 w-4" /> Receive goods (GRN)</button>}
      </>} />
      <div className="grid gap-5 xl:grid-cols-3">
        <Card pad={false} className="xl:col-span-2">
          <table className="table">
            <thead><tr><th>Item</th><th className="num">Ordered</th><th className="num">Received</th><th className="num">Unit cost</th><th className="num">Amount</th></tr></thead>
            <tbody>{po.items.map((i: any) => (
              <tr key={i.id}><td><div className="font-medium">{i.name}</div><div className="text-xs text-ink-500">{i.sku}</div></td><td className="num">{fq(i.qty)} {i.uom}</td>
                <td className="num"><span className={i.received_qty >= i.qty ? 'text-emerald-700' : i.received_qty > 0 ? 'text-amber-700' : 'text-ink-400'}>{fq(i.received_qty)}</span></td>
                <td className="num">{money(i.unit_cost, { decimals: true })}</td><td className="num font-medium">{money(i.qty * i.unit_cost, { decimals: true })}</td></tr>
            ))}</tbody>
            <tfoot><tr className="bg-ink-50 font-semibold"><td colSpan={4} className="px-3 py-2.5 text-right">Total</td><td className="num px-3">Rs {money(po.total, { decimals: true })}</td></tr></tfoot>
          </table>
        </Card>
        <div className="space-y-5">
          <Card title="Details"><KeyVal cols={1} items={[['Vendor', <Link className="text-brand-700 hover:underline" to={`/vendors/${po.vendor_id}`}>{po.vendor}</Link>], ['Expected', date(po.expected_date)], ['Branch', po.branch], ['Prepared by', po.created_by], ['Notes', po.notes]]} /></Card>
          <Card title="Goods received">{po.grns.length ? <ul className="space-y-1 text-sm">{po.grns.map((g: any) => <li key={g.id} className="flex justify-between"><Link className="text-brand-700 hover:underline" to={`/purchasing/grns/${g.id}`}>{g.grn_no}</Link><span>{date(g.date)} · {money(g.total)}</span></li>)}</ul> : <p className="text-sm text-ink-500">Nothing received yet.</p>}</Card>
        </div>
      </div>
      <ConfirmDialog open={cancel} tone="danger" title={`Cancel ${po.po_no}?`} body="The vendor order will be closed. Nothing has been received, so stock and accounts are not affected." confirmLabel="Cancel order" onClose={() => setCancel(false)}
        onConfirm={async () => { try { await api.post(`/purchase-orders/${po.id}/cancel`); toast.success('Order cancelled'); setCancel(false); refetch(); } catch (e) { toast.error(e); } }} />
    </div>
  );
}
