import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, Banknote, CheckCircle2, ChevronRight, CreditCard, Expand, History, Landmark, Lock, Minus, PauseCircle, Plus, Printer, RotateCcw,
  ScanBarcode, Search, ShoppingCart, Trash2, Unlock, UserPlus, UserRound, Wallet, X,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLookups } from '@/lib/hooks';
import { calcSale, r2 } from '@/lib/calc';
import { money, qty as fq, dateTime, time, packText } from '@/lib/format';
import { Badge, cx, Empty, Field, Input, Modal, NumberInput, Spinner, Textarea, useDebounced, useToast } from '@/components/ui';

interface PosProduct {
  id: number; sku: string; barcode: string | null; name: string; name_ur: string | null; retail_price: number; discount: number; discount_type: 'fixed' | 'percent';
  allow_negative: number; category_id: number | null; category: string | null; uom: string | null; stock: number; alert_qty: number; pack_size?: number;
}
interface CartLine { productId: number; name: string; sku: string; price: number; qty: number; discountType: 'fixed' | 'percent'; discountValue: number; stock: number; allowNegative: boolean; uom: string | null; packSize?: number }
interface Customer { id: number; name: string; phone: string | null; credit_limit: number; balance?: number }
interface Session { id: number; opening_cash: number; opened_at: string; sales_count: number; sales_total: number; cash_sales: number; cash_refunds: number; credit_total: number; expected_cash_now: number; by_method: { method: string; kind: string; amount: number }[] }
interface Payment { methodId: number; amount: number }

const CART_KEY = (uid: number, b: number) => `pos-cart:${uid}:${b}`;
const PALETTE = ['bg-sky-100 text-sky-700', 'bg-amber-100 text-amber-700', 'bg-emerald-100 text-emerald-700', 'bg-violet-100 text-violet-700', 'bg-rose-100 text-rose-700', 'bg-teal-100 text-teal-700'];

export function Pos() {
  const { me, can } = useAuth();
  const { data: lk } = useLookups();
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const key = CART_KEY(me!.user.id, me!.branchId);

  const [search, setSearch] = useState('');
  const [cat, setCat] = useState<number | null>(null);
  const [scan, setScan] = useState('');
  const [cart, setCart] = useState<CartLine[]>(() => { try { return JSON.parse(localStorage.getItem(key) ?? '{}').cart ?? []; } catch { return []; } });
  const [customer, setCustomer] = useState<Customer | null>(() => { try { return JSON.parse(localStorage.getItem(key) ?? '{}').customer ?? null; } catch { return null; } });
  const [bill, setBill] = useState<{ type: 'fixed' | 'percent'; value: number }>({ type: 'fixed', value: 0 });
  const [freight, setFreight] = useState(0);
  const [modal, setModal] = useState<null | 'pay' | 'open' | 'close' | 'customer' | 'held' | 'return' | 'recent' | 'receipt'>(null);
  const [lastSale, setLastSale] = useState<{ id: number; sale_no: string; total: number; change_given: number; due: number } | null>(null);
  const [shortage, setShortage] = useState<null | { productId: number; product: string; available: number; requested: number; elsewhere: { warehouse_id: number; warehouse: string; branch: string; qty: number }[] }>(null);
  const [tab, setTab] = useState<'cart' | 'catalog'>('catalog');
  const scanRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => { localStorage.setItem(key, JSON.stringify({ cart, customer })); }, [cart, customer, key]);

  const session = useQuery({ queryKey: ['pos-session'], queryFn: () => api.get<Session | null>('/pos/session') });
  const deb = useDebounced(search, 200);
  const products = useQuery({ queryKey: ['pos-products', deb, cat], queryFn: () => api.get<PosProduct[]>('/pos/products', { search: deb, category: cat ?? undefined }) });
  const cats = useMemo(() => (lk?.categories ?? []).filter((c) => !c.parent_id), [lk]);

  useEffect(() => { if (session.data === null && can('pos.register')) setModal('open'); }, [session.data, can]);

  const totals = useMemo(() => calcSale(cart.map((l) => ({ qty: l.qty, unitPrice: l.price, discountType: l.discountType, discountValue: l.discountValue })), bill, freight), [cart, bill, freight]);
  const itemsCount = cart.reduce((s, l) => s + l.qty, 0);

  const addProduct = useCallback((p: PosProduct) => {
    setCart((c) => {
      const ex = c.find((l) => l.productId === p.id);
      const nextQty = (ex?.qty ?? 0) + 1;
      if (nextQty > p.stock && !p.allow_negative && !me?.settings.allow_negative_global) {
        setShortage({ productId: p.id, product: p.name, available: p.stock, requested: nextQty, elsewhere: [] });
        return c;
      }
      if (ex) return c.map((l) => (l.productId === p.id ? { ...l, qty: nextQty, stock: p.stock } : l));
      return [...c, { productId: p.id, name: p.name, sku: p.sku, price: p.retail_price, qty: 1, discountType: p.discount_type, discountValue: p.discount, stock: p.stock, allowNegative: !!p.allow_negative, uom: p.uom, packSize: p.pack_size }];
    });
  }, [me]);

  const onScan = async () => {
    const code = scan.trim();
    if (!code) return;
    setScan('');
    try {
      addProduct(await api.get<PosProduct>('/pos/lookup', { code }));
    } catch (e) {
      toast.error(e, 'Barcode not found');
    }
  };

  const setLine = (id: number, patch: Partial<CartLine>) => setCart((c) => c.map((l) => (l.productId === id ? { ...l, ...patch } : l)));
  const clearCart = () => { setCart([]); setCustomer(null); setBill({ type: 'fixed', value: 0 }); setFreight(0); };

  // Keyboard shortcuts: F2 search, F4 pay, F8 hold, F9 recent, Esc closes
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'F2') { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === 'F4') { e.preventDefault(); if (cart.length && session.data) setModal('pay'); }
      else if (e.key === 'F8') { e.preventDefault(); if (cart.length) holdBill(); }
      else if (e.key === 'F9') { e.preventDefault(); setModal('recent'); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  useEffect(() => { if (!modal) setTimeout(() => scanRef.current?.focus(), 50); }, [modal]);

  const holdBill = async () => {
    try {
      const label = customer?.name ?? `Bill ${new Date().toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' })}`;
      await api.post('/pos/held', { label, data: { cart, customer, bill, freight } });
      clearCart();
      qc.invalidateQueries({ queryKey: ['held'] });
      toast.success('Bill on hold', `${label} — recall it from Held bills.`);
    } catch (e) { toast.error(e); }
  };

  const finished = (s: { id: number; sale_no: string; total: number; change_given: number; due: number }) => {
    setLastSale(s);
    clearCart();
    setModal('receipt');
    qc.invalidateQueries({ queryKey: ['pos-session'] });
    qc.invalidateQueries({ queryKey: ['pos-products'] });
    localStorage.setItem('pos-last-sale', String(s.id));
  };

  const printReceipt = (id: number) => window.open(`/print/sale/${id}?format=thermal&autoprint=1`, '_blank', 'width=420,height=720');
  const s = session.data;

  return (
    <div className="flex h-screen flex-col bg-ink-100 supports-[height:100dvh]:h-[100dvh]">
      {/* Header */}
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-ink-200 bg-white px-2 sm:gap-2 sm:px-3">
        <button className="btn btn-ghost btn-sm shrink-0 px-2" onClick={() => nav('/')} title="Back to admin" aria-label="Back to admin"><ArrowLeft className="h-4 w-4" /><span className="hidden md:inline">Admin</span></button>
        <div className="min-w-0 flex-1 md:flex-none">
          <div className="truncate text-sm font-semibold">{me?.store.name}</div>
          <div className="truncate text-[11px] text-ink-500">{me?.branches.find((b) => b.id === me.branchId)?.name} · {me?.user.name}</div>
        </div>
        <div className="ml-2 hidden items-center gap-1.5 md:flex">
          {s ? <Badge tone="green"><Unlock className="h-3 w-3" /> Register open {time(s.opened_at)}</Badge> : <Badge tone="red"><Lock className="h-3 w-3" /> Register closed</Badge>}
          {s && <span className="text-xs text-ink-500">{s.sales_count} sales · Rs {money(s.sales_total)}</span>}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1">
          <button className="btn btn-ghost btn-sm px-2" onClick={() => setModal('held')} aria-label="Held bills" title="Held bills"><PauseCircle className="h-4 w-4" /><span className="hidden lg:inline">Held</span></button>
          <button className="btn btn-ghost btn-sm px-2" onClick={() => setModal('recent')} aria-label="Recent bills" title="Recent bills"><History className="h-4 w-4" /><span className="hidden lg:inline">Recent</span> <span className="kbd hidden xl:inline-flex">F9</span></button>
          {can('pos.return') && <button className="btn btn-ghost btn-sm px-2" onClick={() => setModal('return')} aria-label="Return" title="Return"><RotateCcw className="h-4 w-4" /><span className="hidden lg:inline">Return</span></button>}
          {localStorage.getItem('pos-last-sale') && <button className="btn btn-ghost btn-sm px-2" onClick={() => printReceipt(Number(localStorage.getItem('pos-last-sale')))} aria-label="Last receipt" title="Last receipt"><Printer className="h-4 w-4" /><span className="hidden lg:inline">Last receipt</span></button>}
          {can('pos.register') && (s
            ? <button className="btn btn-secondary btn-sm px-2 sm:px-2.5" onClick={() => setModal('close')} aria-label="Close register" title="Close register"><Lock className="h-4 w-4" /><span className="hidden sm:inline">Close register</span></button>
            : <button className="btn btn-success btn-sm" onClick={() => setModal('open')} aria-label="Open register"><Unlock className="h-4 w-4" /> Open<span className="hidden sm:inline"> register</span></button>)}
          <button className="btn btn-ghost btn-sm hidden md:inline-flex" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined)} title="Full screen"><Expand className="h-4 w-4" /></button>
        </div>
      </header>

      {/* Mobile tab switch */}
      <div className="flex border-b border-ink-200 bg-white md:hidden">
        {(['catalog', 'cart'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cx('flex-1 py-2.5 text-sm font-medium', tab === t ? 'border-b-2 border-brand-600 text-brand-700' : 'text-ink-500')}>
            {t === 'cart' ? `Cart (${cart.length})` : 'Products'}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Catalog */}
        <section className={cx('min-w-0 flex-1 flex-col p-3', tab === 'catalog' ? 'flex' : 'hidden md:flex')}>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink-400" />
              <input ref={searchRef} className="input h-10 pl-9" placeholder="Search products (F2)" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
          <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
            <button onClick={() => setCat(null)} className={cx('rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap', cat === null ? 'bg-ink-900 text-white' : 'bg-white text-ink-600 hover:bg-ink-50')}>All</button>
            {cats.map((c) => <button key={c.id} onClick={() => setCat(c.id)} className={cx('rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap', cat === c.id ? 'bg-ink-900 text-white' : 'bg-white text-ink-600 hover:bg-ink-50')}>{c.name}</button>)}
          </div>
          <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
            {products.isLoading ? <div className="py-10 text-center"><Spinner className="mx-auto" /></div> : !products.data?.length ? <Empty title="No products match" /> : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {products.data.map((p) => {
                  const out = p.stock <= 0;
                  const low = !out && p.stock <= p.alert_qty;
                  return (
                    <button key={p.id} onClick={() => { addProduct(p); }} disabled={!s}
                      className={cx('group flex flex-col rounded-xl border bg-white p-3 text-left shadow-sm transition hover:border-brand-400 hover:shadow disabled:opacity-60', out ? 'border-red-200' : 'border-ink-200')}>
                      <div className="flex items-start gap-2">
                        <div className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xs font-bold', PALETTE[(p.category_id ?? 0) % PALETTE.length])}>{p.name.slice(0, 2).toUpperCase()}</div>
                        <div className="min-w-0 text-[13px] font-medium leading-snug text-ink-900 line-clamp-2">{p.name}</div>
                      </div>
                      <div className="mt-auto flex items-end justify-between pt-2">
                        <div className="text-sm font-semibold text-brand-700">Rs {money(p.retail_price)}</div>
                        <div className={cx('text-[11px]', out ? 'font-semibold text-red-600' : low ? 'font-semibold text-amber-600' : 'text-ink-500')}>{out ? 'Out' : fq(p.stock)} {p.uom}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          {cart.length > 0 && (
            <button onClick={() => setTab('cart')} className="mt-2 flex items-center justify-between gap-3 rounded-xl bg-brand-600 px-4 py-3 text-white shadow-lg active:bg-brand-700 md:hidden">
              <span className="text-sm font-medium">{fq(itemsCount)} {itemsCount === 1 ? 'item' : 'items'} · View cart</span>
              <span className="whitespace-nowrap text-base font-bold tabular-nums">Rs {money(totals.total, { decimals: true })}</span>
            </button>
          )}
        </section>

        {/* Cart */}
        <aside className={cx('w-full flex-col border-l border-ink-200 bg-white md:w-[400px] xl:w-[440px]', tab === 'cart' ? 'flex' : 'hidden md:flex')}>
          <div className="space-y-2 border-b border-ink-100 p-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <ScanBarcode className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-400" />
                <input ref={scanRef} className="input pl-9" placeholder="Scan barcode / type SKU + Enter" value={scan} disabled={!s}
                  onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onScan()} aria-label="Barcode" />
              </div>
            </div>
            <button className="flex w-full items-center gap-2 rounded-lg border border-ink-200 px-3 py-2 text-left text-sm hover:bg-ink-50" onClick={() => setModal('customer')}>
              <UserRound className="h-4 w-4 text-ink-400" />
              {customer ? <span className="min-w-0 flex-1 truncate"><span className="font-medium">{customer.name}</span> <span className="text-ink-500">{customer.phone}</span></span> : <span className="flex-1 text-ink-500">Walk-in customer</span>}
              {customer ? <X className="h-4 w-4 text-ink-400 hover:text-ink-700" onClick={(e) => { e.stopPropagation(); setCustomer(null); }} /> : <ChevronRight className="h-4 w-4 text-ink-400" />}
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {!cart.length ? <Empty icon={<ShoppingCart className="h-6 w-6" />} title="Cart is empty" body="Scan a barcode or tap a product to start." /> : (
              <ul className="divide-y divide-ink-100">
                {cart.map((l) => {
                  const gross = l.qty * l.price;
                  const disc = l.discountType === 'percent' ? (gross * l.discountValue) / 100 : l.qty * l.discountValue;
                  return (
                    <li key={l.productId} className="px-3 py-2.5">
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-ink-900">{l.name}</div>
                          <div className="text-xs text-ink-500">Rs {money(l.price)} × {fq(l.qty)} {l.uom}{packText(l.qty, l.packSize) && <span className="text-ink-700"> ({packText(l.qty, l.packSize)})</span>}{disc > 0 && <span className="text-emerald-700"> · −{money(disc)}</span>}</div>
                        </div>
                        <div className="text-right text-sm font-semibold tabular-nums">{money(gross - disc, { decimals: true })}</div>
                        <button className="text-ink-300 hover:text-red-600" onClick={() => setCart((c) => c.filter((x) => x.productId !== l.productId))} aria-label={`Remove ${l.name}`}><Trash2 className="h-4 w-4" /></button>
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="flex items-center rounded-lg border border-ink-200">
                          <button className="px-2 py-1 text-ink-600 hover:bg-ink-50" onClick={() => l.qty > 1 && setLine(l.productId, { qty: r2(l.qty - 1) })} aria-label="Decrease"><Minus className="h-3.5 w-3.5" /></button>
                          <input className="w-14 border-x border-ink-200 py-1 text-center text-sm tabular-nums focus:outline-none" value={l.qty} inputMode="decimal"
                            onChange={(e) => { const v = Number(e.target.value); if (!Number.isNaN(v) && v >= 0) setLine(l.productId, { qty: v }); }}
                            onBlur={() => { if (!(l.qty > 0)) setLine(l.productId, { qty: 1 }); if (l.qty > l.stock && !l.allowNegative && !me?.settings.allow_negative_global) { setShortage({ productId: l.productId, product: l.name, available: l.stock, requested: l.qty, elsewhere: [] }); } }}
                            aria-label="Quantity" />
                          <button className="px-2 py-1 text-ink-600 hover:bg-ink-50" onClick={() => {
                            if (l.qty + 1 > l.stock && !l.allowNegative && !me?.settings.allow_negative_global) setShortage({ productId: l.productId, product: l.name, available: l.stock, requested: l.qty + 1, elsewhere: [] });
                            else setLine(l.productId, { qty: r2(l.qty + 1) });
                          }} aria-label="Increase"><Plus className="h-3.5 w-3.5" /></button>
                        </div>
                        {(l.packSize ?? 1) > 1 && (
                          <button className="rounded-lg border border-ink-200 px-2 py-1 text-[11px] font-medium text-ink-700 hover:bg-ink-50" title={`Add one carton (${fq(l.packSize!)} ${l.uom ?? ''})`} onClick={() => {
                            const next = r2(l.qty + l.packSize!);
                            if (next > l.stock && !l.allowNegative && !me?.settings.allow_negative_global) setShortage({ productId: l.productId, product: l.name, available: l.stock, requested: next, elsewhere: [] });
                            else setLine(l.productId, { qty: next });
                          }}>+1 ctn</button>
                        )}
                        <div className="ml-auto flex items-center">
                          <span className="mr-1 text-[11px] text-ink-500">Disc</span>
                          <input className="w-16 rounded-l-md border border-ink-200 px-1.5 py-1 text-right text-xs tabular-nums" value={l.discountValue || ''} placeholder="0" inputMode="decimal"
                            onChange={(e) => setLine(l.productId, { discountValue: Math.max(0, Number(e.target.value) || 0) })} aria-label="Line discount" />
                          <select className="rounded-r-md border border-l-0 border-ink-200 bg-ink-50 px-1 py-1 text-[11px]" value={l.discountType} onChange={(e) => setLine(l.productId, { discountType: e.target.value as 'fixed' | 'percent' })} aria-label="Discount type">
                            <option value="fixed">Rs</option><option value="percent">%</option>
                          </select>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="border-t border-ink-200 bg-ink-50/60 p-3 text-sm">
            <div className="flex justify-between text-ink-600"><span>Subtotal · {fq(itemsCount)} items</span><span className="tabular-nums">{money(totals.subtotal, { decimals: true })}</span></div>
            {totals.itemDiscount > 0 && <div className="flex justify-between text-emerald-700"><span>Item discounts</span><span className="tabular-nums">−{money(totals.itemDiscount, { decimals: true })}</span></div>}
            <div className="mt-1.5 flex items-center gap-2">
              <span className="text-ink-600">Bill discount</span>
              <div className="ml-auto flex">
                <input className="w-20 rounded-l-md border border-ink-200 bg-white px-2 py-1 text-right text-sm tabular-nums" value={bill.value || ''} placeholder="0" inputMode="decimal" onChange={(e) => setBill({ ...bill, value: Math.max(0, Number(e.target.value) || 0) })} aria-label="Bill discount" />
                <select className="rounded-r-md border border-l-0 border-ink-200 bg-white px-1 text-xs" value={bill.type} onChange={(e) => setBill({ ...bill, type: e.target.value as 'fixed' | 'percent' })} aria-label="Bill discount type"><option value="fixed">Rs</option><option value="percent">%</option></select>
              </div>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="text-ink-600">Delivery / freight</span>
              <input className="ml-auto w-[7.6rem] rounded-md border border-ink-200 bg-white px-2 py-1 text-right text-sm tabular-nums" value={freight || ''} placeholder="0" inputMode="decimal" onChange={(e) => setFreight(Math.max(0, Number(e.target.value) || 0))} aria-label="Freight" />
            </div>
            <div className="mt-2 flex items-baseline justify-between border-t border-ink-200 pt-2">
              <span className="text-base font-semibold">Total</span>
              <span className="text-2xl font-bold tabular-nums text-ink-900">Rs {money(totals.total, { decimals: true })}</span>
            </div>
            <div className="mt-3 grid grid-cols-[auto_auto_1fr] gap-2">
              <button className="btn btn-secondary" disabled={!cart.length} onClick={() => { if (confirm('Clear this bill?')) clearCart(); }} title="Clear"><Trash2 className="h-4 w-4" /></button>
              <button className="btn btn-secondary" disabled={!cart.length} onClick={holdBill} title="Hold bill (F8)"><PauseCircle className="h-4 w-4" /> Hold</button>
              <button className="btn btn-primary btn-lg" disabled={!cart.length || !s} onClick={() => setModal('pay')}>
                <Banknote className="h-5 w-5" /> Pay <span className="kbd border-brand-400 bg-brand-500 text-white">F4</span>
              </button>
            </div>
            {!s && <p className="mt-2 text-center text-xs text-red-600">Open the register to start selling.</p>}
          </div>
        </aside>
      </div>

      {modal === 'pay' && lk && (
        <PayModal total={totals.total} customer={customer} methods={lk.paymentMethods} backdate={!!me?.settings.pos_backdate_enabled}
          onClose={() => setModal(null)}
          onPaid={finished}
          onShortage={(d) => { setModal(null); setShortage(d); }}
          payload={{ items: cart.map((l) => ({ productId: l.productId, qty: l.qty, unitPrice: l.price, discountType: l.discountType, discountValue: l.discountValue })), customerId: customer?.id ?? null, billDiscountType: bill.type, billDiscountValue: bill.value, freight }} />
      )}
      {modal === 'receipt' && lastSale && (
        <Modal open onClose={() => setModal(null)} title="Sale complete" size="sm" footer={<>
          <button className="btn btn-secondary" onClick={() => printReceipt(lastSale.id)}><Printer className="h-4 w-4" /> Print receipt</button>
          <button className="btn btn-primary" autoFocus onClick={() => setModal(null)}>New sale</button>
        </>}>
          <div className="flex flex-col items-center py-2 text-center">
            <CheckCircle2 className="h-12 w-12 text-emerald-500" />
            <div className="mt-2 text-sm text-ink-500">{lastSale.sale_no}</div>
            <div className="text-3xl font-bold tabular-nums">Rs {money(lastSale.total, { decimals: true })}</div>
            {lastSale.change_given > 0 && <div className="mt-3 rounded-xl bg-amber-50 px-6 py-3 text-amber-900"><div className="text-xs font-medium uppercase">Change to return</div><div className="text-3xl font-bold tabular-nums">Rs {money(lastSale.change_given)}</div></div>}
            {lastSale.due > 0 && <div className="mt-3 text-sm font-medium text-violet-700">Rs {money(lastSale.due)} added to the customer's account (udhaar)</div>}
          </div>
        </Modal>
      )}
      {modal === 'open' && <OpenRegisterModal onClose={() => setModal(null)} onDone={() => { qc.invalidateQueries({ queryKey: ['pos-session'] }); setModal(null); }} />}
      {modal === 'close' && s && <CloseRegisterModal session={s} onClose={() => setModal(null)} onDone={() => { qc.invalidateQueries({ queryKey: ['pos-session'] }); setModal(null); }} />}
      {modal === 'customer' && <CustomerModal onClose={() => setModal(null)} onPick={(c) => { setCustomer(c); setModal(null); }} />}
      {modal === 'held' && <HeldModal onClose={() => setModal(null)} onRecall={(d) => {
        if (cart.length && !confirm('Replace the current cart with the held bill?')) return;
        setCart(d.cart); setCustomer(d.customer); setBill(d.bill); setFreight(d.freight); setModal(null);
      }} />}
      {modal === 'recent' && <RecentModal onClose={() => setModal(null)} onPrint={printReceipt} />}
      {modal === 'return' && <ReturnModal onClose={() => setModal(null)} onDone={() => { qc.invalidateQueries({ queryKey: ['pos-session'] }); qc.invalidateQueries({ queryKey: ['pos-products'] }); setModal(null); }} />}
      {shortage && <ShortageModal data={shortage} warehouseId={me!.warehouseId} onClose={() => setShortage(null)} onTransferred={() => { qc.invalidateQueries({ queryKey: ['pos-products'] }); setShortage(null); }} />}
    </div>
  );
}

// ───────── Payment ─────────
function PayModal({ total, customer, methods, payload, onClose, onPaid, onShortage, backdate }: {
  total: number; customer: Customer | null; methods: { id: number; name: string; kind: string }[]; backdate: boolean;
  payload: Record<string, unknown>; onClose: () => void; onPaid: (s: { id: number; sale_no: string; total: number; change_given: number; due: number }) => void;
  onShortage: (d: { productId: number; product: string; available: number; requested: number; elsewhere: { warehouse_id: number; warehouse: string; branch: string; qty: number }[] }) => void;
}) {
  const cash = methods.find((m) => m.kind === 'cash') ?? methods[0];
  const [payments, setPayments] = useState<Payment[]>([]);
  const [method, setMethod] = useState(cash.id);
  const [amount, setAmount] = useState<number>(total);
  const [lang, setLang] = useState<'en' | 'ur'>('en');
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const paid = r2(payments.reduce((s, p) => s + p.amount, 0));
  const pending = amount > 0 ? amount : 0;
  const tendered = r2(paid + pending);
  const change = Math.max(0, r2(tendered - total));
  const due = Math.max(0, r2(total - tendered));
  const cashIn = payments.filter((p) => methods.find((m) => m.id === p.methodId)?.kind === 'cash').reduce((s, p) => s + p.amount, 0) + (methods.find((m) => m.id === method)?.kind === 'cash' ? pending : 0);
  const changeProblem = change > 0 && change > cashIn + 0.001;
  const creditProblem = due > 0.004 && !customer;
  const quick = [...new Set([total, Math.ceil(total / 100) * 100, Math.ceil(total / 500) * 500, Math.ceil(total / 1000) * 1000, Math.ceil(total / 5000) * 5000])].filter((v) => v >= total).slice(0, 4);

  const addSplit = () => {
    if (!(amount > 0)) return;
    setPayments([...payments, { methodId: method, amount: r2(amount) }]);
    setAmount(Math.max(0, r2(total - paid - amount)));
    setMethod(cash.id);
  };

  const submit = async () => {
    const all = [...payments, ...(pending > 0 ? [{ methodId: method, amount: r2(pending) }] : [])];
    setBusy(true);
    try {
      const sale = await api.post<{ id: number; sale_no: string; total: number; change_given: number; due: number }>('/pos/sale', { ...payload, payments: all, printLang: lang, date: date || undefined });
      onPaid(sale);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'INSUFFICIENT_STOCK') onShortage(e.details as never);
      else toast.error(e, 'Sale not saved');
    } finally { setBusy(false); }
  };

  return (
    <Modal open onClose={onClose} title="Take payment" size="lg" footer={<>
      <button className="btn btn-secondary" onClick={onClose}>Back to cart</button>
      <button className="btn btn-primary btn-lg min-w-[12rem]" disabled={busy || changeProblem || creditProblem} onClick={submit}>{busy ? <Spinner /> : <CheckCircle2 className="h-5 w-5" />} Complete sale</button>
    </>}>
      <div className="grid gap-5 md:grid-cols-[1fr_15rem]">
        <div>
          <div className="label">Payment method</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {methods.map((m) => (
              <button key={m.id} onClick={() => setMethod(m.id)} className={cx('flex items-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium transition', method === m.id ? 'border-brand-500 bg-brand-50 text-brand-800 ring-2 ring-brand-500/20' : 'border-ink-200 hover:bg-ink-50')}>
                {m.kind === 'cash' ? <Banknote className="h-4 w-4" /> : m.kind === 'card' ? <CreditCard className="h-4 w-4" /> : m.kind === 'bank' ? <Landmark className="h-4 w-4" /> : <Wallet className="h-4 w-4" />}{m.name}
              </button>
            ))}
          </div>
          <div className="mt-4 flex items-end gap-2">
            <Field label="Amount received" className="flex-1">
              <NumberInput autoFocus className="h-12 text-right text-2xl font-semibold" value={amount} onChange={setAmount} onKeyDown={(e) => e.key === 'Enter' && !changeProblem && !creditProblem && submit()} />
            </Field>
            <button className="btn btn-secondary h-12" onClick={addSplit} title="Add another method (split payment)"><Plus className="h-4 w-4" /> Split</button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {quick.map((v) => <button key={v} className="btn btn-secondary btn-sm" onClick={() => setAmount(v)}>{v === total ? 'Exact' : money(v)}</button>)}
            {customer && <button className="btn btn-secondary btn-sm" onClick={() => setAmount(0)}>Full credit</button>}
          </div>
          {payments.length > 0 && (
            <ul className="mt-3 divide-y divide-ink-100 rounded-lg border border-ink-200">
              {payments.map((p, i) => (
                <li key={i} className="flex items-center justify-between px-3 py-2 text-sm">
                  <span>{methods.find((m) => m.id === p.methodId)?.name}</span>
                  <span className="flex items-center gap-2 font-medium tabular-nums">{money(p.amount, { decimals: true })}<button onClick={() => setPayments(payments.filter((_, j) => j !== i))} className="text-ink-400 hover:text-red-600" aria-label="Remove payment"><X className="h-4 w-4" /></button></span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Field label="Receipt language">
              <div className="flex rounded-lg border border-ink-200 p-0.5">
                {(['en', 'ur'] as const).map((l) => <button key={l} onClick={() => setLang(l)} className={cx('flex-1 rounded-md py-1.5 text-sm', lang === l ? 'bg-ink-900 text-white' : 'text-ink-600')}>{l === 'en' ? 'English' : 'اردو'}</button>)}
              </div>
            </Field>
            {backdate && <Field label="Sale date (back-date)"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>}
          </div>
        </div>
        <div className="space-y-2 rounded-xl bg-ink-50 p-4">
          <Row label="Total" value={total} big />
          <Row label="Received" value={tendered} />
          {change > 0 && <Row label="Change" value={change} tone="amber" big />}
          {due > 0 && <Row label={customer ? 'To customer account' : 'Remaining'} value={due} tone="violet" big />}
          <div className="pt-2 text-xs text-ink-500">{customer ? <>Customer: <b className="text-ink-700">{customer.name}</b></> : 'Walk-in customer'}</div>
          {creditProblem && <div className="rounded-lg bg-red-50 p-2 text-xs text-red-700">Credit (udhaar) needs a registered customer. Take full payment or select a customer.</div>}
          {changeProblem && <div className="rounded-lg bg-red-50 p-2 text-xs text-red-700">Change can only be given from cash. Reduce the card / bank amount.</div>}
        </div>
      </div>
    </Modal>
  );
}

function Row({ label, value, big, tone }: { label: string; value: number; big?: boolean; tone?: 'amber' | 'violet' }) {
  return (
    <div className="flex items-baseline justify-between">
      <span className="text-sm text-ink-600">{label}</span>
      <span className={cx('font-semibold tabular-nums', big ? 'text-xl' : 'text-base', tone === 'amber' && 'text-amber-700', tone === 'violet' && 'text-violet-700')}>{money(value, { decimals: true })}</span>
    </div>
  );
}

// ───────── Register ─────────
function OpenRegisterModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [cash, setCash] = useState(5000);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <Modal open onClose={onClose} title="Open register" subtitle="Count the cash float in the drawer before the first sale." size="sm" footer={<>
      <button className="btn btn-secondary" onClick={onClose}>Not now</button>
      <button className="btn btn-success" disabled={busy} onClick={async () => { setBusy(true); try { await api.post('/pos/session/open', { openingCash: cash }); toast.success('Register opened'); onDone(); } catch (e) { toast.error(e); } finally { setBusy(false); } }}>{busy && <Spinner />}<Unlock className="h-4 w-4" /> Open register</button>
    </>}>
      <Field label="Opening cash (Rs)"><NumberInput autoFocus className="h-11 text-right text-xl font-semibold" value={cash} min={0} onChange={setCash} /></Field>
    </Modal>
  );
}

function CloseRegisterModal({ session, onClose, onDone }: { session: Session; onClose: () => void; onDone: () => void }) {
  const [counted, setCounted] = useState<number>(session.expected_cash_now);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const variance = r2(counted - session.expected_cash_now);
  return (
    <Modal open onClose={onClose} title="Close register" subtitle={`Opened ${dateTime(session.opened_at)}`} size="md" footer={<>
      <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn btn-danger" disabled={busy || (variance !== 0 && !notes.trim())} onClick={async () => {
        setBusy(true);
        try { const r = await api.post<{ id: number }>('/pos/session/close', { countedCash: counted, notes: notes || undefined }); toast.success('Register closed'); window.open(`/print/register/${r.id}?autoprint=1`, '_blank', 'width=420,height=720'); onDone(); } catch (e) { toast.error(e); } finally { setBusy(false); }
      }}>{busy && <Spinner />}<Lock className="h-4 w-4" /> Close & print Z-report</button>
    </>}>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1.5 rounded-xl bg-ink-50 p-4 text-sm">
          <div className="flex justify-between"><span className="text-ink-600">Opening float</span><span className="tabular-nums">{money(session.opening_cash)}</span></div>
          <div className="flex justify-between"><span className="text-ink-600">+ Cash sales (net of change)</span><span className="tabular-nums">{money(session.cash_sales)}</span></div>
          <div className="flex justify-between"><span className="text-ink-600">− Cash refunds</span><span className="tabular-nums">{money(session.cash_refunds)}</span></div>
          <div className="flex justify-between border-t border-ink-200 pt-1.5 font-semibold"><span>Expected in drawer</span><span className="tabular-nums">{money(session.expected_cash_now, { decimals: true })}</span></div>
          <div className="pt-3 text-xs font-semibold uppercase text-ink-500">Other methods</div>
          {session.by_method.filter((m) => m.kind !== 'cash').map((m) => <div key={m.method} className="flex justify-between"><span className="text-ink-600">{m.method}</span><span className="tabular-nums">{money(m.amount)}</span></div>)}
          {session.credit_total > 0 && <div className="flex justify-between"><span className="text-ink-600">Credit (udhaar)</span><span className="tabular-nums">{money(session.credit_total)}</span></div>}
          <div className="flex justify-between pt-1 text-ink-500"><span>{session.sales_count} sales</span><span className="tabular-nums">Rs {money(session.sales_total)}</span></div>
        </div>
        <div className="space-y-3">
          <Field label="Cash counted in drawer (Rs)"><NumberInput autoFocus className="h-11 text-right text-xl font-semibold" value={counted} min={0} onChange={setCounted} /></Field>
          <div className={cx('rounded-lg p-3 text-sm font-medium', variance === 0 ? 'bg-emerald-50 text-emerald-800' : variance > 0 ? 'bg-amber-50 text-amber-800' : 'bg-red-50 text-red-700')}>
            {variance === 0 ? 'Drawer matches — no variance.' : `${variance > 0 ? 'Over' : 'Short'} by Rs ${money(Math.abs(variance), { decimals: true })}`}
          </div>
          <Field label="Notes" hint={variance !== 0 ? 'Explain the variance (required).' : undefined}><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </div>
      </div>
    </Modal>
  );
}

// ───────── Customer ─────────
function CustomerModal({ onClose, onPick }: { onClose: () => void; onPick: (c: Customer) => void }) {
  const [term, setTerm] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', address: '' });
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const deb = useDebounced(term, 200);
  const list = useQuery({ queryKey: ['pos-customers', deb], queryFn: () => api.get<Customer[]>('/customers', { search: deb, status: 'active' }) });
  return (
    <Modal open onClose={onClose} title={adding ? 'Quick register customer' : 'Select customer'} size="md" footer={adding ? <>
      <button className="btn btn-secondary" onClick={() => setAdding(false)}>Back</button>
      <button className="btn btn-primary" disabled={busy || form.name.trim().length < 2 || form.phone.trim().length < 7} onClick={async () => {
        setBusy(true);
        try { const { id } = await api.post<{ id: number }>('/customers', { name: form.name, phone: form.phone, address: form.address || null }); onPick({ id, name: form.name, phone: form.phone, credit_limit: 0 }); toast.success('Customer registered'); } catch (e) { toast.error(e); } finally { setBusy(false); }
      }}>{busy && <Spinner />}Save & select</button>
    </> : undefined}>
      {adding ? (
        <div className="space-y-3">
          <Field label="Full name" required><Input autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Phone" required><Input inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="03xx-xxxxxxx" /></Field>
          <Field label="Address"><Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
        </div>
      ) : (
        <div>
          <div className="flex gap-2">
            <div className="relative flex-1"><Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-ink-400" /><input autoFocus className="input pl-8" placeholder="Name, phone or code" value={term} onChange={(e) => setTerm(e.target.value)} /></div>
            <button className="btn btn-secondary" onClick={() => setAdding(true)}><UserPlus className="h-4 w-4" /> New</button>
          </div>
          <ul className="mt-3 max-h-80 divide-y divide-ink-100 overflow-y-auto rounded-lg border border-ink-200">
            {list.data?.map((c) => (
              <li key={c.id}>
                <button className="flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-brand-50" onClick={() => onPick(c)}>
                  <span><span className="block text-sm font-medium">{c.name}</span><span className="text-xs text-ink-500">{c.phone}</span></span>
                  {(c.balance ?? 0) > 0 && <span className="text-right text-xs"><span className="block text-ink-500">Owes</span><span className="font-semibold text-violet-700">Rs {money(c.balance)}</span></span>}
                </button>
              </li>
            ))}
            {list.data?.length === 0 && <li className="p-4 text-center text-sm text-ink-500">No customer found. Use “New”.</li>}
          </ul>
        </div>
      )}
    </Modal>
  );
}

// ───────── Held bills ─────────
function HeldModal({ onClose, onRecall }: { onClose: () => void; onRecall: (d: { cart: CartLine[]; customer: Customer | null; bill: { type: 'fixed' | 'percent'; value: number }; freight: number }) => void }) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['held'], queryFn: () => api.get<{ id: number; label: string; created_at: string; data: { cart: CartLine[]; customer: Customer | null; bill: { type: 'fixed' | 'percent'; value: number }; freight: number } }[]>('/pos/held') });
  return (
    <Modal open onClose={onClose} title="Held bills" size="md">
      {!list.data?.length ? <Empty title="No bills on hold" body="Use Hold (F8) to park a bill while you serve someone else." /> : (
        <ul className="divide-y divide-ink-100 rounded-lg border border-ink-200">
          {list.data.map((h) => (
            <li key={h.id} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{h.label}</div><div className="text-xs text-ink-500">{h.data.cart.length} items · {dateTime(h.created_at)}</div></div>
              <button className="btn btn-primary btn-sm" onClick={async () => { await api.del(`/pos/held/${h.id}`); qc.invalidateQueries({ queryKey: ['held'] }); onRecall(h.data); }}>Recall</button>
              <button className="btn btn-ghost btn-sm text-red-600" onClick={async () => { if (confirm('Discard this held bill?')) { await api.del(`/pos/held/${h.id}`); qc.invalidateQueries({ queryKey: ['held'] }); } }} aria-label="Discard"><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

// ───────── Recent sales ─────────
function RecentModal({ onClose, onPrint }: { onClose: () => void; onPrint: (id: number) => void }) {
  const t = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
  const list = useQuery({ queryKey: ['pos-recent'], queryFn: () => api.get<{ rows: { id: number; sale_no: string; customer_name: string; total: number; due: number; status: string; created_at: string; methods: string }[] }>('/sales', { channel: 'pos', from: t, to: t, pageSize: 30 }) });
  return (
    <Modal open onClose={onClose} title="Today's sales" size="lg">
      {!list.data?.rows.length ? <Empty title="No sales yet today" /> : (
        <div className="max-h-[60vh] overflow-y-auto rounded-lg border border-ink-200">
          <table className="table">
            <thead><tr><th>Receipt</th><th>Time</th><th>Customer</th><th>Paid by</th><th className="num">Total</th><th /></tr></thead>
            <tbody>{list.data.rows.map((r) => (
              <tr key={r.id}>
                <td className="font-medium">{r.sale_no} {r.status === 'cancelled' && <Badge tone="red">Cancelled</Badge>}</td>
                <td>{time(r.created_at)}</td><td className="max-w-[10rem] truncate">{r.customer_name}</td><td className="text-xs text-ink-500">{r.methods ?? 'Credit'}</td>
                <td className="num font-medium">{money(r.total)}</td>
                <td className="text-right"><button className="btn btn-ghost btn-sm" onClick={() => onPrint(r.id)}><Printer className="h-4 w-4" /></button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

// ───────── Returns ─────────
interface SaleFull { id: number; sale_no: string; status: string; customer_id: number | null; customer_name: string; date: string; total: number; items: { id: number; name: string; qty: number; returned_qty: number; net_unit: number; tax_unit: number }[] }

export function ReturnModal({ onClose, onDone, initialNo }: { onClose: () => void; onDone: () => void; initialNo?: string }) {
  const { data: lk } = useLookups();
  const [no, setNo] = useState(initialNo ?? '');
  const [sale, setSale] = useState<SaleFull | null>(null);
  const [qtys, setQtys] = useState<Record<number, number>>({});
  const [mode, setMode] = useState<'method' | 'credit_note'>('method');
  const [methodId, setMethodId] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const find = async (n = no) => {
    try { const s = await api.get<SaleFull>(`/sales/by-no/${encodeURIComponent(n.trim())}`); setSale(s); setQtys({}); } catch (e) { toast.error(e, 'Receipt not found'); }
  };
  useEffect(() => { if (initialNo) find(initialNo); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (lk && methodId === null) setMethodId(lk.paymentMethods.find((m) => m.kind === 'cash')?.id ?? lk.paymentMethods[0]?.id ?? null); }, [lk, methodId]);
  const refund = sale ? r2(sale.items.reduce((s, i) => s + (qtys[i.id] ?? 0) * (i.net_unit + i.tax_unit), 0)) : 0;
  return (
    <Modal open onClose={onClose} title="Sale return" subtitle="Find the original receipt, then enter what is coming back." size="lg" footer={sale && <>
      <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy || refund <= 0 || sale.status !== 'posted'} onClick={async () => {
        setBusy(true);
        try {
          const r = await api.post<{ returnNo: string; total: number }>(`/sales/${sale.id}/return`, { items: Object.entries(qtys).filter(([, q]) => q > 0).map(([id, q]) => ({ saleItemId: Number(id), qty: q })), refundMode: mode, paymentMethodId: mode === 'method' ? methodId : undefined, reason: reason || undefined });
          toast.success(`Return ${r.returnNo} posted`, `Rs ${money(r.total, { decimals: true })} ${mode === 'credit_note' ? 'credited to customer account' : 'refunded'}`);
          onDone();
        } catch (e) { toast.error(e); } finally { setBusy(false); }
      }}>{busy && <Spinner />}Post return · Rs {money(refund, { decimals: true })}</button>
    </>}>
      <div className="flex gap-2">
        <Input placeholder="Receipt / invoice no. e.g. POS-MO-2026-00012" value={no} onChange={(e) => setNo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && find()} autoFocus />
        <button className="btn btn-secondary" onClick={() => find()}>Find</button>
      </div>
      {sale && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm"><b>{sale.sale_no}</b><span className="text-ink-500">{sale.customer_name} · Rs {money(sale.total)}</span>{sale.status !== 'posted' && <Badge tone="red">Cancelled — cannot return</Badge>}</div>
          <div className="overflow-hidden rounded-lg border border-ink-200">
            <table className="table">
              <thead><tr><th>Item</th><th className="num">Sold</th><th className="num">Returned</th><th className="num">Unit refund</th><th className="num w-28">Return qty</th></tr></thead>
              <tbody>{sale.items.map((i) => {
                const left = r2(i.qty - i.returned_qty);
                return (
                  <tr key={i.id}>
                    <td>{i.name}</td><td className="num">{fq(i.qty)}</td><td className="num">{fq(i.returned_qty)}</td><td className="num">{money(i.net_unit + i.tax_unit, { decimals: true })}</td>
                    <td><NumberInput className="h-8 text-right" value={qtys[i.id] ?? 0} min={0} max={left} disabled={left <= 0} onChange={(v) => setQtys({ ...qtys, [i.id]: Math.min(left, Math.max(0, v)) })} /></td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="Refund as">
              <select className="input" value={mode} onChange={(e) => setMode(e.target.value as 'method' | 'credit_note')}>
                <option value="method">Cash / bank refund</option>
                {sale.customer_id && <option value="credit_note">Credit note to customer account</option>}
              </select>
            </Field>
            {mode === 'method' && <Field label="Refund from"><select className="input" value={methodId ?? ''} onChange={(e) => setMethodId(Number(e.target.value))}>{lk?.paymentMethods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>}
            <Field label="Reason" className={mode === 'method' ? '' : 'md:col-span-2'}><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. defective, wrong size" /></Field>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ───────── Stock shortage → godown transfer ─────────
function ShortageModal({ data, warehouseId, onClose, onTransferred }: { data: { productId: number; product: string; available: number; requested: number; elsewhere: { warehouse_id: number; warehouse: string; branch: string; qty: number }[] }; warehouseId: number; onClose: () => void; onTransferred: () => void }) {
  const toast = useToast();
  const need = r2(data.requested - Math.max(0, data.available));
  const [busy, setBusy] = useState<number | null>(null);
  const elsewhere = useQuery({
    queryKey: ['elsewhere', data.productId],
    queryFn: () => api.get<{ stock: { warehouse_id: number; warehouse: string; branch: string; qty: number }[] }>(`/products/${data.productId}`).then((p) => p.stock.filter((s) => s.warehouse_id !== warehouseId && s.qty > 0)),
    initialData: data.elsewhere.length ? data.elsewhere : undefined,
  });
  return (
    <Modal open onClose={onClose} title="Not enough stock at the counter" size="md">
      <p className="text-sm text-ink-600"><b>{data.product}</b>: {fq(data.available)} available here, {fq(data.requested)} needed.</p>
      <div className="mt-4">
        <div className="label">Pull stock from another godown</div>
        {!elsewhere.data?.length ? <div className="rounded-lg bg-ink-50 p-3 text-sm text-ink-600">No other godown has this item. Receive stock through a GRN first.</div> : (
          <ul className="divide-y divide-ink-100 rounded-lg border border-ink-200">
            {elsewhere.data.map((w) => {
              const take = Math.min(w.qty, Math.max(need, 1));
              return (
                <li key={w.warehouse_id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <div><div className="text-sm font-medium">{w.warehouse}</div><div className="text-xs text-ink-500">{w.branch} · {fq(w.qty)} in stock</div></div>
                  <button className="btn btn-primary btn-sm" disabled={busy !== null} onClick={async () => {
                    setBusy(w.warehouse_id);
                    try { await api.post('/transfers', { fromWarehouseId: w.warehouse_id, toWarehouseId: warehouseId, items: [{ productId: data.productId, qty: take }], notes: 'POS auto-transfer' }); toast.success(`Moved ${fq(take)} to the counter`); onTransferred(); } catch (e) { toast.error(e); } finally { setBusy(null); }
                  }}>{busy === w.warehouse_id && <Spinner />}Transfer {fq(take)}</button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
