import { q } from '../db.js';
import { badRequest } from '../lib/errors.js';

/** System accounts the posting rules rely on, looked up by stable key (not code). */
export type SysKey =
  | 'cash' | 'bank' | 'inventory' | 'gdni' | 'ar' | 'ap' | 'grni' | 'gst_payable' | 'ait_payable'
  | 'opening_equity' | 'retained_earnings' | 'sales' | 'sales_returns' | 'sales_discounts' | 'freight_income'
  | 'cogs' | 'inventory_adjustment' | 'indirect_expenses';

const cache = new Map<string, number>();

export function sysAccount(key: SysKey): number {
  const hit = cache.get(key);
  if (hit) return hit;
  const row = q.get<{ id: number }>('SELECT id FROM accounts WHERE system_key = ?', key);
  if (!row) throw new Error(`System account '${key}' missing — database not seeded?`);
  cache.set(key, row.id);
  return row.id;
}

export function clearAccountCache() {
  cache.clear();
}

/** Creates a postable child account with the next code, e.g. 1300-007. */
export function createSubAccount(parentKey: SysKey, name: string, type?: string): number {
  const parent = q.get<{ id: number; code: string; type: string }>('SELECT id, code, type FROM accounts WHERE id = ?', sysAccount(parentKey));
  if (!parent) throw new Error('Parent account missing');
  return createChildAccount(parent.id, name, type ?? parent.type);
}

export function createChildAccount(parentId: number, name: string, type?: string): number {
  const parent = q.get<{ id: number; code: string; type: string }>('SELECT id, code, type FROM accounts WHERE id = ?', parentId);
  if (!parent) throw badRequest('Parent account not found');
  const last = q.get<{ code: string }>(
    "SELECT code FROM accounts WHERE parent_id = ? AND code LIKE ? ORDER BY code DESC LIMIT 1",
    parent.id, `${parent.code}-%`,
  );
  const seq = last ? Number(last.code.split('-').pop()) + 1 : 1;
  const code = `${parent.code}-${String(seq).padStart(3, '0')}`;
  // A parent that receives children becomes a header (non-postable).
  q.run('UPDATE accounts SET is_postable = 0 WHERE id = ? AND is_postable = 1 AND NOT EXISTS (SELECT 1 FROM journal_lines WHERE account_id = ?)', parent.id, parent.id);
  return q.run('INSERT INTO accounts(code, name, type, parent_id, is_postable) VALUES(?,?,?,?,1)', code, name, type ?? parent.type, parent.id).id;
}

/** Debit-positive balance of one account, optionally up to a date (inclusive). */
export function accountBalance(accountId: number, asOf?: string): number {
  const row = asOf
    ? q.get<{ b: number }>(
        'SELECT COALESCE(SUM(l.debit - l.credit), 0) b FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id WHERE l.account_id = ? AND e.date <= ?',
        accountId, asOf,
      )
    : q.get<{ b: number }>('SELECT COALESCE(SUM(debit - credit), 0) b FROM journal_lines WHERE account_id = ?', accountId);
  return Math.round((row?.b ?? 0) * 100) / 100;
}

export interface OpenItem {
  date: string;
  entry_no: string;
  source_type: string | null;
  source_id: number | null;
  source_no: string | null;
  narration: string | null;
  amount: number;
  remaining: number;
}

/**
 * FIFO open items on a party account. For a customer (nature 'debit') each
 * debit is a bill and each credit settles the oldest bills first; vendors are
 * the mirror image. Returns the bills still open plus any unapplied advance.
 */
export function openItems(accountId: number, nature: 'debit' | 'credit'): { items: OpenItem[]; advance: number } {
  const lines = q.all<{ date: string; entry_no: string; source_type: string | null; source_id: number | null; source_no: string | null; narration: string | null; debit: number; credit: number }>(
    `SELECT e.date, e.entry_no, e.source_type, e.source_id, e.source_no, e.narration, l.debit, l.credit
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
      WHERE l.account_id = ? ORDER BY e.date, e.id, l.id`,
    accountId,
  );
  const items: OpenItem[] = [];
  let advance = 0;
  for (const l of lines) {
    const inc = nature === 'debit' ? l.debit - l.credit : l.credit - l.debit;
    if (inc > 0) {
      let amt = inc;
      // apply any advance first
      const use = Math.min(advance, amt);
      advance -= use;
      items.push({ date: l.date, entry_no: l.entry_no, source_type: l.source_type, source_id: l.source_id, source_no: l.source_no, narration: l.narration, amount: amt, remaining: amt - use });
    } else if (inc < 0) {
      let pay = -inc;
      for (const it of items) {
        if (pay <= 0) break;
        if (it.remaining <= 0) continue;
        const use = Math.min(it.remaining, pay);
        it.remaining -= use;
        pay -= use;
      }
      advance += pay;
    }
  }
  return {
    items: items.filter((i) => i.remaining > 0.004).map((i) => ({ ...i, amount: Math.round(i.amount * 100) / 100, remaining: Math.round(i.remaining * 100) / 100 })),
    advance: Math.round(advance * 100) / 100,
  };
}
