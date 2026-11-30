import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FileText, PackagePlus, Printer, Save, Undo2 } from 'lucide-react';
import { PurchaseReturnModal } from './PurchaseReturns';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLookups } from '@/lib/hooks';
import { date, money, qty as fq, shiftDate, todayLocal } from '@/lib/format';
import { Badge, Card, DataTable, DateRange, ErrorState, Field, Input, KeyVal, Loading, Modal, NumberInput, PageHeader, Select, Spinner, Tabs, Textarea, Toggle, monthRange, useToast, type Range } from '@/components/ui';
import { LineItems, newKey, type Line } from '@/components/LineItems';

/* eslint-disable @typescript-eslint/no-explicit-any */
export function Grns() {
  const [range, setRange] = useState<Range>({ ...monthRange(), from: shiftDate(todayLocal(), -59) });
  const [status, setStatus] = useState('');
  const nav = useNavigate();
  const { can } = useAuth();
  const { data, isLoading } = useQuery({ queryKey: ['grns', range, status], queryFn: () => api.get<any[]>('/grns', { ...range, status: status || undefined }) });
  return (
    <div>
      <PageHeader title="Goods received notes" subtitle="Stock received into a godown. Each GRN is billed by one purchase invoice." actions={can('purchasing.manage') && <button className="btn btn-primary" onClick={() => nav('/purchasing/grns/new')}><PackagePlus className="h-4 w-4" /> Receive goods</button>} />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Tabs value={status} onChange={setStatus} items={[{ value: '', label: 'All' }, { value: 'received', label: 'Awaiting invoice' }, { value: 'invoiced', label: 'Invoiced' }]} />
        <div className="ml-auto"><DateRange value={range} onChange={setRange} /></div>
      </div>
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => nav(`/purchasing/grns/${r.id}`)} exportName="grns"
          columns={[
            { key: 'no', header: 'GRN', cell: (r) => <span className="font-medium">{r.grn_no}</span>, value: (r) => r.grn_no },
            { key: 'date', header: 'Date', cell: (r) => date(r.date), value: (r) => r.date },
            { key: 'vendor', header: 'Vendor', cell: (r) => r.vendor, value: (r) => r.vendor },
            { key: 'po', header: 'PO', cell: (r) => r.po_no ?? <span className="text-ink-400">Direct</span>, value: (r) => r.po_no },
            { key: 'wh', header: 'Godown', cell: (r) => r.warehouse, value: (r) => r.warehouse },
            { key: 'vi', header: 'Vendor inv.', cell: (r) => r.vendor_invoice_no ?? '—', value: (r) => r.vendor_invoice_no },
            { key: 'total', header: 'Value', num: true, cell: (r) => <span className="font-medium">{money(r.total)}</span>, value: (r) => r.total },
            { key: 'status', header: 'Status', cell: (r) => (r.status === 'invoiced' ? <Badge tone="green">Invoiced</Badge> : <Badge tone="amber">Awaiting invoice</Badge>), value: (r) => r.status },
          ]} />
      </Card>
    </div>
  );
}

export function GrnNew() {
  const { data: lk } = useLookups();
  const { me } = useAuth();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const [poId, setPoId] = useState<number | ''>(Number(sp.get('po')) || '');
  const [vendorId, setVendorId] = useState<number | ''>('');
  const [warehouseId, setWarehouseId] = useState<number | null>(null);
  const [grnDate, setGrnDate] = useState(todayLocal());
  const [vendorInv, setVendorInv] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const openPos = useQuery({ queryKey: ['open-pos'], queryFn: () => api.get<any[]>('/purchase-orders/open') });
  const po = useQuery({ queryKey: ['po', poId], queryFn: () => api.get<any>(`/purchase-orders/${poId}`), enabled: !!poId });
  useEffect(() => { if (lk && warehouseId === null) setWarehouseId(lk.currentWarehouseId); }, [lk, warehouseId]);
  useEffect(() => {
    if (!po.data) return;
    setVendorId(po.data.vendor_id);
    setLines(po.data.items.filter((i: any) => i.qty - i.received_qty > 0.0005).map((i: any) => ({
      key: newKey(), productId: i.product_id, name: i.name, sku: i.sku, uom: i.uom, qty: i.qty - i.received_qty, maxQty: i.qty - i.received_qty, price: i.unit_cost, discountType: 'fixed', discountValue: 0, poItemId: i.id, packSize: i.pack_size,
    })));
  }, [po.data]);
  if (!lk) return <Loading />;
  const total = lines.reduce((s, l) => s + l.qty * l.price, 0);
  const over = lines.some((l) => l.maxQty !== undefined && l.qty > l.maxQty + 0.0005);
  return (
    <div>
      <PageHeader title="Receive goods (GRN)" subtitle="Stock goes into the chosen godown at the unit cost entered; moving-average cost updates automatically." actions={<>
        <button className="btn btn-secondary" onClick={() => nav(-1)}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || !vendorId || !lines.length || over} onClick={async () => {
          setBusy(true);
          try {
            const r = await api.post<{ id: number; grnNo: string }>('/grns', { poId: poId || null, vendorId, warehouseId, date: grnDate, vendorInvoiceNo: vendorInv || null, notes: notes || null, items: lines.filter((l) => l.qty > 0).map((l) => ({ productId: l.productId, qty: l.qty, unitCost: l.price, poItemId: l.poItemId })) });
            toast.success(`${r.grnNo} received`, 'Stock updated. Create the purchase invoice when the vendor bill arrives.');
            nav(`/purchasing/grns/${r.id}`, { replace: true });
          } catch (e) { toast.error(e); } finally { setBusy(false); }
        }}>{busy ? <Spinner /> : <Save className="h-4 w-4" />} Save GRN</button>
      </>} />
      <div className="space-y-5">
        <Card><div className="grid gap-4 md:grid-cols-3">
          <Field label="Against purchase order" hint="Leave blank for a direct receipt"><Select value={poId} onChange={(e) => { setPoId(e.target.value ? Number(e.target.value) : ''); if (!e.target.value) setLines([]); }}>
            <option value="">— Direct receipt (no PO) —</option>{openPos.data?.map((p) => <option key={p.id} value={p.id}>{p.po_no} · {p.vendor}</option>)}</Select></Field>
          <Field label="Vendor" required><Select value={vendorId} disabled={!!poId} onChange={(e) => setVendorId(e.target.value ? Number(e.target.value) : '')}><option value="">— Select vendor —</option>{lk.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field>
          <Field label="Receive into godown"><Select value={warehouseId ?? ''} onChange={(e) => setWarehouseId(Number(e.target.value))}>{lk.warehouses.filter((w) => w.branch_id === me?.branchId).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select></Field>
          <Field label="Received on"><Input type="date" value={grnDate} max={todayLocal()} onChange={(e) => setGrnDate(e.target.value)} /></Field>
          <Field label="Vendor invoice / DC no."><Input value={vendorInv} onChange={(e) => setVendorInv(e.target.value)} /></Field>
        </div></Card>
        <Card title="Items received" pad={false} actions={<span className="pr-1 text-sm">Value <b>Rs {money(total, { decimals: true })}</b></span>}>
          <LineItems lines={lines} onChange={setLines} mode="cost" priceLabel="Unit cost" qtyLabel="Received" />
          {over && <div className="border-t border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">Received quantity is more than what is still open on the order.</div>}
        </Card>
        <Card><Field label="Inspection notes"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Damages, shortages, quality remarks…" /></Field></Card>
      </div>
    </div>
  );
}

export function PurchaseInvoiceModal({ grn, onClose, onDone }: { grn: any; onClose: () => void; onDone: (id: number) => void }) {
  const { data: lk } = useLookups();
  const toast = useToast();
  const [invDate, setInvDate] = useState(todayLocal());
  const [due, setDue] = useState(shiftDate(todayLocal(), 30));
  const [ref, setRef] = useState(grn.vendor_invoice_no ?? '');
  const [payNow, setPayNow] = useState(false);
  const [methodId, setMethodId] = useState<number | ''>('');
  const net = Math.round((grn.total - (grn.returned_before_bill ?? 0)) * 100) / 100;
  const [amount, setAmount] = useState(net);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title={`Vendor bill for ${grn.grn_no}`} subtitle={`${grn.vendor} · Rs ${money(net, { decimals: true })}${grn.returned_before_bill > 0 ? ` (after Rs ${money(grn.returned_before_bill, { decimals: true })} returned)` : ''}`} size="md" footer={<>
      <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy || (payNow && (!amount || !(methodId || lk?.paymentMethods[0])))} onClick={async () => {
        setBusy(true);
        try {
          const r = await api.post<{ id: number; piNo: string }>('/purchase-invoices', { grnId: grn.id, date: invDate, dueDate: due, vendorRef: ref || null, payNow: payNow ? { methodId: Number(methodId || lk!.paymentMethods.find((m) => m.kind === 'bank')?.id || lk!.paymentMethods[0].id), amount } : null });
          toast.success(`${r.piNo} posted`, 'Vendor payable updated.');
          onDone(r.id);
        } catch (e) { toast.error(e); } finally { setBusy(false); }
      }}>{busy && <Spinner />}Post invoice</button>
    </>}>
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Vendor invoice no."><Input value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
        <Field label="Invoice date"><Input type="date" value={invDate} onChange={(e) => setInvDate(e.target.value)} /></Field>
        <Field label="Due date"><Input type="date" value={due} min={invDate} onChange={(e) => setDue(e.target.value)} /></Field>
      </div>
      <div className="mt-4 rounded-lg border border-ink-200 p-3">
        <Toggle checked={payNow} onChange={setPayNow} label="Pay now" hint="Otherwise the full amount stays payable to the vendor." />
        {payNow && lk && (
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <Field label="Pay from"><Select value={methodId || lk.paymentMethods.find((m) => m.kind === 'bank')?.id || ''} onChange={(e) => setMethodId(Number(e.target.value))}>{lk.paymentMethods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
            <Field label="Amount"><NumberInput className="text-right" value={amount} min={0} max={net} onChange={setAmount} /></Field>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function GrnDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const [bill, setBill] = useState(false);
  const [ret, setRet] = useState(false);
  const { data: g, isLoading, error, refetch } = useQuery({ queryKey: ['grn', id], queryFn: () => api.get<any>(`/grns/${id}`) });
  if (isLoading) return <Loading />;
  if (error || !g) return <ErrorState error={error} retry={refetch} />;
  const hasRet = g.returns?.length > 0;
  return (
    <div>
      <PageHeader title={<span className="flex items-center gap-2">{g.grn_no} {g.status === 'invoiced' ? <Badge tone="green">Invoiced</Badge> : <Badge tone="amber">Awaiting invoice</Badge>}</span>} subtitle={`${g.vendor} · ${date(g.date)} · into ${g.warehouse}`} actions={<>
        <button className="btn btn-secondary" onClick={() => window.open(`/print/grn/${g.id}`, '_blank', 'width=900,height=1000')}><Printer className="h-4 w-4" /> Print</button>
        {can('purchasing.manage') && g.items.some((i: any) => i.qty - i.returned_qty > 0.0005) && <button className="btn btn-secondary" onClick={() => setRet(true)}><Undo2 className="h-4 w-4" /> Return to vendor</button>}
        {g.pi_id ? <Link className="btn btn-secondary" to={`/purchasing/invoices/${g.pi_id}`}><FileText className="h-4 w-4" /> {g.pi_no}</Link>
          : can('purchasing.manage') && g.total - g.returned_before_bill > 0.004 && <button className="btn btn-primary" onClick={() => setBill(true)}><FileText className="h-4 w-4" /> Enter vendor bill</button>}
      </>} />
      <div className="grid gap-5 xl:grid-cols-3">
        <Card pad={false} className="xl:col-span-2">
          <table className="table">
            <thead><tr><th>Item</th>{g.po_no && <th className="num">Ordered</th>}<th className="num">Received</th>{hasRet && <th className="num">Returned</th>}<th className="num">Unit cost</th><th className="num">Value</th></tr></thead>
            <tbody>{g.items.map((i: any) => <tr key={i.id}><td><div className="font-medium">{i.name}</div><div className="text-xs text-ink-500">{i.sku}</div></td>{g.po_no && <td className="num">{i.ordered_qty ? fq(i.ordered_qty) : '—'}</td>}<td className="num">{fq(i.qty)} {i.uom}</td>{hasRet && <td className="num text-red-700">{i.returned_qty > 0 ? fq(i.returned_qty) : '—'}</td>}<td className="num">{money(i.unit_cost, { decimals: true })}</td><td className="num font-medium">{money(i.qty * i.unit_cost, { decimals: true })}</td></tr>)}</tbody>
            <tfoot><tr className="bg-ink-50 font-semibold"><td colSpan={(g.po_no ? 4 : 3) + (hasRet ? 1 : 0)} className="px-3 py-2.5 text-right">Total received</td><td className="num px-3">Rs {money(g.total, { decimals: true })}</td></tr></tfoot>
          </table>
        </Card>
        <Card title="Details"><KeyVal cols={1} items={[['Vendor', g.vendor], ['Purchase order', g.po_id ? <Link className="text-brand-700 hover:underline" to={`/purchasing/orders/${g.po_id}`}>{g.po_no}</Link> : 'Direct receipt'], ['Vendor invoice', g.vendor_invoice_no], ['Godown', g.warehouse], ['Received by', g.created_by], ['Notes', g.notes],
          ...(hasRet ? [['Returns', <div className="space-y-0.5">{g.returns.map((r: any) => <div key={r.id}><Link className="text-brand-700 hover:underline" to={`/purchasing/returns/${r.id}`}>{r.pr_no}</Link> · Rs {money(r.total)}</div>)}</div>] as [string, any]] : [])]} /></Card>
      </div>
      {bill && <PurchaseInvoiceModal grn={g} onClose={() => setBill(false)} onDone={(pid) => nav(`/purchasing/invoices/${pid}`)} />}
      {ret && <PurchaseReturnModal grn={g} onClose={() => setRet(false)} onDone={(rid) => nav(`/purchasing/returns/${rid}`)} />}
    </div>
  );
}

export function PurchaseInvoices() {
  const [range, setRange] = useState<Range>({ ...monthRange(), from: shiftDate(todayLocal(), -59) });
  const nav = useNavigate();
  const { data, isLoading } = useQuery({ queryKey: ['pis', range], queryFn: () => api.get<any[]>('/purchase-invoices', range) });
  const pending = useQuery({ queryKey: ['grns', 'pending'], queryFn: () => api.get<any[]>('/grns', { status: 'received', from: '2000-01-01', to: todayLocal() }) });
  return (
    <div>
      <PageHeader title="Purchase invoices" subtitle="Vendor bills, each linked to the GRN it pays for" actions={<DateRange value={range} onChange={setRange} />} />
      {!!pending.data?.length && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <b>{pending.data.length} GRN{pending.data.length > 1 ? 's' : ''} awaiting a vendor bill:</b>
          {pending.data.slice(0, 6).map((g) => <Link key={g.id} className="rounded bg-white px-2 py-0.5 font-medium text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100" to={`/purchasing/grns/${g.id}`}>{g.grn_no}</Link>)}
        </div>
      )}
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => nav(`/purchasing/invoices/${r.id}`)} exportName="purchase-invoices"
          columns={[
            { key: 'no', header: 'Invoice', cell: (r) => <span className="font-medium">{r.pi_no}</span>, value: (r) => r.pi_no },
            { key: 'date', header: 'Date', cell: (r) => date(r.date), value: (r) => r.date },
            { key: 'vendor', header: 'Vendor', cell: (r) => r.vendor, value: (r) => r.vendor },
            { key: 'ref', header: 'Vendor ref.', cell: (r) => r.vendor_ref ?? '—', value: (r) => r.vendor_ref },
            { key: 'grn', header: 'GRN', cell: (r) => r.grn_no, value: (r) => r.grn_no },
            { key: 'due', header: 'Due', cell: (r) => date(r.due_date), value: (r) => r.due_date },
            { key: 'total', header: 'Amount', num: true, cell: (r) => <span className="font-medium">{money(r.total)}</span>, value: (r) => r.total },
            { key: 'paid', header: 'Paid on bill', num: true, cell: (r) => (r.paid_now ? money(r.paid_now) : '—'), value: (r) => r.paid_now },
          ]} />
      </Card>
    </div>
  );
}

export function PurchaseInvoiceDetail() {
  const { id } = useParams();
  const { data: pi, isLoading, error, refetch } = useQuery({ queryKey: ['pi', id], queryFn: () => api.get<any>(`/purchase-invoices/${id}`) });
  if (isLoading) return <Loading />;
  if (error || !pi) return <ErrorState error={error} retry={refetch} />;
  return (
    <div>
      <PageHeader title={pi.pi_no} subtitle={`${pi.vendor} · ${date(pi.date)}`} actions={<>
        <button className="btn btn-secondary" onClick={() => window.open(`/print/pi/${pi.id}`, '_blank', 'width=900,height=1000')}><Printer className="h-4 w-4" /> Print</button>
        <Link className="btn btn-secondary" to={`/vendors/${pi.vendor_id}`}>Vendor account</Link>
      </>} />
      <div className="grid gap-5 xl:grid-cols-3">
        <Card pad={false} className="xl:col-span-2">
          <table className="table">
            <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Unit cost</th><th className="num">Amount</th></tr></thead>
            <tbody>{pi.items.map((i: any) => <tr key={i.id}><td><div className="font-medium">{i.name}</div><div className="text-xs text-ink-500">{i.sku}</div></td><td className="num">{fq(i.qty)} {i.uom}</td><td className="num">{money(i.unit_cost, { decimals: true })}</td><td className="num font-medium">{money(i.qty * i.unit_cost, { decimals: true })}</td></tr>)}</tbody>
            <tfoot>
              {pi.returned_before_bill > 0 && <tr className="text-red-700"><td colSpan={3} className="px-3 py-2 text-right">Less goods returned before billing</td><td className="num px-3">− {money(pi.returned_before_bill, { decimals: true })}</td></tr>}
              <tr className="bg-ink-50 font-semibold"><td colSpan={3} className="px-3 py-2.5 text-right">Total</td><td className="num px-3">Rs {money(pi.total, { decimals: true })}</td></tr>
            </tfoot>
          </table>
        </Card>
        <Card title="Details"><KeyVal cols={1} items={[['Vendor ref.', pi.vendor_ref], ['GRN', <Link className="text-brand-700 hover:underline" to={`/purchasing/grns/${pi.grn_id}`}>{pi.grn_no}</Link>], ['Godown', pi.warehouse], ['Due date', date(pi.due_date)], ['Paid on bill', pi.paid_now ? `Rs ${money(pi.paid_now)} · ${pi.method}` : 'Nothing — fully payable'], ['Posted by', pi.created_by]]} /></Card>
      </div>
    </div>
  );
}
