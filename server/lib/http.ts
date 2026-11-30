import { createHash, randomBytes } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError, type ZodTypeAny, type z } from 'zod';
import { q } from '../db.js';
import { AppError, forbidden, unauthorized } from './errors.js';
import type { Ctx } from './context.js';
import type { Permission } from './permissions.js';
import { today } from './money.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      ctx?: Ctx;
      sessionId?: string;
    }
  }
}

export const SESSION_COOKIE = 'sid';
export const SESSION_HOURS = 12;

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');

/** Wrap an async/sync handler so thrown errors reach the error middleware. */
export const h =
  (fn: (req: Request, res: Response) => unknown): RequestHandler =>
  async (req, res, next) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json(out === undefined ? { ok: true } : out);
    } catch (e) {
      next(e);
    }
  };

export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  return schema.parse(data);
}

export function loadCtx(sessionId: string, ip?: string): Ctx | null {
  const s = q.get<{ user_id: number; branch_id: number; name: string; home: number | null; active: number; role_id: number; slug: string }>(
    `SELECT s.user_id, s.branch_id, u.name, u.branch_id home, u.active, u.role_id, r.slug
       FROM sessions s JOIN users u ON u.id = s.user_id JOIN roles r ON r.id = u.role_id
      WHERE s.id = ? AND s.expires_at > datetime('now')`,
    sessionId,
  );
  if (!s || !s.active) return null;
  const perms = q.all<{ permission: Permission }>('SELECT permission FROM role_permissions WHERE role_id = ?', s.role_id).map((r) => r.permission);
  return { userId: s.user_id, userName: s.name, roleSlug: s.slug, branchId: s.branch_id, homeBranchId: s.home, permissions: new Set(perms), ip };
}

/** Reads the session cookie and attaches req.ctx; slides expiry on activity. */
export function authenticate(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
  if (token) {
    const id = hashToken(token);
    const ctx = loadCtx(id, req.ip);
    if (ctx) {
      req.ctx = ctx;
      req.sessionId = id;
      q.run(`UPDATE sessions SET expires_at = datetime('now', '+${SESSION_HOURS} hours') WHERE id = ? AND expires_at < datetime('now', '+${SESSION_HOURS - 1} hours')`, id);
    } else {
      res.clearCookie(SESSION_COOKIE, { path: '/' });
    }
  }
  next();
}

/**
 * CSRF defence for cookie auth: browsers will not send a custom header on a
 * cross-site form post, and SameSite=Lax blocks cross-site fetches with cookies.
 */
export function csrfGuard(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'XMLHttpRequest') return next(new AppError(403, 'CSRF', 'Request blocked'));
  next();
}

export function ctxOf(req: Request): Ctx {
  if (!req.ctx) throw unauthorized();
  return req.ctx;
}

/** Route guard: signed in and holding at least one of the permissions. */
export const perm =
  (...ps: Permission[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.ctx) return next(unauthorized());
    if (ps.length && !ps.some((p) => req.ctx!.permissions.has(p))) return next(forbidden());
    next();
  };

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    const first = err.issues[0];
    return res.status(400).json({ error: { code: 'VALIDATION', message: first ? `${first.path.join('.') || 'input'}: ${first.message}` : 'Invalid input', details: err.issues } });
  }
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  const e = err as { type?: string; status?: number };
  if (e?.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Malformed request body' } });
  if (e?.type === 'entity.too.large') return res.status(413).json({ error: { code: 'TOO_LARGE', message: 'Request is too large: send fewer rows at a time' } });
  console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`, err);
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong. The error has been logged.' } });
}

/** Common query helpers */
export function range(req: Request) {
  const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const t = today();
  const to = isDate(req.query.to) ? req.query.to : t;
  const from = isDate(req.query.from) ? req.query.from : `${t.slice(0, 8)}01`;
  return from <= to ? { from, to } : { from: to, to: from };
}

export function paging(req: Request, max = 200) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(max, Math.max(1, Number(req.query.pageSize) || 50));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
export const num = (v: unknown) => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : undefined);

/** Branch filter for reports: owners may pass branch=all. */
export function branchScope(req: Request): number | null {
  const ctx = ctxOf(req);
  if (req.query.branch === 'all' && ctx.homeBranchId === null) return null;
  const b = num(req.query.branch);
  if (b && (ctx.homeBranchId === null || ctx.homeBranchId === b)) return b;
  return ctx.branchId;
}
