import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError, setUnauthorizedHandler } from './api';

export type Permission =
  | 'dashboard.view' | 'pos.sell' | 'pos.register' | 'pos.return' | 'sales.view' | 'sales.invoice' | 'sales.cancel'
  | 'customers.view' | 'customers.manage' | 'vendors.view' | 'vendors.manage' | 'purchasing.view' | 'purchasing.manage'
  | 'products.view' | 'products.manage' | 'inventory.view' | 'inventory.adjust' | 'inventory.transfer'
  | 'accounting.view' | 'accounting.post' | 'reports.view' | 'settings.manage' | 'users.manage' | 'audit.view';

export interface Store { name: string; tagline?: string; phone?: string; email?: string; address?: string; ntn?: string; receipt_footer?: string; receipt_footer_ur?: string; currency?: string }

export interface Me {
  user: { id: number; name: string; email: string; role: string; role_slug: string; home_branch_id: number | null };
  permissions: Permission[];
  branchId: number;
  warehouseId: number;
  branches: { id: number; code: string; name: string }[];
  store: Store;
  settings: { pos_backdate_enabled: boolean; allow_negative_global: boolean; tax_rates: Record<string, number> };
}

interface AuthState {
  me: Me | null;
  loading: boolean;
  can: (...p: Permission[]) => boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  switchBranch: (id: number) => Promise<void>;
  branch: { id: number; code: string; name: string } | undefined;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();

  const refresh = useCallback(async () => {
    try {
      setMe(await api.get<Me>('/auth/me'));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setMe(null);
      else throw e;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => { setMe(null); qc.clear(); });
    refresh();
  }, [refresh, qc]);

  const value = useMemo<AuthState>(() => ({
    me,
    loading,
    can: (...p) => !!me && (p.length === 0 || p.some((x) => me.permissions.includes(x))),
    login: async (email, password) => {
      await api.post('/auth/login', { email, password });
      qc.clear();
      await refresh();
    },
    logout: async () => {
      await api.post('/auth/logout').catch(() => undefined);
      qc.clear();
      setMe(null);
    },
    refresh,
    switchBranch: async (id) => {
      await api.post('/auth/branch', { branchId: id });
      qc.clear();
      await refresh();
    },
    branch: me?.branches.find((b) => b.id === me.branchId),
  }), [me, loading, refresh, qc]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}
