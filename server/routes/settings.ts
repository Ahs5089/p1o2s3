import { Router } from 'express';
import { z } from 'zod';
import { q, tx, getSetting, setSetting } from '../db.js';
import { h, parse, ctxOf, perm, str, num, range } from '../lib/http.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { hashPassword } from '../lib/password.js';
import { PERMISSIONS, ALL_PERMISSIONS, type Permission } from '../lib/permissions.js';
import { createPaymentMethod } from '../services/masters.js';
import { DEFAULT_TAX } from '../services/sales.js';

export const settingsRouter = Router();

const storeSchema = z.object({
  name: z.string().trim().min(1).max(80), tagline: z.string().max(120).optional(), phone: z.string().max(40).optional(), email: z.string().max(120).optional(),
  address: z.string().max(200).optional(), ntn: z.string().max(40).optional(), receipt_footer: z.string().max(200).optional(), receipt_footer_ur: z.string().max(200).optional(),
  currency: z.string().max(6).optional(),
});

settingsRouter.get('/settings', perm('settings.manage'), h(() => ({
  store: getSetting('store', {}),
  tax_rates: { ...DEFAULT_TAX, ...getSetting('tax_rates', {}) },
  allow_negative_global: getSetting('allow_negative_global', false),
  pos_backdate_enabled: getSetting('pos_backdate_enabled', false),
})));

settingsRouter.put('/settings', perm('settings.manage'), h((req) => {
  const b = parse(z.object({
    store: storeSchema,
    tax_rates: z.object({ gst_registered: z.number().min(0).max(100), gst_unregistered: z.number().min(0).max(100), ait_filer: z.number().min(0).max(100), ait_non_filer: z.number().min(0).max(100) }),
    allow_negative_global: z.boolean(),
    pos_backdate_enabled: z.boolean(),
  }), req.body);
  tx(() => {
    setSetting('store', b.store);
    setSetting('tax_rates', b.tax_rates);
    setSetting('allow_negative_global', b.allow_negative_global);
    setSetting('pos_backdate_enabled', b.pos_backdate_enabled);
    audit(ctxOf(req), 'update', 'settings', null, 'Store settings updated', b);
  });
  return { ok: true };
}));

// ───────── Payment methods ─────────
settingsRouter.get('/payment-methods', perm('settings.manage'), h(() =>
  q.all('SELECT pm.*, a.code account_code, a.name account_name, ROUND(COALESCE((SELECT SUM(debit - credit) FROM journal_lines WHERE account_id = pm.account_id),0),2) balance FROM payment_methods pm JOIN accounts a ON a.id = pm.account_id ORDER BY pm.sort')));
settingsRouter.post('/payment-methods', perm('settings.manage'), h((req) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(40), code: z.string().trim().min(1).max(10), kind: z.enum(['cash', 'bank', 'wallet', 'card']), opening_balance: z.number().min(0).optional() }), req.body);
  return { id: createPaymentMethod(ctxOf(req), b) };
}));
settingsRouter.put('/payment-methods/:id', perm('settings.manage'), h((req) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(40), active: z.boolean() }), req.body);
  const id = Number(req.params.id);
  const pm = q.get<{ kind: string; account_id: number }>('SELECT kind, account_id FROM payment_methods WHERE id = ?', id);
  if (!pm) throw notFound('Payment method');
  if (pm.kind === 'cash' && !b.active && q.get<{ n: number }>("SELECT COUNT(*) n FROM payment_methods WHERE kind = 'cash' AND active = 1")!.n <= 1) throw badRequest('Keep at least one active cash method');
  q.run('UPDATE payment_methods SET name = ?, active = ? WHERE id = ?', b.name, b.active, id);
  if (pm.kind !== 'cash') q.run('UPDATE accounts SET name = ? WHERE id = ?', b.name, pm.account_id);
  audit(ctxOf(req), 'update', 'payment_method', id, b.name);
  return { ok: true };
}));

// ───────── Branches & godowns ─────────
settingsRouter.get('/branches', perm('settings.manage'), h(() => {
  const branches = q.all<{ id: number }>('SELECT b.*, (SELECT COUNT(*) FROM users u WHERE u.branch_id = b.id) users FROM branches b ORDER BY b.is_main DESC, b.name');
  const warehouses = q.all('SELECT w.*, ROUND(COALESCE((SELECT SUM(s.qty * p.avg_cost) FROM stock s JOIN products p ON p.id = s.product_id WHERE s.warehouse_id = w.id),0),2) stock_value FROM warehouses w ORDER BY w.is_main DESC, w.name');
  return { branches, warehouses };
}));
const branchSchema = z.object({ code: z.string().trim().min(1).max(6).regex(/^[A-Z0-9]+$/i, 'Letters and digits only'), name: z.string().trim().min(2).max(60), phone: z.string().max(40).nullable().optional(), address: z.string().max(200).nullable().optional(), active: z.boolean().optional() });
settingsRouter.post('/branches', perm('settings.manage'), h((req) => {
  const b = parse(branchSchema, req.body);
  return tx(() => {
    if (q.get('SELECT 1 FROM branches WHERE code = ?', b.code.toUpperCase())) throw conflict('DUPLICATE', 'Branch code already used');
    const { id } = q.run('INSERT INTO branches(code, name, phone, address) VALUES(?,?,?,?)', b.code.toUpperCase(), b.name, b.phone, b.address);
    q.run('INSERT INTO warehouses(branch_id, name, is_main) VALUES(?, ?, 1)', id, `${b.name} — Main Godown`);
    audit(ctxOf(req), 'create', 'branch', id, b.name);
    return { id };
  });
}));
settingsRouter.put('/branches/:id', perm('settings.manage'), h((req) => {
  const b = parse(branchSchema.omit({ code: true }), req.body);
  const id = Number(req.params.id);
  const br = q.get<{ is_main: number }>('SELECT is_main FROM branches WHERE id = ?', id);
  if (!br) throw notFound('Branch');
  if (br.is_main && b.active === false) throw badRequest('The head-office branch cannot be deactivated');
  q.run('UPDATE branches SET name = ?, phone = ?, address = ?, active = ? WHERE id = ?', b.name, b.phone, b.address, b.active !== false, id);
  audit(ctxOf(req), 'update', 'branch', id, b.name);
  return { ok: true };
}));
settingsRouter.post('/warehouses', perm('settings.manage'), h((req) => {
  const b = parse(z.object({ branch_id: z.number().int(), name: z.string().trim().min(2).max(60) }), req.body);
  if (!q.get('SELECT 1 FROM branches WHERE id = ?', b.branch_id)) throw notFound('Branch');
  if (q.get('SELECT 1 FROM warehouses WHERE branch_id = ? AND name = ?', b.branch_id, b.name)) throw conflict('DUPLICATE', 'A godown with this name exists in the branch');
  const { id } = q.run('INSERT INTO warehouses(branch_id, name) VALUES(?,?)', b.branch_id, b.name);
  audit(ctxOf(req), 'create', 'warehouse', id, b.name);
  return { id };
}));
settingsRouter.put('/warehouses/:id', perm('settings.manage'), h((req) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(60), active: z.boolean() }), req.body);
  const id = Number(req.params.id);
  const w = q.get<{ is_main: number }>('SELECT is_main FROM warehouses WHERE id = ?', id);
  if (!w) throw notFound('Godown');
  if (!b.active) {
    if (w.is_main) throw badRequest('The main godown of a branch cannot be deactivated');
    if (q.get('SELECT 1 FROM stock WHERE warehouse_id = ? AND ABS(qty) > 0.0005', id)) throw badRequest('Move or adjust the stock out of this godown first');
  }
  q.run('UPDATE warehouses SET name = ?, active = ? WHERE id = ?', b.name, b.active, id);
  audit(ctxOf(req), 'update', 'warehouse', id, b.name);
  return { ok: true };
}));

// ───────── Users & roles ─────────
settingsRouter.get('/users', perm('users.manage'), h(() =>
  q.all('SELECT u.id, u.name, u.email, u.role_id, r.name role, u.branch_id, b.name branch, u.active, u.last_login_at, u.created_at, u.locked_until FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN branches b ON b.id = u.branch_id ORDER BY u.name')));

const pw = z.string().min(8, 'Password must be at least 8 characters').max(200);
settingsRouter.post('/users', perm('users.manage'), h((req) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().email().max(120), role_id: z.number().int(), branch_id: z.number().int().nullable(), password: pw }), req.body);
  if (q.get('SELECT 1 FROM users WHERE email = ?', b.email)) throw conflict('DUPLICATE', 'A user with this email already exists');
  if (!q.get('SELECT 1 FROM roles WHERE id = ?', b.role_id)) throw badRequest('Role not found');
  const { id } = q.run('INSERT INTO users(name, email, password_hash, role_id, branch_id) VALUES(?,?,?,?,?)', b.name, b.email.toLowerCase(), hashPassword(b.password), b.role_id, b.branch_id);
  audit(ctxOf(req), 'create', 'user', id, `${b.name} <${b.email}>`);
  return { id };
}));
settingsRouter.put('/users/:id', perm('users.manage'), h((req) => {
  const ctx = ctxOf(req);
  const id = Number(req.params.id);
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), role_id: z.number().int(), branch_id: z.number().int().nullable(), active: z.boolean(), password: pw.optional().or(z.literal('')) }), req.body);
  if (!q.get('SELECT 1 FROM users WHERE id = ?', id)) throw notFound('User');
  if (id === ctx.userId && (!b.active || b.role_id !== q.get<{ role_id: number }>('SELECT role_id FROM users WHERE id = ?', id)!.role_id)) throw badRequest('You cannot deactivate yourself or change your own role');
  const ownerRole = q.get<{ id: number }>("SELECT id FROM roles WHERE slug = 'owner'")!.id;
  const owners = q.get<{ n: number }>('SELECT COUNT(*) n FROM users WHERE role_id = ? AND active = 1 AND id <> ?', ownerRole, id)!.n;
  if (owners === 0 && (b.role_id !== ownerRole || !b.active)) throw badRequest('At least one active Owner must remain');
  tx(() => {
    q.run('UPDATE users SET name = ?, role_id = ?, branch_id = ?, active = ?, locked_until = NULL, failed_logins = 0 WHERE id = ?', b.name, b.role_id, b.branch_id, b.active, id);
    if (b.password) q.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(b.password), id);
    if (b.password || !b.active) q.run('DELETE FROM sessions WHERE user_id = ?', id);
    if (b.branch_id) q.run('UPDATE sessions SET branch_id = ? WHERE user_id = ?', b.branch_id, id);
    audit(ctx, 'update', 'user', id, `${b.name}${b.password ? ' (password reset)' : ''}`);
  });
  return { ok: true };
}));

settingsRouter.get('/roles', perm('users.manage'), h(() => ({
  catalogue: Object.entries(PERMISSIONS).map(([key, label]) => ({ key, label, module: key.split('.')[0] })),
  roles: q.all<{ id: number; name: string; slug: string; description: string; is_system: number }>('SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id) users FROM roles r ORDER BY r.id')
    .map((r) => ({ ...r, permissions: q.all<{ permission: string }>('SELECT permission FROM role_permissions WHERE role_id = ?', r.id).map((p) => p.permission) })),
})));

const roleSchema = z.object({ name: z.string().trim().min(2).max(40), description: z.string().max(200).optional(), permissions: z.array(z.string()).max(100) });
function savePerms(roleId: number, perms: string[]) {
  const valid = perms.filter((p): p is Permission => (ALL_PERMISSIONS as string[]).includes(p));
  q.run('DELETE FROM role_permissions WHERE role_id = ?', roleId);
  for (const p of new Set(valid)) q.run('INSERT INTO role_permissions(role_id, permission) VALUES(?,?)', roleId, p);
}
settingsRouter.post('/roles', perm('users.manage'), h((req) => {
  const b = parse(roleSchema, req.body);
  return tx(() => {
    const slug = b.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    if (q.get('SELECT 1 FROM roles WHERE name = ? OR slug = ?', b.name, slug)) throw conflict('DUPLICATE', 'Role already exists');
    const { id } = q.run('INSERT INTO roles(name, slug, description) VALUES(?,?,?)', b.name, slug, b.description ?? null);
    savePerms(id, b.permissions);
    audit(ctxOf(req), 'create', 'role', id, b.name, b.permissions);
    return { id };
  });
}));
settingsRouter.put('/roles/:id', perm('users.manage'), h((req) => {
  const b = parse(roleSchema, req.body);
  const id = Number(req.params.id);
  const role = q.get<{ is_system: number }>('SELECT is_system FROM roles WHERE id = ?', id);
  if (!role) throw notFound('Role');
  if (role.is_system) throw badRequest('The Owner role always has full access and cannot be edited');
  tx(() => {
    q.run('UPDATE roles SET name = ?, description = ? WHERE id = ?', b.name, b.description ?? null, id);
    savePerms(id, b.permissions);
    audit(ctxOf(req), 'update', 'role', id, b.name, b.permissions);
  });
  return { ok: true };
}));

settingsRouter.get('/audit', perm('audit.view'), h((req) => {
  const { from, to } = range(req);
  const where = ['date(a.created_at) BETWEEN ? AND ?'];
  const params: (string | number)[] = [from, to];
  const user = num(req.query.userId);
  if (user) { where.push('a.user_id = ?'); params.push(user); }
  const action = str(req.query.action);
  if (action) { where.push('a.action = ?'); params.push(action); }
  const search = str(req.query.search);
  if (search) { where.push('(a.summary LIKE ? OR a.entity LIKE ?)'); params.push(`%${search}%`, `%${search}%`); }
  return q.all(
    `SELECT a.id, a.created_at, a.action, a.entity, a.entity_id, a.summary, a.ip, u.name user, b.name branch FROM audit_log a
       LEFT JOIN users u ON u.id = a.user_id LEFT JOIN branches b ON b.id = a.branch_id WHERE ${where.join(' AND ')} ORDER BY a.id DESC LIMIT 1000`, ...params,
  );
}));
