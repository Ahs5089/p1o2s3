/**
 * Database schema (SQLite). Money columns are REAL rounded to 2 dp by the
 * service layer; quantities are REAL rounded to 3 dp. Production target is
 * PostgreSQL with NUMERIC(18,2) — see docs/03-database.md.
 *
 * Stock on hand is cached in `stock` and always written in the same
 * transaction as the `stock_movements` row that explains it.
 * Party balances are never stored — they are derived from `journal_lines`.
 */
export const SCHEMA_SQL = /* sql */ `
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS branches (
  id         INTEGER PRIMARY KEY,
  code       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  phone      TEXT,
  address    TEXT,
  is_main    INTEGER NOT NULL DEFAULT 0,
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS warehouses (
  id        INTEGER PRIMARY KEY,
  branch_id INTEGER NOT NULL REFERENCES branches(id),
  name      TEXT NOT NULL,
  is_main   INTEGER NOT NULL DEFAULT 0,
  active    INTEGER NOT NULL DEFAULT 1,
  UNIQUE (branch_id, name)
);

CREATE TABLE IF NOT EXISTS roles (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  slug        TEXT NOT NULL UNIQUE,
  description TEXT,
  is_system   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id    INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission TEXT NOT NULL,
  PRIMARY KEY (role_id, permission)
);

CREATE TABLE IF NOT EXISTS users (
  id             INTEGER PRIMARY KEY,
  name           TEXT NOT NULL,
  email          TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash  TEXT NOT NULL,
  role_id        INTEGER NOT NULL REFERENCES roles(id),
  branch_id      INTEGER REFERENCES branches(id),
  active         INTEGER NOT NULL DEFAULT 1,
  failed_logins  INTEGER NOT NULL DEFAULT 0,
  locked_until   TEXT,
  last_login_at  TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id  INTEGER NOT NULL REFERENCES branches(id),
  expires_at TEXT NOT NULL,
  ip         TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS doc_sequences (
  doc_type  TEXT NOT NULL,
  branch_id INTEGER NOT NULL,
  year      INTEGER NOT NULL,
  next_no   INTEGER NOT NULL,
  PRIMARY KEY (doc_type, branch_id, year)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER,
  branch_id  INTEGER,
  action     TEXT NOT NULL,
  entity     TEXT,
  entity_id  INTEGER,
  summary    TEXT,
  data       TEXT,
  ip         TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE INDEX IF NOT EXISTS ix_audit_created ON audit_log(created_at);

-- ───────────── Catalog ─────────────
CREATE TABLE IF NOT EXISTS categories (
  id        INTEGER PRIMARY KEY,
  name      TEXT NOT NULL,
  parent_id INTEGER REFERENCES categories(id),
  active    INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS brands (
  id     INTEGER PRIMARY KEY,
  name   TEXT NOT NULL UNIQUE COLLATE NOCASE,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS uoms (
  id     INTEGER PRIMARY KEY,
  name   TEXT NOT NULL UNIQUE COLLATE NOCASE,
  symbol TEXT NOT NULL
);

-- ───────────── Accounting core ─────────────
CREATE TABLE IF NOT EXISTS accounts (
  id          INTEGER PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL CHECK (type IN ('asset','liability','equity','revenue','expense')),
  parent_id   INTEGER REFERENCES accounts(id),
  is_postable INTEGER NOT NULL DEFAULT 1,
  system_key  TEXT UNIQUE,
  active      INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS products (
  id              INTEGER PRIMARY KEY,
  sku             TEXT NOT NULL UNIQUE COLLATE NOCASE,
  barcode         TEXT UNIQUE,
  name            TEXT NOT NULL,
  name_ur         TEXT,
  category_id     INTEGER REFERENCES categories(id),
  subcategory_id  INTEGER REFERENCES categories(id),
  brand_id        INTEGER REFERENCES brands(id),
  uom_id          INTEGER REFERENCES uoms(id),
  pack_size       REAL NOT NULL DEFAULT 1,
  retail_price    REAL NOT NULL DEFAULT 0,
  trade_price     REAL NOT NULL DEFAULT 0,
  purchase_price  REAL NOT NULL DEFAULT 0,
  avg_cost        REAL NOT NULL DEFAULT 0,
  discount        REAL NOT NULL DEFAULT 0,
  discount_type   TEXT NOT NULL DEFAULT 'fixed' CHECK (discount_type IN ('fixed','percent')),
  alert_qty       REAL NOT NULL DEFAULT 0,
  show_on_pos     INTEGER NOT NULL DEFAULT 1,
  allow_negative  INTEGER NOT NULL DEFAULT 0,
  active          INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE INDEX IF NOT EXISTS ix_products_name ON products(name);

CREATE TABLE IF NOT EXISTS stock (
  product_id   INTEGER NOT NULL REFERENCES products(id),
  warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
  qty          REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, warehouse_id)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id            INTEGER PRIMARY KEY,
  product_id    INTEGER NOT NULL REFERENCES products(id),
  warehouse_id  INTEGER NOT NULL REFERENCES warehouses(id),
  qty           REAL NOT NULL,
  unit_cost     REAL NOT NULL DEFAULT 0,
  balance_after REAL NOT NULL,
  ref_type      TEXT NOT NULL,
  ref_id        INTEGER,
  ref_no        TEXT,
  note          TEXT,
  user_id       INTEGER,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_sm_product ON stock_movements(product_id, created_at);

-- ───────────── Parties ─────────────
CREATE TABLE IF NOT EXISTS customers (
  id              INTEGER PRIMARY KEY,
  code            TEXT UNIQUE,
  name            TEXT NOT NULL,
  phone           TEXT,
  email           TEXT,
  contact_person  TEXT,
  cnic            TEXT,
  address         TEXT,
  city            TEXT,
  credit_limit    REAL NOT NULL DEFAULT 0,
  opening_balance REAL NOT NULL DEFAULT 0,
  gst_status      TEXT NOT NULL DEFAULT 'none' CHECK (gst_status IN ('none','registered','unregistered')),
  filer_status    TEXT NOT NULL DEFAULT 'none' CHECK (filer_status IN ('none','filer','non_filer')),
  account_id      INTEGER NOT NULL REFERENCES accounts(id),
  active          INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS vendors (
  id              INTEGER PRIMARY KEY,
  code            TEXT UNIQUE,
  name            TEXT NOT NULL,
  phone           TEXT,
  email           TEXT,
  contact_person  TEXT,
  address         TEXT,
  city            TEXT,
  opening_balance REAL NOT NULL DEFAULT 0,
  account_id      INTEGER NOT NULL REFERENCES accounts(id),
  active          INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS payment_methods (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  code       TEXT NOT NULL UNIQUE,
  kind       TEXT NOT NULL CHECK (kind IN ('cash','bank','wallet','card')),
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  active     INTEGER NOT NULL DEFAULT 1,
  sort       INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id          INTEGER PRIMARY KEY,
  entry_no    TEXT NOT NULL UNIQUE,
  date        TEXT NOT NULL,
  branch_id   INTEGER REFERENCES branches(id),
  narration   TEXT,
  source_type TEXT,
  source_id   INTEGER,
  source_no   TEXT,
  is_system   INTEGER NOT NULL DEFAULT 1,
  reversal_of INTEGER REFERENCES journal_entries(id),
  created_by  INTEGER,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE INDEX IF NOT EXISTS ix_je_date ON journal_entries(date);

CREATE TABLE IF NOT EXISTS journal_lines (
  id         INTEGER PRIMARY KEY,
  entry_id   INTEGER NOT NULL REFERENCES journal_entries(id),
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  debit      REAL NOT NULL DEFAULT 0,
  credit     REAL NOT NULL DEFAULT 0,
  memo       TEXT,
  CHECK (debit >= 0 AND credit >= 0 AND NOT (debit > 0 AND credit > 0))
);
CREATE INDEX IF NOT EXISTS ix_jl_account ON journal_lines(account_id);
CREATE INDEX IF NOT EXISTS ix_jl_entry ON journal_lines(entry_id);

-- ───────────── Sales ─────────────
CREATE TABLE IF NOT EXISTS register_sessions (
  id            INTEGER PRIMARY KEY,
  branch_id     INTEGER NOT NULL REFERENCES branches(id),
  user_id       INTEGER NOT NULL REFERENCES users(id),
  opened_at     TEXT NOT NULL,
  opening_cash  REAL NOT NULL,
  closed_at     TEXT,
  counted_cash  REAL,
  expected_cash REAL,
  variance      REAL,
  notes         TEXT,
  status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed'))
);

CREATE TABLE IF NOT EXISTS sales (
  id               INTEGER PRIMARY KEY,
  sale_no          TEXT NOT NULL UNIQUE,
  channel          TEXT NOT NULL CHECK (channel IN ('pos','invoice')),
  branch_id        INTEGER NOT NULL REFERENCES branches(id),
  warehouse_id     INTEGER NOT NULL REFERENCES warehouses(id),
  customer_id      INTEGER REFERENCES customers(id),
  customer_name    TEXT,
  date             TEXT NOT NULL,
  due_date         TEXT,
  subtotal         REAL NOT NULL,
  item_discount    REAL NOT NULL DEFAULT 0,
  bill_discount    REAL NOT NULL DEFAULT 0,
  freight          REAL NOT NULL DEFAULT 0,
  tax_total        REAL NOT NULL DEFAULT 0,
  ait_total        REAL NOT NULL DEFAULT 0,
  total            REAL NOT NULL,
  paid             REAL NOT NULL DEFAULT 0,
  change_given     REAL NOT NULL DEFAULT 0,
  due              REAL NOT NULL DEFAULT 0,
  returned_total   REAL NOT NULL DEFAULT 0,
  cogs_total       REAL NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted','cancelled')),
  session_id       INTEGER REFERENCES register_sessions(id),
  user_id          INTEGER NOT NULL REFERENCES users(id),
  notes            TEXT,
  print_lang       TEXT NOT NULL DEFAULT 'en',
  journal_entry_id INTEGER REFERENCES journal_entries(id),
  challan_id       INTEGER,
  cancel_reason    TEXT,
  cancelled_at     TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE INDEX IF NOT EXISTS ix_sales_date ON sales(date);
CREATE INDEX IF NOT EXISTS ix_sales_customer ON sales(customer_id);

CREATE TABLE IF NOT EXISTS sale_items (
  id           INTEGER PRIMARY KEY,
  sale_id      INTEGER NOT NULL REFERENCES sales(id),
  product_id   INTEGER NOT NULL REFERENCES products(id),
  qty          REAL NOT NULL,
  unit_price   REAL NOT NULL,
  discount     REAL NOT NULL DEFAULT 0,
  tax_rate     REAL NOT NULL DEFAULT 0,
  tax_amount   REAL NOT NULL DEFAULT 0,
  ait_rate     REAL NOT NULL DEFAULT 0,
  ait_amount   REAL NOT NULL DEFAULT 0,
  line_total   REAL NOT NULL,
  net_unit     REAL NOT NULL,
  tax_unit     REAL NOT NULL DEFAULT 0,
  unit_cost    REAL NOT NULL DEFAULT 0,
  returned_qty REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_si_sale ON sale_items(sale_id);

CREATE TABLE IF NOT EXISTS sale_payments (
  id                INTEGER PRIMARY KEY,
  sale_id           INTEGER NOT NULL REFERENCES sales(id),
  payment_method_id INTEGER NOT NULL REFERENCES payment_methods(id),
  amount            REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS sale_returns (
  id                INTEGER PRIMARY KEY,
  return_no         TEXT NOT NULL UNIQUE,
  sale_id           INTEGER NOT NULL REFERENCES sales(id),
  branch_id         INTEGER NOT NULL REFERENCES branches(id),
  date              TEXT NOT NULL,
  refund_mode       TEXT NOT NULL CHECK (refund_mode IN ('method','credit_note')),
  payment_method_id INTEGER REFERENCES payment_methods(id),
  total             REAL NOT NULL,
  reason            TEXT,
  session_id        INTEGER REFERENCES register_sessions(id),
  user_id           INTEGER NOT NULL REFERENCES users(id),
  journal_entry_id  INTEGER REFERENCES journal_entries(id),
  created_at        TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS sale_return_items (
  id           INTEGER PRIMARY KEY,
  return_id    INTEGER NOT NULL REFERENCES sale_returns(id),
  sale_item_id INTEGER NOT NULL REFERENCES sale_items(id),
  product_id   INTEGER NOT NULL REFERENCES products(id),
  qty          REAL NOT NULL,
  amount       REAL NOT NULL,
  unit_cost    REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS held_bills (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  branch_id  INTEGER NOT NULL REFERENCES branches(id),
  label      TEXT NOT NULL,
  data       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- ───────────── Purchasing ─────────────
CREATE TABLE IF NOT EXISTS purchase_orders (
  id            INTEGER PRIMARY KEY,
  po_no         TEXT NOT NULL UNIQUE,
  vendor_id     INTEGER NOT NULL REFERENCES vendors(id),
  branch_id     INTEGER NOT NULL REFERENCES branches(id),
  date          TEXT NOT NULL,
  expected_date TEXT,
  status        TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('draft','sent','partial','received','cancelled')),
  notes         TEXT,
  total         REAL NOT NULL DEFAULT 0,
  user_id       INTEGER NOT NULL REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  id           INTEGER PRIMARY KEY,
  po_id        INTEGER NOT NULL REFERENCES purchase_orders(id),
  product_id   INTEGER NOT NULL REFERENCES products(id),
  qty          REAL NOT NULL,
  unit_cost    REAL NOT NULL,
  received_qty REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS grns (
  id                INTEGER PRIMARY KEY,
  grn_no            TEXT NOT NULL UNIQUE,
  po_id             INTEGER REFERENCES purchase_orders(id),
  vendor_id         INTEGER NOT NULL REFERENCES vendors(id),
  branch_id         INTEGER NOT NULL REFERENCES branches(id),
  warehouse_id      INTEGER NOT NULL REFERENCES warehouses(id),
  date              TEXT NOT NULL,
  vendor_invoice_no TEXT,
  notes             TEXT,
  total             REAL NOT NULL DEFAULT 0,
  status            TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received','invoiced')),
  user_id           INTEGER NOT NULL REFERENCES users(id),
  journal_entry_id  INTEGER REFERENCES journal_entries(id),
  created_at        TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS grn_items (
  id         INTEGER PRIMARY KEY,
  grn_id     INTEGER NOT NULL REFERENCES grns(id),
  po_item_id INTEGER REFERENCES purchase_order_items(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty        REAL NOT NULL,
  unit_cost  REAL NOT NULL,
  returned_qty REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS purchase_invoices (
  id                INTEGER PRIMARY KEY,
  pi_no             TEXT NOT NULL UNIQUE,
  grn_id            INTEGER NOT NULL UNIQUE REFERENCES grns(id),
  vendor_id         INTEGER NOT NULL REFERENCES vendors(id),
  branch_id         INTEGER NOT NULL REFERENCES branches(id),
  date              TEXT NOT NULL,
  due_date          TEXT,
  vendor_ref        TEXT,
  total             REAL NOT NULL,
  paid_now          REAL NOT NULL DEFAULT 0,
  payment_method_id INTEGER REFERENCES payment_methods(id),
  user_id           INTEGER NOT NULL REFERENCES users(id),
  journal_entry_id  INTEGER REFERENCES journal_entries(id),
  created_at        TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS purchase_returns (
  id                INTEGER PRIMARY KEY,
  pr_no             TEXT NOT NULL UNIQUE,
  grn_id            INTEGER NOT NULL REFERENCES grns(id),
  vendor_id         INTEGER NOT NULL REFERENCES vendors(id),
  branch_id         INTEGER NOT NULL REFERENCES branches(id),
  warehouse_id      INTEGER NOT NULL REFERENCES warehouses(id),
  date              TEXT NOT NULL,
  reason            TEXT,
  total             REAL NOT NULL,
  settled_against   TEXT NOT NULL CHECK (settled_against IN ('grni','payable')),
  refund_amount     REAL NOT NULL DEFAULT 0,
  refund_method_id  INTEGER REFERENCES payment_methods(id),
  user_id           INTEGER NOT NULL REFERENCES users(id),
  journal_entry_id  INTEGER REFERENCES journal_entries(id),
  created_at        TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS purchase_return_items (
  id          INTEGER PRIMARY KEY,
  return_id   INTEGER NOT NULL REFERENCES purchase_returns(id),
  grn_item_id INTEGER NOT NULL REFERENCES grn_items(id),
  product_id  INTEGER NOT NULL REFERENCES products(id),
  qty         REAL NOT NULL CHECK (qty > 0),
  unit_cost   REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pr_grn ON purchase_returns(grn_id);

-- ───────────── Stock control ─────────────
CREATE TABLE IF NOT EXISTS stock_transfers (
  id                INTEGER PRIMARY KEY,
  transfer_no       TEXT NOT NULL UNIQUE,
  from_warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
  to_warehouse_id   INTEGER NOT NULL REFERENCES warehouses(id),
  date              TEXT NOT NULL,
  notes             TEXT,
  user_id           INTEGER NOT NULL REFERENCES users(id),
  created_at        TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS stock_transfer_items (
  id          INTEGER PRIMARY KEY,
  transfer_id INTEGER NOT NULL REFERENCES stock_transfers(id),
  product_id  INTEGER NOT NULL REFERENCES products(id),
  qty         REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS stock_adjustments (
  id               INTEGER PRIMARY KEY,
  adj_no           TEXT NOT NULL UNIQUE,
  branch_id        INTEGER NOT NULL REFERENCES branches(id),
  warehouse_id     INTEGER NOT NULL REFERENCES warehouses(id),
  date             TEXT NOT NULL,
  reason           TEXT NOT NULL,
  notes            TEXT,
  value            REAL NOT NULL DEFAULT 0,
  user_id          INTEGER NOT NULL REFERENCES users(id),
  journal_entry_id INTEGER REFERENCES journal_entries(id),
  created_at       TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS stock_adjustment_items (
  id            INTEGER PRIMARY KEY,
  adjustment_id INTEGER NOT NULL REFERENCES stock_adjustments(id),
  product_id    INTEGER NOT NULL REFERENCES products(id),
  qty_change    REAL NOT NULL,
  unit_cost     REAL NOT NULL
);

-- ───────────── Quotations, sale orders, delivery challans ─────────────
CREATE TABLE IF NOT EXISTS sales_docs (
  id               INTEGER PRIMARY KEY,
  doc_no           TEXT NOT NULL UNIQUE,
  kind             TEXT NOT NULL CHECK (kind IN ('quotation','order','challan')),
  branch_id        INTEGER NOT NULL REFERENCES branches(id),
  warehouse_id     INTEGER REFERENCES warehouses(id),
  customer_id      INTEGER NOT NULL REFERENCES customers(id),
  date             TEXT NOT NULL,
  valid_until      TEXT,
  status           TEXT NOT NULL,
  notes            TEXT,
  terms            TEXT,
  vehicle          TEXT,
  total            REAL NOT NULL DEFAULT 0,
  source_id        INTEGER REFERENCES sales_docs(id),
  sale_id          INTEGER REFERENCES sales(id),
  journal_entry_id INTEGER REFERENCES journal_entries(id),
  user_id          INTEGER NOT NULL REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE INDEX IF NOT EXISTS ix_docs_kind ON sales_docs(kind, branch_id, date);

CREATE TABLE IF NOT EXISTS sales_doc_items (
  id             INTEGER PRIMARY KEY,
  doc_id         INTEGER NOT NULL REFERENCES sales_docs(id),
  product_id     INTEGER NOT NULL REFERENCES products(id),
  qty            REAL NOT NULL,
  unit_price     REAL NOT NULL DEFAULT 0,
  discount_type  TEXT NOT NULL DEFAULT 'fixed',
  discount_value REAL NOT NULL DEFAULT 0,
  unit_cost      REAL NOT NULL DEFAULT 0
);

-- ───────────── Vouchers ─────────────
CREATE TABLE IF NOT EXISTS vouchers (
  id               INTEGER PRIMARY KEY,
  voucher_no       TEXT NOT NULL UNIQUE,
  type             TEXT NOT NULL CHECK (type IN ('receipt','payment','expense','journal')),
  date             TEXT NOT NULL,
  branch_id        INTEGER NOT NULL REFERENCES branches(id),
  party_type       TEXT CHECK (party_type IN ('customer','vendor')),
  party_id         INTEGER,
  payment_method_id INTEGER REFERENCES payment_methods(id),
  account_id       INTEGER REFERENCES accounts(id),
  amount           REAL NOT NULL,
  payee            TEXT,
  narration        TEXT,
  journal_entry_id INTEGER REFERENCES journal_entries(id),
  user_id          INTEGER NOT NULL REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
`;

/** Columns added after the first release; applied to existing databases on start-up. */
export const MIGRATIONS: { table: string; column: string; ddl: string }[] = [
  { table: 'grn_items', column: 'returned_qty', ddl: 'ALTER TABLE grn_items ADD COLUMN returned_qty REAL NOT NULL DEFAULT 0' },
];
