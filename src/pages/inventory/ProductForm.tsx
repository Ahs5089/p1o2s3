import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Save } from 'lucide-react';
import { api } from '@/lib/api';
import { useLookups } from '@/lib/hooks';
import { Card, Field, Input, Loading, NumberInput, PageHeader, Select, Spinner, Toggle, useToast } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
const blank = { sku: '', barcode: '', name: '', name_ur: '', category_id: null, subcategory_id: null, brand_id: null, uom_id: null, pack_size: 1, retail_price: 0, trade_price: 0, purchase_price: 0, discount: 0, discount_type: 'fixed', alert_qty: 0, show_on_pos: true, allow_negative: false, active: true, opening_qty: 0 };

export function ProductForm() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const { data: lk } = useLookups();
  const existing = useQuery({ queryKey: ['product', id], queryFn: () => api.get<any>(`/products/${id}`), enabled: !!id });
  const [f, setF] = useState<any>(blank);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (existing.data) { const p = existing.data; setF({ ...blank, ...p, barcode: p.barcode ?? '', name_ur: p.name_ur ?? '', show_on_pos: !!p.show_on_pos, allow_negative: !!p.allow_negative, active: !!p.active }); } }, [existing.data]);
  if (!lk || (id && !existing.data)) return <Loading />;
  const set = (k: string, v: unknown) => setF((x: any) => ({ ...x, [k]: v }));
  const subs = lk.categories.filter((c) => c.parent_id && c.parent_id === f.category_id);
  const margin = f.retail_price ? ((f.retail_price - f.purchase_price) / f.retail_price) * 100 : 0;
  const save = async () => {
    setBusy(true);
    try {
      const body: any = { ...f, barcode: f.barcode?.trim() || null, name_ur: f.name_ur?.trim() || null };
      for (const k of ['category', 'subcategory', 'brand', 'uom', 'stock', 'movements', 'id', 'avg_cost']) delete body[k];
      if (id) { delete body.opening_qty; await api.put(`/products/${id}`, body); }
      const r = id ? { id: Number(id) } : await api.post<{ id: number }>('/products', body);
      toast.success('Product saved');
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['product', String(r.id)] });
      nav(`/products/${r.id}`, { replace: true });
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  return (
    <div>
      <PageHeader title={id ? `Edit ${f.name}` : 'New product'} actions={<>
        <button className="btn btn-secondary" onClick={() => nav(-1)}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || !f.name.trim() || !f.sku.trim()} onClick={save}>{busy ? <Spinner /> : <Save className="h-4 w-4" />} Save product</button>
      </>} />
      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Card title="Identification">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Product name (English)" required><Input autoFocus value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
              <Field label="Product name (Urdu)" hint="Printed on Urdu receipts"><Input dir="rtl" className="urdu" value={f.name_ur} onChange={(e) => set('name_ur', e.target.value)} /></Field>
              <Field label="SKU / item code" required><Input value={f.sku} onChange={(e) => set('sku', e.target.value.toUpperCase())} /></Field>
              <Field label="Barcode">
                <div className="flex gap-2"><Input value={f.barcode} onChange={(e) => set('barcode', e.target.value)} placeholder="Scan or type" />
                  <button type="button" className="btn btn-secondary" title="Generate an internal barcode" onClick={() => set('barcode', `20${Date.now().toString().slice(-10)}`)}><RefreshCw className="h-4 w-4" /></button></div>
              </Field>
              <Field label="Category"><Select value={f.category_id ?? ''} onChange={(e) => setF({ ...f, category_id: e.target.value ? Number(e.target.value) : null, subcategory_id: null })}><option value="">—</option>{lk.categories.filter((c) => !c.parent_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
              <Field label="Subcategory"><Select value={f.subcategory_id ?? ''} disabled={!subs.length} onChange={(e) => set('subcategory_id', e.target.value ? Number(e.target.value) : null)}><option value="">—</option>{subs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
              <Field label="Brand / company"><Select value={f.brand_id ?? ''} onChange={(e) => set('brand_id', e.target.value ? Number(e.target.value) : null)}><option value="">—</option>{lk.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
              <Field label="Unit of measure"><Select value={f.uom_id ?? ''} onChange={(e) => set('uom_id', e.target.value ? Number(e.target.value) : null)}><option value="">—</option>{lk.uoms.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.symbol})</option>)}</Select></Field>
            </div>
          </Card>
          <Card title="Pricing">
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Retail price (Rs)" required><NumberInput value={f.retail_price} min={0} onChange={(v) => set('retail_price', v)} /></Field>
              <Field label="Trade / wholesale price (Rs)"><NumberInput value={f.trade_price} min={0} onChange={(v) => set('trade_price', v)} /></Field>
              <Field label="Purchase price (Rs)" hint={f.purchase_price ? `${margin.toFixed(1)}% retail margin` : undefined}><NumberInput value={f.purchase_price} min={0} onChange={(v) => set('purchase_price', v)} /></Field>
              <Field label="Default discount"><div className="flex"><NumberInput className="rounded-r-none" value={f.discount} min={0} onChange={(v) => set('discount', v)} />
                <select className="rounded-r-lg border border-l-0 border-ink-200 bg-ink-50 px-2 text-sm" value={f.discount_type} onChange={(e) => set('discount_type', e.target.value)}><option value="fixed">Rs/unit</option><option value="percent">%</option></select></div></Field>
              <Field label="Pack size" hint="Units per pack / carton"><NumberInput value={f.pack_size} min={1} onChange={(v) => set('pack_size', v || 1)} /></Field>
            </div>
          </Card>
        </div>
        <div className="space-y-5">
          <Card title="Stock control">
            <div className="space-y-4">
              <Field label="Low-stock alert at"><NumberInput value={f.alert_qty} min={0} onChange={(v) => set('alert_qty', v)} /></Field>
              {!id && <Field label="Opening quantity" hint="Goes into this branch's main godown at the purchase price"><NumberInput value={f.opening_qty} min={0} onChange={(v) => set('opening_qty', v)} /></Field>}
              <Toggle checked={f.show_on_pos} onChange={(v) => set('show_on_pos', v)} label="Show on POS" />
              <Toggle checked={f.allow_negative} onChange={(v) => set('allow_negative', v)} label="Allow selling below zero" hint="For cut-length or made-to-order items" />
              {id && <Toggle checked={f.active} onChange={(v) => set('active', v)} label="Active" hint="Inactive products cannot be sold or purchased" />}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
