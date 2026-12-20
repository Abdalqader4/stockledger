CREATE TABLE IF NOT EXISTS contacts(
 id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('customer','supplier')),
 name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE TABLE IF NOT EXISTS details(
 sale INTEGER PRIMARY KEY REFERENCES sales, customer INTEGER REFERENCES contacts,
 payment TEXT NOT NULL CHECK(payment IN ('Cash','Card','Transfer')), operator TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS purchases(
 id INTEGER PRIMARY KEY, supplier INTEGER NOT NULL REFERENCES contacts, reference TEXT NOT NULL COLLATE NOCASE,
 time TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('Open','Partial','Received','Cancelled')),
 UNIQUE(supplier,reference)
) STRICT;
CREATE TABLE IF NOT EXISTS purchase_lines(
 purchase INTEGER REFERENCES purchases, product INTEGER REFERENCES products,
 cost INTEGER NOT NULL CHECK(cost>=0), qty INTEGER NOT NULL CHECK(qty>0),
 received INTEGER NOT NULL DEFAULT 0 CHECK(received BETWEEN 0 AND qty), PRIMARY KEY(purchase,product)
) STRICT;
CREATE TABLE IF NOT EXISTS deliveries(
 id INTEGER PRIMARY KEY, purchase INTEGER NOT NULL, product INTEGER NOT NULL,
 qty INTEGER NOT NULL CHECK(qty>0), time TEXT NOT NULL, day TEXT NOT NULL,
 FOREIGN KEY(purchase,product) REFERENCES purchase_lines
) STRICT;
CREATE TABLE IF NOT EXISTS refunds(
 id INTEGER PRIMARY KEY, sale INTEGER NOT NULL, product INTEGER NOT NULL,
 qty INTEGER NOT NULL CHECK(qty>0), time TEXT NOT NULL, day TEXT NOT NULL, reason TEXT NOT NULL,
 token TEXT UNIQUE NOT NULL, FOREIGN KEY(sale,product) REFERENCES lines
) STRICT;
CREATE TABLE IF NOT EXISTS staff(
 username TEXT PRIMARY KEY COLLATE NOCASE, role TEXT NOT NULL CHECK(role IN ('manager','clerk')),
 salt TEXT NOT NULL, digest TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE TABLE IF NOT EXISTS audit(
 id INTEGER PRIMARY KEY, time TEXT NOT NULL, operator TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS movements_product ON movements(product,id);
CREATE INDEX IF NOT EXISTS refunds_sale ON refunds(sale,product);
CREATE INDEX IF NOT EXISTS sales_day ON sales(day);
PRAGMA user_version=2;
