import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { date, money } from '@/lib/format';
import { Badge, Card, DataTable, Field, Input, Modal, NumberInput, PageHeader, SearchBox, Select, Spinner, Tabs, Textarea, Toggle, useDebounced, useToast } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type PartyKind = 'customer' | 'vendor';

export function PartyForm({ kind, initial, onClose, onSaved }: { kind: PartyKind; initial?: any; onClose: () => void; onSaved: (id: number) => void }) {
  const toast = useToast();
  const [f, setF] = useState<any>(() => ({
    code: initial?.code ?? '', name: initial?.name ?? '', phone: initial?.phone ?? '', email: initial?.email ?? '', contact_person: initial?.contact_person ?? '',
    cnic: initial?.cnic ?? '', address: initial?.address ?? '', city: initial?.city ?? '', credit_limit: initial?.credit_limit ?? 0, opening_balance: initial?.opening_balance ?? 0,
    gst_status: initial?.gst_status ?? 'none', filer_status: initial?.filer_status ?? 'none', active: initial ? !!initial.active : true,
  }));
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setF({ ...f, [k]: v });
  const save = async () => {
    setBusy(true);
    try {
      const body: any = { ...f, code: f.code || null };
      if (kind === 'vendor') { delete body.cnic; delete body.credit_limit; delete body.gst_status; delete body.filer_status; }
      if (initial) { delete body.opening_balance; await api.put(`/${kind}s/${initial.id}`, body); onSaved(initial.id); }
      else { const r = await api.post<{ id: number }>(`/${kind}s`, body); onSaved(r.id); }
      toast.success(`${kind === 'customer' ? 'Customer' : 'Vendor'} saved`);
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={`${initial ? 'Edit' : 'New'} ${kind}`} size="lg" footer={<>
      <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy || f.name.trim().length < 2} onClick={save}>{busy && <Spinner />}Save</button>
    </>}>
      <div className="grid gap-4 md:grid-cols-3">
        <Field label={kind === 'customer' ? 'Customer / business name' : 'Vendor name'} required className="md:col-span-2"><Input autoFocus value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Code" hint="Leave blank to auto-number"><Input value={f.code} onChange={(e) => set('code', e.target.value)} /></Field>
        <Field label="Phone"><Input inputMode="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="Contact person"><Input value={f.contact_person} onChange={(e) => set('contact_person', e.target.value)} /></Field>
        <Field label="Email"><Input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Address" className="md:col-span-2"><Textarea rows={2} value={f.address} onChange={(e) => set('address', e.target.value)} /></Field>
        <Field label="City"><Input value={f.city} onChange={(e) => set('city', e.target.value)} /></Field>
        {kind === 'customer' && <>
          <Field label="CNIC" hint="12345-1234567-1"><Input value={f.cnic} onChange={(e) => set('cnic', e.target.value)} /></Field>
          <Field label="Sales tax status"><Select value={f.gst_status} onChange={(e) => set('gst_status', e.target.value)}><option value="none">Not applicable</option><option value="registered">Registered (STRN)</option><option value="unregistered">Unregistered</option></Select></Field>
          <Field label="Income tax (AIT)"><Select value={f.filer_status} onChange={(e) => set('filer_status', e.target.value)}><option value="none">Not applicable</option><option value="filer">Filer (ATL)</option><option value="non_filer">Non-filer</option></Select></Field>
          <Field label="Credit limit (Rs)" hint="0 = no limit"><NumberInput value={f.credit_limit} min={0} onChange={(v) => set('credit_limit', v)} /></Field>
        </>}
        {!initial && <Field label="Opening balance (Rs)" hint={kind === 'customer' ? 'What they already owe you' : 'What you already owe them'}><NumberInput value={f.opening_balance} onChange={(v) => set('opening_balance', v)} /></Field>}
        {initial && <div className="flex items-end pb-2"><Toggle checked={f.active} onChange={(v) => set('active', v)} label="Active" /></div>}
      </div>
    </Modal>
  );
}

function PartyList({ kind }: { kind: PartyKind }) {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'all' | 'due'>('all');
  const [form, setForm] = useState(false);
  const deb = useDebounced(search);
  const nav = useNavigate();
  const qc = useQueryClient();
  const { can } = useAuth();
  const { data, isLoading } = useQuery({ queryKey: [`${kind}s`, deb, tab], queryFn: () => api.get<any[]>(`/${kind}s`, { search: deb, status: tab === 'due' ? 'due' : undefined }) });
  const totalBal = data?.reduce((s, r) => s + (r.balance > 0 ? r.balance : 0), 0) ?? 0;
  const isC = kind === 'customer';
  return (
    <div>
      <PageHeader title={isC ? 'Customers' : 'Vendors'} subtitle={`${data?.length ?? 0} ${kind}s · Rs ${money(totalBal)} ${isC ? 'receivable' : 'payable'}`}
        actions={can(isC ? 'customers.manage' : 'vendors.manage') && <button className="btn btn-primary" onClick={() => setForm(true)}><UserPlus className="h-4 w-4" /> New {kind}</button>} />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        {isC && <Tabs value={tab} onChange={setTab} items={[{ value: 'all', label: 'All' }, { value: 'due', label: 'With balance due' }]} />}
        <SearchBox value={search} onChange={setSearch} placeholder="Name, phone or code" className="w-72" />
      </div>
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => nav(`/${kind}s/${r.id}`)} exportName={`${kind}s`}
          columns={[
            { key: 'code', header: 'Code', cell: (r) => <span className="text-ink-500">{r.code}</span>, value: (r) => r.code },
            { key: 'name', header: 'Name', cell: (r) => <div><div className="font-medium">{r.name}</div>{r.contact_person && <div className="text-xs text-ink-500">{r.contact_person}</div>}</div>, value: (r) => r.name },
            { key: 'phone', header: 'Phone', cell: (r) => r.phone ?? '—', value: (r) => r.phone },
            { key: 'city', header: 'City', cell: (r) => r.city ?? '—', value: (r) => r.city },
            ...(isC ? [
              { key: 'tax', header: 'Tax', cell: (r: any) => <span className="flex gap-1">{r.gst_status !== 'none' && <Badge tone={r.gst_status === 'registered' ? 'blue' : 'gray'}>GST {r.gst_status === 'registered' ? 'reg' : 'unreg'}</Badge>}{r.filer_status !== 'none' && <Badge tone={r.filer_status === 'filer' ? 'green' : 'amber'}>{r.filer_status === 'filer' ? 'Filer' : 'Non-filer'}</Badge>}</span> },
              { key: 'limit', header: 'Credit limit', num: true, cell: (r: any) => (r.credit_limit ? money(r.credit_limit) : '—'), value: (r: any) => r.credit_limit },
            ] : []),
            { key: 'last', header: isC ? 'Last sale' : 'Last purchase', cell: (r) => date(isC ? r.last_sale : r.last_purchase), value: (r) => (isC ? r.last_sale : r.last_purchase) },
            { key: 'bal', header: isC ? 'Receivable' : 'Payable', num: true, cell: (r) => <span className={r.balance > 0 ? 'font-semibold text-ink-900' : r.balance < 0 ? 'text-emerald-700' : 'text-ink-400'}>{money(r.balance)}</span>, value: (r) => r.balance },
            { key: 'st', header: '', cell: (r) => !r.active && <Badge tone="red">Inactive</Badge> },
          ]} />
      </Card>
      {form && <PartyForm kind={kind} onClose={() => setForm(false)} onSaved={(id) => { setForm(false); qc.invalidateQueries({ queryKey: [`${kind}s`] }); qc.invalidateQueries({ queryKey: ['lookups'] }); nav(`/${kind}s/${id}`); }} />}
    </div>
  );
}

export const Customers = () => <PartyList kind="customer" />;
export const Vendors = () => <PartyList kind="vendor" />;
