import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Pencil, Plus, Upload } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLookups } from '@/lib/hooks';
import { dateTime, money, qty as fq } from '@/lib/format';
import { Badge, Card, DataTable, ErrorState, KeyVal, Loading, PageHeader, SearchBox, Select, Stat, Tabs, useDebounced } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const REF_LABEL: Record<string, string> = {
  pos_sale: 'POS sale', sale_invoice: 'Sale invoice', sale_return: 'Sale return', sale_cancel: 'Sale cancelled', grn: 'Goods received', purchase_return: 'Return to vendor', adjustment: 'Adjustment',
  transfer_in: 'Transfer in', transfer_out: 'Transfer out', delivery_challan: 'Delivery challan', challan_cancel: 'Challan cancelled',
};

export function Products() {
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive' | ''>('active');
  const deb = useDebounced(search);
  const nav = useNavigate();
  const { can } = useAuth();
  const { data: lk } = useLookups();
  const { data, isLoading } = useQuery({ queryKey: ['products', deb, cat, status], queryFn: () => api.get<{ rows: any[]; total: number }>('/products', { search: deb, category: cat || undefined, status: status || undefined, pageSize: 500 }) });
  return (
    <div>
      <PageHeader title="Products" subtitle={`${data?.total ?? 0} products`} actions={can('products.manage') && <>
        <button className="btn btn-secondary" onClick={() => nav('/products/import')}><Upload className="h-4 w-4" /> Import</button>
        <button className="btn btn-primary" onClick={() => nav('/products/new')}><Plus className="h-4 w-4" /> New product</button>
      </>} />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Tabs value={status} onChange={setStatus} items={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: '', label: 'All' }]} />
        <SearchBox value={search} onChange={setSearch} placeholder="Name, SKU or barcode" className="w-72" />
        <Select className="w-56" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">All categories</option>
          {lk?.categories.filter((c) => !c.parent_id).map((c) => [<option key={c.id} value={c.id}>{c.name}</option>, ...lk.categories.filter((s) => s.parent_id === c.id).map((s) => <option key={s.id} value={s.id}>{'   '}{s.name}</option>)])}
        </Select>
      </div>
      <Card pad={false}>
        <DataTable rows={data?.rows} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => nav(`/products/${r.id}`)} exportName="products"
          columns={[
            { key: 'sku', header: 'SKU', cell: (r) => <span className="text-ink-500">{r.sku}</span>, value: (r) => r.sku },
            { key: 'name', header: 'Product', cell: (r) => <div><div className="font-medium">{r.name}</div>{r.name_ur && <div className="urdu text-left text-xs text-ink-500" style={{ direction: 'rtl' }}>{r.name_ur}</div>}</div>, value: (r) => r.name },
            { key: 'cat', header: 'Category', cell: (r) => <span className="text-ink-600">{[r.category, r.subcategory].filter(Boolean).join(' › ')}</span>, value: (r) => r.category },
            { key: 'brand', header: 'Brand', cell: (r) => r.brand ?? '—', value: (r) => r.brand },
            { key: 'retail', header: 'Retail', num: true, cell: (r) => money(r.retail_price), value: (r) => r.retail_price },
            { key: 'trade', header: 'Trade', num: true, cell: (r) => money(r.trade_price), value: (r) => r.trade_price },
            ...(can('accounting.view', 'purchasing.view') ? [{ key: 'cost', header: 'Avg cost', num: true, cell: (r: any) => money(r.avg_cost), value: (r: any) => r.avg_cost }] : []),
            { key: 'stock', header: 'Stock (branch)', num: true, cell: (r) => <span className={r.branch_stock <= 0 ? 'font-semibold text-red-600' : r.branch_stock <= r.alert_qty ? 'font-semibold text-amber-700' : ''}>{fq(r.branch_stock)} {r.uom}</span>, value: (r) => r.branch_stock },
            { key: 'flags', header: '', cell: (r) => <span className="flex gap-1">{!r.active && <Badge tone="red">Inactive</Badge>}{!r.show_on_pos && <Badge>Hidden on POS</Badge>}{!!r.allow_negative && <Badge tone="amber">Negative OK</Badge>}</span> },
          ]} />
      </Card>
    </div>
  );
}

export function ProductDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const { data: p, isLoading, error, refetch } = useQuery({ queryKey: ['product', id], queryFn: () => api.get<any>(`/products/${id}`) });
  if (isLoading) return <Loading />;
  if (error || !p) return <ErrorState error={error} retry={refetch} />;
  const total = p.stock.reduce((s: number, w: any) => s + w.qty, 0);
  const margin = p.retail_price ? ((p.retail_price - p.avg_cost) / p.retail_price) * 100 : 0;
  return (
    <div>
      <PageHeader back={<button className="mb-1 flex items-center gap-1 text-xs text-ink-500 hover:text-ink-800" onClick={() => nav('/products')}><ArrowLeft className="h-3 w-3" /> Products</button>}
        title={<span className="flex items-center gap-2">{p.name}{!p.active && <Badge tone="red">Inactive</Badge>}</span>} subtitle={`${p.sku}${p.barcode ? ` · ${p.barcode}` : ''} · ${[p.category, p.subcategory, p.brand].filter(Boolean).join(' · ')}`}
        actions={can('products.manage') && <Link className="btn btn-primary" to={`/products/${p.id}/edit`}><Pencil className="h-4 w-4" /> Edit</Link>} />
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Retail price" value={`Rs ${money(p.retail_price)}`} sub={<span>Trade Rs {money(p.trade_price)}</span>} />
        {can('accounting.view', 'purchasing.view') && <Stat label="Moving-average cost" tone="gray" value={`Rs ${money(p.avg_cost, { decimals: true })}`} sub={<span>{margin.toFixed(1)}% retail margin</span>} />}
        <Stat label="On hand (all godowns)" tone={total <= 0 ? 'red' : total <= p.alert_qty ? 'amber' : 'green'} value={`${fq(total)} ${p.uom ?? ''}`} sub={<span>Alert at {fq(p.alert_qty)}</span>} />
        {can('accounting.view', 'purchasing.view') && <Stat label="Stock value at cost" tone="violet" value={`Rs ${money(total * p.avg_cost)}`} />}
      </div>
      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5">
          <Card title="Stock by godown" pad={false}>
            <table className="table"><tbody>{p.stock.map((w: any) => <tr key={w.warehouse_id}><td><div className="font-medium">{w.warehouse}</div><div className="text-xs text-ink-500">{w.branch}</div></td><td className={`num font-semibold ${w.qty < 0 ? 'text-red-600' : ''}`}>{fq(w.qty)}</td></tr>)}</tbody></table>
          </Card>
          <Card title="Settings"><KeyVal cols={2} items={[['Unit', p.uom], ['Pack size', fq(p.pack_size)], ['Default discount', p.discount ? `${p.discount}${p.discount_type === 'percent' ? '%' : ' Rs/unit'}` : 'None'], ['Shown on POS', p.show_on_pos ? 'Yes' : 'No'], ['Negative stock', p.allow_negative ? 'Allowed' : 'Blocked'], ['Urdu name', p.name_ur ?? '—']]} /></Card>
        </div>
        <Card title="Recent stock movements" pad={false} className="xl:col-span-2">
          <DataTable rows={p.movements} rowKey={(r: any) => r.id} maxHeight="32rem"
            columns={[
              { key: 'at', header: 'When', cell: (r: any) => <span className="text-ink-600">{dateTime(r.created_at)}</span> },
              { key: 'type', header: 'Type', cell: (r: any) => REF_LABEL[r.ref_type] ?? r.ref_type },
              { key: 'ref', header: 'Document', cell: (r: any) => <span className="font-medium">{r.ref_no}</span> },
              { key: 'wh', header: 'Godown', cell: (r: any) => r.warehouse },
              { key: 'qty', header: 'Qty', num: true, cell: (r: any) => <span className={r.qty < 0 ? 'text-red-600' : 'text-emerald-700'}>{r.qty > 0 ? '+' : ''}{fq(r.qty)}</span> },
              { key: 'bal', header: 'Balance', num: true, cell: (r: any) => fq(r.balance_after) },
            ]} />
        </Card>
      </div>
    </div>
  );
}
