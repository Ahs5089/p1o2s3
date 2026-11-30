import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, Card, DataTable, Field, Input, Modal, PageHeader, Select, Spinner, Tabs, Toggle, useToast } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
type T = 'categories' | 'brands' | 'uoms';

export function CatalogSetup() {
  const [tab, setTab] = useState<T>('categories');
  const [edit, setEdit] = useState<any | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading } = useQuery({ queryKey: ['master', tab], queryFn: () => api.get<any[]>(`/${tab}`) });
  const parents = tab === 'categories' ? (data ?? []).filter((c) => !c.parent_id) : [];
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const body = tab === 'uoms' ? { name: edit.name, symbol: edit.symbol } : tab === 'brands' ? { name: edit.name, active: edit.active !== false } : { name: edit.name, parent_id: edit.parent_id ?? null, active: edit.active !== false };
      if (edit.id) await api.put(`/${tab}/${edit.id}`, body); else await api.post(`/${tab}`, body);
      toast.success('Saved');
      setEdit(null);
      qc.invalidateQueries({ queryKey: ['master', tab] });
      qc.invalidateQueries({ queryKey: ['lookups'] });
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  const label = { categories: 'category', brands: 'brand', uoms: 'unit' }[tab];
  return (
    <div>
      <PageHeader title="Catalog setup" subtitle="Categories, subcategories, brands and units used on products" actions={<button className="btn btn-primary" onClick={() => setEdit({ name: '', symbol: '', active: true })}><Plus className="h-4 w-4" /> New {label}</button>} />
      <Tabs className="mb-3 w-fit" value={tab} onChange={setTab} items={[{ value: 'categories', label: 'Categories' }, { value: 'brands', label: 'Brands / companies' }, { value: 'uoms', label: 'Units of measure' }]} />
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id}
          columns={[
            { key: 'name', header: 'Name', cell: (r) => <span className={r.parent_id ? 'pl-6 text-ink-700' : 'font-medium'}>{r.parent_id ? '↳ ' : ''}{r.name}</span> },
            ...(tab === 'categories' ? [{ key: 'parent', header: 'Level', cell: (r: any) => (r.parent_id ? <span className="text-ink-500">Subcategory of {r.parent_name}</span> : <Badge tone="blue">Category</Badge>) }] : []),
            ...(tab === 'uoms' ? [{ key: 'sym', header: 'Symbol', cell: (r: any) => r.symbol }] : []),
            { key: 'n', header: 'Products', num: true, cell: (r) => r.products },
            ...(tab !== 'uoms' ? [{ key: 'a', header: 'Status', cell: (r: any) => (r.active ? <Badge tone="green">Active</Badge> : <Badge tone="red">Inactive</Badge>) }] : []),
            { key: 'e', header: '', cell: (r) => <button className="btn btn-ghost btn-sm" onClick={() => setEdit({ ...r, active: !!r.active })} aria-label="Edit"><Pencil className="h-4 w-4" /></button> },
          ]} />
      </Card>
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={`${edit.id ? 'Edit' : 'New'} ${label}`} size="sm" footer={<><button className="btn btn-secondary" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" disabled={busy || !edit.name?.trim() || (tab === 'uoms' && !edit.symbol?.trim())} onClick={save}>{busy && <Spinner />}Save</button></>}>
          <div className="space-y-3">
            <Field label="Name"><Input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            {tab === 'uoms' && <Field label="Symbol"><Input value={edit.symbol} onChange={(e) => setEdit({ ...edit, symbol: e.target.value })} placeholder="pcs, kg, ctn" /></Field>}
            {tab === 'categories' && !edit.id && <Field label="Parent" hint="Leave empty for a top-level category"><Select value={edit.parent_id ?? ''} onChange={(e) => setEdit({ ...edit, parent_id: e.target.value ? Number(e.target.value) : null })}><option value="">— Top level —</option>{parents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>}
            {tab !== 'uoms' && edit.id && <Toggle checked={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} label="Active" />}
          </div>
        </Modal>
      )}
    </div>
  );
}
