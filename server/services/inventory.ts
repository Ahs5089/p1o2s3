import { q, tx } from '../db.js';
import { badRequest } from '../lib/errors.js';
import { r2, r3, sum, today } from '../lib/money.js';
import { nextDocNo } from '../lib/numbering.js';
import { audit } from '../lib/audit.js';
import type { Ctx } from '../lib/context.js';
import { sysAccount, type SysKey } from './accounts.js';
import { postJournal } from './posting.js';
import { moveStock, assertWarehouse, getProduct, currentCost } from './stock.js';
import { stampFor } from './sales.js';

export const ADJUSTMENT_REASONS = ['Inventory audit', 'Damaged goods', 'Expired stock', 'Found stock', 'Internal use', 'Manual correction', 'Opening stock'] as const;

export function createTransfer(ctx: Ctx, input: { fromWarehouseId: number; toWarehouseId: number; date?: string; notes?: string | null; items: { productId: number; qty: number }[] }) {
  return tx(() => {
    if (input.fromWarehouseId === input.toWarehouseId) throw badRequest('Source and destination must be different godowns');
    const from = assertWarehouse(input.fromWarehouseId);
    const to = assertWarehouse(input.toWarehouseId);
    if (!input.items.length) throw badRequest('Add at least one item');
    if (ctx.homeBranchId !== null && (from.branch_id !== ctx.homeBranchId && to.branch_id !== ctx.homeBranchId)) throw badRequest('Transfer must involve your branch');
    const date = input.date ?? today();
    const at = stampFor(date);
    const no = nextDocNo('transfer', from.branch_id, date);
    const { id } = q.run('INSERT INTO stock_transfers(transfer_no, from_warehouse_id, to_warehouse_id, date, notes, user_id) VALUES(?,?,?,?,?,?)', no, from.id, to.id, date, input.notes ?? null, ctx.userId);
    for (const it of input.items) {
      const qty = r3(it.qty);
      if (!(qty > 0)) throw badRequest('Quantities must be greater than zero');
      const p = getProduct(it.productId);
      const cost = currentCost(p);
      moveStock({ productId: p.id, warehouseId: from.id, qty: -qty, unitCost: cost, refType: 'transfer_out', refId: id, refNo: no, note: `To ${to.name}`, userId: ctx.userId, at });
      moveStock({ productId: p.id, warehouseId: to.id, qty, unitCost: cost, refType: 'transfer_in', refId: id, refNo: no, note: `From ${from.name}`, userId: ctx.userId, at });
      q.run('INSERT INTO stock_transfer_items(transfer_id, product_id, qty) VALUES(?,?,?)', id, p.id, qty);
    }
    audit(ctx, 'create', 'stock_transfer', id, `${no}: ${from.name} → ${to.name}`);
    return { id, transferNo: no };
  });
}

/**
 * Stock adjustment at moving-average cost. Gains/losses post against the
 * Inventory Adjustments expense account; opening stock posts to Opening Equity.
 */
export function createAdjustment(ctx: Ctx, input: { warehouseId: number; date?: string; reason: string; notes?: string | null; items: { productId: number; qtyChange: number; unitCost?: number }[] }) {
  return tx(() => {
    const wh = assertWarehouse(input.warehouseId);
    if (!input.reason?.trim()) throw badRequest('Choose a reason');
    if (!input.items.length) throw badRequest('Add at least one item');
    const date = input.date ?? today();
    const at = stampFor(date);
    const no = nextDocNo('adjustment', wh.branch_id, date);
    const { id } = q.run('INSERT INTO stock_adjustments(adj_no, branch_id, warehouse_id, date, reason, notes, user_id) VALUES(?,?,?,?,?,?,?)', no, wh.branch_id, wh.id, date, input.reason, input.notes ?? null, ctx.userId);
    const lines: { value: number }[] = [];
    for (const it of input.items) {
      const qty = r3(it.qtyChange);
      if (qty === 0) throw badRequest('Adjustment quantity cannot be zero');
      const p = getProduct(it.productId);
      const cost = it.unitCost ?? currentCost(p);
      moveStock({ productId: p.id, warehouseId: wh.id, qty, unitCost: cost, updateCost: qty > 0 && it.unitCost !== undefined, refType: 'adjustment', refId: id, refNo: no, note: input.reason, userId: ctx.userId, at });
      q.run('INSERT INTO stock_adjustment_items(adjustment_id, product_id, qty_change, unit_cost) VALUES(?,?,?,?)', id, p.id, qty, cost);
      lines.push({ value: r2(qty * cost) });
    }
    const value = r2(sum(lines, (l) => l.value));
    q.run('UPDATE stock_adjustments SET value = ? WHERE id = ?', value, id);
    if (Math.abs(value) >= 0.01) {
      const counter: SysKey = input.reason === 'Opening stock' ? 'opening_equity' : 'inventory_adjustment';
      const inv = sysAccount('inventory');
      const other = sysAccount(counter);
      const je = postJournal({
        date, branchId: wh.branch_id, userId: ctx.userId, narration: `Stock adjustment ${no} — ${input.reason}`, sourceType: 'stock_adjustment', sourceId: id, sourceNo: no,
        lines: value > 0
          ? [{ accountId: inv, debit: value, memo: 'Stock added' }, { accountId: other, credit: value, memo: input.reason }]
          : [{ accountId: other, debit: -value, memo: input.reason }, { accountId: inv, credit: -value, memo: 'Stock removed' }],
      });
      q.run('UPDATE stock_adjustments SET journal_entry_id = ? WHERE id = ?', je.id, id);
    }
    audit(ctx, 'create', 'stock_adjustment', id, `${no} (${input.reason}) value ${value.toFixed(2)}`);
    return { id, adjNo: no, value };
  });
}
