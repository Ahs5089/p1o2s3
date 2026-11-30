import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export interface Lookups {
  branches: { id: number; code: string; name: string }[];
  warehouses: { id: number; name: string; branch_id: number; is_main: number; branch: string }[];
  categories: { id: number; name: string; parent_id: number | null }[];
  brands: { id: number; name: string }[];
  uoms: { id: number; name: string; symbol: string }[];
  paymentMethods: { id: number; name: string; code: string; kind: 'cash' | 'bank' | 'wallet' | 'card' }[];
  expenseAccounts: { id: number; code: string; name: string }[];
  postableAccounts: { id: number; code: string; name: string; type: string }[];
  customers: { id: number; code: string; name: string; phone: string | null; credit_limit: number; gst_status: string; filer_status: string }[];
  vendors: { id: number; code: string; name: string; phone: string | null }[];
  taxRates: { gst_registered: number; gst_unregistered: number; ait_filer: number; ait_non_filer: number };
  currentWarehouseId: number;
}

export function useLookups() {
  return useQuery({ queryKey: ['lookups'], queryFn: () => api.get<Lookups>('/lookups'), staleTime: 60_000 });
}
