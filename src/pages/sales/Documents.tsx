import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Ban, CheckCircle2, FilePlus2, Printer, Save, Send, Truck, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { useLookups } from '@/lib/hooks';
import { calcSale } from '@/lib/calc';
import { date, money, qty as fq, shiftDate, todayLocal } from '@/lib/format';
import { Badge, Card, ConfirmDialog, DataTable, DateRange, ErrorState, Field, Input, KeyVal, Loading, PageHeader, Select, Spinner, Tabs, Textarea, monthRange, useToast, type Range } from '@/components/ui';
import { LineItems, newKey, type Line } from '@/components/LineItems';
import type { InvoicePrefill } from './InvoiceNew';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Kind = 'quotation' | 'order' | 'challan';
const META: Record<Kind, { title: string; plural: string; path: string; statuses: string[]; date2?: string; blurb: string }> = {
  quotation: { title: 'Quotation', plural: 'Quotations', path: 'quotations', statuses: ['draft', 'sent', 'accepted', 'declined', 'converted'], date2: 'Valid until', blurb: 'Price offers for customers. Convert an accepted quotation to an order or invoice.' },
  order: { title: 'Sale order', plural: 'Sale orders', path: 'orders', statuses: ['pending', 'delivered', 'invoiced', 'cancelled'], date2: 'Delivery date', blurb: 'Confirmed customer orders, delivered by challan and billed by invoice.' },
  challan: { title: 'Delivery challan', plural: 'Delivery challans', path: 'challans', statuses: ['pending_invoice', 'invoiced', 'cancelled'], blurb: 'Goods dispatched to customers. Stock leaves here; the invoice follows.' },
};
const kindFrom = (p?: string): Kind => (p?.startsWith('quot') ? 'quotation' : p?.startsWith('order') ? 'order' : 'challan');
const tone = (s: string) => ({ draft: 'gray', sent: 'blue', accepted: 'green', declined: 'red', converted: 'violet', pending: 'amber', delivered: 'blue', invoiced: 'green', cancelled: 'red', pending_invoice: 'amber' } as const)[s as 'draft'] ?? 'gray';
export const DocStatus = ({ s }: { s: string }) => <Badge tone={tone(s)}>{s.replace('_', ' ').replace(/^\w/, (c) => c.toUpperCase())}</Badge>;

export function DocList() {
  const kind = kindFrom(useParams().kind);
  const m = META[kind];
  const nav = useNavigate();
  const [range, setRange] = useState<Range>({ ...monthRange(), from: shiftDate(todayLocal(), -89) });
  const [status, setStatus] = useState('');
  const { data, isLoading } = useQuery({ queryKey: ['docs', kind, range, status], queryFn: () => api.get<any[]>(`/docs/${kind}`, { ...range, status: status || undefined }) });
  return (
    <div>
      <PageHeader title={m.plural} subtitle={m.blurb} actions={<button className="btn btn-primary" onClick={() => nav(`/sales/docs/${m.path}/new`)}><FilePlus2 className="h-4 w-4" /> New {m.title.toLowerCase()}</button>} />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Tabs value={status} onChange={setStatus} items={[{ value: '', label: 'All' }, ...m.statuses.map((s) => ({ value: s, label: s.replace('_', ' ').replace(/^\w/, (c) => c.toUpperCase()) }))]} />
        <div className="ml-auto"><DateRange value={range} onChange={setRange} /></div>
      </div>
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => nav(`/sales/docs/${m.path}/${r.id}`)} exportName={m.path}
          columns={[
            { key: 'no', header: 'Number', cell: (r) => <span className="font-medium">{r.doc_no}</span>, value: (r) => r.doc_no },
            { key: 'date', header: 'Date', cell: (r) => date(r.date), value: (r) => r.date },
            { key: 'cust', header: 'Customer', cell: (r) => r.customer, value: (r) => r.customer },
            ...(kind === 'challan' ? [{ key: 'wh', header: 'From godown', cell: (r: any) => r.warehouse, value: (r: any) => r.warehouse }] : m.date2 ? [{ key: 'd2', header: m.date2, cell: (r: any) => date(r.valid_until), value: (r: any) => r.valid_until }] : []),
            { key: 'items', header: 'Lines', num: true, cell: (r) => r.items, value: (r) => r.items },
            { key: 'total', header: 'Value', num: true, cell: (r) => money(r.total), value: (r) => r.total },
            { key: 'inv', header: 'Invoice', cell: (r) => r.sale_no ?? '—', value: (r) => r.sale_no },
            { key: 'status', header: 'Status', cell: (r) => <DocStatus s={r.status} />, value: (r) => r.status },
          ]} />
      </Card>
    </div>
  );
}

export function DocNew() {
  const kind = kindFrom(useParams().kind);
  const m = META[kind];
  const nav = useNavigate();
  const toast = useToast();
  const { data: lk } = useLookups();
  const state = useLocation().state as { from?: any } | null;
  const src = state?.from;
  const [customerId, setCustomerId] = useState<number | ''>(src?.customer_id ?? '');
  const [docDate, setDocDate] = useState(todayLocal());
  const [validUntil, setValidUntil] = useState(shiftDate(todayLocal(), kind === 'quotation' ? 15 : 3));
  const [warehouseId, setWarehouseId] = useState<number | null>(null);
  const [lines, setLines] = useState<Line[]>(() => (src?.items ?? []).map((i: any) => ({ key: newKey(), productId: i.product_id, name: i.name, sku: i.sku, uom: i.uom, qty: i.qty, price: i.unit_price, discountType: i.discount_type, discountValue: i.discount_value, stock: i.stock, packSize: i.pack_size })));
  const [notes, setNotes] = useState(src?.notes ?? '');
  const [terms, setTerms] = useState(kind === 'quotation' ? 'Prices valid until the date shown. Delivery within 3 working days of confirmation. Warranty as per manufacturer.' : '');
  const [vehicle, setVehicle] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (lk && warehouseId === null) setWarehouseId(lk.currentWarehouseId); }, [lk, warehouseId]);
  if (!lk) return <Loading />;
  const t = calcSale(lines.map((l) => ({ qty: l.qty, unitPrice: l.price, discountType: l.discountType, discountValue: l.discountValue })), { type: 'fixed', value: 0 }, 0);
  const save = async () => {
    if (!customerId || !lines.length) return toast.error(new Error('Choose a customer and add items'));
    setBusy(true);
    try {
      const r = await api.post<{ id: number; docNo: string }>(`/docs/${kind}`, {
        customerId, date: docDate, validUntil: kind === 'challan' ? null : validUntil, warehouseId: kind === 'challan' ? warehouseId : undefined,
        notes: notes || null, terms: terms || null, vehicle: vehicle || null, sourceId: src?.id ?? null,
        items: lines.map((l) => ({ productId: l.productId, qty: l.qty, unitPrice: l.price, discountType: l.discountType, discountValue: l.discountValue })),
      });
      toast.success(`${m.title} ${r.docNo} saved`);
      nav(`/sales/docs/${m.path}/${r.id}`, { replace: true });
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  return (
    <div>
      <PageHeader title={`New ${m.title.toLowerCase()}`} subtitle={src ? `From ${src.doc_no}` : m.blurb} actions={<>
        <button className="btn btn-secondary" onClick={() => nav(-1)}>Cancel</button>
        <button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? <Spinner /> : kind === 'challan' ? <Truck className="h-4 w-4" /> : <Save className="h-4 w-4" />} {kind === 'challan' ? 'Dispatch (reduces stock)' : 'Save'}</button>
      </>} />
      <div className="space-y-5">
        <Card>
          <div className="grid gap-4 md:grid-cols-4">
            <Field label="Customer" required className="md:col-span-2"><Select value={customerId} disabled={!!src} onChange={(e) => setCustomerId(e.target.value ? Number(e.target.value) : '')}><option value="">— Select customer —</option>{lk.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            <Field label="Date"><Input type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} /></Field>
            {kind === 'challan'
              ? <Field label="Dispatch from"><Select value={warehouseId ?? ''} onChange={(e) => setWarehouseId(Number(e.target.value))}>{lk.warehouses.filter((w) => w.branch_id === lk.warehouses.find((x) => x.id === lk.currentWarehouseId)?.branch_id).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select></Field>
              : <Field label={m.date2}><Input type="date" value={validUntil} min={docDate} onChange={(e) => setValidUntil(e.target.value)} /></Field>}
          </div>
        </Card>
        <Card title="Items" pad={false} actions={<span className="pr-1 text-sm">Value <b>Rs {money(t.total, { decimals: true })}</b></span>}>
          <LineItems lines={lines} onChange={setLines} mode={kind === 'challan' ? 'sale' : 'sale'} priceLabel="Rate" addFrom={(p) => ({ price: p.trade_price || p.retail_price })} />
        </Card>
        <Card>
          <div className="grid gap-4 md:grid-cols-2">
            {kind === 'quotation' && <Field label="Terms & conditions"><Textarea value={terms} onChange={(e) => setTerms(e.target.value)} /></Field>}
            {kind === 'challan' && <Field label="Vehicle / driver / bilty"><Input value={vehicle} onChange={(e) => setVehicle(e.target.value)} placeholder="e.g. LEB-1234 · Rashid · 0300-…" /></Field>}
            <Field label="Internal notes"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </div>
        </Card>
      </div>
    </div>
  );
}

export function DocDetail() {
  const params = useParams();
  const kind = kindFrom(params.kind);
  const m = META[kind];
  const nav = useNavigate();
  const toast = useToast();
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: d, isLoading, error, refetch } = useQuery({ queryKey: ['doc', kind, params.id], queryFn: () => api.get<any>(`/docs/${kind}/${params.id}`) });
  if (isLoading) return <Loading />;
  if (error || !d) return <ErrorState error={error} retry={refetch} />;
  const setStatus = async (status: string) => {
    setBusy(true);
    try { await api.post(`/docs/${kind}/${d.id}/status`, { status }); toast.success(`${d.doc_no} marked ${status.replace('_', ' ')}`); setConfirm(null); refetch(); } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  const toInvoice = () => {
    const prefill: InvoicePrefill = {
      customerId: d.customer_id, notes: d.notes ?? undefined, source: { kind, id: d.id, no: d.doc_no },
      lines: d.items.map((i: any) => ({ key: newKey(), productId: i.product_id, name: i.name, sku: i.sku, uom: i.uom, qty: i.qty, price: i.unit_price, discountType: i.discount_type, discountValue: i.discount_value, stock: i.stock, packSize: i.pack_size })),
    };
    nav('/sales/invoice/new', { state: { prefill } });
  };
  const open = (kind === 'quotation' && ['draft', 'sent', 'accepted'].includes(d.status)) || (kind === 'order' && ['pending', 'delivered'].includes(d.status)) || (kind === 'challan' && d.status === 'pending_invoice');
  return (
    <div>
      <PageHeader title={<span className="flex items-center gap-2">{d.doc_no} <DocStatus s={d.status} /></span>} subtitle={`${m.title} · ${date(d.date)} · ${d.customer_name}`} actions={<>
        <button className="btn btn-secondary" onClick={() => window.open(`/print/${kind}/${d.id}`, '_blank', 'width=900,height=1000')}><Printer className="h-4 w-4" /> Print</button>
        {kind === 'quotation' && d.status === 'draft' && <button className="btn btn-secondary" onClick={() => setStatus('sent')}><Send className="h-4 w-4" /> Mark sent</button>}
        {kind === 'quotation' && ['draft', 'sent'].includes(d.status) && <button className="btn btn-secondary" onClick={() => setStatus('accepted')}><CheckCircle2 className="h-4 w-4" /> Accepted</button>}
        {kind === 'quotation' && ['draft', 'sent', 'accepted'].includes(d.status) && <button className="btn btn-secondary" onClick={() => setConfirm('declined')}><XCircle className="h-4 w-4" /> Declined</button>}
        {kind === 'quotation' && open && <button className="btn btn-secondary" onClick={() => nav('/sales/docs/orders/new', { state: { from: d } })}><ArrowRight className="h-4 w-4" /> To sale order</button>}
        {kind === 'order' && d.status === 'pending' && <button className="btn btn-secondary" onClick={() => nav('/sales/docs/challans/new', { state: { from: d } })}><Truck className="h-4 w-4" /> Dispatch (challan)</button>}
        {kind === 'order' && d.status === 'pending' && <button className="btn btn-secondary" onClick={() => setConfirm('cancelled')}><Ban className="h-4 w-4" /> Cancel</button>}
        {kind === 'challan' && d.status === 'pending_invoice' && <button className="btn btn-secondary" onClick={() => setConfirm('cancelled')}><Ban className="h-4 w-4" /> Cancel (return stock)</button>}
        {open && !(kind === 'order' && d.status === 'delivered') && <button className="btn btn-primary" onClick={toInvoice}><FilePlus2 className="h-4 w-4" /> Create invoice</button>}
      </>} />
      <div className="grid gap-5 xl:grid-cols-3">
        <Card pad={false} className="xl:col-span-2">
          <table className="table">
            <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Discount</th><th className="num">Amount</th></tr></thead>
            <tbody>{d.items.map((i: any) => (
              <tr key={i.id}><td><div className="font-medium">{i.name}</div><div className="text-xs text-ink-500">{i.sku}</div></td><td className="num">{fq(i.qty)} {i.uom}</td><td className="num">{money(i.unit_price, { decimals: true })}</td><td className="num">{i.discount_value ? `${i.discount_value}${i.discount_type === 'percent' ? '%' : '/unit'}` : '—'}</td><td className="num font-medium">{money(i.line_total, { decimals: true })}</td></tr>
            ))}</tbody>
            <tfoot><tr className="bg-ink-50 font-semibold"><td colSpan={4} className="px-3 py-2.5 text-right">Total</td><td className="num px-3">Rs {money(d.total, { decimals: true })}</td></tr></tfoot>
          </table>
        </Card>
        <div className="space-y-5">
          <Card title="Details">
            <KeyVal cols={1} items={[
              ['Customer', <Link className="text-brand-700 hover:underline" to={`/customers/${d.customer_id}`}>{d.customer_name}</Link>],
              ...(d.valid_until ? [[m.date2, date(d.valid_until)] as [string, string]] : []),
              ...(d.warehouse ? [['Dispatched from', d.warehouse] as [string, string]] : []),
              ...(d.vehicle ? [['Vehicle / driver', d.vehicle] as [string, string]] : []),
              ['Prepared by', d.created_by],
              ...(d.source_no ? [['Created from', d.source_no] as [string, string]] : []),
              ...(d.sale_no ? [['Invoice', <Link className="text-brand-700 hover:underline" to={`/sales/${d.sale_id}`}>{d.sale_no}</Link>] as [string, JSX.Element]] : []),
            ]} />
          </Card>
          {d.children.length > 0 && <Card title="Follow-up documents"><ul className="space-y-1 text-sm">{d.children.map((c: any) => <li key={c.id} className="flex justify-between"><Link className="text-brand-700 hover:underline" to={`/sales/docs/${META[c.kind as Kind].path}/${c.id}`}>{c.doc_no}</Link><DocStatus s={c.status} /></li>)}</ul></Card>}
          {(d.terms || d.notes) && <Card title="Notes">{d.terms && <p className="whitespace-pre-line text-sm text-ink-700">{d.terms}</p>}{d.notes && <p className="mt-2 whitespace-pre-line text-sm text-ink-500">{d.notes}</p>}</Card>}
        </div>
      </div>
      <ConfirmDialog open={!!confirm} tone="danger" busy={busy} title={`${confirm === 'declined' ? 'Mark declined' : 'Cancel'} ${d.doc_no}?`} confirmLabel="Yes, continue" onClose={() => setConfirm(null)} onConfirm={() => confirm && setStatus(confirm)}
        body={kind === 'challan' ? 'The goods return to the godown and the delivery cost entry is reversed.' : 'This cannot be undone.'} />
    </div>
  );
}
