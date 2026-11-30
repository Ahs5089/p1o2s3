import { q } from '../db.js';

const PREFIX: Record<string, string> = {
  pos: 'POS', invoice: 'SI', sale_return: 'SR', po: 'PO', grn: 'GRN', pi: 'PI', purchase_return: 'PR',
  transfer: 'TRF', adjustment: 'ADJ', receipt: 'RV', payment: 'PV', expense: 'EV', journal: 'JV', je: 'JE', quotation: 'QTN', order: 'SO', challan: 'DC',
};

/**
 * Next gap-free document number for a branch and year, e.g. POS-MO-2026-00042.
 * Must be called inside the same transaction that saves the document, so a
 * rollback also rolls back the counter.
 */
export function nextDocNo(docType: keyof typeof PREFIX | string, branchId: number, date: string): string {
  const year = Number(date.slice(0, 4));
  const branch = q.get<{ code: string }>('SELECT code FROM branches WHERE id = ?', branchId);
  const row = q.get<{ next_no: number }>('SELECT next_no FROM doc_sequences WHERE doc_type = ? AND branch_id = ? AND year = ?', docType, branchId, year);
  const n = row?.next_no ?? 1;
  if (row) q.run('UPDATE doc_sequences SET next_no = ? WHERE doc_type = ? AND branch_id = ? AND year = ?', n + 1, docType, branchId, year);
  else q.run('INSERT INTO doc_sequences(doc_type, branch_id, year, next_no) VALUES(?,?,?,?)', docType, branchId, year, 2);
  return `${PREFIX[docType] ?? docType.toUpperCase()}-${branch?.code ?? 'HQ'}-${year}-${String(n).padStart(5, '0')}`;
}
