import { useEffect, type ReactNode } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { date, dateTime, money, packText, qty as fq } from '@/lib/format';
import { cx, ErrorState, Loading } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = Record<string, any>;

const UR: Record<string, string> = {
  receipt: 'رسید', invoice: 'سیلز انوائس', date: 'تاریخ', cashier: 'کیشیئر', customer: 'گاہک', item: 'آئٹم', qty: 'مقدار', rate: 'ریٹ', amount: 'رقم',
  subtotal: 'کل رقم', discount: 'رعایت', freight: 'کرایہ', tax: 'سیلز ٹیکس', ait: 'ایڈوانس انکم ٹیکس', total: 'کل واجب الادا', paid: 'ادا شدہ', change: 'بقایا واپسی',
  due: 'ادھار', returned: 'واپس شدہ', walkin: 'عام گاہک', payment: 'ادائیگی',
};

function useAutoPrint(ready: boolean) {
  const [sp] = useSearchParams();
  useEffect(() => {
    if (ready && sp.get('autoprint')) {
      const t = setTimeout(() => window.print(), 350);
      return () => clearTimeout(t);
    }
  }, [ready, sp]);
}

function Toolbar({ children }: { children?: ReactNode }) {
  return (
    <div className="no-print sticky top-0 z-10 flex items-center gap-2 border-b border-ink-200 bg-white px-4 py-2">
      <button className="btn btn-primary btn-sm" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</button>
      {children}
      <button className="btn btn-ghost btn-sm ml-auto" onClick={() => window.close()}>Close</button>
    </div>
  );
}

export function PrintSale() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const { me } = useAuth();
  const { data: s, isLoading, error } = useQuery({ queryKey: ['sale', id], queryFn: () => api.get<Any>(`/sales/${id}`) });
  const format = sp.get('format') ?? (s?.channel === 'invoice' ? 'a4' : 'thermal');
  const lang = (sp.get('lang') ?? s?.print_lang ?? 'en') as 'en' | 'ur';
  useAutoPrint(!!s);
  if (isLoading) return <Loading />;
  if (error || !s) return <ErrorState error={error} />;
  const store = me!.store;
  const t = (k: keyof typeof UR, en: string) => (lang === 'ur' ? UR[k] : en);
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); n.set(k, v); n.delete('autoprint'); setSp(n); };

  return (
    <div className="min-h-screen bg-ink-100 print:bg-white">
      <Toolbar>
        <select className="input h-8 w-auto text-xs" value={format} onChange={(e) => set('format', e.target.value)}><option value="thermal">80 mm receipt</option><option value="a4">A4 invoice</option></select>
        <select className="input h-8 w-auto text-xs" value={lang} onChange={(e) => set('lang', e.target.value)}><option value="en">English</option><option value="ur">اردو</option></select>
      </Toolbar>
      {format === 'thermal' ? (
        <div className={cx('mx-auto my-4 w-[80mm] bg-white p-3 font-mono text-[11.5px] leading-snug text-black shadow print:my-0 print:shadow-none', lang === 'ur' && 'urdu text-[13px]')} dir={lang === 'ur' ? 'rtl' : 'ltr'}>
          <style>{'@page { size: 80mm auto; margin: 2mm; }'}</style>
          <div className="text-center">
            <div className="text-[15px] font-bold" dir="ltr">{store.name}</div>
            {store.address && <div dir="ltr">{store.address}</div>}
            {store.phone && <div dir="ltr">{store.phone}{store.ntn ? ` · NTN ${store.ntn}` : ''}</div>}
            <div className="my-1.5 border-y border-dashed border-black py-1 font-bold">{s.channel === 'invoice' ? t('invoice', 'SALES INVOICE') : t('receipt', 'RECEIPT')}{s.status === 'cancelled' ? ' — CANCELLED' : ''}</div>
          </div>
          <div className="flex justify-between"><span>#</span><span dir="ltr">{s.sale_no}</span></div>
          <div className="flex justify-between"><span>{t('date', 'Date')}</span><span dir="ltr">{dateTime(s.created_at)}</span></div>
          <div className="flex justify-between"><span>{t('cashier', 'Cashier')}</span><span>{s.cashier}</span></div>
          <div className="flex justify-between"><span>{t('customer', 'Customer')}</span><span>{s.customer_id ? s.customer_name : t('walkin', s.customer_name)}</span></div>
          <div className="my-1.5 border-t border-dashed border-black" />
          {s.items.map((i: Any) => (
            <div key={i.id} className="mb-1">
              <div className="font-semibold">{lang === 'ur' && i.name_ur ? i.name_ur : i.name}</div>
              <div className="flex justify-between" dir="ltr"><span>{fq(i.qty)}{packText(i.qty, i.pack_size) ? ` (${packText(i.qty, i.pack_size)})` : ''} × {money(i.unit_price)}{i.discount > 0 ? ` −${money(i.discount)}` : ''}</span><span>{money(i.qty * i.unit_price - i.discount, { decimals: true })}</span></div>
            </div>
          ))}
          <div className="my-1.5 border-t border-dashed border-black" />
          <Line l={t('subtotal', 'Subtotal')} v={s.subtotal} />
          {s.item_discount + s.bill_discount > 0 && <Line l={t('discount', 'Discount')} v={-(s.item_discount + s.bill_discount)} />}
          {s.freight > 0 && <Line l={t('freight', 'Delivery')} v={s.freight} />}
          {s.tax_total > 0 && <Line l={t('tax', 'Sales tax')} v={s.tax_total} />}
          {s.ait_total > 0 && <Line l={t('ait', 'Adv. income tax')} v={s.ait_total} />}
          <div className="my-1 flex justify-between border-y border-black py-1 text-[14px] font-bold"><span>{t('total', 'TOTAL')}</span><span dir="ltr">Rs {money(s.total, { decimals: true })}</span></div>
          {s.payments.map((p: Any, i: number) => <Line key={i} l={p.method} v={p.amount} />)}
          {s.change_given > 0 && <Line l={t('change', 'Change')} v={s.change_given} bold />}
          {s.due > 0 && <Line l={t('due', 'On account (udhaar)')} v={s.due} bold />}
          {s.returned_total > 0 && <Line l={t('returned', 'Returned')} v={-s.returned_total} />}
          {(s.item_discount + s.bill_discount) > 0 && <div className="mt-1.5 text-center font-semibold">{lang === 'ur' ? `آپ نے ${money(s.item_discount + s.bill_discount)} روپے بچائے` : `You saved Rs ${money(s.item_discount + s.bill_discount)}`}</div>}
          <div className="mt-2 border-t border-dashed border-black pt-1.5 text-center">{lang === 'ur' ? store.receipt_footer_ur || store.receipt_footer : store.receipt_footer}</div>
          <div className="mt-1 text-center text-[10px]" dir="ltr">{s.sale_no}</div>
        </div>
      ) : (
        <A4 title={s.channel === 'invoice' ? 'SALES INVOICE' : 'SALES RECEIPT'} no={s.sale_no} status={s.status === 'cancelled' ? 'CANCELLED' : s.due > 0 ? 'CREDIT' : 'PAID'}
          meta={[['Date', date(s.date)], ['Branch', s.branch_name], ['Prepared by', s.cashier], ...(s.due_date ? [['Due date', date(s.due_date)] as [string, string]] : [])]}
          party={{ label: 'Bill to', name: s.customer_name, lines: [s.customer_phone, s.customer_address].filter(Boolean) }}>
          <table className="w-full text-[12px]">
            <thead><tr className="border-y-2 border-black text-left"><th className="py-1.5">#</th><th>Item</th><th className="text-right">Qty</th><th className="text-right">Rate</th><th className="text-right">Disc.</th>{s.tax_total + s.ait_total > 0 && <th className="text-right">Tax</th>}<th className="text-right">Amount</th></tr></thead>
            <tbody>{s.items.map((i: Any, n: number) => (
              <tr key={i.id} className="border-b border-ink-200"><td className="py-1.5">{n + 1}</td><td>{i.name}<div className="text-[10px] text-ink-500">{i.sku}</div></td><td className="text-right">{fq(i.qty)} {i.uom}{packText(i.qty, i.pack_size) && <div className="text-[10px] text-ink-500">{packText(i.qty, i.pack_size)}</div>}</td><td className="text-right">{money(i.unit_price, { decimals: true })}</td><td className="text-right">{i.discount ? money(i.discount, { decimals: true }) : '—'}</td>{s.tax_total + s.ait_total > 0 && <td className="text-right">{money(i.tax_amount + i.ait_amount, { decimals: true })}</td>}<td className="text-right font-medium">{money(i.line_total, { decimals: true })}</td></tr>
            ))}</tbody>
          </table>
          <div className="mt-4 flex justify-end">
            <div className="w-72 space-y-1 text-[12px]">
              <Line l="Gross amount" v={s.subtotal} />
              {s.item_discount > 0 && <Line l="Item discounts" v={-s.item_discount} />}
              {s.bill_discount > 0 && <Line l="Bill discount" v={-s.bill_discount} />}
              {s.tax_total > 0 && <Line l="Sales tax (GST)" v={s.tax_total} />}
              {s.ait_total > 0 && <Line l="Advance income tax" v={s.ait_total} />}
              {s.freight > 0 && <Line l="Freight" v={s.freight} />}
              <div className="flex justify-between border-y-2 border-black py-1 text-[14px] font-bold"><span>Total</span><span>Rs {money(s.total, { decimals: true })}</span></div>
              <Line l="Received" v={s.paid} />
              {s.due > 0 && <Line l="Balance on account" v={s.due} bold />}
              {s.returned_total > 0 && <Line l="Returned" v={-s.returned_total} />}
            </div>
          </div>
          {s.notes && <div className="mt-4 text-[11px]"><b>Notes:</b> {s.notes}</div>}
        </A4>
      )}
    </div>
  );
}

function Line({ l, v, bold }: { l: string; v: number; bold?: boolean }) {
  return <div className={cx('flex justify-between', bold && 'font-bold')}><span>{l}</span><span dir="ltr" className="tabular-nums">{money(v, { decimals: true })}</span></div>;
}

function A4({ title, no, status, meta, party, children, signatures = ['Prepared by', 'Checked by', 'Received by'] }: { title: string; no: string; status?: string; meta: [string, ReactNode][]; party?: { label: string; name: string; lines: string[] }; children: ReactNode; signatures?: string[] }) {
  const { me } = useAuth();
  const store = me!.store;
  return (
    <div className="mx-auto my-4 min-h-[297mm] w-[210mm] bg-white p-[14mm] text-[12px] text-black shadow print:my-0 print:min-h-0 print:w-auto print:p-0 print:shadow-none">
      <style>{'@page { size: A4; margin: 12mm; }'}</style>
      <div className="flex items-start justify-between border-b-2 border-black pb-3">
        <div>
          <div className="text-xl font-bold">{store.name}</div>
          {store.tagline && <div className="text-ink-600">{store.tagline}</div>}
          <div>{store.address}</div>
          <div>{[store.phone, store.email].filter(Boolean).join(' · ')}</div>
          {store.ntn && <div>NTN: {store.ntn}</div>}
        </div>
        <div className="text-right">
          <div className="text-lg font-bold tracking-wide">{title}</div>
          <div className="font-mono text-[13px]">{no}</div>
          {status && <div className="mt-1 inline-block border border-black px-2 py-0.5 text-[11px] font-bold">{status}</div>}
        </div>
      </div>
      <div className="mt-3 flex justify-between gap-6">
        {party ? <div><div className="text-[10px] font-bold uppercase text-ink-500">{party.label}</div><div className="text-[14px] font-semibold">{party.name}</div>{party.lines.map((l, i) => <div key={i}>{l}</div>)}</div> : <div />}
        <table className="text-[12px]"><tbody>{meta.map(([k, v]) => <tr key={k}><td className="pr-4 text-ink-500">{k}</td><td className="font-medium">{v}</td></tr>)}</tbody></table>
      </div>
      <div className="mt-5">{children}</div>
      <div className="mt-16 grid grid-cols-3 gap-8 text-center text-[11px]">
        {signatures.map((s) => <div key={s} className="border-t border-black pt-1">{s}</div>)}
      </div>
      <div className="mt-6 text-center text-[10px] text-ink-500">Computer-generated document · printed {dateTime(new Date().toISOString().replace('T', ' '))}</div>
    </div>
  );
}

const DOCS: Record<string, { url: (id: string) => string; title: string }> = {
  po: { url: (id) => `/purchase-orders/${id}`, title: 'PURCHASE ORDER' },
  grn: { url: (id) => `/grns/${id}`, title: 'GOODS RECEIVED NOTE' },
  pi: { url: (id) => `/purchase-invoices/${id}`, title: 'PURCHASE INVOICE' },
  pr: { url: (id) => `/purchase-returns/${id}`, title: 'PURCHASE RETURN · DEBIT NOTE' },
  register: { url: (id) => `/pos/sessions/${id}`, title: 'REGISTER Z-REPORT' },
  journal: { url: (id) => `/journals/${id}`, title: 'JOURNAL VOUCHER' },
  adjustment: { url: (id) => `/adjustments/${id}`, title: 'STOCK ADJUSTMENT' },
  transfer: { url: (id) => `/transfers/${id}`, title: 'GODOWN TRANSFER NOTE' },
  quotation: { url: (id) => `/docs/quotation/${id}`, title: 'QUOTATION' },
  order: { url: (id) => `/docs/order/${id}`, title: 'SALE ORDER' },
  challan: { url: (id) => `/docs/challan/${id}`, title: 'DELIVERY CHALLAN' },
};

export function PrintDoc() {
  const { kind = '', id = '' } = useParams();
  const cfg = DOCS[kind];
  const { data: d, isLoading, error } = useQuery({ queryKey: ['print', kind, id], queryFn: () => api.get<Any>(cfg.url(id)), enabled: !!cfg });
  useAutoPrint(!!d);
  if (!cfg) return <ErrorState error={new Error('Unknown document')} />;
  if (isLoading) return <Loading />;
  if (error || !d) return <ErrorState error={error} />;

  if (kind === 'register') {
    return (
      <div className="min-h-screen bg-ink-100 print:bg-white"><Toolbar />
        <div className="mx-auto my-4 w-[80mm] bg-white p-3 font-mono text-[11.5px] text-black shadow print:my-0 print:shadow-none">
          <style>{'@page { size: 80mm auto; margin: 2mm; }'}</style>
          <div className="text-center font-bold">Z-REPORT #{d.id}</div>
          <div className="text-center">{d.branch} · {d.cashier}</div>
          <div className="my-1 border-t border-dashed border-black" />
          <div className="flex justify-between"><span>Opened</span><span>{dateTime(d.opened_at)}</span></div>
          {d.closed_at && <div className="flex justify-between"><span>Closed</span><span>{dateTime(d.closed_at)}</span></div>}
          <div className="my-1 border-t border-dashed border-black" />
          <div className="flex justify-between"><span>Sales count</span><span>{d.sales_count}</span></div>
          <Line l="Sales total" v={d.sales_total} />
          {d.by_method.map((m: Any) => <Line key={m.method} l={m.method} v={m.amount} />)}
          {d.credit_total > 0 && <Line l="Credit (udhaar)" v={d.credit_total} />}
          <div className="my-1 border-t border-dashed border-black" />
          <Line l="Opening float" v={d.opening_cash} />
          <Line l="+ Cash sales" v={d.cash_sales} />
          <Line l="− Cash refunds" v={d.cash_refunds} />
          <Line l="Expected cash" v={d.expected_cash ?? d.expected_cash_now} bold />
          {d.counted_cash !== null && <Line l="Counted cash" v={d.counted_cash} bold />}
          {d.variance !== null && <Line l="Variance" v={d.variance} bold />}
          {d.notes && <div className="mt-1">Note: {d.notes}</div>}
          <div className="mt-6 border-t border-black pt-1 text-center">Cashier signature</div>
        </div>
      </div>
    );
  }

  const items: Any[] = d.items ?? d.lines ?? [];
  const isJournal = kind === 'journal';
  const party = d.vendor ? { label: 'Vendor', name: d.vendor, lines: [d.vendor_phone].filter(Boolean) } : d.customer_name ? { label: 'Customer', name: d.customer_name, lines: [d.customer_phone].filter(Boolean) } : undefined;
  const no = d.pr_no ?? d.po_no ?? d.grn_no ?? d.pi_no ?? d.entry_no ?? d.adj_no ?? d.transfer_no ?? d.doc_no;
  const meta: [string, ReactNode][] = [['Date', date(d.date)]];
  if (d.branch) meta.push(['Branch', d.branch]);
  if (d.warehouse) meta.push(['Godown', d.warehouse]);
  if (d.from_wh) meta.push(['From', d.from_wh], ['To', d.to_wh]);
  if (d.po_no && kind !== 'po') meta.push(['PO ref', d.po_no]);
  if (d.grn_no && (kind === 'pi' || kind === 'pr')) meta.push(['GRN', d.grn_no]);
  if (kind === 'pi' && d.returned_before_bill > 0) meta.push(['Less returned', `Rs ${money(d.returned_before_bill, { decimals: true })}`]);
  if (kind === 'pr' && d.refund_amount > 0) meta.push(['Refund received', `Rs ${money(d.refund_amount, { decimals: true })} · ${d.refund_method}`]);
  if (d.vendor_invoice_no) meta.push(['Vendor invoice', d.vendor_invoice_no]);
  if (d.expected_date) meta.push(['Expected', date(d.expected_date)]);
  if (d.valid_until) meta.push(['Valid until', date(d.valid_until)]);
  if (d.reason) meta.push(['Reason', d.reason]);
  if (d.created_by || d.user || d.created_by_name) meta.push(['Prepared by', d.created_by ?? d.user ?? d.created_by_name]);
  const priced = items.some((i) => i.unit_cost !== undefined || i.unit_price !== undefined);

  return (
    <div className="min-h-screen bg-ink-100 print:bg-white"><Toolbar />
      <A4 title={cfg.title} no={no} status={d.status?.toUpperCase()} meta={meta} party={party}>
        {isJournal ? (
          <table className="w-full text-[12px]">
            <thead><tr className="border-y-2 border-black text-left"><th className="py-1.5">Account</th><th>Memo</th><th className="text-right">Debit</th><th className="text-right">Credit</th></tr></thead>
            <tbody>{items.map((l, i) => <tr key={i} className="border-b border-ink-200"><td className="py-1.5">{l.code} {l.name}</td><td>{l.memo}</td><td className="text-right">{l.debit ? money(l.debit, { decimals: true }) : ''}</td><td className="text-right">{l.credit ? money(l.credit, { decimals: true }) : ''}</td></tr>)}</tbody>
            <tfoot><tr className="border-t-2 border-black font-bold"><td colSpan={2} className="py-1.5">Total</td><td className="text-right">{money(items.reduce((s, l) => s + l.debit, 0), { decimals: true })}</td><td className="text-right">{money(items.reduce((s, l) => s + l.credit, 0), { decimals: true })}</td></tr></tfoot>
          </table>
        ) : (
          <table className="w-full text-[12px]">
            <thead><tr className="border-y-2 border-black text-left"><th className="py-1.5">#</th><th>Item</th>{kind === 'grn' && <th className="text-right">Ordered</th>}<th className="text-right">Qty</th>{priced && <th className="text-right">Rate</th>}{priced && <th className="text-right">Amount</th>}</tr></thead>
            <tbody>{items.map((i, n) => {
              const rate = i.unit_cost ?? i.unit_price ?? 0;
              const q = i.qty ?? i.qty_change;
              return <tr key={i.id ?? n} className="border-b border-ink-200"><td className="py-1.5">{n + 1}</td><td>{i.name}<div className="text-[10px] text-ink-500">{i.sku}</div></td>{kind === 'grn' && <td className="text-right">{i.ordered_qty ? fq(i.ordered_qty) : '—'}</td>}<td className="text-right">{fq(q)} {i.uom ?? ''}{packText(q, i.pack_size) && <div className="text-[10px] text-ink-500">{packText(q, i.pack_size)}</div>}</td>{priced && <td className="text-right">{money(rate, { decimals: true })}</td>}{priced && <td className="text-right font-medium">{money(q * rate, { decimals: true })}</td>}</tr>;
            })}</tbody>
            {priced && <tfoot><tr className="border-t-2 border-black font-bold"><td colSpan={kind === 'grn' ? 5 : 4} className="py-1.5 text-right">Total</td><td className="text-right">Rs {money(d.total ?? d.value ?? items.reduce((s, i) => s + (i.qty ?? i.qty_change) * (i.unit_cost ?? i.unit_price ?? 0), 0), { decimals: true })}</td></tr></tfoot>}
          </table>
        )}
        {(d.notes || d.narration || d.terms) && <div className="mt-4 text-[11px] whitespace-pre-line"><b>{d.terms ? 'Terms' : 'Notes'}:</b> {d.terms ?? d.notes ?? d.narration}</div>}
      </A4>
    </div>
  );
}
