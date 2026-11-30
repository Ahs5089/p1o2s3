import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus, Save, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useLookups } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { calcSale, r2 } from '@/lib/calc';
import { money, shiftDate, todayLocal } from '@/lib/format';
import { Card, Field, Input, Loading, NumberInput, PageHeader, Select, Spinner, Textarea, Toggle, useToast } from '@/components/ui';
import { LineItems, newKey, type Line } from '@/components/LineItems';

export interface InvoicePrefill { customerId?: number; lines?: Line[]; notes?: string; billDiscountType?: 'fixed' | 'percent'; billDiscountValue?: number; freight?: number; source?: { kind: string; id: number; no: string } }

export function InvoiceNew() {
  const { data: lk } = useLookups();
  const { me } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const prefill = (useLocation().state as { prefill?: InvoicePrefill } | null)?.prefill;
  const [customerId, setCustomerId] = useState<number | ''>(prefill?.customerId ?? '');
  const [date, setDate] = useState(todayLocal());
  const [dueDate, setDueDate] = useState(shiftDate(todayLocal(), 30));
  const [warehouseId, setWarehouseId] = useState<number | null>(null);
  const [lines, setLines] = useState<Line[]>(prefill?.lines ?? []);
  const [bill, setBill] = useState<{ type: 'fixed' | 'percent'; value: number }>({ type: prefill?.billDiscountType ?? 'percent', value: prefill?.billDiscountValue ?? 0 });
  const [freight, setFreight] = useState(prefill?.freight ?? 0);
  const [applyTax, setApplyTax] = useState(true);
  const [payments, setPayments] = useState<{ key: string; methodId: number; amount: number }[]>([]);
  const [notes, setNotes] = useState(prefill?.notes ?? '');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (lk && warehouseId === null) setWarehouseId(lk.currentWarehouseId); }, [lk, warehouseId]);
  const customer = lk?.customers.find((c) => c.id === customerId);
  const profile = useQuery({ queryKey: ['customer', customerId], queryFn: () => api.get<{ balance: number }>(`/customers/${customerId}`), enabled: !!customerId });

  const tax = useMemo(() => {
    if (!applyTax || !customer || !lk) return undefined;
    const t = lk.taxRates;
    return {
      gstRate: customer.gst_status === 'registered' ? t.gst_registered : customer.gst_status === 'unregistered' ? t.gst_unregistered : 0,
      aitRate: customer.filer_status === 'filer' ? t.ait_filer : customer.filer_status === 'non_filer' ? t.ait_non_filer : 0,
    };
  }, [applyTax, customer, lk]);
  const totals = calcSale(lines.map((l) => ({ qty: l.qty, unitPrice: l.price, discountType: l.discountType, discountValue: l.discountValue })), bill, freight, tax);
  const paid = r2(payments.reduce((s, p) => s + p.amount, 0));
  const due = r2(totals.total - paid);
  const balance = profile.data?.balance ?? 0;
  const overLimit = !!customer && customer.credit_limit > 0 && due > 0 && balance + due > customer.credit_limit;

  if (!lk) return <Loading />;
  const branchWarehouses = lk.warehouses.filter((w) => w.branch_id === me?.branchId);

  const save = async () => {
    if (!customerId) return toast.error(new Error('Choose the customer to bill'));
    if (!lines.length) return toast.error(new Error('Add at least one item'));
    if (paid > totals.total + 0.004) return toast.error(new Error('Payments are more than the invoice total'));
    setBusy(true);
    try {
      const s = await api.post<{ id: number; sale_no: string }>('/sales/invoice', {
        customerId, date, dueDate: due > 0 ? dueDate : null, warehouseId,
        items: lines.map((l) => ({ productId: l.productId, qty: l.qty, unitPrice: l.price, discountType: l.discountType, discountValue: l.discountValue })),
        billDiscountType: bill.type, billDiscountValue: bill.value, freight, applyTax, notes: notes || null,
        payments: payments.filter((p) => p.amount > 0).map(({ methodId, amount }) => ({ methodId, amount })),
        sourceDocId: prefill?.source?.id ?? null,
      });
      toast.success(`Invoice ${s.sale_no} posted`);
      nav(`/sales/${s.id}`, { replace: true });
    } catch (e) {
      toast.error(e, e instanceof ApiError && e.code === 'INSUFFICIENT_STOCK' ? 'Not enough stock in this godown' : 'Invoice not saved');
    } finally { setBusy(false); }
  };

  return (
    <div className="pb-24">
      <PageHeader title="New sale invoice" subtitle={prefill?.source ? `From ${prefill.source.no}` : 'Wholesale / B2B billing with credit terms and tax'} />
      {prefill?.source?.kind === 'challan' && <div className="mb-4 rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm text-brand-900">Goods already left on {prefill.source.no}. Keep the quantities as delivered — you can still change rates, discounts and tax. Stock will not be reduced again.</div>}
      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Card>
            <div className="grid gap-4 md:grid-cols-4">
              <Field label="Customer" required className="md:col-span-2">
                <Select value={customerId} onChange={(e) => setCustomerId(e.target.value ? Number(e.target.value) : '')} autoFocus>
                  <option value="">— Select customer —</option>
                  {lk.customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ''}</option>)}
                </Select>
              </Field>
              <Field label="Invoice date"><Input type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} /></Field>
              <Field label="Godown"><Select value={warehouseId ?? ''} onChange={(e) => setWarehouseId(Number(e.target.value))}>{branchWarehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select></Field>
            </div>
            {customer && (
              <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-ink-50 p-3 text-sm md:grid-cols-4">
                <div><div className="text-xs text-ink-500">Current balance</div><div className="font-semibold">Rs {money(balance)}</div></div>
                <div><div className="text-xs text-ink-500">Credit limit</div><div className="font-semibold">{customer.credit_limit > 0 ? `Rs ${money(customer.credit_limit)}` : 'No limit'}</div></div>
                <div><div className="text-xs text-ink-500">Sales tax</div><div className="font-semibold capitalize">{customer.gst_status === 'none' ? 'Not applicable' : customer.gst_status}</div></div>
                <div><div className="text-xs text-ink-500">Income tax (AIT)</div><div className="font-semibold">{customer.filer_status === 'none' ? 'Not applicable' : customer.filer_status === 'filer' ? 'Filer' : 'Non-filer'}</div></div>
              </div>
            )}
          </Card>
          <Card title="Items" pad={false}>
            <LineItems lines={lines} onChange={setLines} mode="sale" priceLabel="Rate" addFrom={(p) => ({ price: p.trade_price || p.retail_price, key: newKey() })} />
          </Card>
          <Card><Field label="Remarks & terms"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Delivery terms, warranty, vehicle no…" /></Field></Card>
        </div>

        <div className="space-y-5">
          <Card title="Totals">
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-ink-600">Gross</span><span className="tabular-nums">{money(totals.subtotal, { decimals: true })}</span></div>
              {totals.itemDiscount > 0 && <div className="flex justify-between text-emerald-700"><span>Line discounts</span><span className="tabular-nums">−{money(totals.itemDiscount, { decimals: true })}</span></div>}
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-600">Overall discount</span>
                <div className="flex w-36"><NumberInput className="h-8 rounded-r-none text-right" value={bill.value} min={0} onChange={(v) => setBill({ ...bill, value: v })} />
                  <select className="h-8 rounded-r-lg border border-l-0 border-ink-200 bg-ink-50 px-1 text-xs" value={bill.type} onChange={(e) => setBill({ ...bill, type: e.target.value as 'fixed' | 'percent' })}><option value="percent">%</option><option value="fixed">Rs</option></select></div>
              </div>
              {totals.billDiscount > 0 && <div className="flex justify-between text-emerald-700"><span>Overall discount</span><span className="tabular-nums">−{money(totals.billDiscount, { decimals: true })}</span></div>}
              <div className="border-t border-ink-100 pt-2"><Toggle checked={applyTax} onChange={setApplyTax} label="Apply sales tax & AIT" hint={tax ? `GST ${tax.gstRate}% · AIT ${tax.aitRate}% — after discount` : 'Based on the customer profile'} /></div>
              {totals.taxTotal > 0 && <div className="flex justify-between"><span className="text-ink-600">Sales tax</span><span className="tabular-nums">{money(totals.taxTotal, { decimals: true })}</span></div>}
              {totals.aitTotal > 0 && <div className="flex justify-between"><span className="text-ink-600">Advance income tax</span><span className="tabular-nums">{money(totals.aitTotal, { decimals: true })}</span></div>}
              <div className="flex items-center justify-between"><span className="text-ink-600">Freight / delivery</span><NumberInput className="h-8 w-36 text-right" value={freight} min={0} onChange={setFreight} /></div>
              <div className="flex justify-between border-t border-ink-200 pt-2 text-lg font-semibold"><span>Invoice total</span><span className="tabular-nums">Rs {money(totals.total, { decimals: true })}</span></div>
            </div>
          </Card>
          <Card title="Settlement" actions={<button className="btn btn-ghost btn-sm" onClick={() => setPayments([...payments, { key: newKey(), methodId: lk.paymentMethods[0].id, amount: Math.max(0, due) }])}><Plus className="h-3.5 w-3.5" /> Add payment</button>}>
            {!payments.length && <p className="text-sm text-ink-500">No payment now — the full amount goes to the customer's account (credit / udhaar).</p>}
            <div className="space-y-2">
              {payments.map((p) => (
                <div key={p.key} className="flex gap-2">
                  <select className="input flex-1" value={p.methodId} onChange={(e) => setPayments(payments.map((x) => (x.key === p.key ? { ...x, methodId: Number(e.target.value) } : x)))}>{lk.paymentMethods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
                  <NumberInput className="w-32 text-right" value={p.amount} min={0} onChange={(v) => setPayments(payments.map((x) => (x.key === p.key ? { ...x, amount: v } : x)))} />
                  <button className="text-ink-400 hover:text-red-600" onClick={() => setPayments(payments.filter((x) => x.key !== p.key))} aria-label="Remove"><X className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
            <div className="mt-3 space-y-1 border-t border-ink-100 pt-3 text-sm">
              <div className="flex justify-between"><span className="text-ink-600">Received now</span><span className="tabular-nums">{money(paid, { decimals: true })}</span></div>
              <div className="flex justify-between font-semibold"><span>To customer account</span><span className={due < 0 ? 'text-red-600' : 'text-amber-700'}>{money(due, { decimals: true })}</span></div>
              {customer && due > 0 && <div className="flex justify-between text-ink-500"><span>New balance</span><span className="tabular-nums">{money(balance + due, { decimals: true })}</span></div>}
            </div>
            {due > 0 && <Field label="Payment due by" className="mt-3"><Input type="date" value={dueDate} min={date} onChange={(e) => setDueDate(e.target.value)} /></Field>}
            {overLimit && <div className="mt-3 rounded-lg bg-red-50 p-2.5 text-xs text-red-700">This takes the customer past the credit limit. Collect more now, or ask the owner to raise the limit.</div>}
          </Card>
        </div>
      </div>
      <div className="fixed bottom-0 left-0 right-0 z-20 border-t border-ink-200 bg-white/95 px-3 py-2.5 backdrop-blur pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:px-4 sm:py-3 lg:left-60">
        <div className="mx-auto flex max-w-[1440px] items-center justify-end gap-2 sm:gap-3">
          <span className="mr-auto min-w-0 text-sm leading-tight text-ink-600"><span className="block text-xs sm:inline sm:text-sm">{lines.length} {lines.length === 1 ? 'line' : 'lines'}<span className="hidden sm:inline"> · </span></span><span className="hidden sm:inline">Total </span><b className="whitespace-nowrap text-ink-900">Rs {money(totals.total, { decimals: true })}</b></span>
          <button className="btn btn-secondary hidden sm:inline-flex" onClick={() => nav(-1)}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || overLimit || due < -0.004} onClick={save}>{busy ? <Spinner /> : <Save className="h-4 w-4" />} Post invoice</button>
        </div>
      </div>
    </div>
  );
}
