import { q, tx } from '../db.js';
import { AppError, badRequest } from '../lib/errors.js';
import { r2, moneyEq, sum } from '../lib/money.js';
import { nextDocNo } from '../lib/numbering.js';

export interface JLine {
  accountId: number;
  debit?: number;
  credit?: number;
  memo?: string;
}

export interface JournalInput {
  date: string;
  branchId: number;
  narration: string;
  sourceType?: string;
  sourceId?: number;
  sourceNo?: string;
  isSystem?: boolean;
  userId?: number;
  lines: JLine[];
}

/** Thrown when a caller tries to post an entry whose debits and credits differ. */
export class UnbalancedEntryError extends AppError {
  constructor(debit: number, credit: number) {
    super(500, 'UNBALANCED_ENTRY', `Journal is not balanced (Dr ${debit.toFixed(2)} ≠ Cr ${credit.toFixed(2)})`);
  }
}

/**
 * The only way anything is written to the ledger. Rejects entries that do not
 * balance to the paisa, that post to header accounts, or that are empty.
 * Lines on the same account and side are merged for a clean voucher.
 */
export function postJournal(input: JournalInput): { id: number; entryNo: string } {
  return tx(() => {
    const merged = new Map<string, { accountId: number; debit: number; credit: number; memo?: string }>();
    for (const l of input.lines) {
      const debit = r2(l.debit ?? 0);
      const credit = r2(l.credit ?? 0);
      if (debit < 0 || credit < 0) throw badRequest('Journal amounts cannot be negative');
      if (debit === 0 && credit === 0) continue;
      if (debit > 0 && credit > 0) throw badRequest('A journal line cannot have both debit and credit');
      const key = `${l.accountId}:${debit > 0 ? 'D' : 'C'}:${l.memo ?? ''}`;
      const m = merged.get(key);
      if (m) {
        m.debit = r2(m.debit + debit);
        m.credit = r2(m.credit + credit);
      } else merged.set(key, { accountId: l.accountId, debit, credit, memo: l.memo });
    }
    const lines = [...merged.values()];
    if (lines.length < 2) throw badRequest('A journal needs at least two lines');

    const dr = r2(sum(lines, (l) => l.debit));
    const cr = r2(sum(lines, (l) => l.credit));
    if (!moneyEq(dr, cr) || dr <= 0) throw new UnbalancedEntryError(dr, cr);

    for (const l of lines) {
      const acc = q.get<{ is_postable: number; active: number; code: string }>('SELECT is_postable, active, code FROM accounts WHERE id = ?', l.accountId);
      if (!acc) throw badRequest(`Account ${l.accountId} does not exist`);
      if (!acc.is_postable) throw badRequest(`Account ${acc.code} is a header account and cannot be posted to`);
      if (!acc.active) throw badRequest(`Account ${acc.code} is inactive`);
    }

    const entryNo = nextDocNo('je', input.branchId, input.date);
    const { id } = q.run(
      `INSERT INTO journal_entries(entry_no, date, branch_id, narration, source_type, source_id, source_no, is_system, created_by)
       VALUES(?,?,?,?,?,?,?,?,?)`,
      entryNo, input.date, input.branchId, input.narration, input.sourceType, input.sourceId, input.sourceNo, input.isSystem === false ? 0 : 1, input.userId,
    );
    for (const l of lines) {
      q.run('INSERT INTO journal_lines(entry_id, account_id, debit, credit, memo) VALUES(?,?,?,?,?)', id, l.accountId, l.debit, l.credit, l.memo);
    }
    return { id, entryNo };
  });
}

/** Posts the mirror image of an entry (used to cancel a document). */
export function reverseJournal(entryId: number, date: string, narration: string, userId?: number): number {
  const entry = q.get<{ id: number; branch_id: number; source_type: string; source_id: number; source_no: string }>('SELECT * FROM journal_entries WHERE id = ?', entryId);
  if (!entry) throw badRequest('Journal entry not found');
  const lines = q.all<{ account_id: number; debit: number; credit: number; memo: string | null }>('SELECT account_id, debit, credit, memo FROM journal_lines WHERE entry_id = ?', entryId);
  const res = postJournal({
    date,
    branchId: entry.branch_id,
    narration,
    sourceType: entry.source_type ? `${entry.source_type}_cancel` : 'reversal',
    sourceId: entry.source_id,
    sourceNo: entry.source_no,
    userId,
    lines: lines.map((l) => ({ accountId: l.account_id, debit: l.credit, credit: l.debit, memo: l.memo ?? undefined })),
  });
  q.run('UPDATE journal_entries SET reversal_of = ? WHERE id = ?', entryId, res.id);
  return res.id;
}
