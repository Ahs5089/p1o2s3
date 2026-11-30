import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Pencil, Plus, ShieldCheck, UserPlus } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLookups } from '@/lib/hooks';
import { dateTime } from '@/lib/format';
import { Badge, Card, DataTable, DateRange, Field, Input, Modal, PageHeader, SearchBox, Select, Spinner, Toggle, monthRange, useDebounced, useToast, type Range } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
const genPassword = () => {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const r = crypto.getRandomValues(new Uint32Array(10));
  return Array.from(r, (n) => a[n % a.length]).join('') + '@1';
};

export function Users() {
  const { data, isLoading, refetch } = useQuery({ queryKey: ['users'], queryFn: () => api.get<any[]>('/users') });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api.get<{ roles: any[] }>('/roles') });
  const { data: lk } = useLookups();
  const { me } = useAuth();
  const [edit, setEdit] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const save = async () => {
    setBusy(true);
    try {
      if (edit.id) await api.put(`/users/${edit.id}`, { name: edit.name, role_id: edit.role_id, branch_id: edit.branch_id, active: edit.active, password: edit.password || '' });
      else await api.post('/users', { name: edit.name, email: edit.email, role_id: edit.role_id, branch_id: edit.branch_id, password: edit.password });
      toast.success('User saved', edit.password ? 'Share the password with them securely; they can change it after signing in.' : undefined);
      setEdit(null); refetch();
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  return (
    <div>
      <PageHeader title="Users" subtitle="Staff accounts, their role and the branch they work in" actions={<button className="btn btn-primary" onClick={() => setEdit({ name: '', email: '', role_id: roles.data?.roles.find((r) => r.slug === 'cashier')?.id, branch_id: me?.branchId, password: genPassword(), active: true })}><UserPlus className="h-4 w-4" /> New user</button>} />
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id}
          columns={[
            { key: 'name', header: 'Name', cell: (r) => <div><div className="font-medium">{r.name}{r.id === me?.user.id && <Badge tone="blue" className="ml-2">You</Badge>}</div><div className="text-xs text-ink-500">{r.email}</div></div>, value: (r) => r.name },
            { key: 'role', header: 'Role', cell: (r) => <Badge tone={r.role === 'Owner' ? 'violet' : 'gray'}>{r.role}</Badge>, value: (r) => r.role },
            { key: 'branch', header: 'Branch', cell: (r) => r.branch ?? 'All branches', value: (r) => r.branch },
            { key: 'last', header: 'Last sign-in', cell: (r) => <span className="text-ink-600">{dateTime(r.last_login_at)}</span>, value: (r) => r.last_login_at },
            { key: 'st', header: 'Status', cell: (r) => (!r.active ? <Badge tone="red">Disabled</Badge> : r.locked_until && r.locked_until > new Date().toISOString() ? <Badge tone="amber">Locked</Badge> : <Badge tone="green">Active</Badge>) },
            { key: 'e', header: '', cell: (r) => <button className="btn btn-ghost btn-sm" onClick={() => setEdit({ ...r, active: !!r.active, password: '' })} aria-label="Edit"><Pencil className="h-4 w-4" /></button> },
          ]} />
      </Card>
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.id ? `Edit ${edit.name}` : 'New user'} size="md" footer={<><button className="btn btn-secondary" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" disabled={busy || edit.name.trim().length < 2 || (!edit.id && (!edit.email || (edit.password ?? '').length < 8)) || (!!edit.password && edit.password.length < 8)} onClick={save}>{busy && <Spinner />}Save user</button></>}>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Full name"><Input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Email (sign-in)"><Input type="email" disabled={!!edit.id} value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
            <Field label="Role"><Select value={edit.role_id ?? ''} onChange={(e) => setEdit({ ...edit, role_id: Number(e.target.value) })}>{roles.data?.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>
            <Field label="Branch"><Select value={edit.branch_id ?? ''} onChange={(e) => setEdit({ ...edit, branch_id: e.target.value ? Number(e.target.value) : null })}><option value="">All branches</option>{lk?.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
            <Field label={edit.id ? 'Reset password' : 'Initial password'} hint={edit.id ? 'Leave blank to keep the current password. Resetting signs them out everywhere.' : 'At least 8 characters'} className="md:col-span-2">
              <div className="flex gap-2"><Input value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} autoComplete="new-password" /><button type="button" className="btn btn-secondary" onClick={() => setEdit({ ...edit, password: genPassword() })}><KeyRound className="h-4 w-4" /> Generate</button></div>
            </Field>
            {edit.id && <Toggle checked={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} label="Account active" hint="Disabled users cannot sign in" />}
          </div>
        </Modal>
      )}
    </div>
  );
}

export function Roles() {
  const { data, isLoading, refetch } = useQuery({ queryKey: ['roles'], queryFn: () => api.get<{ catalogue: { key: string; label: string; module: string }[]; roles: any[] }>('/roles') });
  const [edit, setEdit] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();
  if (isLoading || !data) return null;
  const modules = [...new Set(data.catalogue.map((c) => c.module))];
  const save = async () => {
    setBusy(true);
    try {
      if (edit.id) await api.put(`/roles/${edit.id}`, { name: edit.name, description: edit.description, permissions: edit.permissions });
      else await api.post('/roles', { name: edit.name, description: edit.description, permissions: edit.permissions });
      toast.success('Role saved'); setEdit(null); refetch(); qc.invalidateQueries({ queryKey: ['users'] });
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  return (
    <div>
      <PageHeader title="Roles & permissions" subtitle="What each role may see and do. Checked on the server for every request." actions={<button className="btn btn-primary" onClick={() => setEdit({ name: '', description: '', permissions: [] })}><Plus className="h-4 w-4" /> New role</button>} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {data.roles.map((r) => (
          <div key={r.id} className="card flex flex-col p-4">
            <div className="flex items-center justify-between"><div className="font-semibold">{r.name}</div>{r.is_system ? <Badge tone="violet"><ShieldCheck className="h-3 w-3" /> Full access</Badge> : <button className="btn btn-ghost btn-sm" onClick={() => setEdit({ ...r })}><Pencil className="h-4 w-4" /></button>}</div>
            <p className="mt-1 text-sm text-ink-500">{r.description}</p>
            <div className="mt-auto flex justify-between pt-3 text-xs text-ink-500"><span>{r.permissions.length} permissions</span><span>{r.users} users</span></div>
          </div>
        ))}
      </div>
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.id ? `Edit role — ${edit.name}` : 'New role'} size="xl" footer={<><button className="btn btn-secondary" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" disabled={busy || edit.name.trim().length < 2} onClick={save}>{busy && <Spinner />}Save role</button></>}>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Role name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Description"><Input value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {modules.map((m) => {
              const perms = data.catalogue.filter((c) => c.module === m);
              const all = perms.every((p) => edit.permissions.includes(p.key));
              return (
                <div key={m} className="rounded-lg border border-ink-200 p-3">
                  <label className="mb-2 flex items-center gap-2 text-sm font-semibold capitalize"><input type="checkbox" checked={all} onChange={() => setEdit({ ...edit, permissions: all ? edit.permissions.filter((p: string) => !perms.some((x) => x.key === p)) : [...new Set([...edit.permissions, ...perms.map((p) => p.key)])] })} />{m}</label>
                  {perms.map((p) => (
                    <label key={p.key} className="flex items-center gap-2 py-0.5 text-sm text-ink-700"><input type="checkbox" checked={edit.permissions.includes(p.key)} onChange={(e) => setEdit({ ...edit, permissions: e.target.checked ? [...edit.permissions, p.key] : edit.permissions.filter((x: string) => x !== p.key) })} />{p.label}</label>
                  ))}
                </div>
              );
            })}
          </div>
        </Modal>
      )}
    </div>
  );
}

export function Audit() {
  const [range, setRange] = useState<Range>(monthRange());
  const [search, setSearch] = useState('');
  const [action, setAction] = useState('');
  const deb = useDebounced(search);
  const { data, isLoading } = useQuery({ queryKey: ['audit', range, deb, action], queryFn: () => api.get<any[]>('/audit', { ...range, search: deb, action: action || undefined }) });
  const tone = (a: string) => (a.includes('fail') ? 'red' : a === 'cancel' ? 'amber' : a === 'create' ? 'green' : a === 'login' || a === 'logout' ? 'gray' : 'blue');
  return (
    <div>
      <PageHeader title="Activity log" subtitle="Append-only record of sign-ins and every change" actions={<DateRange value={range} onChange={setRange} />} />
      <div className="mb-3 flex flex-wrap gap-3">
        <SearchBox value={search} onChange={setSearch} placeholder="Search descriptions" className="w-72" />
        <Select className="w-48" value={action} onChange={(e) => setAction(e.target.value)}><option value="">All actions</option>{['create', 'update', 'cancel', 'status', 'open', 'close', 'login', 'login_failed', 'logout', 'switch_branch', 'password_change'].map((a) => <option key={a} value={a}>{a.replace('_', ' ')}</option>)}</Select>
      </div>
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id} exportName="activity-log"
          columns={[
            { key: 'at', header: 'When', cell: (r) => <span className="text-ink-600">{dateTime(r.created_at)}</span>, value: (r) => r.created_at },
            { key: 'user', header: 'User', cell: (r) => r.user ?? '—', value: (r) => r.user },
            { key: 'branch', header: 'Branch', cell: (r) => r.branch ?? '—', value: (r) => r.branch },
            { key: 'action', header: 'Action', cell: (r) => <Badge tone={tone(r.action)}>{r.action.replace('_', ' ')}</Badge>, value: (r) => r.action },
            { key: 'entity', header: 'Record', cell: (r) => <span className="text-ink-500">{r.entity?.replace(/_/g, ' ')}</span>, value: (r) => r.entity },
            { key: 'summary', className: 'wrap', header: 'Details', cell: (r) => r.summary, value: (r) => r.summary },
            { key: 'ip', header: 'IP', cell: (r) => <span className="text-xs text-ink-400">{r.ip}</span>, value: (r) => r.ip },
          ]} />
      </Card>
    </div>
  );
}
