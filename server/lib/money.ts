/** Round to 2 decimals (money). EPSILON guards cases like 1.005. */
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** Round to 3 decimals (quantities). */
export const r3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
export const sum = <T>(items: T[], f: (t: T) => number) => items.reduce((s, i) => s + f(i), 0);
/** Two money values are equal if they differ by less than half a paisa. */
export const moneyEq = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** Business time zone. Dates on documents follow the shop's clock, not UTC. */
export const APP_TZ = process.env.APP_TZ || 'Asia/Karachi';
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: APP_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

/** Local 'YYYY-MM-DD HH:MM:SS' in the business time zone. */
export function nowIso(d = new Date()): string {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}
export const today = () => nowIso().slice(0, 10);
/** Shift a YYYY-MM-DD date by n days. */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
