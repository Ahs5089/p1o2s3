import { q } from '../db.js';
import { nowIso } from './money.js';
type Actor = { userId: number; branchId: number | null; ip?: string };

/** Append-only activity log. Never updated or deleted by the application. */
export function audit(ctx: Actor | null, action: string, entity: string | null, entityId: number | null, summary: string, data?: unknown) {
  q.run(
    'INSERT INTO audit_log(user_id, branch_id, action, entity, entity_id, summary, data, ip, created_at) VALUES(?,?,?,?,?,?,?,?,?)',
    ctx?.userId ?? null, ctx?.branchId ?? null, action, entity, entityId, summary, data === undefined ? null : JSON.stringify(data), ctx?.ip ?? null, nowIso(),
  );
}
