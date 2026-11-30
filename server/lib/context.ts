import type { Permission } from './permissions.js';

/** Who is acting, from where. Passed from routes into services. */
export interface Ctx {
  userId: number;
  userName: string;
  roleSlug: string;
  branchId: number;
  /** null = may work in all branches */
  homeBranchId: number | null;
  permissions: Set<Permission>;
  ip?: string;
}

export const can = (ctx: Ctx, p: Permission) => ctx.permissions.has(p);

/** Purchase cost and margins are commercially sensitive: only these roles see them. */
export const seesCost = (ctx: Ctx) => ['products.manage', 'purchasing.view', 'accounting.view'].some((p) => ctx.permissions.has(p as Permission));
