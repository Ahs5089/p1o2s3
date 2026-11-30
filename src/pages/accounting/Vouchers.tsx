import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight, BookOpen, Plus, Receipt, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLookups } from '@/lib/hooks';
import { r2 } from '@/lib/calc';
import { date, money, todayLocal } from '@/lib/format';
import { Badge, Card, DataTable, DateRange, Field, Input, Modal, NumberInput, PageHeader, Select, Spinner, Tabs, Textarea, monthRange, useToast, type Range } from '@/components/ui';
import { JournalModal } from './Accounts';

/* eslint-disable @typescript-eslint/no-explicit-any */
type VType = 'receipt' | 'payment' | 'expense' | 'journal';
const LABEL: Record<VType, string> = { receipt: 'Receipt voucher', payment: 'Payment voucher', expense: 'Expense voucher', journal: 'Journal voucher' };
const HELP: Record<VType, string> = {
  receipt: 'Money received from a customer against their balance (Dr cash/bank, Cr customer).',
  payment: 'Money paid to a vendor against your payable (Dr vendor, Cr cash/bank).',
  expense: 'Shop expense paid from cash or bank (Dr expense head, Cr cash/bank).',
  journal: 'Free-form double entry for adjustments. Debits must equal credits.',
};

export function VoucherModal({ type, partyId, suggested, onClose, onDone }: { type: VType; partyId?: number; suggested?: number; onClose: () => void; onDone: () => void }) {
  const { data: lk } = useLookups();
  const toast = useToast();
  const [f, setF] = useState<any>({ partyId: partyId ?? '', methodId: '', accountId: '', amount: suggested ?? 0, date: todayLocal(), payee: '', narration: '' });
  const [lines, setLines] = useState<{ accountId: number | ''; debit: number; credit: number; memo: string }[]>([{ accountId: '', debit: 0, credit: 0, memo: '' }, { accountId: '', debit: 0, credit: 0, memo: '' }]);
  const [busy, setBusy] = useState(false);
  if (!lk) return null;
  const methodId = f.methodId || lk.paymentMethods[0]?.id;
  const dr = r2(lines.reduce((s, l) => s + (l.debit || 0), 0));
  const cr = r2(lines.reduce((s, l) => s + (l.credit || 0), 0));
  const save = async () => {
    setBusy(true);
    try {
      let r: { voucherNo: string };
      if (type === 'journal') r = await api.post('/vouchers/journal', { date: f.date, narration: f.narration, lines: lines.filter((l) => l.accountId && (l.debit || l.credit)).map((l) => ({ accountId: l.accountId, debit: l.debit || 0, credit: l.credit || 0, memo: l.memo || undefined })) });
      else r = await api.post(`/vouchers/${type}`, {
        ...(type === 'receipt' ? { customerId: Number(f.partyId) } : type === 'payment' ? { vendorId: Number(f.partyId) } : { accountId: Number(f.accountId) }),
        methodId: Number(methodId), amount: f.amount, date: f.date, payee: f.payee || null, narration: f.narration || null,
      });
      toast.success(`${LABEL[type]} ${r.voucherNo} posted`);
      onDone();
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  const valid = type === 'journal' ? dr > 0 && dr === cr && f.narration.trim().length >= 3 : f.amount > 0 && (type === 'expense' ? !!f.accountId : !!f.partyId);
  return (
    <Modal open onClose={onClose} title={LABEL[type]} subtitle={HELP[type]} size={type === 'journal' ? 'xl' : 'md'} footer={<>
      <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy || !valid} onClick={save}>{busy && <Spinner />}Post voucher</button>
    </>}>
      {type === 'journal' ? (
        <div className="space-y-3">
          <div className="grid gap-3 md:grid-cols-[10rem_1fr]">
            <Field label="Date"><Input type="date" value={f.date} max={todayLocal()} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
            <Field label="Narration" required><Input value={f.narration} onChange={(e) => setF({ ...f, narration: e.target.value })} placeholder="What is this entry for?" /></Field>
          </div>
          <table className="table">
            <thead><tr><th>Account</th><th>Memo</th><th className="num w-36">Debit</th><th className="num w-36">Credit</th><th className="w-8" /></tr></thead>
            <tbody>{lines.map((l, i) => (
              <tr key={i}>
                <td><select className="input" value={l.accountId} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, accountId: e.target.value ? Number(e.target.value) : '' } : x)))}>
                  <option value="">— account —</option>{lk.postableAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></td>
                <td><Input value={l.memo} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, memo: e.target.value } : x)))} /></td>
                <td><NumberInput className="text-right" value={l.debit} min={0} onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, debit: v, credit: v ? 0 : x.credit } : x)))} /></td>
                <td><NumberInput className="text-right" value={l.credit} min={0} onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, credit: v, debit: v ? 0 : x.debit } : x)))} /></td>
                <td>{lines.length > 2 && <button className="text-ink-400 hover:text-red-600" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 className="h-4 w-4" /></button>}</td>
              </tr>
            ))}</tbody>
            <tfoot><tr className="font-semibold"><td><button className="btn btn-ghost btn-sm" onClick={() => setLines([...lines, { accountId: '', debit: 0, credit: 0, memo: '' }])}><Plus className="h-3.5 w-3.5" /> Add line</button></td><td className="text-right text-ink-500">Totals</td><td className="num">{money(dr, { decimals: true })}</td><td className="num">{money(cr, { decimals: true })}</td><td /></tr></tfoot>
          </table>
          <div className={dr === cr && dr > 0 ? 'text-sm text-emerald-700' : 'text-sm text-red-600'}>{dr === cr && dr > 0 ? 'Balanced ✓' : `Difference Rs ${money(Math.abs(dr - cr), { decimals: true })} — debits must equal credits`}</div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {type === 'receipt' && <Field label="Customer" required className="md:col-span-2"><Select value={f.partyId} disabled={!!partyId} onChange={(e) => setF({ ...f, partyId: e.target.value })}><option value="">— Select —</option>{lk.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>}
          {type === 'payment' && <Field label="Vendor" required className="md:col-span-2"><Select value={f.partyId} disabled={!!partyId} onChange={(e) => setF({ ...f, partyId: e.target.value })}><option value="">— Select —</option>{lk.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field>}
          {type === 'expense' && <Field label="Expense head" required className="md:col-span-2"><Select value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })}><option value="">— Select —</option>{lk.expenseAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>}
          <Field label={type === 'receipt' ? 'Received into' : 'Paid from'}><Select value={methodId} onChange={(e) => setF({ ...f, methodId: e.target.value })}>{lk.paymentMethods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
          <Field label="Amount (Rs)" required><NumberInput className="text-right font-semibold" value={f.amount} min={0} onChange={(v) => setF({ ...f, amount: v })} /></Field>
          <Field label="Date"><Input type="date" value={f.date} max={todayLocal()} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field label={type === 'receipt' ? 'Received from (person)' : 'Paid to (person)'}><Input value={f.payee} onChange={(e) => setF({ ...f, payee: e.target.value })} /></Field>
          <Field label="Narration" className="md:col-span-2"><Textarea rows={2} value={f.narration} onChange={(e) => setF({ ...f, narration: e.target.value })} /></Field>
        </div>
      )}
    </Modal>
  );
}

export function Vouchers() {
  const [range, setRange] = useState<Range>(monthRange());
  const [type, setType] = useState<'' | VType>('');
  const [modal, setModal] = useState<VType | null>(null);
  const [je, setJe] = useState<number | null>(null);
  const { can } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['vouchers', range, type], queryFn: () => api.get<any[]>('/vouchers', { ...range, type: type || undefined }) });
  const tones = { receipt: 'green', payment: 'amber', expense: 'red', journal: 'violet' } as const;
  return (
    <div>
      <PageHeader title="Vouchers" subtitle="Receipts, payments, expenses and journal entries" actions={can('accounting.post') && <>
        <button className="btn btn-secondary" onClick={() => setModal('receipt')}><ArrowDownLeft className="h-4 w-4 text-emerald-600" /> Receipt</button>
        <button className="btn btn-secondary" onClick={() => setModal('payment')}><ArrowUpRight className="h-4 w-4 text-amber-600" /> Payment</button>
        <button className="btn btn-secondary" onClick={() => setModal('expense')}><Receipt className="h-4 w-4 text-red-600" /> Expense</button>
        <button className="btn btn-secondary" onClick={() => setModal('journal')}><BookOpen className="h-4 w-4 text-violet-600" /> Journal</button>
      </>} />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Tabs value={type} onChange={setType} items={[{ value: '', label: 'All' }, { value: 'receipt', label: 'Receipts' }, { value: 'payment', label: 'Payments' }, { value: 'expense', label: 'Expenses' }, { value: 'journal', label: 'Journals' }]} />
        <div className="ml-auto"><DateRange value={range} onChange={setRange} /></div>
      </div>
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => setJe(r.journal_entry_id)} exportName="vouchers"
          columns={[
            { key: 'no', header: 'Voucher', cell: (r) => <span className="font-medium">{r.voucher_no}</span>, value: (r) => r.voucher_no },
            { key: 'type', header: 'Type', cell: (r) => <Badge tone={tones[r.type as VType]}>{r.type}</Badge>, value: (r) => r.type },
            { key: 'date', header: 'Date', cell: (r) => date(r.date), value: (r) => r.date },
            { key: 'party', header: 'Party / head', cell: (r) => r.party ?? r.account ?? '—', value: (r) => r.party ?? r.account },
            { key: 'method', header: 'Cash / bank', cell: (r) => r.method ?? '—', value: (r) => r.method },
            { key: 'narr', className: 'wrap', header: 'Narration', cell: (r) => <span className="text-ink-600">{r.narration}</span>, value: (r) => r.narration },
            { key: 'user', header: 'By', cell: (r) => <span className="text-ink-500">{r.user}</span>, value: (r) => r.user },
            { key: 'amt', header: 'Amount', num: true, cell: (r) => <span className="font-medium">{money(r.amount, { decimals: true })}</span>, value: (r) => r.amount, footer: money(data?.reduce((s, r) => s + r.amount, 0) ?? 0) },
          ]} />
      </Card>
      {modal && <VoucherModal type={modal} onClose={() => setModal(null)} onDone={() => { setModal(null); qc.invalidateQueries({ queryKey: ['vouchers'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); }} />}
      {je && <JournalModal id={je} onClose={() => setJe(null)} />}
    </div>
  );
}
