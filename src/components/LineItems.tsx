import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Package, Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { money, packText, qty as fq } from '@/lib/format';
import { cx, NumberInput, useDebounced } from './ui';

export interface ProductHit {
  id: number; sku: string; barcode: string | null; name: string; retail_price: number; trade_price: number; purchase_price: number;
  avg_cost: number; branch_stock: number; uom: string | null; discount: number; discount_type: 'fixed' | 'percent'; pack_size?: number;
}

/** Searchable product combobox: type a name, SKU or scan a barcode; ↑↓ Enter to pick. */
export function ProductPicker({ onPick, placeholder = 'Search product, SKU or scan barcode…', autoFocus, className }: { onPick: (p: ProductHit) => void; placeholder?: string; autoFocus?: boolean; className?: string }) {
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const deb = useDebounced(term, 180);
  const ref = useRef<HTMLInputElement>(null);
  const { data, isFetching } = useQuery({
    queryKey: ['product-search', deb],
    queryFn: () => api.get<{ rows: ProductHit[] }>('/products', { search: deb, pageSize: 12, status: 'active' }),
    enabled: deb.trim().length > 0,
  });
  const rows = deb.trim() ? data?.rows ?? [] : [];
  useEffect(() => setHi(0), [deb]);
  const pick = (p: ProductHit) => { onPick(p); setTerm(''); setOpen(false); ref.current?.focus(); };
  return (
    <div className={cx('relative', className)}>
      <Package className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-ink-400" />
      <input ref={ref} autoFocus={autoFocus} className="input pl-8" placeholder={placeholder} value={term}
        onChange={(e) => { setTerm(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, rows.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === 'Enter') {
            e.preventDefault();
            const exact = rows.find((r) => r.barcode === term.trim() || r.sku.toLowerCase() === term.trim().toLowerCase());
            if (exact) pick(exact); else if (rows[hi]) pick(rows[hi]);
          } else if (e.key === 'Escape') setOpen(false);
        }} />
      {open && deb.trim() && (
        <div className="card absolute left-0 right-0 z-30 mt-1 max-h-80 overflow-auto p-1 shadow-xl">
          {isFetching && !rows.length ? <div className="px-3 py-2 text-sm text-ink-500">Searching…</div>
            : !rows.length ? <div className="px-3 py-2 text-sm text-ink-500">No product matches “{deb}”.</div>
            : rows.map((r, i) => (
              <button key={r.id} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)} onMouseEnter={() => setHi(i)}
                className={cx('flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm', i === hi ? 'bg-brand-50' : 'hover:bg-ink-50')}>
                <span className="min-w-0"><span className="block truncate font-medium text-ink-900">{r.name}</span><span className="text-xs text-ink-500">{r.sku}{r.barcode ? ` · ${r.barcode}` : ''}</span></span>
                <span className="shrink-0 text-right text-xs"><span className="block font-semibold text-ink-800">Rs {money(r.retail_price)}</span><span className={cx(r.branch_stock <= 0 ? 'text-red-600' : 'text-ink-500')}>Stock {fq(r.branch_stock)} {r.uom ?? ''}</span></span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

export interface Line {
  key: string;
  productId: number;
  name: string;
  sku: string;
  uom: string | null;
  qty: number;
  price: number;
  discountType: 'fixed' | 'percent';
  discountValue: number;
  stock?: number;
  poItemId?: number;
  maxQty?: number;
  /** Units per carton; when above 1 the quantity can be keyed as cartons + loose. */
  packSize?: number;
}

export const newKey = () => Math.random().toString(36).slice(2);

/**
 * Editable line grid shared by invoices, orders, GRNs, transfers and
 * adjustments. `mode` decides which columns show.
 */
export function LineItems({ lines, onChange, mode, priceLabel = 'Price', addFrom, showStock = true, qtyLabel = 'Qty', allowNegativeQty }: {
  lines: Line[]; onChange: (l: Line[]) => void; mode: 'sale' | 'cost' | 'qty'; priceLabel?: string; qtyLabel?: string;
  addFrom?: (p: ProductHit) => Partial<Line>; showStock?: boolean; allowNegativeQty?: boolean;
}) {
  const set = (key: string, patch: Partial<Line>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const add = (p: ProductHit) => {
    const existing = lines.find((l) => l.productId === p.id && !l.poItemId);
    if (existing) return set(existing.key, { qty: existing.qty + 1 });
    onChange([...lines, {
      key: newKey(), productId: p.id, name: p.name, sku: p.sku, uom: p.uom, qty: 1,
      price: mode === 'cost' ? p.purchase_price : p.retail_price, discountType: 'fixed', discountValue: 0, stock: p.branch_stock, packSize: p.pack_size, ...addFrom?.(p),
    }]);
  };
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="table stack-lg">
          <thead>
            <tr>
              <th className="w-8">#</th><th className="min-w-[12rem]">Item</th>
              {showStock && <th className="num">In stock</th>}
              <th className={cx('num', lines.some((l) => (l.packSize ?? 1) > 1) ? 'w-44 min-w-[10.5rem]' : 'w-28 min-w-[6rem]')}>{qtyLabel}</th>
              {mode !== 'qty' && <th className="num w-32 min-w-[7rem]">{priceLabel}</th>}
              {mode === 'sale' && <th className="w-40 min-w-[9.5rem]">Discount</th>}
              {mode !== 'qty' && <th className="num w-32 min-w-[6.5rem]">Amount</th>}
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {lines.length === 0 && <tr><td colSpan={8} className="py-8 text-center text-sm text-ink-500">Search above to add items.</td></tr>}
            {lines.map((l, i) => {
              const gross = l.qty * l.price;
              const disc = l.discountType === 'percent' ? (gross * l.discountValue) / 100 : l.qty * l.discountValue;
              const over = l.maxQty !== undefined && l.qty > l.maxQty + 0.0005;
              return (
                <tr key={l.key}>
                  <td className="stack-hide text-ink-400">{i + 1}</td>
                  <td className="stack-full"><div className="font-medium text-ink-900">{l.name}</div><div className="text-xs text-ink-500">{l.sku}{l.maxQty !== undefined ? ` · open ${fq(l.maxQty)}` : ''}</div></td>
                  {showStock && <td className={cx('num', (l.stock ?? 0) <= 0 && 'text-red-600')}>{l.stock !== undefined ? fq(l.stock) : '—'}{l.stock ? <div className="text-[11px] text-ink-500">{packText(l.stock, l.packSize)}</div> : null}</td>}
                  <td>{(l.packSize ?? 1) > 1 && !allowNegativeQty
                    ? <PackQty qty={l.qty} pack={l.packSize!} over={over} onChange={(v) => set(l.key, { qty: v })} />
                    : <NumberInput aria-label="Quantity" className={cx('h-8 text-right', over && 'border-red-400')} value={l.qty} min={allowNegativeQty ? undefined : 0} onChange={(v) => set(l.key, { qty: v })} />}</td>
                  {mode !== 'qty' && <td><NumberInput aria-label={priceLabel} className="h-8 text-right" value={l.price} min={0} onChange={(v) => set(l.key, { price: v })} /></td>}
                  {mode === 'sale' && (
                    <td>
                      <div className="flex">
                        <NumberInput aria-label="Discount" className="h-8 rounded-r-none text-right" value={l.discountValue} min={0} onChange={(v) => set(l.key, { discountValue: v })} />
                        <select aria-label="Discount type" className="h-8 rounded-r-lg border border-l-0 border-ink-200 bg-ink-50 px-1.5 text-xs" value={l.discountType} onChange={(e) => set(l.key, { discountType: e.target.value as 'fixed' | 'percent' })}>
                          <option value="fixed">Rs/unit</option><option value="percent">%</option>
                        </select>
                      </div>
                    </td>
                  )}
                  {mode !== 'qty' && <td className="num font-medium">{money(gross - (mode === 'sale' ? disc : 0), { decimals: true })}</td>}
                  <td><button type="button" className="btn-ghost rounded p-1.5 text-ink-400 hover:text-red-600" onClick={() => onChange(lines.filter((x) => x.key !== l.key))} aria-label="Remove line"><Trash2 className="h-4 w-4" /></button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-2 border-t border-ink-100 p-3">
        <Plus className="h-4 w-4 text-ink-400" />
        <ProductPicker onPick={add} className="flex-1" />
      </div>
    </div>
  );
}

/**
 * Quantity for products sold in packs: the main box is the total in base units (as for any product);
 * the small carton box is a shortcut that sets whole cartons and keeps the loose pieces.
 */
export function PackQty({ qty, pack, onChange, over }: { qty: number; pack: number; onChange: (v: number) => void; over?: boolean }) {
  const ctn = Math.floor(qty / pack + 1e-9);
  const loose = Math.round((qty - ctn * pack) * 1000) / 1000;
  return (
    <div>
      <div className="flex items-center gap-1">
        <NumberInput aria-label="Quantity" className={cx('h-8 min-w-0 flex-1 text-right', over && 'border-red-400')} value={qty} min={0} onChange={(v) => onChange(Math.max(0, v || 0))} />
        <NumberInput aria-label="Cartons" title={`Cartons of ${fq(pack)}`} className={cx('h-8 w-14 shrink-0 px-2 text-right', over && 'border-red-400')} value={ctn} min={0} onChange={(v) => onChange(Math.max(0, Math.floor(v || 0)) * pack + loose)} />
        <span className="shrink-0 text-[11px] text-ink-500">ctn</span>
      </div>
      <div className="mt-0.5 text-right text-[11px] text-ink-500">{packText(qty, pack) || `${fq(qty)} loose`} · {fq(pack)}/ctn</div>
    </div>
  );
}
