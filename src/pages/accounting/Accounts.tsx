import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Plus, Printer } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { date, money } from '@/lib/format';
import { Badge, Card, cx, DataTable, DateRange, Empty, ErrorState, Field, Input, Loading, Modal, PageHeader, SearchBox, Select, Spinner, Tabs, monthRange, useDebounced, useToast, type Range, useIsMobile } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Acc { id: number; code: string; name: string; type: string; parent_id: number | null; is_postable: number; system_key: string | null; balance: number; total: number; has_children: boolean }

const SOURCE_LINK: Record<string, (id: number) => string> = {
  pos_sale: (id) => `/sales/${id}`, sale_invoice: (id) => `/sales/${id}`, purchase_invoice: (id) => `/purchasing/invoices/${id}`, purchase_return: (id) => `/purchasing/returns/${id}`, grn: (id) => `/purchasing/grns/${id}`,
  delivery_challan: (id) => `/sales/docs/challans/${id}`,
};

export function JournalModal({ id, onClose }: { id: number; onClose: () => void }) {
  const { data: e, isLoading } = useQuery({ queryKey: ['journal', id], queryFn: () => api.get<any>(`/journals/${id}`) });
  return (
    <Modal open onClose={onClose} title={e ? `Journal ${e.entry_no}` : 'Journal'} subtitle={e && `${date(e.date)} · ${e.narration}`} size="lg" footer={e && <>
      <button className="btn btn-secondary" onClick={() => window.open(`/print/journal/${e.id}`, '_blank', 'width=900,height=1000')}><Printer className="h-4 w-4" /> Print</button>
      {e.source_type && SOURCE_LINK[e.source_type] && e.source_id && <Link className="btn btn-secondary" to={SOURCE_LINK[e.source_type](e.source_id)} onClick={onClose}>Open {e.source_no}</Link>}
      <button className="btn btn-primary" onClick={onClose}>Close</button>
    </>}>
      {isLoading || !e ? <Loading /> : (
        <>
          <div className="mb-3 flex flex-wrap gap-2 text-xs">{e.is_system ? <Badge tone="blue">System posted</Badge> : <Badge tone="violet">Manual</Badge>}{e.reversal_of && <Badge tone="amber">Reversed</Badge>}<span className="text-ink-500">by {e.created_by_name ?? '—'} · {e.branch}</span></div>
          <table className="table">
            <thead><tr><th>Account</th><th>Memo</th><th className="num">Debit</th><th className="num">Credit</th></tr></thead>
            <tbody>{e.lines.map((l: any) => <tr key={l.id}><td><span className="text-ink-500">{l.code}</span> {l.name}</td><td className="text-ink-600">{l.memo}</td><td className="num">{l.debit ? money(l.debit, { decimals: true }) : ''}</td><td className="num">{l.credit ? money(l.credit, { decimals: true }) : ''}</td></tr>)}</tbody>
            <tfoot><tr className="bg-ink-50 font-semibold"><td colSpan={2} className="px-3 py-2">Total</td><td className="num px-3">{money(e.lines.reduce((s: number, l: any) => s + l.debit, 0), { decimals: true })}</td><td className="num px-3">{money(e.lines.reduce((s: number, l: any) => s + l.credit, 0), { decimals: true })}</td></tr></tfoot>
          </table>
        </>
      )}
    </Modal>
  );
}

export function Accounts() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['accounts'], queryFn: () => api.get<Acc[]>('/accounts') });
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [add, setAdd] = useState(false);
  const { can } = useAuth();
  const narrow = useIsMobile();
  const byParent = useMemo(() => {
    const m = new Map<number | null, Acc[]>();
    for (const a of data ?? []) m.set(a.parent_id, [...(m.get(a.parent_id) ?? []), a]);
    return m;
  }, [data]);
  useEffect(() => { if (data && !open.size) setOpen(new Set(data.filter((a) => !a.parent_id || ['1100', '2100', '4100', '5100'].includes(a.code)).map((a) => a.id))); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (isLoading) return <Loading />;
  if (error) return <ErrorState error={error} retry={refetch} />;
  const render = (parent: number | null, depth: number): JSX.Element[] => (byParent.get(parent) ?? []).flatMap((a) => {
    const isOpen = open.has(a.id);
    return [
      <tr key={a.id} className={cx(!a.parent_id && 'bg-ink-50 font-semibold')}>
        <td className="!whitespace-normal" style={{ paddingLeft: 12 + depth * (narrow ? 10 : 20) }}>
          <span className="flex items-center gap-1.5">
            {a.has_children ? <button className="-my-1.5 -ml-2 grid h-8 w-8 shrink-0 place-items-center rounded-md text-ink-400 hover:bg-ink-100" onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(a.id)) n.delete(a.id); else n.add(a.id); return n; })} aria-label={isOpen ? 'Collapse' : 'Expand'}><ChevronRight className={cx('h-4 w-4 transition', isOpen && 'rotate-90')} /></button> : <span className="-ml-2 w-8 shrink-0" />}
            <span className="hidden w-20 shrink-0 text-ink-500 sm:inline">{a.code}</span>
            <span className="min-w-0">
              {a.is_postable ? <Link to={`/accounting/ledger?account=${a.id}`} className="hover:text-brand-700 hover:underline">{a.name}</Link> : a.name}
              <span className="block text-[11px] font-normal text-ink-500 sm:hidden">{a.code}{a.system_key ? ' · system' : ''}</span>
            </span>
            {a.system_key && <Badge className="ml-1 hidden sm:inline-flex">system</Badge>}
          </span>
        </td>
        <td className="hidden capitalize text-ink-500 sm:table-cell">{a.type}</td>
        <td className="num">{money(a.has_children ? a.total : a.balance, { decimals: true })}</td>
      </tr>,
      ...(isOpen ? render(a.id, depth + 1) : []),
    ];
  });
  return (
    <div>
      <PageHeader title="Chart of accounts" subtitle="Balances in natural sign: assets & expenses as debit, the rest as credit. Customer, vendor, bank and expense accounts are created automatically." actions={<>
        <button className="btn btn-secondary" onClick={() => setOpen(new Set(data!.filter((a) => a.has_children).map((a) => a.id)))}>Expand all</button>
        {can('accounting.post') && <button className="btn btn-primary" onClick={() => setAdd(true)}><Plus className="h-4 w-4" /> Sub-account</button>}
      </>} />
      <Card pad={false}><table className="table no-stack"><thead><tr><th>Account</th><th className="hidden sm:table-cell">Type</th><th className="num">Balance</th></tr></thead><tbody>{render(null, 0)}</tbody></table></Card>
      {add && <AddAccount accounts={data!} onClose={() => setAdd(false)} onDone={() => { setAdd(false); refetch(); }} />}
    </div>
  );
}

function AddAccount({ accounts, onClose, onDone }: { accounts: Acc[]; onClose: () => void; onDone: () => void }) {
  const [parentId, setParentId] = useState<number | ''>('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();
  const parents = accounts.filter((a) => !['ar', 'ap'].includes(a.system_key ?? '') && !a.system_key?.match(/^(cash|inventory|cogs|sales|grni|gdni)$/));
  return (
    <Modal open onClose={onClose} title="New sub-account" subtitle="Use this for new expense heads, fixed assets or capital accounts." size="sm" footer={<>
      <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy || !parentId || name.trim().length < 2} onClick={async () => { setBusy(true); try { await api.post('/accounts', { parentId, name }); toast.success('Account created'); qc.invalidateQueries({ queryKey: ['lookups'] }); onDone(); } catch (e) { toast.error(e); } finally { setBusy(false); } }}>{busy && <Spinner />}Create</button>
    </>}>
      <div className="space-y-3">
        <Field label="Under"><Select value={parentId} onChange={(e) => setParentId(Number(e.target.value))}><option value="">— Parent account —</option>{parents.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</Select></Field>
        <Field label="Account name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

export function Ledger() {
  const [sp, setSp] = useSearchParams();
  const accountId = Number(sp.get('account')) || '';
  const [range, setRange] = useState<Range>(monthRange());
  const [je, setJe] = useState<number | null>(null);
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.get<Acc[]>('/accounts') });
  const { data, isLoading } = useQuery({ queryKey: ['ledger', accountId, range], queryFn: () => api.get<any>('/ledger', { accountId, ...range }), enabled: !!accountId });
  return (
    <div>
      <PageHeader title="General ledger" subtitle="Every posting to an account, with running balance" actions={<DateRange value={range} onChange={setRange} />} />
      <Card className="mb-4">
        <Field label="Account"><Select value={accountId} onChange={(e) => setSp({ account: e.target.value })}><option value="">— Choose an account —</option>{accounts.data?.map((a) => <option key={a.id} value={a.id}>{' '.repeat((a.code.split('-').length - 1) * 3)}{a.code} · {a.name}</option>)}</Select></Field>
      </Card>
      {!accountId ? <Card><Empty title="Choose an account" body="Pick any account — header accounts include all their sub-accounts." /></Card> : isLoading || !data ? <Loading /> : (
        <Card pad={false} title={`${data.account.code} · ${data.account.name}`} actions={<span className="text-sm">Opening <b>{money(data.opening, { decimals: true })}</b> → Closing <b>{money(data.closing, { decimals: true })}</b></span>}>
          <DataTable rows={data.lines} rowKey={(r: any) => `${r.entry_id}-${r.account_code}-${r.debit}-${r.credit}`} onRowClick={(r: any) => setJe(r.entry_id)} exportName={`ledger-${data.account.code}`}
            columns={[
              { key: 'date', header: 'Date', cell: (r: any) => date(r.date), value: (r: any) => r.date },
              { key: 'no', header: 'Entry', cell: (r: any) => <span className="font-medium">{r.source_no ?? r.entry_no}</span>, value: (r: any) => r.source_no ?? r.entry_no },
              ...(data.account.is_postable ? [] : [{ key: 'acc', header: 'Account', cell: (r: any) => <span className="text-ink-600">{r.account_name}</span>, value: (r: any) => r.account_name }]),
              { key: 'narr', className: 'wrap', header: 'Narration', cell: (r: any) => <span className="text-ink-600">{r.narration}{r.memo ? ` — ${r.memo}` : ''}</span>, value: (r: any) => r.narration },
              { key: 'dr', header: 'Debit', num: true, cell: (r: any) => (r.debit ? money(r.debit, { decimals: true }) : ''), value: (r: any) => r.debit, footer: money(data.totals.debit, { decimals: true }) },
              { key: 'cr', header: 'Credit', num: true, cell: (r: any) => (r.credit ? money(r.credit, { decimals: true }) : ''), value: (r: any) => r.credit, footer: money(data.totals.credit, { decimals: true }) },
              { key: 'bal', header: 'Balance', num: true, cell: (r: any) => <span className="font-medium">{money(r.balance, { decimals: true })}</span>, value: (r: any) => r.balance, footer: money(data.closing, { decimals: true }) },
            ]} />
        </Card>
      )}
      {je && <JournalModal id={je} onClose={() => setJe(null)} />}
    </div>
  );
}

export function Journals() {
  const [sp] = useSearchParams();
  const [range, setRange] = useState<Range>(monthRange());
  const [kind, setKind] = useState<'' | 'system' | 'manual'>('');
  const [search, setSearch] = useState('');
  const [je, setJe] = useState<number | null>(Number(sp.get('open')) || null);
  const deb = useDebounced(search);
  const { data, isLoading } = useQuery({ queryKey: ['journals', range, kind, deb], queryFn: () => api.get<any[]>('/journals', { ...range, kind: kind || undefined, search: deb }) });
  return (
    <div>
      <PageHeader title="Journal entries" subtitle="Every double entry in the books. System entries come from documents and cannot be edited — cancel the document instead." actions={<DateRange value={range} onChange={setRange} />} />
      <div className="mb-3 flex flex-wrap gap-3">
        <Tabs value={kind} onChange={setKind} items={[{ value: '', label: 'All' }, { value: 'system', label: 'System' }, { value: 'manual', label: 'Manual' }]} />
        <SearchBox value={search} onChange={setSearch} placeholder="Entry, document or narration" className="w-72" />
      </div>
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => setJe(r.id)} exportName="journals"
          columns={[
            { key: 'no', header: 'Entry', cell: (r) => <span className="font-medium">{r.entry_no}</span>, value: (r) => r.entry_no },
            { key: 'date', header: 'Date', cell: (r) => date(r.date), value: (r) => r.date },
            { key: 'src', header: 'Document', cell: (r) => r.source_no ?? '—', value: (r) => r.source_no },
            { key: 'narr', className: 'wrap', header: 'Narration', cell: (r) => <span className="text-ink-600">{r.narration}</span>, value: (r) => r.narration },
            { key: 'k', header: '', cell: (r) => (r.is_system ? <Badge tone="blue">System</Badge> : <Badge tone="violet">Manual</Badge>) },
            { key: 'amt', header: 'Amount', num: true, cell: (r) => money(r.amount, { decimals: true }), value: (r) => r.amount },
          ]} />
      </Card>
      {je && <JournalModal id={je} onClose={() => setJe(null)} />}
    </div>
  );
}
