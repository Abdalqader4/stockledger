# StockLedger

A local retail application for one shop with a manager and sales clerks. Follow a product from supplier order through partial deliveries, checkout, customer returns and end-of-day reconciliation. Runs on one computer with Node.js and SQLite.

## Run on Windows

1. Use the existing Node.js 22.19.0 installation. No packages, build steps, network services or default passwords are required. Node prints an experimental warning for its SQLite module.
2. Double-click **Start.cmd** in the project folder or run `node server.mjs`. Keep the terminal open.
3. Visit [StockLedger](http://127.0.0.1:4173) on that same computer. The server accepts the exact loopback address. Stop with Ctrl+C.
4. **Complete first-time setup yourself on a trusted computer.** The first person to complete setup becomes the manager. Choose a unique password of 10–128 characters and keep it safe. There is no forgotten-password recovery.
5. Add products in Inventory, suppliers in Contacts and clerks in Settings. Use the Password button to change your own password. Sign out before handing over the computer.

Existing original-format ledgers are copied before upgrade. First launch creates or upgrades `data/ledger.sqlite`. No sample data is inserted. Read [Operations and recovery](OPERATIONS.md) before upgrading a real ledger.

## Workspaces

| Area | What it does |
| --- | --- |
| Overview | Today's net sales and gross profit, seven days of revenue, reorder alerts, pending orders and recent receipts |
| Inventory | Product catalog, low-stock filter, reasoned adjustments, physical counts with variance review, searchable movements and CSV exports |
| Purchasing | Multi-line supplier orders, partial deliveries, cancellation of outstanding quantities, incoming inventory and delivery values |
| Contacts | Supplier and customer directory, searchable contact details, order history and net customer spending |
| Checkout | Multi-product cart, walk-in or named customers, cash/card/transfer recording, stock and price validation |
| Sales | Receipt search and printing, partial returns and full voids with reasons |
| Reports | Inclusive date filters, net units, revenue, gross profit, margin, payment mix, delivery cost, current stock valuation and sales CSV |
| Settings | Catalog CSV preview and import, staff access, activity log, local backups and restore |

A **clerk** can check out, view sales and receipts, and view or add customers. A **manager** also controls pricing, costs, inventory, purchasing, contact edits, returns, voids, exports, staff and recovery. The server checks roles and excludes costs, profit and supplier records from clerk state. Clerks can see all customer details and sales history.

## Technical design

- Node HTTP serves a short allowlist of assets and a JSON API. `server.mjs` handles routing, loopback checks, request limits and response headers. No external scripts or fonts.
- `lib/accounts.mjs` owns staff, salted scrypt password hashes, in-memory sessions and permission checks. Sessions expire after 30 idle minutes on the server. Reloading the page requires a fresh login. Unsaved carts live in browser memory.
- `lib/store.mjs` manages database initialization, transactions, stock movements, sales, audit entries and exports. `lib/operations.mjs` implements supplier, customer, purchase, delivery, stocktake and return rules plus financial events.
- `schema.sql` preserves the original four tables. `operations.sql` adds linked version 2 records and indexes. Both use SQLite strict tables. Writes use parameterized values, foreign keys and immediate transactions. Sale and return tokens prevent repeating an identical submission.
- `lib/validation.mjs`, `lib/csv.mjs` and `lib/recovery.mjs` separate input rules, catalog parsing and recovery. The client uses HTML, CSS, JavaScript and SVG. `public/app.js` owns core screens and shared rendering. `public/workspace.js` covers access, purchasing, contacts and administration.

## Run the tests

From the project root with the same Node installation, run

```powershell
node --test --test-concurrency=1 tests/ledger.test.mjs tests/workflows.test.mjs tests/client.test.mjs
```

The tests use new databases under ignored `work/`, ephemeral loopback ports, synthetic records and runtime-generated credentials. They leave test files there for inspection. The client integration test executes real handlers and HTTP calls using a simulated document. It cannot verify browser layout, native input validation or actual printing.

## Fit and limits

Designed for a small catalog, a single stock location, whole units, one currency (USD) and a trusted local machine. The server loads full history for each state refresh. SQLite work and password hashing run synchronously. No background sync, automatic updates, live changes across tabs, multi-location transfers, fiscal invoicing, tax calculations, discounts, customer credit, supplier payments, payment processing or accounting integration. Do not expose this server to a network.

Before a pilot, check workflows with shop staff, test the target browser and printer, measure performance against realistic volume, rehearse recovery and review data protection, access controls and local receipt rules. Potential services include catalog onboarding, workflow customization and ongoing support. Demand and revenue are unverified.
