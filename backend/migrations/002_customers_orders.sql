-- Phase 2: customers, enquiries, pickups, orders, garments at inspection, and quotations.

CREATE SEQUENCE customer_no_seq;
CREATE SEQUENCE enquiry_no_seq;
CREATE SEQUENCE pickup_no_seq START 1001;
CREATE SEQUENCE order_no_seq START 1001;
CREATE SEQUENCE bag_no_seq START 1001;

CREATE TABLE customers (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE DEFAULT 'CUS-' || lpad(nextval('customer_no_seq')::text, 4, '0'),
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('Retail', 'B2B')),
  mobile text NOT NULL,
  -- The last ten digits, so "+91 98470 12345" and "9847012345" are the same person.
  mobile_key text NOT NULL GENERATED ALWAYS AS (right(regexp_replace(mobile, '\D', '', 'g'), 10)) STORED,
  alt_mobile text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  source text NOT NULL CHECK (source IN ('Customer PWA', 'Store Panel', 'Customer Care')),
  status text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Under review', 'Blacklisted')),
  flag_reason text NOT NULL DEFAULT '',
  whatsapp_consent boolean NOT NULL DEFAULT false,
  prepaid_balance numeric(12, 2) NOT NULL DEFAULT 0 CHECK (prepaid_balance >= 0),
  loyalty_points int NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'Active' OR flag_reason <> '')
);
CREATE UNIQUE INDEX customers_mobile_key ON customers (mobile_key);
CREATE TABLE b2b_accounts (
  customer_id text PRIMARY KEY REFERENCES customers ON DELETE CASCADE,
  gstin text NOT NULL DEFAULT '',
  contact_person text NOT NULL,
  credit_limit numeric(12, 2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
  payment_terms_days int NOT NULL DEFAULT 0 CHECK (payment_terms_days BETWEEN 0 AND 365),
  billing_cycle text NOT NULL DEFAULT 'Monthly' CHECK (billing_cycle IN ('Weekly', 'Fortnightly', 'Monthly'))
);
CREATE TABLE addresses (
  id text PRIMARY KEY DEFAULT new_id(),
  customer_id text NOT NULL REFERENCES customers,
  label text NOT NULL CHECK (label IN ('Home', 'Office', 'Gym', 'Other')),
  line text NOT NULL,
  locality text NOT NULL,
  pin pin_code NOT NULL,
  city_id text NOT NULL REFERENCES cities,
  is_default boolean NOT NULL,
  removed_at timestamptz,                       -- kept, because old pickups and orders point here
  CHECK (removed_at IS NULL OR NOT is_default),
  UNIQUE (id, customer_id)
);
CREATE INDEX addresses_customer ON addresses (customer_id);
CREATE UNIQUE INDEX addresses_one_default ON addresses (customer_id) WHERE is_default;

CREATE TABLE enquiries (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE DEFAULT 'ENQ-' || lpad(nextval('enquiry_no_seq')::text, 4, '0'),
  name text NOT NULL,
  mobile text NOT NULL,
  email text NOT NULL DEFAULT '',
  city_id text NOT NULL REFERENCES cities,
  locality text NOT NULL,
  pin pin_code NOT NULL,
  services text[] NOT NULL,
  source text NOT NULL CHECK (source IN ('Phone call', 'WhatsApp', 'Walk-in', 'Website', 'Referral')),
  status text NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'Follow-up', 'Converted', 'Closed')),
  notes text NOT NULL DEFAULT '',
  next_follow_up_at timestamptz,
  customer_id text REFERENCES customers,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'Converted') = (customer_id IS NOT NULL)),
  CHECK (next_follow_up_at IS NULL OR status = 'Follow-up')
);
CREATE INDEX enquiries_city ON enquiries (city_id, created_at DESC);
CREATE TABLE enquiry_follow_ups (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  enquiry_id text NOT NULL REFERENCES enquiries ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  by text NOT NULL,
  note text NOT NULL,
  next_at timestamptz
);
CREATE INDEX enquiry_follow_ups_enquiry ON enquiry_follow_ups (enquiry_id);

CREATE TABLE orders (
  id text PRIMARY KEY DEFAULT new_id(),
  number int NOT NULL UNIQUE,
  code text NOT NULL UNIQUE,
  customer_id text NOT NULL REFERENCES customers,
  city_id text NOT NULL REFERENCES cities,
  hub_id text NOT NULL,
  receiving_location_id text NOT NULL,
  intake text NOT NULL CHECK (intake IN ('Home Pickup', 'Hub Walk-in', 'Spoke Walk-in')),
  fulfilment text NOT NULL CHECK (fulfilment IN ('Home Delivery', 'Hub Collection', 'Spoke Collection')),
  delivery_address_id text,
  collection_location_id text,
  stage text NOT NULL CHECK (stage IN ('Received at Spoke', 'In Transit to Hub', 'Inspection', 'Awaiting Approval', 'In Production', 'Quality Control', 'Packing', 'Ready', 'Out for Delivery', 'Delivered', 'Returned Unprocessed', 'Cancelled')),
  services text[] NOT NULL CHECK (cardinality(services) > 0),
  garment_count int NOT NULL CHECK (garment_count > 0),   -- as counted at intake or inspection
  bag_count int NOT NULL CHECK (bag_count > 0),
  weight_kg numeric(8, 2) NOT NULL CHECK (weight_kg > 0),
  amount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  paid numeric(12, 2) NOT NULL DEFAULT 0 CHECK (paid >= 0),
  locality text NOT NULL,
  pin pin_code NOT NULL,
  due_at timestamptz,
  closed_at timestamptz,
  cancel_request text NOT NULL DEFAULT '',
  linked_order_id text REFERENCES orders,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (hub_id, city_id) REFERENCES locations (id, city_id),
  FOREIGN KEY (receiving_location_id, city_id) REFERENCES locations (id, city_id),
  FOREIGN KEY (collection_location_id, city_id) REFERENCES locations (id, city_id),
  FOREIGN KEY (delivery_address_id, customer_id) REFERENCES addresses (id, customer_id),
  CHECK ((fulfilment = 'Home Delivery') = (delivery_address_id IS NOT NULL)),
  CHECK ((fulfilment = 'Home Delivery') = (collection_location_id IS NULL)),
  CHECK ((stage IN ('Delivered', 'Returned Unprocessed', 'Cancelled')) = (closed_at IS NOT NULL))
);
CREATE INDEX orders_city ON orders (city_id, number DESC);
CREATE INDEX orders_customer ON orders (customer_id);
CREATE INDEX orders_open ON orders (hub_id, stage) WHERE closed_at IS NULL;

CREATE TABLE bags (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE DEFAULT 'BAG-' || nextval('bag_no_seq'),
  customer_id text NOT NULL REFERENCES customers,
  order_id text REFERENCES orders,              -- null until a pickup becomes an order
  city_id text NOT NULL,
  location_id text NOT NULL,
  physical_bags int NOT NULL CHECK (physical_bags > 0),
  weight_kg numeric(8, 2) NOT NULL CHECK (weight_kg > 0),
  status text NOT NULL CHECK (status IN ('Collected', 'At Spoke', 'In transit', 'Received at Hub', 'Emptied')),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (location_id, city_id) REFERENCES locations (id, city_id)
);
CREATE INDEX bags_order ON bags (order_id);

CREATE TABLE pickups (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE,
  customer_id text NOT NULL REFERENCES customers,
  address_id text NOT NULL,
  city_id text NOT NULL REFERENCES cities,
  hub_id text NOT NULL,
  spoke_id text,
  source text NOT NULL CHECK (source IN ('Customer PWA', 'Customer Care', 'Store Panel')),
  status text NOT NULL DEFAULT 'Requested' CHECK (status IN ('Requested', 'Assigned', 'On the way', 'Picked up', 'Handed over at Hub', 'Failed attempt', 'Cancelled')),
  services text[] NOT NULL CHECK (cardinality(services) > 0),
  scheduled_at timestamptz NOT NULL,
  rider_id text REFERENCES employees,
  order_id text UNIQUE REFERENCES orders,
  bag_id text UNIQUE REFERENCES bags,
  est_weight_kg numeric(8, 2),
  est_amount numeric(12, 2) CHECK (est_amount >= 0),
  received_bags int,                            -- last count at the Hub; differs from the bag's count on a mismatch
  fail_reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (address_id, customer_id) REFERENCES addresses (id, customer_id),
  FOREIGN KEY (hub_id, city_id) REFERENCES locations (id, city_id),
  FOREIGN KEY (spoke_id, city_id) REFERENCES locations (id, city_id),
  CHECK (status NOT IN ('Assigned', 'On the way', 'Picked up', 'Handed over at Hub') OR rider_id IS NOT NULL),
  CHECK ((status IN ('Picked up', 'Handed over at Hub')) = (bag_id IS NOT NULL)),
  CHECK ((status = 'Handed over at Hub') = (order_id IS NOT NULL))
);
CREATE INDEX pickups_city ON pickups (city_id, scheduled_at DESC);
CREATE INDEX pickups_rider ON pickups (rider_id);
CREATE INDEX pickups_address ON pickups (address_id);

CREATE TABLE timeline_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pickup_id text REFERENCES pickups ON DELETE CASCADE,
  order_id text REFERENCES orders ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  title text NOT NULL,
  by text NOT NULL,
  note text NOT NULL DEFAULT '',
  internal boolean NOT NULL DEFAULT false,      -- never shown to the customer
  CHECK (num_nonnulls(pickup_id, order_id) = 1)
);
CREATE INDEX timeline_pickup ON timeline_events (pickup_id) WHERE pickup_id IS NOT NULL;
CREATE INDEX timeline_order ON timeline_events (order_id) WHERE order_id IS NOT NULL;

-- The production columns (batch, QC, packing) come with Phase 3.
CREATE TABLE garments (
  id text PRIMARY KEY DEFAULT new_id(),
  order_id text NOT NULL REFERENCES orders,
  number int NOT NULL,                          -- position in the order: 1, 2, 3
  code text UNIQUE,                             -- the QR label; null until the quotation is approved
  hub_id text NOT NULL,
  city_id text NOT NULL,
  type text NOT NULL DEFAULT 'Unspecified',
  colour text NOT NULL DEFAULT '',
  service text NOT NULL,
  weight_kg numeric(8, 2) NOT NULL CHECK (weight_kg > 0),
  stage text NOT NULL DEFAULT 'Inspection',
  stage_since timestamptz NOT NULL DEFAULT now(),
  condition text NOT NULL DEFAULT '',
  care_restriction text NOT NULL DEFAULT '',
  hold_reason text NOT NULL DEFAULT '',
  inspected boolean NOT NULL DEFAULT false,
  FOREIGN KEY (hub_id, city_id) REFERENCES locations (id, city_id),
  UNIQUE (order_id, number),
  CHECK ((stage = 'Held') = (hold_reason <> ''))
);
CREATE INDEX garments_stage ON garments (hub_id, stage);
CREATE TABLE garment_photos (
  id text PRIMARY KEY DEFAULT new_id(),
  garment_id text NOT NULL REFERENCES garments ON DELETE CASCADE,
  file text NOT NULL UNIQUE,
  mime text NOT NULL,
  taken_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX garment_photos_garment ON garment_photos (garment_id);

CREATE TABLE quotations (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE,
  order_id text NOT NULL REFERENCES orders,
  version int NOT NULL,
  status text NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Sent', 'Approved', 'Rejected', 'Superseded')),
  total numeric(12, 2) NOT NULL CHECK (total > 0),
  rider_estimate numeric(12, 2),
  change_reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  decided_at timestamptz,
  channel text CHECK (channel IN ('Customer PWA', 'Secure WhatsApp link', 'Customer Care (verbal)')),
  recorded_by text NOT NULL DEFAULT '',
  UNIQUE (order_id, version)
);
CREATE UNIQUE INDEX quotations_one_open ON quotations (order_id) WHERE status IN ('Draft', 'Sent');
CREATE UNIQUE INDEX quotations_one_approved ON quotations (order_id) WHERE status = 'Approved';
CREATE TABLE quotation_lines (
  quotation_id text NOT NULL REFERENCES quotations ON DELETE CASCADE,
  position int NOT NULL,
  garment text NOT NULL,
  service text NOT NULL,
  qty int NOT NULL CHECK (qty > 0),
  amount numeric(12, 2) NOT NULL CHECK (amount >= 0),   -- for the whole line
  PRIMARY KEY (quotation_id, position)
);

-- A phone on a weak network may send the same request twice. The second one gets the first one's record.
CREATE TABLE request_keys (
  employee_id text NOT NULL REFERENCES employees ON DELETE CASCADE,
  request_id uuid NOT NULL,
  record_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (employee_id, request_id)
);
