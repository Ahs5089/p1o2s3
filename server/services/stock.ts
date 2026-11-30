import { q, getSetting } from '../db.js';
import { badRequest, conflict } from '../lib/errors.js';
import { r3 } from '../lib/money.js';

/** Unit costs keep 4 decimals so moving-average valuation stays in step with the ledger. */
export const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

export interface MoveInput {
  productId: number;
  warehouseId: number;
  qty: number; // + in, − out
  unitCost?: number;
  refType: string;
  refId?: number;
  refNo?: string;
  note?: string;
  userId?: number;
  at: string; // 'YYYY-MM-DD HH:MM:SS'
  /** Re-compute moving-average cost: from a receipt, or after goods leave at a known cost (vendor returns). */
  updateCost?: boolean;
  /** Bypass the negative-stock guard (used by cancellations/reversals). */
  force?: boolean;
}

export interface ProductRow {
  id: number;
  name: string;
  sku: string;
  avg_cost: number;
  purchase_price: number;
  allow_negative: number;
  active: number;
}

export function getProduct(productId: number): ProductRow {
  const p = q.get<ProductRow>('SELECT id, name, sku, avg_cost, purchase_price, allow_negative, active FROM products WHERE id = ?', productId);
  if (!p) throw badRequest(`Product ${productId} not found`);
  return p;
}

export function stockQty(productId: number, warehouseId: number): number {
  return q.get<{ qty: number }>('SELECT qty FROM stock WHERE product_id = ? AND warehouse_id = ?', productId, warehouseId)?.qty ?? 0;
}

export function totalStock(productId: number): number {
  return q.get<{ t: number }>('SELECT COALESCE(SUM(qty),0) t FROM stock WHERE product_id = ?', productId)?.t ?? 0;
}

/** Cost used for COGS when goods leave: moving average, falling back to last purchase price. */
export function currentCost(p: ProductRow): number {
  return r4(p.avg_cost > 0 ? p.avg_cost : p.purchase_price);
}

export function negativeAllowed(p: ProductRow): boolean {
  return !!p.allow_negative || getSetting<boolean>('allow_negative_global', false);
}

/** Stock of a product in every other warehouse — used to offer a transfer at the POS. */
export function stockElsewhere(productId: number, exceptWarehouseId: number) {
  return q.all<{ warehouse_id: number; warehouse: string; branch: string; qty: number }>(
    `SELECT s.warehouse_id, w.name warehouse, b.name branch, s.qty FROM stock s
       JOIN warehouses w ON w.id = s.warehouse_id JOIN branches b ON b.id = w.branch_id
      WHERE s.product_id = ? AND s.warehouse_id <> ? AND s.qty > 0 ORDER BY s.qty DESC`,
    productId, exceptWarehouseId,
  );
}

/**
 * Writes one stock movement and the cached on-hand figure in the same
 * transaction (callers wrap in tx). Throws INSUFFICIENT_STOCK unless negative
 * stock is allowed for the product or globally.
 */
export function moveStock(m: MoveInput): { balance: number; unitCost: number } {
  const qty = r3(m.qty);
  if (qty === 0) throw badRequest('Quantity cannot be zero');
  const p = getProduct(m.productId);
  const before = stockQty(m.productId, m.warehouseId);
  const after = r3(before + qty);

  if (qty < 0 && after < 0 && !m.force && !negativeAllowed(p)) {
    throw conflict('INSUFFICIENT_STOCK', `Not enough stock for ${p.name}: ${before} available, ${-qty} requested`, {
      productId: p.id,
      product: p.name,
      available: before,
      requested: -qty,
      warehouseId: m.warehouseId,
      elsewhere: stockElsewhere(p.id, m.warehouseId),
    });
  }

  let unitCost = m.unitCost ?? currentCost(p);
  if (qty > 0 && m.updateCost && m.unitCost !== undefined) {
    const onHand = Math.max(0, totalStock(p.id));
    const base = onHand * currentCost(p);
    const newAvg = onHand + qty > 0 ? (base + qty * m.unitCost) / (onHand + qty) : m.unitCost;
    q.run('UPDATE products SET avg_cost = ? WHERE id = ?', r4(newAvg), p.id);
    unitCost = m.unitCost;
  } else if (qty < 0 && m.updateCost && m.unitCost !== undefined) {
    // Goods leaving at a known cost (return to vendor): take that value out and re-average the rest.
    const onHand = Math.max(0, totalStock(p.id));
    const left = onHand + qty;
    if (left > 0.0005) {
      const newAvg = Math.max(0, (onHand * currentCost(p) + qty * m.unitCost) / left);
      q.run('UPDATE products SET avg_cost = ? WHERE id = ?', r4(newAvg), p.id);
    }
    unitCost = m.unitCost;
  }

  q.run(
    'INSERT INTO stock(product_id, warehouse_id, qty) VALUES(?,?,?) ON CONFLICT(product_id, warehouse_id) DO UPDATE SET qty = excluded.qty',
    m.productId, m.warehouseId, after,
  );
  q.run(
    `INSERT INTO stock_movements(product_id, warehouse_id, qty, unit_cost, balance_after, ref_type, ref_id, ref_no, note, user_id, created_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
    m.productId, m.warehouseId, qty, r4(unitCost), after, m.refType, m.refId, m.refNo, m.note, m.userId, m.at,
  );
  return { balance: after, unitCost: r4(unitCost) };
}

export function mainWarehouse(branchId: number): number {
  const w = q.get<{ id: number }>('SELECT id FROM warehouses WHERE branch_id = ? AND is_main = 1 AND active = 1', branchId);
  if (!w) throw badRequest('This branch has no main godown configured');
  return w.id;
}

export function assertWarehouse(warehouseId: number): { id: number; branch_id: number; name: string } {
  const w = q.get<{ id: number; branch_id: number; name: string }>('SELECT id, branch_id, name FROM warehouses WHERE id = ? AND active = 1', warehouseId);
  if (!w) throw badRequest('Godown not found');
  return w;
}
