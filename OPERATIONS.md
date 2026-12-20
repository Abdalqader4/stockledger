# Operations and recovery

## Walk through a shop day

Use fictional data in a clean copy of the application for training. Keep it separate from the live data folder.

1. **Inventory** — Add a notebook with SKU NB-1, category Paper, opening count 0, minimum 3, cost $2 and price $5. SKUs are unique, case-insensitive and up to 24 letters, digits, periods, hyphens or underscores. Start with a letter or digit.
2. **Contacts** — Create a supplier and a customer. Phone and email are optional. Store only details needed for the shop. Contact edits change the displayed name on linked history.
3. **Purchasing** — Create an order for 10 notebooks at $2.50 using a unique reference for this supplier. The order adds no stock. Open Details and receive 6. The order becomes Partial. Expect 6 in stock, 4 inbound and $15 received. Each receipt replaces the current catalog unit cost with the last delivery cost. Cancel remaining units only if no further delivery is expected.
4. **Checkout** — Add 3 notebooks, review the cart, choose the customer and payment method. Collect the $15 externally before recording payment. Keep card details out of the app. Print the receipt if needed. Stock is now 3 and the product is flagged low.
5. **Sales** — Open the receipt and return one sellable notebook with a reason. Pay back $5 separately. Stock rises to 4. For damaged returns, separately remove the damaged units using a reasoned adjustment. A void is for a complete mistaken sale and is blocked once any return exists.
6. **Reports** — For the same day expect one sale, $10 net revenue, $5 gross profit and 50% gross margin. Current stock at cost is $10. Completing the remaining delivery adds 4 units and $10 to received value.
7. **Inventory** — Filter the list, choose Stocktake, enter actual shelf counts and review the differences before applying. Blank entries are skipped. A stale balance or product version rejects the entire batch. Adjust is for individual signed changes such as losses or corrections. Search movements by SKU, reason or receipt.
8. **Settings** — Check the activity log and create a backup. Sign out. Sign back in as a clerk to verify that the manager tools are unavailable.

Refresh before starting work, after midnight or after another operator makes changes. Use a single server process. If a network request is interrupted, inspect receipts, orders or stock movements before retrying. A new cart has a new token.

## Reporting rules

- Dates use the server's local business day. Reports start at month to date. Press Apply dates before exporting. Receipt timestamps display in browser local time. Movement CSV uses UTC.
- Each sale line stores its SKU, product name, price and cost at checkout. Money is stored in integer cents. A return creates negative units, revenue and gross profit on the return day using the original prices. Return-only days can be negative. A void removes the original sale from all periods and restores the full quantity.
- Gross profit equals net sales less net recorded cost of goods. Margin is shown only for positive revenue. Current stock value uses current unit costs regardless of report dates. Last delivery cost is a simplified estimate. Freight, taxes, overhead and inventory write-offs are excluded from gross profit. There is no FIFO or weighted-average calculation.
- Product reports group by product ID. Movement history displays the current catalog name. Payment breakdown counts return transactions separately. Delivery cost tracks received goods and says nothing about supplier payment.
- Stock limits are 0–1,000,000 units per product. A checkout or purchase order accepts up to 100 distinct lines of up to 10,000 units each. Unit cost and price are capped at $999,999.99. Price must be positive. Stocktakes accept 1–100 products. Very large aggregate values can exceed JavaScript safe integer precision.

## Import and export

Settings → Import catalog accepts UTF-8 CSV with this exact header and order.

```csv
SKU,Product,Category,Stock,Minimum,Cost USD,Price USD
NB-1,"Notebook, lined",Paper,0,3,2.50,5.00
```

Use whole counts, plain decimal amounts and one physical line per product. Double embedded quote marks. Maximum 500 products and 200,000 characters, subject to the request size limit. The preview validates the full batch inside a transaction that is rolled back. It displays the first five products. Confirming validates again and saves all rows together. Existing SKUs and duplicates reject the batch. Import only adds products.

Exports are saved in `data/exports/`. Inventory uses active catalog filters. Movement and purchase exports include all records. Sales export includes signed sale and return lines for the applied dates. Use text format for SKUs when opening spreadsheets. Formula-like text is prefixed with an apostrophe. CSV is not a backup.

## Upgrade, backup and restore

- Close any old server first. Preserve an independent copy before moving a real shop to a new version. Opening an existing unversioned ledger saves a `before-upgrade-*.sqlite` snapshot inside data before applying the additive schema in a transaction. Original receipts have no assigned customer or payment details. The old format has no staff. Create the first manager locally.
- Create backup in Settings writes a consistent SQLite snapshot under `data/backups/`. It includes business records and password hashes. Local copies are unencrypted and cannot protect against drive failure. Protect access to the project folder, test copies and exports. Plan independent protected backups for real use.
- Close other tabs. Only restore trusted matching version 2 files created by this app. Choose a timestamp in Settings, check the file name and type RESTORE. A safety snapshot of the current ledger is made first. The app checks SQLite integrity, foreign keys and business table definitions, then replaces the business tables in a transaction. Stock must equal the sum of movements for each product. Failure during replacement rolls back the transaction.
- In-app restore keeps current staff credentials and revokes sessions. Sign back in and verify receipts, open orders and balances. To undo, select the safety snapshot created immediately before the replacement. The latest 200 changes appear in Settings. Restoring also rewinds business activity history and records a restore event.
- For a machine recovery drill, use an isolated source copy with the server stopped. Copy a trusted full snapshot into an empty data folder as `ledger.sqlite`. This file-level recovery also restores staff hashes from that snapshot. An original-format copy upgrades at startup. Never combine sidecar files from different database copies.

## Before a real pilot

Test at narrow phone and desktop widths, tab through dialogs, check horizontal table scrolling, enter invalid quantities, print a long receipt, and compare exports with a manual tally. Verify staff handoff and login expiry. Expired sessions are rejected at the next request, so already rendered details may remain visible. Sign out and lock the workstation when leaving. Application roles cannot prevent direct access by someone who controls the files. The activity log is for operations and is editable by anyone with database access.
