const nf0 = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nfq = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 3 });

/** 12,345 or 12,345.50 — whole rupees shown without decimals. */
export function money(n: number | null | undefined, opts: { decimals?: boolean; sign?: boolean } = {}) {
  const v = Number(n ?? 0);
  const abs = Math.abs(v);
  const s = opts.decimals || !Number.isInteger(Math.round(abs * 100) / 100) ? nf2.format(abs) : nf0.format(abs);
  return `${v < 0 ? '−' : opts.sign && v > 0 ? '+' : ''}${s}`;
}
export const rs = (n: number | null | undefined, opts?: { decimals?: boolean }) => `Rs ${money(n, opts)}`;
export const qty = (n: number | null | undefined) => nfq.format(Number(n ?? 0));

/** Cartons + loose pieces for products sold in packs, e.g. "3 ctn + 4". Empty when the pack size is 1. */
export function packText(n: number | null | undefined, pack: number | null | undefined): string {
  const q = Number(n ?? 0);
  const p = Number(pack ?? 1);
  if (!(p > 1) || q === 0) return '';
  const sign = q < 0 ? '−' : '';
  const a = Math.abs(q);
  const ctn = Math.floor(a / p + 1e-9);
  const loose = Math.round((a - ctn * p) * 1000) / 1000;
  if (!ctn) return '';
  return `${sign}${nfq.format(ctn)} ctn${loose ? ` + ${nfq.format(loose)}` : ''}`;
}

/** Compact: 1.2M, 340K — for KPI tiles. */
export function compact(n: number) {
  const a = Math.abs(n);
  if (a >= 1e7) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(0)}K`;
  return nf0.format(n);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-11-21' → '21 Nov 2026' (no time-zone shifting). */
export function date(d?: string | null) {
  if (!d) return '—';
  const [y, m, day] = d.slice(0, 10).split('-');
  return `${Number(day)} ${MONTHS[Number(m) - 1]} ${y}`;
}
export function dateShort(d?: string | null) {
  if (!d) return '—';
  const [, m, day] = d.slice(0, 10).split('-');
  return `${Number(day)} ${MONTHS[Number(m) - 1]}`;
}
/** '2026-11-21 14:05:00' → '21 Nov 2026, 2:05 pm' */
export function dateTime(d?: string | null) {
  if (!d) return '—';
  const t = d.slice(11, 16);
  if (!t) return date(d);
  const [hh, mm] = t.split(':').map(Number);
  return `${date(d)}, ${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`;
}
export function time(d?: string | null) {
  if (!d || d.length < 16) return '';
  const [hh, mm] = d.slice(11, 16).split(':').map(Number);
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`;
}

/** Today in the shop's time zone (Asia/Karachi). */
export function todayLocal() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
}
export function shiftDate(d: string, days: number) {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + days);
  return x.toISOString().slice(0, 10);
}

export const titleCase = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
