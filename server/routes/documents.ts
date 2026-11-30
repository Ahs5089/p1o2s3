import { Router } from 'express';
import { z } from 'zod';
import { q } from '../db.js';
import { h, parse, ctxOf, perm, range, str } from '../lib/http.js';
import { badRequest } from '../lib/errors.js';
import { createDoc, getDoc, setDocStatus, type DocKind } from '../services/documents.js';

/** Quotations, sale orders and delivery challans. */
export const documentsRouter = Router();

const KINDS: Record<string, DocKind> = { quotation: 'quotation', quotations: 'quotation', order: 'order', orders: 'order', challan: 'challan', challans: 'challan' };
const kindOf = (k: string) => {
  const kind = KINDS[k];
  if (!kind) throw badRequest('Unknown document type');
  return kind;
};
const d = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

documentsRouter.get('/docs/:kind', perm('sales.invoice', 'sales.view'), h((req) => {
  const ctx = ctxOf(req);
  const kind = kindOf(req.params.kind);
  const { from, to } = range(req);
  const status = str(req.query.status);
  const open = req.query.open === '1';
  return q.all(
    `SELECT d.id, d.doc_no, d.date, d.valid_until, d.status, d.total, d.customer_id, c.name customer, u.name created_by, w.name warehouse,
            (SELECT COUNT(*) FROM sales_doc_items i WHERE i.doc_id = d.id) items, s.sale_no
       FROM sales_docs d JOIN customers c ON c.id = d.customer_id JOIN users u ON u.id = d.user_id LEFT JOIN warehouses w ON w.id = d.warehouse_id LEFT JOIN sales s ON s.id = d.sale_id
      WHERE d.kind = ? AND d.branch_id = ? ${open ? '' : 'AND d.date BETWEEN ? AND ?'} ${status ? 'AND d.status = ?' : ''}
      ORDER BY d.id DESC LIMIT 500`,
    kind, ctx.branchId, ...(open ? [] : [from, to]), ...(status ? [status] : []),
  );
}));

documentsRouter.get('/docs/:kind/:id', perm('sales.invoice', 'sales.view'), h((req) => getDoc(kindOf(req.params.kind), Number(req.params.id))));

documentsRouter.post('/docs/:kind', perm('sales.invoice'), h((req) => {
  const b = parse(z.object({
    customerId: z.number().int(), date: d.optional(), validUntil: d.nullable().optional(), warehouseId: z.number().int().optional(),
    notes: z.string().max(1000).nullable().optional(), terms: z.string().max(2000).nullable().optional(), vehicle: z.string().max(120).nullable().optional(),
    sourceId: z.number().int().nullable().optional(),
    items: z.array(z.object({ productId: z.number().int(), qty: z.number().positive(), unitPrice: z.number().min(0), discountType: z.enum(['fixed', 'percent']).optional(), discountValue: z.number().min(0).optional() })).min(1).max(300),
  }), req.body);
  return createDoc(ctxOf(req), kindOf(req.params.kind), b);
}));

documentsRouter.post('/docs/:kind/:id/status', perm('sales.invoice'), h((req) => {
  const { status } = parse(z.object({ status: z.string().max(30) }), req.body);
  setDocStatus(ctxOf(req), kindOf(req.params.kind), Number(req.params.id), status);
  return { ok: true };
}));
