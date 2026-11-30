import type { LucideIcon } from 'lucide-react';
import { BarChart3, BookOpen, Boxes, Building2, Calculator, LayoutDashboard, Monitor, Settings, ShoppingCart, Truck, Users } from 'lucide-react';
import type { Permission } from '@/lib/auth';

export interface NavItem { label: string; to: string; perm: Permission[] }
export interface NavGroup { label: string; icon: LucideIcon; to?: string; perm?: Permission[]; items?: NavItem[] }

export const NAV: NavGroup[] = [
  { label: 'Dashboard', icon: LayoutDashboard, to: '/', perm: ['dashboard.view'] },
  { label: 'Point of Sale', icon: Monitor, to: '/pos', perm: ['pos.sell'] },
  {
    label: 'Sales', icon: ShoppingCart, items: [
      { label: 'Sales & Receipts', to: '/sales', perm: ['sales.view'] },
      { label: 'New Sale Invoice', to: '/sales/invoice/new', perm: ['sales.invoice'] },
      { label: 'Quotations', to: '/sales/docs/quotations', perm: ['sales.invoice'] },
      { label: 'Sale Orders', to: '/sales/docs/orders', perm: ['sales.invoice'] },
      { label: 'Delivery Challans', to: '/sales/docs/challans', perm: ['sales.invoice'] },
      { label: 'Returns', to: '/sales/returns', perm: ['sales.view', 'pos.return'] },
      { label: 'Register Sessions', to: '/sales/registers', perm: ['pos.register', 'reports.view'] },
    ],
  },
  { label: 'Customers', icon: Users, to: '/customers', perm: ['customers.view'] },
  {
    label: 'Purchasing', icon: Truck, items: [
      { label: 'Vendors', to: '/vendors', perm: ['vendors.view'] },
      { label: 'Purchase Orders', to: '/purchasing/orders', perm: ['purchasing.view'] },
      { label: 'Goods Received (GRN)', to: '/purchasing/grns', perm: ['purchasing.view'] },
      { label: 'Purchase Invoices', to: '/purchasing/invoices', perm: ['purchasing.view'] },
      { label: 'Purchase Returns', to: '/purchasing/returns', perm: ['purchasing.view'] },
    ],
  },
  {
    label: 'Inventory', icon: Boxes, items: [
      { label: 'Products', to: '/products', perm: ['products.view'] },
      { label: 'Stock Levels', to: '/inventory/stock', perm: ['inventory.view'] },
      { label: 'Stock Ledger', to: '/inventory/ledger', perm: ['inventory.view'] },
      { label: 'Adjustments', to: '/inventory/adjustments', perm: ['inventory.view'] },
      { label: 'Godown Transfers', to: '/inventory/transfers', perm: ['inventory.view'] },
      { label: 'Barcode Labels', to: '/inventory/labels', perm: ['products.view'] },
      { label: 'Catalog Setup', to: '/products/setup', perm: ['products.manage'] },
    ],
  },
  {
    label: 'Accounting', icon: Calculator, items: [
      { label: 'Vouchers', to: '/accounting/vouchers', perm: ['accounting.view', 'accounting.post'] },
      { label: 'Chart of Accounts', to: '/accounting/accounts', perm: ['accounting.view'] },
      { label: 'General Ledger', to: '/accounting/ledger', perm: ['accounting.view'] },
      { label: 'Journal Entries', to: '/accounting/journals', perm: ['accounting.view'] },
      { label: 'Trial Balance', to: '/accounting/trial-balance', perm: ['accounting.view'] },
      { label: 'Profit & Loss', to: '/accounting/profit-loss', perm: ['accounting.view'] },
      { label: 'Balance Sheet', to: '/accounting/balance-sheet', perm: ['accounting.view'] },
    ],
  },
  { label: 'Reports', icon: BarChart3, to: '/reports', perm: ['reports.view'] },
  {
    label: 'Settings', icon: Settings, items: [
      { label: 'Store Settings', to: '/settings', perm: ['settings.manage'] },
      { label: 'Payment Methods', to: '/settings/payment-methods', perm: ['settings.manage'] },
      { label: 'Branches & Godowns', to: '/settings/branches', perm: ['settings.manage'] },
      { label: 'Users', to: '/settings/users', perm: ['users.manage'] },
      { label: 'Roles & Permissions', to: '/settings/roles', perm: ['users.manage'] },
      { label: 'Activity Log', to: '/settings/audit', perm: ['audit.view'] },
      { label: 'System Health', to: '/settings/health', perm: ['settings.manage', 'accounting.view'] },
    ],
  },
];

export const ICONS = { Building2, BookOpen };
