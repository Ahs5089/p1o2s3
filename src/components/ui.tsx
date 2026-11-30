import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, ChevronDown, Download, Inbox, Info, Loader2, Search, X, XCircle } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { shiftDate, todayLocal } from '@/lib/format';

export const cx = clsx;

// ───────── Toasts ─────────
type Toast = { id: number; tone: 'success' | 'error' | 'info'; title: string; body?: string };
const ToastCtx = createContext<{ push: (t: Omit<Toast, 'id'>) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { ...t, id }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), t.tone === 'error' ? 6500 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={{ push }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[100] flex w-[22rem] max-w-[calc(100vw-2rem)] flex-col gap-2 no-print" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cx('card flex gap-3 p-3.5 shadow-lg animate-[slidein_.2s_ease-out]', t.tone === 'error' && 'border-red-200', t.tone === 'success' && 'border-emerald-200')}>
            {t.tone === 'success' ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" /> : t.tone === 'error' ? <XCircle className="h-5 w-5 shrink-0 text-red-600" /> : <Info className="h-5 w-5 shrink-0 text-brand-600" />}
            <div className="min-w-0 text-sm">
              <div className="font-medium text-ink-900">{t.title}</div>
              {t.body && <div className="mt-0.5 text-ink-600">{t.body}</div>}
            </div>
            <button className="ml-auto self-start text-ink-400 hover:text-ink-700" onClick={() => setItems((x) => x.filter((i) => i.id !== t.id))} aria-label="Dismiss"><X className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const c = useContext(ToastCtx)!;
  return {
    success: (title: string, body?: string) => c.push({ tone: 'success', title, body }),
    info: (title: string, body?: string) => c.push({ tone: 'info', title, body }),
    error: (e: unknown, title = 'Could not complete') => c.push({ tone: 'error', title, body: e instanceof Error ? e.message : String(e) }),
  };
}

// ───────── Layout bits ─────────
export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {back}
        <h1 className="truncate text-xl font-semibold tracking-tight text-ink-900">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-ink-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className, bodyClass, pad = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string; pad?: boolean }) {
  return (
    <section className={cx('card min-w-0', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3">
          <h2 className="min-w-0 text-sm font-semibold text-ink-900">{title}</h2>
          {actions}
        </header>
      )}
      <div className={cx(pad ? 'p-4' : 'overflow-x-auto', bodyClass)}>{children}</div>
    </section>
  );
}

const tones = {
  gray: 'bg-ink-100 text-ink-700', blue: 'bg-brand-50 text-brand-700 ring-brand-600/10', green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/10',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/15', red: 'bg-red-50 text-red-700 ring-red-600/10', violet: 'bg-violet-50 text-violet-700 ring-violet-600/10',
};
export function Badge({ tone = 'gray', children, className }: { tone?: keyof typeof tones; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ring-transparent whitespace-nowrap', tones[tone], className)}>{children}</span>;
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('h-4 w-4 animate-spin', className)} />;
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <div className="flex items-center justify-center gap-2 py-16 text-sm text-ink-500"><Spinner /> {label}</div>;
}

export function Empty({ title = 'Nothing here yet', body, action, icon }: { title?: string; body?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 rounded-full bg-ink-100 p-3 text-ink-400">{icon ?? <Inbox className="h-6 w-6" />}</div>
      <div className="text-sm font-medium text-ink-800">{title}</div>
      {body && <div className="mt-1 max-w-sm text-sm text-ink-500">{body}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-2 py-12 text-center">
      <AlertTriangle className="h-6 w-6 text-amber-500" />
      <div className="text-sm font-medium text-ink-800">{error instanceof ApiError && error.status === 403 ? 'You do not have access to this page' : 'Could not load this page'}</div>
      <div className="text-sm text-ink-500">{error instanceof Error ? error.message : ''}</div>
      {retry && <button className="btn btn-secondary btn-sm mt-2" onClick={retry}>Try again</button>}
    </div>
  );
}

export function Stat({ label, value, sub, icon, tone = 'blue', trend }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; tone?: 'blue' | 'green' | 'amber' | 'red' | 'violet' | 'gray'; trend?: number | null }) {
  const len = typeof value === 'string' || typeof value === 'number' ? String(value).length : 0;
  const size = len > 13 ? 'text-[15px] sm:text-xl' : len > 9 ? 'text-lg sm:text-2xl' : 'text-xl sm:text-2xl';
  const shown = typeof value === 'string' ? value.replace(/^Rs /, 'Rs\u00a0') : value;
  const iconTone = { blue: 'bg-brand-50 text-brand-600', green: 'bg-emerald-50 text-emerald-600', amber: 'bg-amber-50 text-amber-600', red: 'bg-red-50 text-red-600', violet: 'bg-violet-50 text-violet-600', gray: 'bg-ink-100 text-ink-600' }[tone];
  return (
    <div className="card min-w-0 p-3 sm:p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 text-xs font-medium text-ink-500">{label}</div>
        {icon && <div className={cx('rounded-lg p-1.5', iconTone)}>{icon}</div>}
      </div>
      <div className={cx('mt-1.5 font-semibold leading-tight tracking-tight text-ink-900 tabular-nums [overflow-wrap:anywhere]', size)}>{shown}</div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-500">
        {trend !== undefined && trend !== null && Number.isFinite(trend) && (
          <span className={cx('font-semibold', trend >= 0 ? 'text-emerald-600' : 'text-red-600')}>{trend >= 0 ? '▲' : '▼'} {Math.abs(trend).toFixed(1)}%</span>
        )}
        {sub}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items, className }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode; count?: number }[]; className?: string }) {
  return (
    <div className={cx('flex w-fit max-w-full gap-1 overflow-x-auto rounded-lg bg-ink-100 p-1 [scrollbar-width:none]', className)} role="tablist">
      {items.map((i) => (
        <button key={i.value} role="tab" aria-selected={value === i.value} onClick={() => onChange(i.value)}
          className={cx('flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition', value === i.value ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-600 hover:text-ink-900')}>
          {i.label}{i.count !== undefined && <span className="rounded bg-ink-200/70 px-1 text-[10px]">{i.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ───────── Form controls ─────────
export function Field({ label, error, hint, children, className, required }: { label?: ReactNode; error?: string; hint?: ReactNode; children: ReactNode; className?: string; required?: boolean }) {
  return (
    <div className={className}>
      {label && <label className="label">{label}{required && <span className="text-red-500"> *</span>}</label>}
      {children}
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : hint ? <p className="mt-1 text-xs text-ink-500">{hint}</p> : null}
    </div>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx('input', props.className)} />;
}
export function NumberInput({ value, onChange, className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: number | '' | undefined; onChange: (v: number) => void }) {
  return <input type="number" inputMode="decimal" step="any" {...rest} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))} onFocus={(e) => e.target.select()} className={cx('input tabular-nums', className)} />;
}
export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={cx('relative', className)}>
      <select {...props} className="input appearance-none pr-8">{children}</select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-ink-400" />
    </div>
  );
}
export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={3} {...props} className={cx('input', props.className)} />;
}
export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode }) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3">
      <button id={id} type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={cx('relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition', checked ? 'bg-brand-600' : 'bg-ink-300')}>
        <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition', checked ? 'left-[18px]' : 'left-0.5')} />
      </button>
      <span><span className="text-sm font-medium text-ink-800">{label}</span>{hint && <span className="block text-xs text-ink-500">{hint}</span>}</span>
    </label>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Search…', className, autoFocus }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; autoFocus?: boolean }) {
  return (
    <div className={cx('relative', className)}>
      <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-ink-400" />
      <input autoFocus={autoFocus} className="input pl-8" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

// ───────── Date range ─────────
export type Range = { from: string; to: string };
export function monthRange(): Range { const t = todayLocal(); return { from: `${t.slice(0, 8)}01`, to: t }; }
export function DateRange({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  const t = todayLocal();
  const presets: [string, Range][] = [
    ['Today', { from: t, to: t }],
    ['7 days', { from: shiftDate(t, -6), to: t }],
    ['This month', { from: `${t.slice(0, 8)}01`, to: t }],
    ['30 days', { from: shiftDate(t, -29), to: t }],
    ['90 days', { from: shiftDate(t, -89), to: t }],
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex overflow-hidden rounded-lg border border-ink-200 bg-white">
        {presets.map(([label, r]) => (
          <button key={label} onClick={() => onChange(r)} className={cx('px-2.5 py-1.5 text-xs font-medium border-r border-ink-200 last:border-0', r.from === value.from && r.to === value.to ? 'bg-brand-50 text-brand-700' : 'text-ink-600 hover:bg-ink-50')}>{label}</button>
        ))}
      </div>
      <div className="flex items-center gap-1">
        <input type="date" className="input h-8 w-[8.5rem] text-xs" value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} aria-label="From" />
        <span className="text-ink-400">–</span>
        <input type="date" className="input h-8 w-[8.5rem] text-xs" value={value.to} min={value.from} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} aria-label="To" />
      </div>
    </div>
  );
}

// ───────── Modal ─────────
export function Modal({ open, onClose, title, children, footer, size = 'md', subtitle }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', onKey);
    setTimeout(() => ref.current?.querySelector<HTMLElement>('[autofocus], input:not([type=hidden]), select, textarea, button.btn-primary')?.focus(), 30);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [open, onClose]);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; // keep the page behind still while the dialog scrolls
    return () => { document.body.style.overflow = prev; };
  }, [open]);
  if (!open) return null;
  const w = { sm: 'sm:max-w-md', md: 'sm:max-w-xl', lg: 'sm:max-w-3xl', xl: 'sm:max-w-5xl' }[size];
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-950/40 backdrop-blur-[2px] sm:items-start sm:p-4 sm:pt-[6vh] no-print" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true"
        className={cx('flex max-h-[92vh] w-full flex-col rounded-t-2xl border border-ink-200/80 bg-white shadow-2xl supports-[height:100dvh]:max-h-[92dvh] sm:max-h-[88vh] sm:rounded-xl', w)}
        style={{ animation: 'slidein .18s ease-out' }}>
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-ink-100 px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0"><h2 className="text-base font-semibold text-ink-900">{title}</h2>{subtitle && <p className="mt-0.5 text-sm text-ink-500">{subtitle}</p>}</div>
          <button className="btn-ghost -mr-1.5 grid h-9 w-9 shrink-0 place-items-center rounded-md" onClick={onClose} aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">{children}</div>
        {footer && <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-ink-100 bg-ink-50/60 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:rounded-b-xl sm:px-5 sm:pb-3 [&>.btn]:flex-1 sm:[&>.btn]:flex-none [&>:not(.btn)]:basis-full sm:[&>:not(.btn)]:basis-auto">{footer}</div>}
      </div>
    </div>
  );
}

// ───────── Data table ─────────
export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
  num?: boolean;
  /** value used for CSV export and sorting */
  value?: (row: T) => string | number | null | undefined;
  footer?: ReactNode;
  /** Phone layout: 'title' heads the card, 'end' sits top-right (default: the last number column), 'hide' leaves it out. */
  mobile?: 'title' | 'end' | 'hide';
}

/** True while the screen is narrower than Tailwind's md breakpoint (768px). */
export function useIsMobile(query = '(max-width: 767px)') {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}

export function DataTable<T>({ rows, columns, onRowClick, empty, loading, rowKey, exportName, maxHeight, dense }: {
  rows: T[] | undefined; columns: Column<T>[]; onRowClick?: (r: T) => void; empty?: ReactNode; loading?: boolean; rowKey: (r: T) => string | number; exportName?: string; maxHeight?: string; dense?: boolean;
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const sorted = (() => {
    if (!rows || !sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col?.value) return rows;
    return [...rows].sort((a, b) => {
      const va = col.value!(a), vb = col.value!(b);
      if (va === vb) return 0;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      return (va > vb ? 1 : -1) * sort.dir;
    });
  })();
  const hasFooter = columns.some((c) => c.footer !== undefined);
  const mobile = useIsMobile();
  if (mobile) return <DataCards rows={sorted} columns={columns} onRowClick={onRowClick} empty={empty} loading={loading} rowKey={rowKey} exportName={exportName} allRows={rows} sort={sort} setSort={setSort} maxHeight={maxHeight} />;
  return (
    <div>
      {exportName && rows && rows.length > 0 && (
        <div className="flex justify-end border-b border-ink-100 px-3 py-1.5 no-print">
          <button className="btn btn-ghost btn-sm" onClick={() => exportCsv(exportName, rows, columns)}><Download className="h-3.5 w-3.5" /> Export CSV</button>
        </div>
      )}
      <div className="overflow-auto" style={maxHeight ? { maxHeight } : undefined}>
        <table className={cx('table', dense && '[&_td]:py-1.5')}>
          <thead className="sticky top-0 z-10">
            <tr>
              {columns.map((c) => (
                <th key={c.key} className={cx(c.num && 'text-right', c.className, c.value && 'cursor-pointer select-none hover:text-ink-800')}
                  onClick={() => c.value && setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 1 ? -1 : 1 } : { key: c.key, dir: c.num ? -1 : 1 }))}>
                  {c.header}{sort?.key === c.key && <span className="ml-1">{sort.dir === 1 ? '↑' : '↓'}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={columns.length}><Loading /></td></tr>
            ) : !sorted?.length ? (
              <tr><td colSpan={columns.length}>{empty ?? <Empty />}</td></tr>
            ) : (
              sorted.map((r) => (
                <tr key={rowKey(r)} className={cx(onRowClick && 'clickable')} onClick={() => onRowClick?.(r)}>
                  {columns.map((c) => <td key={c.key} className={cx(c.num && 'num', c.className)}>{c.cell(r)}</td>)}
                </tr>
              ))
            )}
          </tbody>
          {hasFooter && !!sorted?.length && (
            <tfoot className="bg-ink-50 font-semibold">
              <tr>{columns.map((c) => <td key={c.key} className={cx('px-3 py-2.5 border-t border-ink-200', c.num && 'num', c.className)}>{c.footer}</td>)}</tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

/** Phone layout of DataTable: one card per row, the title and the key amount on top, other fields below. */
function DataCards<T>({ rows, allRows, columns, onRowClick, empty, loading, rowKey, exportName, sort, setSort, maxHeight }: {
  rows: T[] | undefined; allRows: T[] | undefined; columns: Column<T>[]; onRowClick?: (r: T) => void; empty?: ReactNode; loading?: boolean; rowKey: (r: T) => string | number;
  exportName?: string; sort: { key: string; dir: 1 | -1 } | null; setSort: (s: { key: string; dir: 1 | -1 } | null) => void; maxHeight?: string;
}) {
  const shown = columns.filter((c) => c.mobile !== 'hide');
  const first = shown.find((c) => c.header !== '' && c.mobile !== 'end');
  // A bare code column (Code, SKU, #) makes a poor heading: use the next column (usually the name) instead.
  const codeFirst = first && typeof first.header === 'string' && /^(code|sku|#|no\.?)$/i.test(first.header);
  const title = shown.find((c) => c.mobile === 'title') ?? (codeFirst ? shown.find((c) => c !== first && c.header !== '' && !c.num && c.mobile !== 'end') : undefined) ?? first ?? shown[0];
  const end = shown.find((c) => c.mobile === 'end') ?? [...shown].reverse().find((c) => c.num && c !== title);
  const rest = shown.filter((c) => c !== title && c !== end && c.header !== '');
  const actions = shown.filter((c) => c !== title && c !== end && c.header === '');
  const sortable = columns.filter((c) => c.value && typeof c.header === 'string' && c.header);
  const footers = columns.filter((c) => c.footer !== undefined && c.footer !== null && c.footer !== '');
  return (
    <div>
      {((exportName && allRows && allRows.length > 0) || sortable.length > 1) && (
        <div className="flex items-center justify-between gap-2 border-b border-ink-100 px-3 py-1.5 no-print">
          {sortable.length > 1 ? (
            <label className="flex min-w-0 items-center gap-1.5 text-xs text-ink-500">Sort
              <select className="min-w-0 rounded-md border-0 bg-transparent py-1 pl-1 pr-6 text-xs font-medium text-ink-800 focus:ring-2 focus:ring-brand-500" value={sort ? `${sort.key}:${sort.dir}` : ''}
                onChange={(e) => { const [k, d] = e.target.value.split(':'); setSort(k ? { key: k, dir: Number(d) as 1 | -1 } : null); }}>
                <option value="">Default</option>
                {sortable.flatMap((c) => [<option key={c.key + '1'} value={`${c.key}:1`}>{c.header as string} ↑</option>, <option key={c.key + '-1'} value={`${c.key}:-1`}>{c.header as string} ↓</option>])}
              </select>
            </label>
          ) : <span />}
          {exportName && allRows && allRows.length > 0 && <button className="btn btn-ghost btn-sm" onClick={() => exportCsv(exportName, allRows, columns)}><Download className="h-3.5 w-3.5" /> CSV</button>}
        </div>
      )}
      <div className="overflow-y-auto" style={maxHeight ? { maxHeight } : undefined}>
        {loading ? <Loading /> : !rows?.length ? (empty ?? <Empty />) : (
          <ul className="divide-y divide-ink-100">
            {rows.map((r) => (
              <li key={rowKey(r)} className={cx('px-3 py-3', onRowClick && 'cursor-pointer active:bg-brand-50/60')} onClick={() => onRowClick?.(r)}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 break-words text-sm font-medium text-ink-900">{title?.cell(r)}</div>
                  {end && <div className="shrink-0 text-right text-sm font-semibold tabular-nums text-ink-900">{end.cell(r)}</div>}
                </div>
                {rest.length > 0 && (
                  <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5">
                    {rest.map((c) => (
                      <div key={c.key} className={cx('min-w-0', c.className?.includes('wrap') && 'col-span-2')}>
                        <dt className="text-[11px] leading-4 text-ink-500">{c.header}</dt>
                        <dd className={cx('text-xs leading-4 text-ink-800 [overflow-wrap:anywhere]', c.num && 'tabular-nums')}>{c.cell(r)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {actions.length > 0 && <div className="mt-1.5 flex flex-wrap justify-end gap-2" onClick={(e) => e.stopPropagation()}>{actions.map((c) => <span key={c.key}>{c.cell(r)}</span>)}</div>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {footers.length > 0 && !!rows?.length && (
        <div className="flex flex-wrap justify-end gap-x-5 gap-y-1 border-t border-ink-200 bg-ink-50 px-3 py-2.5 text-sm font-semibold">
          {footers.map((c) => <span key={c.key} className="tabular-nums"><span className="mr-1.5 text-xs font-medium text-ink-500">{c.header}</span>{c.footer}</span>)}
        </div>
      )}
    </div>
  );
}

function exportCsv<T>(name: string, rows: T[], columns: Column<T>[]) {
  const cols = columns.filter((c) => c.value);
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    // Neutralise spreadsheet formula injection.
    const safe = /^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const header = cols.map((c) => esc(typeof c.header === 'string' ? c.header : c.key)).join(',');
  const body = rows.map((r) => cols.map((c) => esc(c.value!(r))).join(',')).join('\n');
  const blob = new Blob(['﻿' + header + '\n' + body], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name}-${todayLocal()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ───────── Confirm ─────────
export function ConfirmDialog({ open, title, body, confirmLabel = 'Confirm', tone = 'primary', onConfirm, onClose, busy, children }: {
  open: boolean; title: string; body?: ReactNode; confirmLabel?: string; tone?: 'primary' | 'danger'; onConfirm: () => void; onClose: () => void; busy?: boolean; children?: ReactNode;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm" footer={<>
      <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button className={cx('btn', tone === 'danger' ? 'btn-danger' : 'btn-primary')} onClick={onConfirm} disabled={busy}>{busy && <Spinner />}{confirmLabel}</button>
    </>}>
      {body && <div className="text-sm text-ink-600">{body}</div>}
      {children}
    </Modal>
  );
}

export function KeyVal({ items, cols = 2 }: { items: [ReactNode, ReactNode][]; cols?: 1 | 2 | 3 | 4 }) {
  return (
    <dl className={cx('grid gap-x-6 gap-y-3 text-sm', { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-2 md:grid-cols-3', 4: 'grid-cols-2 md:grid-cols-4' }[cols])}>
      {items.map(([k, v], i) => (
        <div key={i} className="min-w-0"><dt className="text-xs text-ink-500">{k}</dt><dd className="mt-0.5 truncate font-medium text-ink-900">{v ?? '—'}</dd></div>
      ))}
    </dl>
  );
}
