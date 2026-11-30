import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Pencil, Plus, Save, ShieldCheck, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { money } from '@/lib/format';
import { Badge, Card, DataTable, Field, Input, Loading, Modal, NumberInput, PageHeader, Select, Spinner, Textarea, Toggle, useToast, cx } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
export function StoreSettings() {
  const { data, isLoading } = useQuery({ queryKey: ['settings'], queryFn: () => api.get<any>('/settings') });
  const [f, setF] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const { refresh } = useAuth();
  const qc = useQueryClient();
  useEffect(() => { if (data) setF(data); }, [data]);
  if (isLoading || !f) return <Loading />;
  const s = (k: string, v: unknown) => setF({ ...f, store: { ...f.store, [k]: v } });
  const t = (k: string, v: number) => setF({ ...f, tax_rates: { ...f.tax_rates, [k]: v } });
  return (
    <div>
      <PageHeader title="Store settings" subtitle="Business identity on receipts and invoices, tax rates and selling rules" actions={<button className="btn btn-primary" disabled={busy} onClick={async () => {
        setBusy(true); try { await api.put('/settings', f); await refresh(); qc.invalidateQueries({ queryKey: ['lookups'] }); toast.success('Settings saved'); } catch (e) { toast.error(e); } finally { setBusy(false); }
      }}>{busy ? <Spinner /> : <Save className="h-4 w-4" />} Save settings</button>} />
      <div className="grid gap-5 xl:grid-cols-3">
        <Card title="Business details" className="xl:col-span-2">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Business name" required><Input value={f.store.name ?? ''} onChange={(e) => s('name', e.target.value)} /></Field>
            <Field label="Tagline"><Input value={f.store.tagline ?? ''} onChange={(e) => s('tagline', e.target.value)} /></Field>
            <Field label="Phone"><Input value={f.store.phone ?? ''} onChange={(e) => s('phone', e.target.value)} /></Field>
            <Field label="Email"><Input value={f.store.email ?? ''} onChange={(e) => s('email', e.target.value)} /></Field>
            <Field label="Address" className="md:col-span-2"><Input value={f.store.address ?? ''} onChange={(e) => s('address', e.target.value)} /></Field>
            <Field label="NTN / tax number"><Input value={f.store.ntn ?? ''} onChange={(e) => s('ntn', e.target.value)} /></Field>
            <Field label="Currency"><Select value={f.store.currency ?? 'PKR'} onChange={(e) => s('currency', e.target.value)}><option>PKR</option><option>AED</option><option>SAR</option><option>USD</option></Select></Field>
            <Field label="Receipt footer (English)" className="md:col-span-2"><Textarea rows={2} value={f.store.receipt_footer ?? ''} onChange={(e) => s('receipt_footer', e.target.value)} /></Field>
            <Field label="Receipt footer (Urdu)" className="md:col-span-2"><Textarea rows={2} dir="rtl" className="urdu" value={f.store.receipt_footer_ur ?? ''} onChange={(e) => s('receipt_footer_ur', e.target.value)} /></Field>
          </div>
        </Card>
        <div className="space-y-5">
          <Card title="Tax rates (%)">
            <p className="mb-3 text-xs text-ink-500">Applied on sale invoices from each customer's tax profile, on the value after discount. Confirm rates with your tax advisor.</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="GST — registered"><NumberInput value={f.tax_rates.gst_registered} min={0} max={100} onChange={(v) => t('gst_registered', v)} /></Field>
              <Field label="GST — unregistered"><NumberInput value={f.tax_rates.gst_unregistered} min={0} max={100} onChange={(v) => t('gst_unregistered', v)} /></Field>
              <Field label="AIT — filer"><NumberInput value={f.tax_rates.ait_filer} min={0} max={100} onChange={(v) => t('ait_filer', v)} /></Field>
              <Field label="AIT — non-filer"><NumberInput value={f.tax_rates.ait_non_filer} min={0} max={100} onChange={(v) => t('ait_non_filer', v)} /></Field>
            </div>
          </Card>
          <Card title="Selling rules">
            <div className="space-y-4">
              <Toggle checked={f.allow_negative_global} onChange={(v) => setF({ ...f, allow_negative_global: v })} label="Allow selling below zero stock" hint="Off (recommended): the POS offers a godown transfer or blocks the sale." />
              <Toggle checked={f.pos_backdate_enabled} onChange={(v) => setF({ ...f, pos_backdate_enabled: v })} label="Allow back-dated POS sales" hint="Lets cashiers choose a past date at checkout." />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function PaymentMethods() {
  const { data, isLoading, refetch } = useQuery({ queryKey: ['payment-methods'], queryFn: () => api.get<any[]>('/payment-methods') });
  const [edit, setEdit] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();
  const save = async () => {
    setBusy(true);
    try {
      if (edit.id) await api.put(`/payment-methods/${edit.id}`, { name: edit.name, active: edit.active });
      else await api.post('/payment-methods', { name: edit.name, code: edit.code, kind: edit.kind, opening_balance: edit.opening_balance || 0 });
      toast.success('Payment method saved'); setEdit(null); refetch(); qc.invalidateQueries({ queryKey: ['lookups'] });
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  return (
    <div>
      <PageHeader title="Payment methods" subtitle="Each bank, wallet or card method has its own ledger account, created automatically" actions={<button className="btn btn-primary" onClick={() => setEdit({ name: '', code: '', kind: 'bank', opening_balance: 0, active: true })}><Plus className="h-4 w-4" /> New method</button>} />
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id}
          columns={[
            { key: 'name', header: 'Method', cell: (r) => <span className="font-medium">{r.name}</span> },
            { key: 'code', header: 'Code', cell: (r) => <span className="text-ink-500">{r.code}</span> },
            { key: 'kind', header: 'Type', cell: (r) => <Badge tone={r.kind === 'cash' ? 'green' : r.kind === 'bank' ? 'blue' : 'violet'}>{r.kind}</Badge> },
            { key: 'acc', header: 'Ledger account', cell: (r) => <span className="text-ink-600">{r.account_code} · {r.account_name}</span> },
            { key: 'bal', header: 'Balance', num: true, cell: (r) => <span className="font-semibold">{money(r.balance, { decimals: true })}</span> },
            { key: 'st', header: 'Status', cell: (r) => (r.active ? <Badge tone="green">Active</Badge> : <Badge tone="red">Off</Badge>) },
            { key: 'e', header: '', cell: (r) => <button className="btn btn-ghost btn-sm" onClick={() => setEdit({ ...r, active: !!r.active })} aria-label="Edit"><Pencil className="h-4 w-4" /></button> },
          ]} />
      </Card>
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.id ? `Edit ${edit.name}` : 'New payment method'} size="sm" footer={<><button className="btn btn-secondary" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" disabled={busy || edit.name.trim().length < 2 || (!edit.id && !edit.code.trim())} onClick={save}>{busy && <Spinner />}Save</button></>}>
          <div className="space-y-3">
            <Field label="Name"><Input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="e.g. Bank Alfalah" /></Field>
            {!edit.id && <>
              <Field label="Short code"><Input value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase() })} placeholder="BAFL" /></Field>
              <Field label="Type"><Select value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}><option value="bank">Bank account</option><option value="wallet">Mobile wallet</option><option value="card">Card machine</option><option value="cash">Cash</option></Select></Field>
              {edit.kind !== 'cash' && <Field label="Opening balance (Rs)" hint="Cannot be changed later — use a journal voucher"><NumberInput value={edit.opening_balance} min={0} onChange={(v) => setEdit({ ...edit, opening_balance: v })} /></Field>}
            </>}
            {edit.id && <Toggle checked={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} label="Active" hint="Inactive methods are hidden at the POS" />}
          </div>
        </Modal>
      )}
    </div>
  );
}

export function Branches() {
  const { data, isLoading, refetch } = useQuery({ queryKey: ['branches-admin'], queryFn: () => api.get<{ branches: any[]; warehouses: any[] }>('/branches') });
  const [edit, setEdit] = useState<any | null>(null);
  const [wh, setWh] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();
  const { refresh } = useAuth();
  if (isLoading || !data) return <Loading />;
  const done = () => { refetch(); qc.invalidateQueries({ queryKey: ['lookups'] }); refresh(); };
  return (
    <div>
      <PageHeader title="Branches & godowns" subtitle="Each branch (outlet) has a main godown that its POS sells from" actions={<button className="btn btn-primary" onClick={() => setEdit({ code: '', name: '', phone: '', address: '', active: true })}><Plus className="h-4 w-4" /> New branch</button>} />
      <div className="grid gap-5 lg:grid-cols-2">
        {data.branches.map((b) => (
          <Card key={b.id} title={<span className="flex items-center gap-2">{b.name} <Badge>{b.code}</Badge>{!!b.is_main && <Badge tone="blue">Head office</Badge>}{!b.active && <Badge tone="red">Inactive</Badge>}</span>}
            actions={<div className="flex gap-1"><button className="btn btn-ghost btn-sm" onClick={() => setWh({ branch_id: b.id, name: '', active: true })}><Plus className="h-3.5 w-3.5" /> Godown</button><button className="btn btn-ghost btn-sm" onClick={() => setEdit({ ...b, active: !!b.active })} aria-label="Edit branch"><Pencil className="h-4 w-4" /></button></div>}>
            <div className="mb-3 text-sm text-ink-600">{[b.address, b.phone].filter(Boolean).join(' · ') || 'No address'} · {b.users} users</div>
            <ul className="divide-y divide-ink-100 rounded-lg border border-ink-200">
              {data.warehouses.filter((w) => w.branch_id === b.id).map((w) => (
                <li key={w.id} className="flex items-center justify-between px-3 py-2 text-sm">
                  <span className="flex items-center gap-2"><span className={cx(!w.active && 'text-ink-400 line-through')}>{w.name}</span>{!!w.is_main && <Badge tone="green">Main · POS</Badge>}</span>
                  <span className="flex items-center gap-3"><span className="text-ink-500">Rs {money(w.stock_value)}</span><button className="-my-1.5 grid h-8 w-8 place-items-center rounded-md text-ink-400 hover:bg-ink-100 hover:text-ink-700" onClick={() => setWh({ ...w, active: !!w.active })} aria-label="Edit godown"><Pencil className="h-3.5 w-3.5" /></button></span>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.id ? `Edit ${edit.name}` : 'New branch'} size="sm" footer={<><button className="btn btn-secondary" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" disabled={busy || edit.name.trim().length < 2 || (!edit.id && !edit.code.trim())} onClick={async () => {
          setBusy(true); try { if (edit.id) await api.put(`/branches/${edit.id}`, { name: edit.name, phone: edit.phone || null, address: edit.address || null, active: edit.active }); else await api.post('/branches', { code: edit.code, name: edit.name, phone: edit.phone || null, address: edit.address || null }); toast.success('Branch saved'); setEdit(null); done(); } catch (e) { toast.error(e); } finally { setBusy(false); }
        }}>{busy && <Spinner />}Save</button></>}>
          <div className="space-y-3">
            {!edit.id && <Field label="Branch code" hint="2–6 letters, used in document numbers (e.g. POS-MO-2026-00001)"><Input value={edit.code} maxLength={6} onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} /></Field>}
            <Field label="Name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Phone"><Input value={edit.phone ?? ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
            <Field label="Address"><Input value={edit.address ?? ''} onChange={(e) => setEdit({ ...edit, address: e.target.value })} /></Field>
            {edit.id && !edit.is_main && <Toggle checked={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} label="Active" />}
          </div>
        </Modal>
      )}
      {wh && (
        <Modal open onClose={() => setWh(null)} title={wh.id ? 'Edit godown' : 'New godown'} size="sm" footer={<><button className="btn btn-secondary" onClick={() => setWh(null)}>Cancel</button><button className="btn btn-primary" disabled={busy || wh.name.trim().length < 2} onClick={async () => {
          setBusy(true); try { if (wh.id) await api.put(`/warehouses/${wh.id}`, { name: wh.name, active: wh.active }); else await api.post('/warehouses', { branch_id: wh.branch_id, name: wh.name }); toast.success('Godown saved'); setWh(null); done(); } catch (e) { toast.error(e); } finally { setBusy(false); }
        }}>{busy && <Spinner />}Save</button></>}>
          <div className="space-y-3">
            <Field label="Godown name"><Input autoFocus value={wh.name} onChange={(e) => setWh({ ...wh, name: e.target.value })} /></Field>
            {wh.id && !wh.is_main && <Toggle checked={wh.active} onChange={(v) => setWh({ ...wh, active: v })} label="Active" hint="Only empty godowns can be deactivated" />}
          </div>
        </Modal>
      )}
    </div>
  );
}

export function Health() {
  const { data, isLoading, refetch, isFetching } = useQuery({ queryKey: ['integrity'], queryFn: () => api.get<any>('/system/integrity') });
  if (isLoading || !data) return <Loading />;
  const checks = [
    { ok: data.journals.ok, title: 'Every journal entry balances', body: data.journals.ok ? 'No entry has debits different from credits.' : `${data.journals.unbalanced.length} unbalanced entries found.` },
    { ok: data.trialBalance.ok, title: 'Trial balance', body: `Total debits Rs ${money(data.trialBalance.d, { decimals: true })} · credits Rs ${money(data.trialBalance.c, { decimals: true })}` },
    { ok: data.stock.ok, title: 'Stock on hand matches the movement ledger', body: data.stock.ok ? 'Cached quantities equal the sum of movements for every product and godown.' : `${data.stock.drift.length} product/godown pairs differ.` },
    { ok: Math.abs(data.inventory.gl - data.inventory.movementsAtCost) < 5, title: 'Inventory account matches stock at cost', body: `Ledger Rs ${money(data.inventory.gl, { decimals: true })} · movements Rs ${money(data.inventory.movementsAtCost, { decimals: true })} (difference is paisa rounding)` },
  ];
  return (
    <div>
      <PageHeader title="System health" subtitle="Live integrity checks on the ledger and stock — measured, not decorative" actions={<button className="btn btn-secondary" onClick={() => refetch()} disabled={isFetching}>{isFetching && <Spinner />}Run checks again</button>} />
      <div className="grid gap-4 md:grid-cols-2">
        {checks.map((c) => (
          <div key={c.title} className={cx('card flex gap-3 p-4', !c.ok && 'border-red-200')}>
            {c.ok ? <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" /> : <XCircle className="h-6 w-6 shrink-0 text-red-600" />}
            <div><div className="font-medium">{c.title}</div><div className="mt-0.5 text-sm text-ink-600">{c.body}</div></div>
          </div>
        ))}
      </div>
      <div className="card mt-5 flex gap-3 p-4 text-sm text-ink-600"><ShieldCheck className="h-5 w-5 shrink-0 text-brand-600" />Postings go through one service that refuses unbalanced entries, and every stock change is written together with its movement record in one database transaction.</div>
    </div>
  );
}
