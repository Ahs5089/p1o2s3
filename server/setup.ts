import { q, tx, setSetting } from './db.js';
import { hashPassword } from './lib/password.js';
import { ROLE_TEMPLATES } from './lib/permissions.js';
import { clearAccountCache, createChildAccount, sysAccount } from './services/accounts.js';
import { DEFAULT_TAX } from './services/sales.js';

type Acc = [code: string, name: string, type: string, parent: string | null, key: string | null, postable: boolean];

/** Standard chart of accounts — same structure as the existing system, with the Equity misfiling corrected. */
const COA: Acc[] = [
  ['1000', 'Assets', 'asset', null, null, false],
  ['1100', 'Current Assets', 'asset', '1000', null, false],
  ['1101', 'Cash in Hand', 'asset', '1100', 'cash', true],
  ['1102', 'Bank & Wallet Accounts', 'asset', '1100', 'bank', false],
  ['1200', 'Inventory', 'asset', '1100', 'inventory', true],
  ['1210', 'Goods Delivered Not Invoiced', 'asset', '1100', 'gdni', true],
  ['1300', 'Accounts Receivable', 'asset', '1100', 'ar', false],
  ['1500', 'Fixed Assets', 'asset', '1000', null, false],
  ['1501', 'Office Equipment', 'asset', '1500', null, true],
  ['1502', 'Furniture & Fixtures', 'asset', '1500', null, true],
  ['2000', 'Liabilities', 'liability', null, null, false],
  ['2100', 'Current Liabilities', 'liability', '2000', null, false],
  ['2101', 'Accounts Payable', 'liability', '2100', 'ap', false],
  ['2102', 'Sales Tax Payable', 'liability', '2100', 'gst_payable', true],
  ['2103', 'Advance Income Tax Payable', 'liability', '2100', 'ait_payable', true],
  ['2104', 'Goods Received Not Invoiced', 'liability', '2100', 'grni', true],
  ['3000', 'Equity', 'equity', null, null, false],
  ['3100', 'Owner Capital', 'equity', '3000', null, true],
  ['3200', 'Retained Earnings', 'equity', '3000', 'retained_earnings', true],
  ['3999', 'Opening Balance Equity', 'equity', '3000', 'opening_equity', true],
  ['4000', 'Revenue', 'revenue', null, null, false],
  ['4100', 'Sales Income', 'revenue', '4000', null, false],
  ['4101', 'Sales Revenue', 'revenue', '4100', 'sales', true],
  ['4102', 'Sale Returns', 'revenue', '4100', 'sales_returns', true],
  ['4103', 'Sales Discounts', 'revenue', '4100', 'sales_discounts', true],
  ['4200', 'Other Income', 'revenue', '4000', null, false],
  ['4201', 'Freight & Delivery Income', 'revenue', '4200', 'freight_income', true],
  ['5000', 'Expenses', 'expense', null, null, false],
  ['5100', 'Direct Costs', 'expense', '5000', null, false],
  ['5101', 'Cost of Goods Sold', 'expense', '5100', 'cogs', true],
  ['5104', 'Inventory Adjustments', 'expense', '5100', 'inventory_adjustment', true],
  ['5500', 'Indirect Expenses', 'expense', '5000', 'indirect_expenses', false],
];

const EXPENSE_HEADS = ['Salaries & Wages', 'Shop Rent', 'Electricity & Utilities', 'Marketing & Ads', 'Repairs & Maintenance', 'Transport & Fuel', 'Tea & Refreshments', 'Miscellaneous'];

export function isInitialised() {
  return !!q.get("SELECT 1 FROM accounts WHERE system_key = 'cash'");
}

export interface BaseOptions {
  storeName: string;
  branches: { code: string; name: string; phone?: string; address?: string; godowns: string[] }[];
  owner: { name: string; email: string; password: string };
}

/** Creates everything a fresh install needs: accounts, roles, branches, settings, owner. */
export function initialiseBase(opts: BaseOptions) {
  tx(() => {
    clearAccountCache();
    const ids = new Map<string, number>();
    for (const [code, name, type, parent, key, postable] of COA) {
      const { id } = q.run('INSERT INTO accounts(code, name, type, parent_id, is_postable, system_key) VALUES(?,?,?,?,?,?)', code, name, type, parent ? ids.get(parent) : null, postable, key);
      ids.set(code, id);
    }
    for (const h of EXPENSE_HEADS) createChildAccount(sysAccount('indirect_expenses'), h, 'expense');

    for (const r of ROLE_TEMPLATES) {
      const { id } = q.run('INSERT INTO roles(name, slug, description, is_system) VALUES(?,?,?,?)', r.name, r.slug, r.description, !!r.system);
      for (const p of r.permissions) q.run('INSERT INTO role_permissions(role_id, permission) VALUES(?,?)', id, p);
    }

    opts.branches.forEach((b, i) => {
      const { id } = q.run('INSERT INTO branches(code, name, phone, address, is_main) VALUES(?,?,?,?,?)', b.code, b.name, b.phone, b.address, i === 0);
      b.godowns.forEach((g, gi) => q.run('INSERT INTO warehouses(branch_id, name, is_main) VALUES(?,?,?)', id, g, gi === 0));
    });

    q.run("INSERT INTO payment_methods(name, code, kind, account_id, sort) VALUES('Cash', 'CASH', 'cash', ?, 0)", sysAccount('cash'));

    const ownerRole = q.get<{ id: number }>("SELECT id FROM roles WHERE slug = 'owner'")!.id;
    q.run('INSERT INTO users(name, email, password_hash, role_id, branch_id) VALUES(?,?,?,?,NULL)', opts.owner.name, opts.owner.email, hashPassword(opts.owner.password), ownerRole);

    setSetting('store', { name: opts.storeName, tagline: '', phone: '', email: '', address: '', ntn: '', receipt_footer: 'Thank you for shopping with us!', receipt_footer_ur: 'خریداری کا شکریہ!', currency: 'PKR' });
    setSetting('tax_rates', DEFAULT_TAX);
    setSetting('allow_negative_global', false);
    setSetting('pos_backdate_enabled', false);
    setSetting('initialised_at', new Date().toISOString());
  });
}
