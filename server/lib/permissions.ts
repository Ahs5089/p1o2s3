/** Permission catalogue. Keys are module.action; roles hold a subset. */
export const PERMISSIONS = {
  'dashboard.view': 'View dashboard',
  'pos.sell': 'Sell at POS',
  'pos.register': 'Open / close register',
  'pos.return': 'Process sale returns',
  'sales.view': 'View sales & invoices',
  'sales.invoice': 'Create sale invoices',
  'sales.cancel': 'Cancel posted sales',
  'customers.view': 'View customers',
  'customers.manage': 'Create / edit customers',
  'vendors.view': 'View vendors',
  'vendors.manage': 'Create / edit vendors',
  'purchasing.view': 'View purchasing documents',
  'purchasing.manage': 'Create POs, GRNs, purchase invoices',
  'products.view': 'View products & catalog',
  'products.manage': 'Create / edit products & catalog',
  'inventory.view': 'View stock',
  'inventory.adjust': 'Stock adjustments',
  'inventory.transfer': 'Godown transfers',
  'accounting.view': 'View ledgers & statements',
  'accounting.post': 'Post vouchers & journals',
  'reports.view': 'View reports',
  'settings.manage': 'Manage settings, branches, payment methods',
  'users.manage': 'Manage users & roles',
  'audit.view': 'View activity log',
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const ROLE_TEMPLATES: { name: string; slug: string; description: string; permissions: Permission[]; system?: boolean }[] = [
  { name: 'Owner', slug: 'owner', description: 'Full control of every branch and setting', permissions: ALL_PERMISSIONS, system: true },
  {
    name: 'Branch Manager',
    slug: 'manager',
    description: 'Runs an outlet: sales, purchasing, stock, approvals and reports',
    permissions: ALL_PERMISSIONS.filter((p) => !['settings.manage', 'users.manage'].includes(p)),
  },
  {
    name: 'Cashier',
    slug: 'cashier',
    description: 'POS counter only: own register, sales and returns',
    permissions: ['pos.sell', 'pos.register', 'pos.return', 'sales.view', 'customers.view', 'products.view', 'inventory.view'],
  },
  {
    name: 'Accountant',
    slug: 'accountant',
    description: 'Vouchers, ledgers, statements and reports',
    permissions: ['dashboard.view', 'sales.view', 'customers.view', 'customers.manage', 'vendors.view', 'vendors.manage', 'purchasing.view', 'products.view', 'inventory.view', 'accounting.view', 'accounting.post', 'reports.view', 'audit.view'],
  },
];
