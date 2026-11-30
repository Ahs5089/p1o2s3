import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { q, getSetting } from '../db.js';
import { h, parse, ctxOf, perm, hashToken, newToken, SESSION_COOKIE, SESSION_HOURS } from '../lib/http.js';
import { verifyPassword, hashPassword } from '../lib/password.js';
import { AppError, badRequest, forbidden, unauthorized } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { nowIso } from '../lib/money.js';
import { ALL_PERMISSIONS } from '../lib/permissions.js';
import { mainWarehouse } from '../services/stock.js';

export const authRouter = Router();

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: { code: 'RATE_LIMIT', message: 'Too many attempts. Try again in a few minutes.' } } });

const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

authRouter.post('/login', loginLimiter, h((req, res) => {
  const body = parse(z.object({ email: z.string().email().max(120), password: z.string().min(1).max(200) }), req.body);
  const u = q.get<{ id: number; name: string; password_hash: string; active: number; branch_id: number | null; failed_logins: number; locked_until: string | null }>(
    'SELECT id, name, password_hash, active, branch_id, failed_logins, locked_until FROM users WHERE email = ?', body.email,
  );
  if (u?.locked_until && u.locked_until > new Date().toISOString()) throw new AppError(423, 'LOCKED', 'Account temporarily locked after repeated failed sign-ins. Try again later.');
  if (!u || !u.active || !verifyPassword(body.password, u.password_hash)) {
    if (u) {
      const fails = u.failed_logins + 1;
      const lock = fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null;
      q.run('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?', lock ? 0 : fails, lock, u.id);
      audit({ userId: u.id, branchId: null, ip: req.ip }, 'login_failed', 'user', u.id, 'Wrong password');
    }
    throw unauthorized('Email or password is incorrect');
  }
  const branch = u.branch_id ?? q.get<{ id: number }>('SELECT id FROM branches WHERE active = 1 ORDER BY is_main DESC, id LIMIT 1')!.id;
  const token = newToken();
  q.run("DELETE FROM sessions WHERE expires_at < datetime('now')");
  q.run(`INSERT INTO sessions(id, user_id, branch_id, expires_at, ip, user_agent) VALUES(?,?,?,datetime('now', '+${SESSION_HOURS} hours'),?,?)`, hashToken(token), u.id, branch, req.ip, req.get('user-agent')?.slice(0, 200));
  q.run('UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = ? WHERE id = ?', nowIso(), u.id);
  audit({ userId: u.id, branchId: branch, ip: req.ip }, 'login', 'user', u.id, 'Signed in');
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/', maxAge: SESSION_HOURS * 3600 * 1000 });
  return { ok: true };
}));

/** Demo installs list their sample logins on the sign-in page; real installs return nothing. */
authRouter.get('/demo', h(() => (getSetting<boolean>('demo_mode', false)
  ? q.all("SELECT u.name, u.email, r.name role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.active = 1 AND u.email LIKE '%@demo.pk' ORDER BY u.id")
  : [])));

authRouter.post('/logout', h((req, res) => {
  if (req.sessionId) {
    q.run('DELETE FROM sessions WHERE id = ?', req.sessionId);
    if (req.ctx) audit(req.ctx, 'logout', 'user', req.ctx.userId, 'Signed out');
  }
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  return { ok: true };
}));

authRouter.get('/me', h((req) => {
  if (!req.ctx) return null; // signed out: a normal answer, not an error
  const ctx = ctxOf(req);
  const user = q.get<Record<string, unknown>>(
    'SELECT u.id, u.name, u.email, u.branch_id home_branch_id, r.name role, r.slug role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?', ctx.userId,
  );
  const branches = q.all<{ id: number; code: string; name: string }>(
    ctx.homeBranchId === null ? 'SELECT id, code, name FROM branches WHERE active = 1 ORDER BY is_main DESC, name' : 'SELECT id, code, name FROM branches WHERE id = ?',
    ...(ctx.homeBranchId === null ? [] : [ctx.homeBranchId]),
  );
  return {
    user,
    permissions: [...ctx.permissions].sort((a, b) => ALL_PERMISSIONS.indexOf(a) - ALL_PERMISSIONS.indexOf(b)),
    branchId: ctx.branchId,
    warehouseId: mainWarehouse(ctx.branchId),
    branches,
    store: getSetting('store', { name: 'My Store' }),
    settings: {
      pos_backdate_enabled: getSetting('pos_backdate_enabled', false),
      allow_negative_global: getSetting('allow_negative_global', false),
      tax_rates: getSetting('tax_rates', {}),
    },
  };
}));

authRouter.post('/branch', perm(), h((req) => {
  const ctx = ctxOf(req);
  const { branchId } = parse(z.object({ branchId: z.number().int() }), req.body);
  if (ctx.homeBranchId !== null && ctx.homeBranchId !== branchId) throw forbidden('You are assigned to a different branch');
  if (!q.get('SELECT 1 FROM branches WHERE id = ? AND active = 1', branchId)) throw badRequest('Branch not found');
  q.run('UPDATE sessions SET branch_id = ? WHERE id = ?', branchId, req.sessionId);
  audit({ ...ctx, branchId }, 'switch_branch', 'branch', branchId, 'Switched branch');
  return { ok: true };
}));

authRouter.post('/password', perm(), h((req) => {
  const ctx = ctxOf(req);
  const body = parse(z.object({ current: z.string().min(1), next: z.string().min(8, 'New password must be at least 8 characters').max(200) }), req.body);
  const u = q.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', ctx.userId)!;
  if (!verifyPassword(body.current, u.password_hash)) throw badRequest('Current password is incorrect');
  q.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(body.next), ctx.userId);
  q.run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', ctx.userId, req.sessionId);
  audit(ctx, 'password_change', 'user', ctx.userId, 'Changed own password');
  return { ok: true };
}));
