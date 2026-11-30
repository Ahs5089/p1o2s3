import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth, type Permission } from './lib/auth';
import Layout from './components/Layout';
import { Loading } from './components/ui';
import Login from './pages/Login';

/** Lazy-load a named export so each module ships as its own chunk. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function L<T>(loader: () => Promise<T>, name: keyof T) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return lazy(() => loader().then((m) => ({ default: m[name] as unknown as ComponentType<any> })));
}

const Dashboard = L(() => import('./pages/Dashboard'), 'Dashboard');
const Pos = L(() => import('./pages/Pos'), 'Pos');
const SalesList = L(() => import('./pages/sales/SalesList'), 'SalesList');
const SaleDetail = L(() => import('./pages/sales/SaleDetail'), 'SaleDetail');
const InvoiceNew = L(() => import('./pages/sales/InvoiceNew'), 'InvoiceNew');
const Returns = L(() => import('./pages/sales/Returns'), 'Returns');
const Registers = L(() => import('./pages/sales/Registers'), 'Registers');
const DocList = L(() => import('./pages/sales/Documents'), 'DocList');
const DocNew = L(() => import('./pages/sales/Documents'), 'DocNew');
const DocDetail = L(() => import('./pages/sales/Documents'), 'DocDetail');
const Customers = L(() => import('./pages/parties/Parties'), 'Customers');
const Vendors = L(() => import('./pages/parties/Parties'), 'Vendors');
const PartyDetail = L(() => import('./pages/parties/PartyDetail'), 'PartyDetail');
const PurchaseOrders = L(() => import('./pages/purchasing/Purchasing'), 'PurchaseOrders');
const PurchaseOrderNew = L(() => import('./pages/purchasing/Purchasing'), 'PurchaseOrderNew');
const PurchaseOrderDetail = L(() => import('./pages/purchasing/Purchasing'), 'PurchaseOrderDetail');
const Grns = L(() => import('./pages/purchasing/Grn'), 'Grns');
const GrnNew = L(() => import('./pages/purchasing/Grn'), 'GrnNew');
const GrnDetail = L(() => import('./pages/purchasing/Grn'), 'GrnDetail');
const PurchaseInvoices = L(() => import('./pages/purchasing/Grn'), 'PurchaseInvoices');
const PurchaseInvoiceDetail = L(() => import('./pages/purchasing/Grn'), 'PurchaseInvoiceDetail');
const PurchaseReturns = L(() => import('./pages/purchasing/PurchaseReturns'), 'PurchaseReturns');
const PurchaseReturnDetail = L(() => import('./pages/purchasing/PurchaseReturns'), 'PurchaseReturnDetail');
const Products = L(() => import('./pages/inventory/Products'), 'Products');
const ProductForm = L(() => import('./pages/inventory/ProductForm'), 'ProductForm');
const ProductImport = L(() => import('./pages/inventory/ProductImport'), 'ProductImport');
const ProductDetail = L(() => import('./pages/inventory/Products'), 'ProductDetail');
const CatalogSetup = L(() => import('./pages/inventory/CatalogSetup'), 'CatalogSetup');
const Stock = L(() => import('./pages/inventory/Stock'), 'Stock');
const StockLedger = L(() => import('./pages/inventory/Stock'), 'StockLedger');
const Adjustments = L(() => import('./pages/inventory/StockMoves'), 'Adjustments');
const Transfers = L(() => import('./pages/inventory/StockMoves'), 'Transfers');
const Labels = L(() => import('./pages/inventory/Labels'), 'Labels');
const Vouchers = L(() => import('./pages/accounting/Vouchers'), 'Vouchers');
const Accounts = L(() => import('./pages/accounting/Accounts'), 'Accounts');
const Ledger = L(() => import('./pages/accounting/Accounts'), 'Ledger');
const Journals = L(() => import('./pages/accounting/Accounts'), 'Journals');
const TrialBalance = L(() => import('./pages/accounting/Statements'), 'TrialBalance');
const ProfitLoss = L(() => import('./pages/accounting/Statements'), 'ProfitLoss');
const BalanceSheet = L(() => import('./pages/accounting/Statements'), 'BalanceSheet');
const Reports = L(() => import('./pages/reports/Reports'), 'Reports');
const StoreSettings = L(() => import('./pages/settings/Settings'), 'StoreSettings');
const PaymentMethods = L(() => import('./pages/settings/Settings'), 'PaymentMethods');
const Branches = L(() => import('./pages/settings/Settings'), 'Branches');
const Users = L(() => import('./pages/settings/Users'), 'Users');
const Roles = L(() => import('./pages/settings/Users'), 'Roles');
const Audit = L(() => import('./pages/settings/Users'), 'Audit');
const Health = L(() => import('./pages/settings/Settings'), 'Health');
const PrintSale = L(() => import('./pages/print/Print'), 'PrintSale');
const PrintDoc = L(() => import('./pages/print/Print'), 'PrintDoc');

function Guard({ perm, children }: { perm: Permission[]; children: ReactNode }) {
  const { can } = useAuth();
  if (!can(...perm)) return <div className="card p-10 text-center text-sm text-ink-600">You do not have permission to open this page. Ask the owner to update your role.</div>;
  return <>{children}</>;
}

function Home() {
  const { can } = useAuth();
  if (can('dashboard.view')) return <Dashboard />;
  if (can('pos.sell')) return <Navigate to="/pos" replace />;
  if (can('sales.view')) return <Navigate to="/sales" replace />;
  return <div className="card p-10 text-center text-sm text-ink-600">Welcome. Use the menu to get started.</div>;
}

export default function App() {
  const { me, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading label="Starting…" />;
  if (!me) return loc.pathname === '/login' ? <Login /> : <Navigate to="/login" replace state={{ from: loc.pathname }} />;

  const g = (perm: Permission[], el: ReactNode) => <Guard perm={perm}>{el}</Guard>;
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="/pos" element={g(['pos.sell'], <Pos />)} />
        <Route path="/print/sale/:id" element={<PrintSale />} />
        <Route path="/print/:kind/:id" element={<PrintDoc />} />
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="/sales" element={g(['sales.view'], <SalesList />)} />
          <Route path="/sales/invoice/new" element={g(['sales.invoice'], <InvoiceNew />)} />
          <Route path="/sales/returns" element={g(['sales.view', 'pos.return'], <Returns />)} />
          <Route path="/sales/registers" element={g(['pos.register', 'reports.view'], <Registers />)} />
          <Route path="/sales/docs/:kind" element={g(['sales.invoice'], <DocList />)} />
          <Route path="/sales/docs/:kind/new" element={g(['sales.invoice'], <DocNew />)} />
          <Route path="/sales/docs/:kind/:id" element={g(['sales.invoice', 'sales.view'], <DocDetail />)} />
          <Route path="/sales/:id" element={g(['sales.view'], <SaleDetail />)} />
          <Route path="/customers" element={g(['customers.view'], <Customers />)} />
          <Route path="/customers/:id" element={g(['customers.view'], <PartyDetail kind="customer" />)} />
          <Route path="/vendors" element={g(['vendors.view'], <Vendors />)} />
          <Route path="/vendors/:id" element={g(['vendors.view'], <PartyDetail kind="vendor" />)} />
          <Route path="/purchasing/orders" element={g(['purchasing.view'], <PurchaseOrders />)} />
          <Route path="/purchasing/orders/new" element={g(['purchasing.manage'], <PurchaseOrderNew />)} />
          <Route path="/purchasing/orders/:id" element={g(['purchasing.view'], <PurchaseOrderDetail />)} />
          <Route path="/purchasing/grns" element={g(['purchasing.view'], <Grns />)} />
          <Route path="/purchasing/grns/new" element={g(['purchasing.manage'], <GrnNew />)} />
          <Route path="/purchasing/grns/:id" element={g(['purchasing.view'], <GrnDetail />)} />
          <Route path="/purchasing/invoices" element={g(['purchasing.view'], <PurchaseInvoices />)} />
          <Route path="/purchasing/invoices/:id" element={g(['purchasing.view'], <PurchaseInvoiceDetail />)} />
          <Route path="/purchasing/returns" element={g(['purchasing.view'], <PurchaseReturns />)} />
          <Route path="/purchasing/returns/:id" element={g(['purchasing.view'], <PurchaseReturnDetail />)} />
          <Route path="/products" element={g(['products.view'], <Products />)} />
          <Route path="/products/new" element={g(['products.manage'], <ProductForm />)} />
          <Route path="/products/setup" element={g(['products.manage'], <CatalogSetup />)} />
          <Route path="/products/import" element={g(['products.manage'], <ProductImport />)} />
          <Route path="/products/:id" element={g(['products.view'], <ProductDetail />)} />
          <Route path="/products/:id/edit" element={g(['products.manage'], <ProductForm />)} />
          <Route path="/inventory/stock" element={g(['inventory.view'], <Stock />)} />
          <Route path="/inventory/ledger" element={g(['inventory.view'], <StockLedger />)} />
          <Route path="/inventory/adjustments" element={g(['inventory.view'], <Adjustments />)} />
          <Route path="/inventory/transfers" element={g(['inventory.view'], <Transfers />)} />
          <Route path="/inventory/labels" element={g(['products.view'], <Labels />)} />
          <Route path="/accounting/vouchers" element={g(['accounting.view', 'accounting.post'], <Vouchers />)} />
          <Route path="/accounting/accounts" element={g(['accounting.view'], <Accounts />)} />
          <Route path="/accounting/ledger" element={g(['accounting.view'], <Ledger />)} />
          <Route path="/accounting/journals" element={g(['accounting.view'], <Journals />)} />
          <Route path="/accounting/trial-balance" element={g(['accounting.view'], <TrialBalance />)} />
          <Route path="/accounting/profit-loss" element={g(['accounting.view'], <ProfitLoss />)} />
          <Route path="/accounting/balance-sheet" element={g(['accounting.view'], <BalanceSheet />)} />
          <Route path="/reports" element={g(['reports.view'], <Reports />)} />
          <Route path="/settings" element={g(['settings.manage'], <StoreSettings />)} />
          <Route path="/settings/payment-methods" element={g(['settings.manage'], <PaymentMethods />)} />
          <Route path="/settings/branches" element={g(['settings.manage'], <Branches />)} />
          <Route path="/settings/users" element={g(['users.manage'], <Users />)} />
          <Route path="/settings/roles" element={g(['users.manage'], <Roles />)} />
          <Route path="/settings/audit" element={g(['audit.view'], <Audit />)} />
          <Route path="/settings/health" element={g(['settings.manage', 'accounting.view'], <Health />)} />
          <Route path="*" element={<div className="card p-10 text-center text-sm text-ink-600">Page not found.</div>} />
        </Route>
      </Routes>
    </Suspense>
  );
}
