import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, BookOpen, Printer, RotateCcw } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { date, dateTime, money, qty as fq } from '@/lib/format';
import { Badge, Card, ConfirmDialog, ErrorState, KeyVal, Loading, PageHeader, Textarea, useToast } from '@/components/ui';
import { ReturnModal } from '../Pos';
import { SaleStatus } from './SalesList';

/* eslint-disable @typescript-eslint/no-explicit-any */
export function SaleDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [ret, setRet] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const { data: s, isLoading, error, refetch } = useQuery({ queryKey: ['sale', id], queryFn: () => api.get<any>(`/sales/${id}`) });
  if (isLoading) return <Loading />;
  if (error || !s) return <ErrorState error={error} retry={refetch} />;
  const print = (format: string) => window.open(`/print/sale/${s.id}?format=${format}`, '_blank', format === 'thermal' ? 'width=420,height=720' : 'width=900,height=1000');
  return (
    <div>
      <PageHeader back={<button className="mb-1 flex items-center gap-1 text-xs text-ink-500 hover:text-ink-800" onClick={() => nav(-1)}><ArrowLeft className="h-3 w-3" /> Back</button>}
        title={<span className="flex items-center gap-2">{s.sale_no} <SaleStatus s={s} /></span>}
        subtitle={`${s.channel === 'pos' ? 'POS receipt' : 'Sale invoice'} · ${dateTime(s.created_at)} · ${s.branch_name}`}
        actions={<>
          <button className="btn btn-secondary" onClick={() => print('thermal')}><Printer className="h-4 w-4" /> Receipt</button>
          <button className="btn btn-secondary" onClick={() => print('a4')}><Printer className="h-4 w-4" /> A4</button>
          {s.journal_entry_id && can('accounting.view') && <Link className="btn btn-secondary" to={`/accounting/journals?open=${s.journal_entry_id}`}><BookOpen className="h-4 w-4" /> Ledger entry</Link>}
          {s.status === 'posted' && can('pos.return') && <button className="btn btn-secondary" onClick={() => setRet(true)}><RotateCcw className="h-4 w-4" /> Return</button>}
          {s.status === 'posted' && s.returned_total === 0 && can('sales.cancel') && <button className="btn btn-danger" onClick={() => setCancel(true)}><Ban className="h-4 w-4" /> Cancel</button>}
        </>} />
      {s.status === 'cancelled' && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">Cancelled {dateTime(s.cancelled_at)} — {s.cancel_reason}. Stock and ledger were reversed.</div>}
      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Card pad={false}>
            <table className="table">
              <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Discount</th>{s.tax_total + s.ait_total > 0 && <th className="num">Tax</th>}<th className="num">Amount</th><th className="num">Returned</th></tr></thead>
              <tbody>{s.items.map((i: any) => (
                <tr key={i.id}>
                  <td><Link className="font-medium hover:text-brand-700" to={`/products/${i.product_id}`}>{i.name}</Link><div className="text-xs text-ink-500">{i.sku}</div></td>
                  <td className="num">{fq(i.qty)} {i.uom}</td><td className="num">{money(i.unit_price, { decimals: true })}</td><td className="num">{i.discount ? money(i.discount, { decimals: true }) : '—'}</td>
                  {s.tax_total + s.ait_total > 0 && <td className="num">{money(i.tax_amount + i.ait_amount, { decimals: true })}</td>}
                  <td className="num font-medium">{money(i.line_total, { decimals: true })}</td><td className="num">{i.returned_qty ? fq(i.returned_qty) : '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </Card>
          {s.returns.length > 0 && (
            <Card title="Returns against this sale" pad={false}>
              <table className="table"><thead><tr><th>Return no.</th><th>Date</th><th>Refund</th><th className="num">Amount</th></tr></thead>
                <tbody>{s.returns.map((r: any) => <tr key={r.id}><td className="font-medium">{r.return_no}</td><td>{date(r.date)}</td><td>{r.refund_mode === 'credit_note' ? <Badge tone="violet">Credit note</Badge> : <Badge>Refunded</Badge>}</td><td className="num">{money(r.total, { decimals: true })}</td></tr>)}</tbody></table>
            </Card>
          )}
        </div>
        <div className="space-y-5">
          <Card title="Summary">
            <div className="space-y-1.5 text-sm">
              {[['Gross', s.subtotal], ['Item discounts', -s.item_discount], ['Bill discount', -s.bill_discount], ['Sales tax', s.tax_total], ['Advance income tax', s.ait_total], ['Freight', s.freight]]
                .filter(([, v]) => v !== 0).map(([k, v]) => <div key={k} className="flex justify-between"><span className="text-ink-600">{k}</span><span className="tabular-nums">{money(v as number, { decimals: true })}</span></div>)}
              <div className="flex justify-between border-t border-ink-200 pt-1.5 text-base font-semibold"><span>Total</span><span className="tabular-nums">Rs {money(s.total, { decimals: true })}</span></div>
              {s.payments.map((p: any, i: number) => <div key={i} className="flex justify-between text-ink-600"><span>{p.method}</span><span className="tabular-nums">{money(p.amount, { decimals: true })}</span></div>)}
              {s.change_given > 0 && <div className="flex justify-between text-ink-600"><span>Change given</span><span className="tabular-nums">−{money(s.change_given, { decimals: true })}</span></div>}
              {s.due > 0 && <div className="flex justify-between font-semibold text-amber-700"><span>On customer account</span><span className="tabular-nums">{money(s.due, { decimals: true })}</span></div>}
              {can('accounting.view') && <div className="flex justify-between border-t border-ink-100 pt-1.5 text-xs text-ink-500"><span>Cost of goods</span><span className="tabular-nums">{money(s.cogs_total, { decimals: true })}</span></div>}
            </div>
          </Card>
          <Card title="Details">
            <KeyVal cols={1} items={[
              ['Customer', s.customer_id ? <Link className="text-brand-700 hover:underline" to={`/customers/${s.customer_id}`}>{s.customer_name}</Link> : s.customer_name],
              ['Prepared by', s.cashier], ['Godown', s.warehouse_name], ['Invoice date', date(s.date)], ...(s.due_date ? [['Due date', date(s.due_date)] as [string, string]] : []),
              ...(s.notes ? [['Notes', s.notes] as [string, string]] : []),
            ]} />
          </Card>
        </div>
      </div>
      {ret && <ReturnModal initialNo={s.sale_no} onClose={() => setRet(false)} onDone={() => { setRet(false); refetch(); qc.invalidateQueries({ queryKey: ['sales'] }); }} />}
      <ConfirmDialog open={cancel} title={`Cancel ${s.sale_no}?`} tone="danger" confirmLabel="Cancel sale" busy={busy} onClose={() => setCancel(false)}
        body="Stock returns to the godown and the ledger entry is reversed. The document stays on record as cancelled."
        onConfirm={async () => { setBusy(true); try { await api.post(`/sales/${s.id}/cancel`, { reason }); toast.success('Sale cancelled'); setCancel(false); refetch(); } catch (e) { toast.error(e); } finally { setBusy(false); } }}>
        <div className="mt-3"><label className="label">Reason (required)</label><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      </ConfirmDialog>
    </div>
  );
}
