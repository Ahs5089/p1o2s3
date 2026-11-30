import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLookups } from '@/lib/hooks';
import { dateTime, money, packText, qty as fq } from '@/lib/format';
import { Badge, Card, DataTable, DateRange, PageHeader, SearchBox, Select, Stat, Tabs, monthRange, useDebounced, type Range } from '@/components/ui';
import { REF_LABEL } from './Products';

/* eslint-disable @typescript-eslint/no-explicit-any */
export function Stock() {
  const [sp] = useSearchParams();
  const [filter, setFilter] = useState<'' | 'low' | 'out'>((sp.get('filter') as 'low') ?? '');
  const [wh, setWh] = useState('');
  const [search, setSearch] = useState('');
  const deb = useDebounced(search);
  const nav = useNavigate();
  const { me, can } = useAuth();
  const { data: lk } = useLookups();
  const { data, isLoading } = useQuery({ queryKey: ['stock', filter, wh, deb], queryFn: () => api.get<{ rows: any[] }>('/stock', { filter: filter || undefined, warehouseId: wh || undefined, search: deb }) });
  const rows = data?.rows ?? [];
  const value = rows.reduce((s, r) => s + r.value, 0);
  const showCost = can('accounting.view', 'purchasing.view');
  return (
    <div>
      <PageHeader title="Stock levels" subtitle="On-hand quantity in this branch, from the stock movement ledger" />
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Products listed" value={rows.length} tone="gray" />
        {showCost && <Stat label="Value at moving-average cost" value={`Rs ${money(value)}`} />}
        <Stat label="Low stock" tone="amber" value={rows.filter((r) => r.qty > 0 && r.qty <= r.alert_qty).length} />
        <Stat label="Out of stock" tone="red" value={rows.filter((r) => r.qty <= 0).length} />
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Tabs value={filter} onChange={setFilter} items={[{ value: '', label: 'All' }, { value: 'low', label: 'Low stock' }, { value: 'out', label: 'Out of stock' }]} />
        <Select className="w-56" value={wh} onChange={(e) => setWh(e.target.value)}><option value="">All godowns in branch</option>{lk?.warehouses.filter((w) => w.branch_id === me?.branchId).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>
        <SearchBox value={search} onChange={setSearch} placeholder="Product or SKU" className="w-64" />
      </div>
      <Card pad={false}>
        <DataTable rows={rows} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => nav(`/products/${r.id}`)} exportName="stock-levels"
          columns={[
            { key: 'sku', header: 'SKU', cell: (r) => <span className="text-ink-500">{r.sku}</span>, value: (r) => r.sku },
            { key: 'name', header: 'Product', cell: (r) => <span className="font-medium">{r.name}</span>, value: (r) => r.name },
            { key: 'cat', header: 'Category', cell: (r) => r.category ?? '—', value: (r) => r.category },
            { key: 'qty', header: 'On hand', num: true, cell: (r) => <><span className="font-semibold">{fq(r.qty)} {r.uom}</span>{packText(r.qty, r.pack_size) && <div className="text-[11px] text-ink-500">{packText(r.qty, r.pack_size)}</div>}</>, value: (r) => r.qty },
            { key: 'alert', header: 'Alert at', num: true, cell: (r) => fq(r.alert_qty), value: (r) => r.alert_qty },
            ...(showCost ? [{ key: 'cost', header: 'Avg cost', num: true, cell: (r: any) => money(r.avg_cost, { decimals: true }), value: (r: any) => r.avg_cost }, { key: 'val', header: 'Value', num: true, cell: (r: any) => money(r.value), value: (r: any) => r.value, footer: money(value) }] : []),
            { key: 'st', header: 'Status', cell: (r) => (r.qty <= 0 ? <Badge tone="red">Out</Badge> : r.qty <= r.alert_qty ? <Badge tone="amber">Low</Badge> : <Badge tone="green">OK</Badge>), value: (r) => (r.qty <= 0 ? 0 : r.qty <= r.alert_qty ? 1 : 2) },
          ]} />
      </Card>
    </div>
  );
}

export function StockLedger() {
  const [range, setRange] = useState<Range>(monthRange());
  const [productId, setProductId] = useState('');
  const { data: products } = useQuery({ queryKey: ['products-all'], queryFn: () => api.get<{ rows: any[] }>('/products', { pageSize: 500 }) });
  const { data, isLoading } = useQuery({ queryKey: ['stock-ledger', range, productId], queryFn: () => api.get<any[]>('/stock/ledger', { ...range, productId: productId || undefined }) });
  return (
    <div>
      <PageHeader title="Stock ledger" subtitle="Every unit in and out, with the document that moved it" actions={<DateRange value={range} onChange={setRange} />} />
      <div className="mb-3"><Select className="w-80" value={productId} onChange={(e) => setProductId(e.target.value)}><option value="">All products</option>{products?.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id} exportName="stock-ledger"
          columns={[
            { key: 'at', header: 'When', cell: (r) => <span className="text-ink-600">{dateTime(r.created_at)}</span>, value: (r) => r.created_at },
            { key: 'product', header: 'Product', cell: (r) => <span className="font-medium">{r.product}</span>, value: (r) => r.product },
            { key: 'type', header: 'Movement', cell: (r) => REF_LABEL[r.ref_type] ?? r.ref_type, value: (r) => r.ref_type },
            { key: 'ref', header: 'Document', cell: (r) => r.ref_no, value: (r) => r.ref_no },
            { key: 'wh', header: 'Godown', cell: (r) => r.warehouse, value: (r) => r.warehouse },
            { key: 'qty', header: 'Qty', num: true, cell: (r) => <span className={r.qty < 0 ? 'text-red-600' : 'text-emerald-700'}>{r.qty > 0 ? '+' : ''}{fq(r.qty)}</span>, value: (r) => r.qty },
            { key: 'bal', header: 'Balance', num: true, cell: (r) => fq(r.balance_after), value: (r) => r.balance_after },
            { key: 'user', header: 'By', cell: (r) => <span className="text-ink-500">{r.user}</span>, value: (r) => r.user },
          ]} />
      </Card>
    </div>
  );
}
