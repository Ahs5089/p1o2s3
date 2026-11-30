# Architecture & engineering decisions

## Decisions

| Decision | Choice | Why |
| --- | --- | --- |
| Language | TypeScript (strict) on client and server | One language for the team and shared types. Catches money/qty mix-ups at compile time. |
| Server | Node.js + Express, modular monolith | The domain is transactional and tightly coupled (sale ⇒ stock ⇒ ledger). One process with one DB transaction per document is simpler and safer than services. |
| Database (now) | SQLite through Node's built-in `node:sqlite`, WAL mode | Zero install on a shop PC, no native compile on Windows, ACID transactions. Fast enough for a single site. |
| Database (scale) | PostgreSQL 16, `NUMERIC(18,2)` money, tenant column + row-level security | Multi-branch cloud hosting and concurrent writers. SQL is kept portable (no SQLite-only features apart from `datetime()`). |
| Client | React 18 + Vite + Tailwind + TanStack Query | Fast POS interactions, cached lookups, small code-split bundles (POS chunk ≈ 42 KB). |
| Auth | Server-side sessions in the DB, scrypt hashes | Instant revocation (logout, password reset, deactivate). No token handling in the browser. |
| Validation | Zod at every route | One schema defines both the input contract and the error message. |

## Posting rules (the core of the system)

Every financial document calls `postJournal()` once, inside the same transaction as its stock movements. `postJournal` refuses entries that are unbalanced (to the paisa), that post to header accounts, or that use inactive accounts.

| Document | Debit | Credit |
| --- | --- | --- |
| POS sale / sale invoice | Cash/bank per method (net of change) · Customer AR (amount due) · Sales Discounts | Sales Revenue (gross) · Freight Income · GST Payable · AIT Payable |
| … cost side | COGS (qty × moving-average cost) | Inventory (or GDNI when invoiced from a challan) |
| Delivery challan | Goods Delivered Not Invoiced | Inventory |
| Sale return | Sale Returns · GST/AIT Payable (reversed) · Inventory (original cost) | Cash/bank or Customer AR (credit note) · COGS |
| GRN | Inventory | Goods Received Not Invoiced |
| Purchase invoice | GRNI | Vendor AP (+ Dr AP / Cr cash/bank if paid now) |
| Stock adjustment | Inventory or Inventory Adjustments (by sign) | the other one |
| Receipt / payment / expense voucher | Cash/bank · Vendor AP · Expense head | Customer AR · Cash/bank |
| Cancellation | Mirror image of the original entry. Stock returned at the original cost. |  |

Invariants checked by `GET /api/system/integrity` and the test suite:

1. Σ debits = Σ credits for every entry and for the whole ledger.
2. `stock.qty` = Σ `stock_movements.qty` for every product × godown.
3. Inventory GL balance = Σ movements × unit cost (within rounding).

## Stock costing

Moving average, kept to 4 decimals on `products.avg_cost`. It is updated on every receipt (GRN, opening stock, return at original cost). Outflows take the current average, which is frozen on the sale line (`sale_items.unit_cost`). That is why returns and cancellations restore stock at exactly the cost that left.

## Numbering

`doc_sequences` gives gap-free numbers per document type, branch and year: `POS-MO-2026-00042`. Each number is taken inside the saving transaction, so a failed save does not burn a number.

## Moving to PostgreSQL (phase 4)

1. Replace `server/db.ts` with a `pg` pool exposing the same `q.get/all/run` + `tx()` API (`tx` → `BEGIN … COMMIT` on one client, savepoints for nesting).
2. Port `schema.ts`: `INTEGER PRIMARY KEY` → `bigserial`, `REAL` money → `numeric(18,2)`, `datetime('now','localtime')` → `now()`.
3. Add `tenant_id` to every table plus RLS policies. Set `app.tenant` per request from the session.
4. Run the test suite against Postgres in CI.
