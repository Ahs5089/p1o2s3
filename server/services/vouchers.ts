import { q, tx } from '../db.js';
import { badRequest, notFound } from '../lib/errors.js';
import { r2, sum, today } from '../lib/money.js';
import { nextDocNo } from '../lib/numbering.js';
import { audit } from '../lib/audit.js';
import type { Ctx } from '../lib/context.js';
import { postJournal } from './posting.js';
import { ensureFunds } from './purchasing.js';

function method(id: number) {
  const m = q.get<{ id: number; name: string; account_id: number }>('SELECT id, name, account_id FROM payment_methods WHERE id = ? AND active = 1', id);
  if (!m) throw badRequest('Choose a cash or bank account');
  return m;
}

function amountOk(a: number) {
  if (!(a > 0)) throw badRequest('Amount must be greater than zero');
  return r2(a);
}

function saveVoucher(ctx: Ctx, type: 'receipt' | 'payment' | 'expense' | 'journal', date: string, fields: { partyType?: string; partyId?: number; methodId?: number; accountId?: number; amount: number; payee?: string | null; narration?: string | null }, post: (no: string) => { id: number }) {
  const no = nextDocNo(type, ctx.branchId, date);
  const je = post(no);
  const { id } = q.run(
    'INSERT INTO vouchers(voucher_no, type, date, branch_id, party_type, party_id, payment_method_id, account_id, amount, payee, narration, journal_entry_id, user_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
    no, type, date, ctx.branchId, fields.partyType, fields.partyId, fields.methodId, fields.accountId, fields.amount, fields.payee, fields.narration, je.id, ctx.userId,
  );
  q.run('UPDATE journal_entries SET source_id = ? WHERE id = ?', id, je.id);
  audit(ctx, 'create', `voucher_${type}`, id, `${no} ${fields.amount.toFixed(2)}`);
  return { id, voucherNo: no };
}

/** Customer pays us: Dr cash/bank, Cr customer receivable. */
export function receiptVoucher(ctx: Ctx, input: { customerId: number; methodId: number; amount: number; date?: string; payee?: string | null; narration?: string | null }) {
  return tx(() => {
    const c = q.get<{ id: number; name: string; account_id: number }>('SELECT id, name, account_id FROM customers WHERE id = ?', input.customerId);
    if (!c) throw notFound('Customer');
    const m = method(input.methodId);
    const amount = amountOk(input.amount);
    const date = input.date ?? today();
    const narration = input.narration?.trim() || `Received from ${c.name}`;
    return saveVoucher(ctx, 'receipt', date, { partyType: 'customer', partyId: c.id, methodId: m.id, amount, payee: input.payee, narration }, (no) =>
      postJournal({ date, branchId: ctx.branchId, userId: ctx.userId, narration, sourceType: 'receipt_voucher', sourceNo: no, isSystem: false,
        lines: [{ accountId: m.account_id, debit: amount, memo: `${m.name} receipt` }, { accountId: c.account_id, credit: amount, memo: 'Payment received' }] }),
    );
  });
}

/** We pay a vendor: Dr vendor payable, Cr cash/bank. */
export function paymentVoucher(ctx: Ctx, input: { vendorId: number; methodId: number; amount: number; date?: string; payee?: string | null; narration?: string | null }) {
  return tx(() => {
    const v = q.get<{ id: number; name: string; account_id: number }>('SELECT id, name, account_id FROM vendors WHERE id = ?', input.vendorId);
    if (!v) throw notFound('Vendor');
    const m = method(input.methodId);
    const amount = amountOk(input.amount);
    ensureFunds(m.account_id, amount, m.name);
    const date = input.date ?? today();
    const narration = input.narration?.trim() || `Paid to ${v.name}`;
    return saveVoucher(ctx, 'payment', date, { partyType: 'vendor', partyId: v.id, methodId: m.id, amount, payee: input.payee, narration }, (no) =>
      postJournal({ date, branchId: ctx.branchId, userId: ctx.userId, narration, sourceType: 'payment_voucher', sourceNo: no, isSystem: false,
        lines: [{ accountId: v.account_id, debit: amount, memo: 'Payment to vendor' }, { accountId: m.account_id, credit: amount, memo: `${m.name} payment` }] }),
    );
  });
}

/** Operating expense: Dr expense head, Cr cash/bank. */
export function expenseVoucher(ctx: Ctx, input: { accountId: number; methodId: number; amount: number; date?: string; payee?: string | null; narration?: string | null }) {
  return tx(() => {
    const acc = q.get<{ id: number; name: string; type: string; is_postable: number }>('SELECT id, name, type, is_postable FROM accounts WHERE id = ?', input.accountId);
    if (!acc || acc.type !== 'expense' || !acc.is_postable) throw badRequest('Choose an expense head');
    const m = method(input.methodId);
    const amount = amountOk(input.amount);
    ensureFunds(m.account_id, amount, m.name);
    const date = input.date ?? today();
    const narration = input.narration?.trim() || `${acc.name}${input.payee ? ` — ${input.payee}` : ''}`;
    return saveVoucher(ctx, 'expense', date, { accountId: acc.id, methodId: m.id, amount, payee: input.payee, narration }, (no) =>
      postJournal({ date, branchId: ctx.branchId, userId: ctx.userId, narration, sourceType: 'expense_voucher', sourceNo: no, isSystem: false,
        lines: [{ accountId: acc.id, debit: amount, memo: acc.name }, { accountId: m.account_id, credit: amount, memo: `${m.name} payment` }] }),
    );
  });
}

/** Free-form journal. postJournal enforces balance and postable accounts. */
export function journalVoucher(ctx: Ctx, input: { date?: string; narration: string; lines: { accountId: number; debit?: number; credit?: number; memo?: string }[] }) {
  return tx(() => {
    if (!input.narration?.trim()) throw badRequest('Narration is required');
    const date = input.date ?? today();
    const amount = r2(sum(input.lines, (l) => l.debit ?? 0));
    return saveVoucher(ctx, 'journal', date, { amount, narration: input.narration }, (no) =>
      postJournal({ date, branchId: ctx.branchId, userId: ctx.userId, narration: input.narration, sourceType: 'journal_voucher', sourceNo: no, isSystem: false, lines: input.lines }),
    );
  });
}
