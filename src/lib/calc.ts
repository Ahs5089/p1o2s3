/** Client mirror of server/services/sales.ts calculateSale — for live totals only; the server recalculates. */
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface CalcLine { qty: number; unitPrice: number; discountType?: 'fixed' | 'percent'; discountValue?: number }

export function calcSale(items: CalcLine[], bill: { type: 'fixed' | 'percent'; value: number }, freight: number, tax?: { gstRate: number; aitRate: number }) {
  const pre = items.map((it) => {
    const gross = r2(it.qty * it.unitPrice);
    const dv = Math.max(0, it.discountValue ?? 0);
    const disc = Math.min(gross, r2(it.discountType === 'percent' ? (gross * dv) / 100 : it.qty * dv));
    return { gross, disc, net: r2(gross - disc) };
  });
  const subtotal = r2(pre.reduce((s, p) => s + p.gross, 0));
  const itemDiscount = r2(pre.reduce((s, p) => s + p.disc, 0));
  const netGoods = r2(subtotal - itemDiscount);
  const billDiscount = Math.min(netGoods, r2(bill.type === 'percent' ? (netGoods * Math.max(0, bill.value)) / 100 : Math.max(0, bill.value)));
  let alloc = 0;
  const lines = pre.map((p, i) => {
    const share = i === pre.length - 1 ? r2(billDiscount - alloc) : netGoods > 0 ? r2((billDiscount * p.net) / netGoods) : 0;
    alloc = r2(alloc + share);
    const net = r2(p.net - share);
    const tax_ = r2((net * (tax?.gstRate ?? 0)) / 100);
    const ait = r2((net * (tax?.aitRate ?? 0)) / 100);
    return { ...p, net, tax: tax_, ait, total: r2(net + tax_ + ait) };
  });
  const netRevenue = r2(lines.reduce((s, l) => s + l.net, 0));
  const taxTotal = r2(lines.reduce((s, l) => s + l.tax, 0));
  const aitTotal = r2(lines.reduce((s, l) => s + l.ait, 0));
  const f = r2(Math.max(0, freight));
  return { lines, subtotal, itemDiscount, billDiscount, netRevenue, taxTotal, aitTotal, freight: f, total: r2(netRevenue + taxTotal + aitTotal + f) };
}
