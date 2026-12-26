-- Phase 4: invoices, payments, prepaid balances, credit notes, refunds, expenses and cash.

CREATE SEQUENCE payment_no_seq;
CREATE SEQUENCE expense_no_seq;
CREATE SEQUENCE refund_no_seq;

-- Invoice and credit note numbers run without gaps inside each financial year, so they are counted here and not by a sequence.
CREATE TABLE document_counters (
  series text NOT NULL CHECK (series IN ('invoice', 'credit note')),
  year text NOT NULL,                           -- '2627' for April 2026 to March 2027
  last int NOT NULL,
  PRIMARY KEY (series, year)
);

CREATE TABLE invoices (
  id text PRIMARY KEY DEFAULT new_id(),
  code text UNIQUE,                             -- given when the invoice is issued
  kind text NOT NULL CHECK (kind IN ('Retail', 'B2B periodic')),
  state text NOT NULL DEFAULT 'Draft' CHECK (state IN ('Draft', 'Issued', 'Cancelled')),
  customer_id text NOT NULL REFERENCES customers,
  city_id text NOT NULL,
  location_id text NOT NULL,
  taxable numeric(12, 2) NOT NULL CHECK (taxable > 0),
  -- The rates on the day of issue. Null means no approved rate was set.
  cgst_rate numeric(5, 2),
  sgst_rate numeric(5, 2),
  cgst numeric(12, 2) NOT NULL DEFAULT 0,
  sgst numeric(12, 2) NOT NULL DEFAULT 0,
  total numeric(12, 2) NOT NULL GENERATED ALWAYS AS (taxable + cgst + sgst) STORED,
  paid numeric(12, 2) NOT NULL DEFAULT 0 CHECK (paid >= 0),
  refunded numeric(12, 2) NOT NULL DEFAULT 0 CHECK (refunded >= 0),
  credited numeric(12, 2) NOT NULL DEFAULT 0 CHECK (credited >= 0),
  -- Seller and buyer details as they were on the day of issue.
  seller jsonb,
  buyer jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  issued_at timestamptz,
  due_at timestamptz,
  FOREIGN KEY (location_id, city_id) REFERENCES locations (id, city_id),
  CHECK ((state = 'Issued') = (code IS NOT NULL AND issued_at IS NOT NULL AND due_at IS NOT NULL)),
  CHECK (refunded <= paid),
  CHECK (credited <= taxable + cgst + sgst),
  CHECK (state = 'Issued' OR (paid = 0 AND credited = 0))
);
CREATE INDEX invoices_city ON invoices (city_id, created_at DESC);
CREATE INDEX invoices_customer ON invoices (customer_id);
-- A retail invoice has one order. A B2B invoice has every order of its period.
CREATE TABLE invoice_orders (
  invoice_id text NOT NULL REFERENCES invoices,
  order_id text NOT NULL UNIQUE REFERENCES orders,
  amount numeric(12, 2) NOT NULL,
  PRIMARY KEY (invoice_id, order_id)
);

CREATE TABLE payments (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE DEFAULT 'RCT-' || lpad(nextval('payment_no_seq')::text, 4, '0'),
  invoice_id text NOT NULL REFERENCES invoices,
  customer_id text NOT NULL REFERENCES customers,
  city_id text NOT NULL,
  location_id text NOT NULL,
  rider_id text REFERENCES employees,           -- set when a rider holds the cash
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  received_by text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (location_id, city_id) REFERENCES locations (id, city_id)
);
CREATE INDEX payments_invoice ON payments (invoice_id);
CREATE INDEX payments_city ON payments (city_id, received_at DESC);
CREATE TABLE payment_splits (
  payment_id text NOT NULL REFERENCES payments,
  position int NOT NULL,
  method text NOT NULL CHECK (method IN ('Cash', 'UPI', 'Card', 'Online', 'Prepaid')),
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  ref text NOT NULL DEFAULT '',
  PRIMARY KEY (payment_id, position),
  CHECK (method IN ('Cash', 'Prepaid') OR ref <> '')
);

CREATE TABLE prepaid_txns (
  id text PRIMARY KEY DEFAULT new_id(),
  customer_id text NOT NULL REFERENCES customers,
  type text NOT NULL CHECK (type IN ('Top-up', 'Redeemed', 'Refund')),
  amount numeric(12, 2) NOT NULL,
  balance_after numeric(12, 2) NOT NULL CHECK (balance_after >= 0),
  method text NOT NULL DEFAULT '',
  ref text NOT NULL,
  by text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  CHECK ((type = 'Redeemed') = (amount < 0))
);
CREATE INDEX prepaid_txns_customer ON prepaid_txns (customer_id, at DESC);

CREATE TABLE expenses (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE DEFAULT 'EXP-' || lpad(nextval('expense_no_seq')::text, 4, '0'),
  city_id text NOT NULL,
  location_id text NOT NULL,
  category text NOT NULL,
  description text NOT NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  paid_from text NOT NULL CHECK (paid_from IN ('Cash', 'Bank')),
  bill_attached boolean NOT NULL,
  raised_by text NOT NULL REFERENCES employees,
  raised_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Awaiting Owner', 'Approved', 'Rejected')),
  decided_by text REFERENCES employees,
  decided_at timestamptz,
  decision_note text NOT NULL DEFAULT '',
  FOREIGN KEY (location_id, city_id) REFERENCES locations (id, city_id),
  CHECK ((status IN ('Approved', 'Rejected')) = (decided_by IS NOT NULL AND decided_at IS NOT NULL))
);
CREATE INDEX expenses_city ON expenses (city_id, raised_at DESC);

CREATE TABLE refunds (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE DEFAULT 'RF-' || lpad(nextval('refund_no_seq')::text, 4, '0'),
  order_id text NOT NULL REFERENCES orders,
  invoice_id text REFERENCES invoices,          -- set for refunds; compensation is not part of an invoice
  kind text NOT NULL CHECK (kind IN ('Refund', 'Compensation')),
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  reason text NOT NULL,
  raised_by text NOT NULL REFERENCES employees,
  raised_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'Awaiting Owner' CHECK (status IN ('Awaiting Owner', 'Approved', 'Rejected', 'Paid')),
  decided_by text REFERENCES employees,
  decision_note text NOT NULL DEFAULT '',
  method text CHECK (method IN ('Cash', 'UPI', 'Card', 'Online', 'Prepaid')),
  ref text NOT NULL DEFAULT '',
  paid_by text REFERENCES employees,
  paid_at timestamptz,
  CHECK ((kind = 'Refund') = (invoice_id IS NOT NULL)),
  CHECK ((status = 'Awaiting Owner') = (decided_by IS NULL)),
  CHECK ((status = 'Paid') = (method IS NOT NULL AND paid_by IS NOT NULL AND paid_at IS NOT NULL))
);
CREATE INDEX refunds_order ON refunds (order_id);
CREATE INDEX refunds_invoice ON refunds (invoice_id);

CREATE TABLE credit_notes (
  id text PRIMARY KEY DEFAULT new_id(),
  code text UNIQUE,                             -- given when the credit note is issued
  invoice_id text NOT NULL REFERENCES invoices,
  refund_id text UNIQUE REFERENCES refunds,
  -- The amount with tax, and its parts in the same proportion as on the invoice.
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  taxable numeric(12, 2) NOT NULL,
  cgst numeric(12, 2) NOT NULL,
  sgst numeric(12, 2) NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Issued', 'Cancelled')),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  issued_at timestamptz,
  CHECK (amount = taxable + cgst + sgst),
  CHECK ((status = 'Issued') = (code IS NOT NULL AND issued_at IS NOT NULL))
);
CREATE INDEX credit_notes_invoice ON credit_notes (invoice_id);

CREATE TABLE cash_closings (
  id text PRIMARY KEY DEFAULT new_id(),
  location_id text NOT NULL,
  city_id text NOT NULL,
  date date NOT NULL,
  opening numeric(12, 2) NOT NULL,
  receipts numeric(12, 2) NOT NULL,
  rider_cash numeric(12, 2) NOT NULL,
  expenses numeric(12, 2) NOT NULL,
  refunds numeric(12, 2) NOT NULL,
  transfers numeric(12, 2) NOT NULL CHECK (transfers >= 0),
  expected numeric(12, 2) NOT NULL GENERATED ALWAYS AS (opening + receipts + rider_cash - expenses - refunds - transfers) STORED,
  actual numeric(12, 2) NOT NULL CHECK (actual >= 0),
  note text NOT NULL DEFAULT '',
  closed_by text NOT NULL,
  closed_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (location_id, city_id) REFERENCES locations (id, city_id),
  CONSTRAINT cash_closings_one_per_day UNIQUE (location_id, date),
  CHECK (note <> '' OR actual = opening + receipts + rider_cash - expenses - refunds - transfers)
);
-- Every movement of cash in a drawer. The ones without a closing are still to be counted.
CREATE TABLE cash_entries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  location_id text NOT NULL REFERENCES locations,
  kind text NOT NULL CHECK (kind IN ('Receipt', 'Rider cash', 'Expense', 'Refund')),
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),   -- expenses and refunds go out, the others come in
  ref text NOT NULL,
  by text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  closing_id text REFERENCES cash_closings
);
CREATE INDEX cash_entries_open ON cash_entries (location_id) WHERE closing_id IS NULL;
CREATE INDEX cash_entries_closing ON cash_entries (closing_id);

-- Retail orders that were already Ready, or further, before invoices existed.
WITH made AS (
  INSERT INTO invoices (id, kind, customer_id, city_id, location_id, taxable)
  SELECT 'i-' || o.id, 'Retail', o.customer_id, o.city_id, o.hub_id, o.amount FROM orders o JOIN customers c ON c.id = o.customer_id
  WHERE c.type = 'Retail' AND o.stage IN ('Ready', 'Out for Delivery', 'Delivered') AND o.amount > 0 RETURNING id
)
INSERT INTO invoice_orders (invoice_id, order_id, amount) SELECT 'i-' || o.id, o.id, o.amount FROM orders o WHERE 'i-' || o.id IN (SELECT id FROM made);
