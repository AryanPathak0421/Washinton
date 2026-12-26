-- Phase 5: stock and purchasing, notifications, time limits, and what the reports read.

CREATE SEQUENCE item_no_seq;
CREATE SEQUENCE supplier_no_seq;
CREATE SEQUENCE purchase_no_seq;
CREATE SEQUENCE receipt_no_seq;
CREATE SEQUENCE stock_request_no_seq;
CREATE SEQUENCE stock_movement_no_seq;
CREATE DOMAIN quantity AS numeric(12, 2);

CREATE TABLE items (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE DEFAULT 'ITM-' || lpad(nextval('item_no_seq')::text, 3, '0'),
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('Detergent', 'Chemical', 'Packaging', 'Consumable', 'Spare')),
  unit text NOT NULL,
  status text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive'))
);
CREATE UNIQUE INDEX items_name_key ON items (lower(name));

-- place_id is a location, or 'central' for Central Stores, which holds stock but serves no customers.
CREATE TABLE stock (
  item_id text NOT NULL REFERENCES items,
  place_id text NOT NULL,
  location_id text GENERATED ALWAYS AS (NULLIF(place_id, 'central')) STORED REFERENCES locations,
  qty quantity NOT NULL DEFAULT 0 CHECK (qty >= 0),
  min_qty quantity NOT NULL DEFAULT 0 CHECK (min_qty >= 0),
  unit_cost numeric(12, 4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),   -- average of what is in stock
  PRIMARY KEY (item_id, place_id)
);
CREATE INDEX stock_place ON stock (place_id);
CREATE TABLE stock_movements (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text NOT NULL UNIQUE DEFAULT 'MV-' || lpad(nextval('stock_movement_no_seq')::text, 4, '0'),
  item_id text NOT NULL REFERENCES items,
  place_id text NOT NULL,
  location_id text GENERATED ALWAYS AS (NULLIF(place_id, 'central')) STORED REFERENCES locations,
  type text NOT NULL CHECK (type IN ('Goods receipt', 'Transfer in', 'Transfer out', 'Consumption', 'Count correction', 'Damaged', 'Expired', 'Missing')),
  qty quantity NOT NULL CHECK (qty <> 0),
  unit_cost numeric(12, 4) NOT NULL,
  reason text NOT NULL,
  by text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_movements_at ON stock_movements (at DESC);

CREATE TABLE suppliers (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE DEFAULT 'SUP-' || lpad(nextval('supplier_no_seq')::text, 3, '0'),
  name text NOT NULL,
  contact text NOT NULL,
  mobile text NOT NULL,
  email text NOT NULL DEFAULT '',
  gstin text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT '',
  payable numeric(12, 2) NOT NULL DEFAULT 0 CHECK (payable >= 0),       -- goods received and not yet paid
  status text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive'))
);
CREATE UNIQUE INDEX suppliers_name_key ON suppliers (lower(name));
CREATE TABLE supplier_payments (
  id text PRIMARY KEY DEFAULT new_id(),
  supplier_id text NOT NULL REFERENCES suppliers,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  ref text NOT NULL,
  by text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX supplier_payments_supplier ON supplier_payments (supplier_id);

CREATE TABLE purchase_orders (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE DEFAULT 'PO-' || lpad(nextval('purchase_no_seq')::text, 4, '0'),
  supplier_id text NOT NULL REFERENCES suppliers,
  place_id text NOT NULL,
  location_id text GENERATED ALWAYS AS (NULLIF(place_id, 'central')) STORED REFERENCES locations,
  status text NOT NULL CHECK (status IN ('Draft', 'Ordered', 'Part received', 'Received', 'Cancelled')),
  expected_on date NOT NULL,
  emergency boolean NOT NULL DEFAULT false,
  reason text NOT NULL DEFAULT '',
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  ordered_at timestamptz,
  CHECK (NOT emergency OR (place_id <> 'central' AND reason <> ''))
);
CREATE TABLE purchase_lines (
  purchase_id text NOT NULL REFERENCES purchase_orders,
  item_id text NOT NULL REFERENCES items,
  qty quantity NOT NULL CHECK (qty > 0),
  unit_cost numeric(12, 2) NOT NULL CHECK (unit_cost >= 0),
  received quantity NOT NULL DEFAULT 0 CHECK (received BETWEEN 0 AND qty),
  PRIMARY KEY (purchase_id, item_id)
);
CREATE TABLE goods_receipts (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE DEFAULT 'GRN-' || lpad(nextval('receipt_no_seq')::text, 4, '0'),
  purchase_id text NOT NULL REFERENCES purchase_orders,
  supplier_invoice text NOT NULL CHECK (supplier_invoice <> ''),
  lines jsonb NOT NULL,                         -- [{ itemId, qty }]
  amount numeric(12, 2) NOT NULL,
  note text NOT NULL DEFAULT '',
  received_by text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX goods_receipts_purchase ON goods_receipts (purchase_id);

-- Central Stores supplies Hubs. A Hub supplies only its own Spokes.
CREATE TABLE stock_requests (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE,
  item_id text NOT NULL REFERENCES items,
  qty quantity NOT NULL CHECK (qty > 0),
  from_id text NOT NULL,
  from_location_id text GENERATED ALWAYS AS (NULLIF(from_id, 'central')) STORED REFERENCES locations,
  to_id text NOT NULL REFERENCES locations,
  status text NOT NULL DEFAULT 'Requested' CHECK (status IN ('Requested', 'Approved', 'Dispatched', 'Received', 'Rejected')),
  unit_cost numeric(12, 4),                     -- fixed when it leaves
  requested_by text NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  dispatched_at timestamptz,
  received_at timestamptz,
  note text NOT NULL DEFAULT '',
  decision_note text NOT NULL DEFAULT ''
);

-- fields: what the wording of this event may use, in double braces.
CREATE TABLE notification_rules (
  event text PRIMARY KEY,
  audience text NOT NULL CHECK (audience IN ('Staff', 'Customer')),
  template text NOT NULL,
  fields text[] NOT NULL,
  whatsapp boolean NOT NULL,
  push boolean NOT NULL DEFAULT true,           -- used once the mobile apps exist
  sort int NOT NULL
);
INSERT INTO notification_rules (event, audience, template, fields, whatsapp, sort) VALUES
  ('Pickup confirmed', 'Customer', 'Your pickup {{pickup_id}} is confirmed for {{slot}}.', '{pickup_id,slot}', true, 1),
  ('Quotation sent', 'Customer', 'Your quotation for {{order_id}} is {{amount}}. Our team will contact you for your approval.', '{order_id,amount}', true, 2),
  ('Order ready', 'Customer', 'Order {{order_id}} is ready.', '{order_id}', true, 3),
  ('Out for delivery', 'Customer', 'Order {{order_id}} is on the way. Share the OTP only when you receive it.', '{order_id}', true, 4),
  ('Delivery OTP', 'Customer', '{{otp}} is your delivery OTP. Share it only when you have received your order.', '{otp}', true, 5),
  ('Delivered', 'Customer', 'Order {{order_id}} has been handed over. Thank you.', '{order_id}', true, 6),
  ('Payment reminder', 'Customer', 'Invoice {{invoice_id}} has {{amount}} due.', '{invoice_id,amount}', true, 7),
  ('Approval required', 'Staff', '{{item}} is waiting for your decision.', '{item}', false, 8),
  ('Quotation approved', 'Staff', 'Order {{order_id}} is ready for QR labelling.', '{order_id}', false, 9),
  ('Low stock', 'Staff', '{{item}} is at its minimum level at {{location}}.', '{item,location}', false, 10),
  ('Failed pickup', 'Staff', 'Pickup {{pickup_id}} failed: {{reason}}.', '{pickup_id,reason}', false, 11),
  ('Failed delivery', 'Staff', 'Delivery attempt failed for {{order_id}}: {{reason}}.', '{order_id,reason}', false, 12),
  ('QC escalation', 'Staff', '{{garment_id}} failed QC twice.', '{garment_id}', false, 13),
  ('Transfer arrival', 'Staff', 'Transfer {{transfer_id}} is waiting for count and acknowledgement.', '{transfer_id}', false, 14);

CREATE TABLE notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event text NOT NULL REFERENCES notification_rules,
  employee_id text REFERENCES employees ON DELETE CASCADE,
  customer_id text REFERENCES customers ON DELETE CASCADE,
  city_id text REFERENCES cities,
  channel text NOT NULL CHECK (channel IN ('In-app', 'WhatsApp')),
  body text NOT NULL,                           -- an OTP is never written here
  link text NOT NULL,
  params text[] NOT NULL DEFAULT '{}',          -- the values, in the order the wording uses them
  secret text,                                  -- an encrypted OTP; removed once it is sent or given up
  -- 'Sent' means WhatsApp accepted it. 'Not sent' means no WhatsApp account was connected.
  status text NOT NULL CHECK (status IN ('Delivered', 'Queued', 'Retrying', 'Sent', 'Failed', 'Not sent')),
  tries int NOT NULL DEFAULT 0,
  next_try_at timestamptz,
  error text NOT NULL DEFAULT '',
  at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  CHECK (num_nonnulls(employee_id, customer_id) = 1),
  CHECK ((status IN ('Queued', 'Retrying')) = (next_try_at IS NOT NULL))
);
CREATE INDEX notifications_mine ON notifications (employee_id, id DESC) WHERE employee_id IS NOT NULL;
CREATE INDEX notifications_customer ON notifications (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX notifications_waiting ON notifications (next_try_at) WHERE next_try_at IS NOT NULL;

-- Null until the business confirms the limit. Work then counts as overdue only after its own scheduled or promised time.
CREATE TABLE sla_rules (
  stage text PRIMARY KEY,
  target_mins int CHECK (target_mins > 0),
  warning_mins int CHECK (warning_mins > 0),
  sort int NOT NULL,
  CHECK (warning_mins IS NULL OR (target_mins IS NOT NULL AND warning_mins < target_mins))
);
INSERT INTO sla_rules (stage, sort) SELECT s, n FROM unnest(ARRAY['Pickup', 'Hub inward', 'Inspection', 'Quotation approval', 'Production', 'QC', 'Packing', 'Ready for dispatch', 'Delivery', 'Spoke return']) WITH ORDINALITY AS t (s, n);

-- When the order entered its stage. The timeline cannot tell, because it also records other events.
ALTER TABLE orders ADD stage_since timestamptz;
UPDATE orders o SET stage_since = COALESCE((SELECT max(t.at) FROM timeline_events t WHERE t.order_id = o.id), o.created_at);
ALTER TABLE orders ALTER stage_since SET NOT NULL, ALTER stage_since SET DEFAULT now();
CREATE FUNCTION order_stage_changed() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.stage_since := now(); RETURN NEW; END $$;
CREATE TRIGGER orders_stage_since BEFORE UPDATE OF stage ON orders FOR EACH ROW WHEN (OLD.stage IS DISTINCT FROM NEW.stage) EXECUTE FUNCTION order_stage_changed();
CREATE INDEX orders_created ON orders (created_at);

-- What each approved order earned, without tax and after credit notes. orders.amount cannot be used: it includes GST once a retail invoice is issued.
CREATE VIEW order_revenue AS
  SELECT o.id AS order_id, CASE WHEN v.id IS NULL THEN o.amount ELSE round(x.amount - x.amount / v.taxable * COALESCE((SELECT sum(n.taxable) FROM credit_notes n WHERE n.invoice_id = v.id AND n.status = 'Issued'), 0), 2) END AS revenue
  FROM orders o LEFT JOIN invoice_orders x ON x.order_id = o.id LEFT JOIN invoices v ON v.id = x.invoice_id
  WHERE o.stage NOT IN ('Received at Spoke', 'In Transit to Hub', 'Inspection', 'Awaiting Approval', 'Returned Unprocessed', 'Cancelled');
