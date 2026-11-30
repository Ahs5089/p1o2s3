# Retail POS & Distribution ERP

A rebuild of the Ali Enterprises Zone / Lohana & Co. POS + distribution system. It has one ledger that always balances, moving-average stock costing and role-based access. TypeScript end to end.

> System analysis, requirements and roadmap: see the project doc *POS & Distribution ERP — System Analysis, Requirements & MVP Plan*. The repository's `docs/` folder holds the engineering notes.

## Run it (Windows)

1. Install **Node.js 22.13 or newer** (LTS) from <https://nodejs.org>.
2. Double-click **`start.bat`**. The first run installs packages and creates a demo database. It then opens <http://localhost:4000>.
3. Sign in with a demo account. The password for all of them is `Demo@12345`.

| Role | Email | Sees |
| --- | --- | --- |
| Owner | owner@demo.pk | Everything, all branches |
| Branch Manager | manager@demo.pk | Main Outlet: sales, purchasing, stock, accounts, reports |
| Cashier | cashier@demo.pk | POS only (own register, sales, returns) |
| Cashier | cashier.qa@demo.pk | POS at Qasimabad Outlet |
| Accountant | accountant@demo.pk | Vouchers, ledgers, statements, reports |

The demo data is invented: 2 branches, 3 godowns, 24 products, 9 customers, 4 vendors and 45 days of trading. Reset it at any time:

```bash
npm run seed -- --reset      # deletes data/pos.db and rebuilds the demo
```

To let other counters on the LAN use the server, run `set HOST=0.0.0.0` before `start.bat` and open `http://<server-ip>:4000` on each terminal.

## Share a demo link (free)

**Option A — from this PC, in 5 minutes (Cloudflare Quick Tunnel).** Install the connector once: `winget install --id Cloudflare.cloudflared`. Then double-click **`share-demo.bat`**. It starts the app and prints a public `https://….trycloudflare.com` link. Send that link to the client. It works only while this PC is on and both windows stay open. The link changes every time you start it. No account is needed.

**Option A2 — fixed link from this PC (Tailscale Funnel).** Install Tailscale once (`winget install --id Tailscale.Tailscale`) and sign in. Then double-click **`share-fixed-link.bat`**. The link looks like `https://<pc-name>.<your-tailnet>.ts.net` and stays the same across restarts and network changes. The app window must still be running for the link to work.

**Option B — always-on link (Render free web service).** Put this folder in a GitHub repository, then on render.com choose *New → Blueprint* and pick the repository. `render.yaml` holds all the settings. Free services sleep after 15 minutes without visitors and take about a minute to wake. The database is temporary, so it resets to fresh demo data whenever the service restarts or wakes. That suits a demo, but don't enter real data there.

**Option C — GitHub Codespaces (free with GitHub Student / Pro, no card).** Open the repository on GitHub, choose *Code → Codespaces → Create codespace on main*. The first start installs and builds (about 3 minutes); after that the app starts by itself and port 4000 is made public. The link is `https://<codespace-name>-4000.app.github.dev` and stays the same as long as you keep using the same codespace (start it again from github.com/codespaces; don't delete it). A codespace stops after a period of no activity (set "Default idle timeout" up to 240 minutes in GitHub settings → Codespaces), and data entered in it is kept between stops.

On a public link anyone who has it can sign in with the demo accounts shown on the login page. Share it only with the client, and stop it when the demo is over.

## Develop

```bash
npm install
npm run dev          # API on :4000 (tsx watch) + Vite on :5173 with /api proxy
npm test             # business-rule tests (ledger, stock, tax, returns, documents)
npm run typecheck    # strict TypeScript, client + server
npm run build        # dist/ (client) + dist-server/ (API)
npm start            # production server serving the built client
```

Environment variables (all optional):

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | 4000 | HTTP port |
| `HOST` | 127.0.0.1 | Bind address (`0.0.0.0` for LAN terminals) |
| `POS_DB_FILE` | `data/pos.db` | SQLite file |
| `APP_TZ` | Asia/Karachi | Business time zone for document dates |
| `TRUST_PROXY` | – | `1` when behind Nginx/HTTPS so secure cookies and client IPs work |

## What is in this release

| Area | Features |
| --- | --- |
| POS | Register open/close with expected cash and variance (Z-report). Barcode, search and category grid. Line and bill discounts, freight. Split payments with change from cash only. Walk-in vs registered customer, with udhaar only within the credit limit. Hold/recall bills. Stock-shortage godown transfer. 80 mm receipts in English and Urdu. Returns by receipt number, with cash refunds capped by the drawer. Mobile layout. Keyboard: F2 search, F4 pay, F8 hold, F9 recent. |
| Sales | Sale invoices (credit/cash/bank/split, GST + AIT per customer). Quotation → sale order → delivery challan → invoice, with statuses. A challan moves stock; its invoice does not move it again. Cancel-by-reversal. A4 invoices. |
| Purchasing | Vendors, purchase orders, GRN (from PO or direct, into a chosen godown), purchase invoices with optional payment. Purchase returns against a GRN: before the bill they lower the bill; after it they post a debit note, with an optional refund received. |
| Inventory | Products (EN/UR names, barcodes, retail/trade/purchase price, alerts, negative-stock rule). Categories and subcategories, brands, units. Stock by godown, stock ledger, audited adjustments, transfers. Code 128 barcode labels. Pack sizes: quantities keyed as cartons + loose pieces, shown on stock levels and prints. Product import from CSV or Excel (.xlsx) with column mapping, a row-by-row check and an all-or-nothing save. |
| Accounting | Auto chart of accounts with customer, vendor, bank and expense sub-ledgers. Every document posts a balanced journal: COGS at moving average, GRNI and GDNI clearing accounts. Receipt, payment, expense and journal vouchers. General ledger, trial balance, P&L, balance sheet. |
| Reports | Dashboard KPIs, daily sales, sales by category, product performance, tax register, receivables and payables aging (FIFO), register sessions. CSV export on every table, print on every report. |
| Admin | Store settings, tax rates, selling rules. Payment methods, branches and godowns. Users with branch assignment. Roles with a permission matrix. Append-only activity log. Live integrity checks. |

## Security

- Passwords hashed with scrypt. Server-side sessions with an httpOnly, SameSite=Lax cookie and a 12-hour sliding expiry.
- Sign-in is rate-limited. An account locks for 15 minutes after 5 failures.
- CSRF: every state-changing API call must carry `X-Requested-With`. Browsers cannot add it cross-site.
- Every API route checks a permission on the server. Users locked to a branch cannot switch branch. Cashiers never receive cost prices.
- Zod validation on every input. Parameterised SQL only. JSON errors without stack traces. Helmet CSP, frame-deny and nosniff headers.
- Posted documents are never edited or deleted. They are cancelled with a reversing entry and a reason, and the activity log records it.

## Project layout

```
server/
  db.ts, schema.ts        SQLite (node:sqlite), transactions with savepoints
  services/               posting · stock · sales · purchasing · documents · inventory · vouchers · masters
  routes/                 REST endpoints (thin: validate → service)
  lib/                    auth/http, permissions, numbering, audit, money/time
  seed.ts                 demo data through the real services
src/
  pages/                  React screens by module
  components/             design system (ui.tsx), layout, line-item editor
  lib/                    API client, auth context, formatters, pricing mirror, Code 128
tests/                    node:test suite for business rules
docs/                     architecture and decisions
```
