import { useState } from 'react';
import { Printer, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { code128 } from '@/lib/code128';
import { money } from '@/lib/format';
import { Card, Field, NumberInput, PageHeader, Select, Toggle, cx } from '@/components/ui';
import { ProductPicker, type ProductHit } from '@/components/LineItems';

function Barcode({ value, height = 38 }: { value: string; height?: number }) {
  let mods: number[];
  try { mods = code128(value); } catch { return <div className="text-[9px] text-red-600">Invalid code</div>; }
  const total = mods.reduce((s, m) => s + m, 0) + 20;
  let x = 10;
  const bars: JSX.Element[] = [];
  mods.forEach((w, i) => { if (i % 2 === 0) bars.push(<rect key={i} x={x} y={0} width={w} height={height} />); x += w; });
  return <svg viewBox={`0 0 ${total} ${height}`} width="100%" height={height} preserveAspectRatio="none" role="img" aria-label={`Barcode ${value}`}>{bars}</svg>;
}

export function Labels() {
  const { me } = useAuth();
  const [queue, setQueue] = useState<{ p: ProductHit; n: number }[]>([]);
  const [size, setSize] = useState<'small' | 'large' | 'a4'>('a4');
  const [showStore, setShowStore] = useState(true);
  const [showPrice, setShowPrice] = useState(true);
  const labels = queue.flatMap((q) => Array.from({ length: q.n }, (_, i) => ({ ...q.p, key: `${q.p.id}-${i}` })));
  const dims = { small: 'w-[38mm] h-[25mm]', large: 'w-[100mm] h-[50mm]', a4: 'w-[63.5mm] h-[33.9mm]' }[size];
  return (
    <div>
      <PageHeader title="Barcode labels" subtitle="Code 128 labels from each product's barcode (or SKU when no barcode is set)" actions={<button className="btn btn-primary" disabled={!labels.length} onClick={() => window.print()}><Printer className="h-4 w-4" /> Print {labels.length} labels</button>} />
      <div className="grid gap-5 xl:grid-cols-3 no-print">
        <Card title="Queue" className="xl:col-span-2">
          <ProductPicker onPick={(p) => setQueue((q) => (q.some((x) => x.p.id === p.id) ? q : [...q, { p, n: 1 }]))} />
          <ul className="mt-3 divide-y divide-ink-100">
            {queue.map((q) => (
              <li key={q.p.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{q.p.name}</div><div className="text-xs text-ink-500">{q.p.barcode ?? q.p.sku} · Rs {money(q.p.retail_price)}</div></div>
                <NumberInput aria-label="Copies" className="h-8 w-20 text-right" value={q.n} min={1} onChange={(v) => setQueue(queue.map((x) => (x.p.id === q.p.id ? { ...x, n: Math.max(1, Math.min(500, Math.round(v))) } : x)))} />
                <button className="text-ink-400 hover:text-red-600" onClick={() => setQueue(queue.filter((x) => x.p.id !== q.p.id))} aria-label="Remove"><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
            {!queue.length && <li className="py-6 text-center text-sm text-ink-500">Search products above to add labels.</li>}
          </ul>
        </Card>
        <Card title="Layout">
          <div className="space-y-4">
            <Field label="Label size"><Select value={size} onChange={(e) => setSize(e.target.value as 'a4')}><option value="a4">A4 sheet — 24 per page (63.5×33.9 mm)</option><option value="small">Thermal 38×25 mm</option><option value="large">Shelf 100×50 mm</option></Select></Field>
            <Toggle checked={showStore} onChange={setShowStore} label="Print store name" />
            <Toggle checked={showPrice} onChange={setShowPrice} label="Print price" />
          </div>
        </Card>
      </div>
      <div className={cx('mt-5 flex flex-wrap gap-[2mm] bg-white p-3 print:mt-0 print:p-0', !labels.length && 'hidden')}>
        {labels.map((l) => (
          <div key={l.key} className={cx('flex flex-col items-center justify-center overflow-hidden border border-dashed border-ink-300 px-1.5 text-center text-black print:border-ink-200', dims)} style={{ breakInside: 'avoid' }}>
            {showStore && <div className="w-full truncate text-[7pt] font-semibold">{me?.store.name}</div>}
            <div className="w-full truncate text-[8pt]">{l.name}</div>
            <div className="w-full px-1"><Barcode value={l.barcode ?? l.sku} height={size === 'small' ? 26 : 36} /></div>
            <div className="text-[7pt] tracking-widest">{l.barcode ?? l.sku}</div>
            {showPrice && <div className="text-[10pt] font-bold">Rs {money(l.retail_price)}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
