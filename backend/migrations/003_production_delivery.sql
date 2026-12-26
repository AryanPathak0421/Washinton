-- Phase 3: production floor, wash batches, transfers between Hub and Spokes, and delivery.

CREATE SEQUENCE batch_no_seq START 101;
CREATE SEQUENCE transfer_no_seq START 101;

CREATE TABLE machines (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('Washer', 'Dryer', 'Iron station', 'Dry-clean unit')),
  hub_id text NOT NULL,
  city_id text NOT NULL,
  capacity_kg numeric(8, 2) NOT NULL CHECK (capacity_kg > 0),
  maintenance boolean NOT NULL DEFAULT false,   -- "Running" is worked out from the running batch
  last_service_on date,
  FOREIGN KEY (hub_id, city_id) REFERENCES locations (id, city_id)
);

-- An extra section on the stage board. A garment inside it still counts as the standard stage it follows.
CREATE TABLE production_sections (
  id text PRIMARY KEY DEFAULT new_id(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 30),
  after text NOT NULL CHECK (after IN ('Sorting', 'Drying', 'Finishing / Ironing')),
  hub_id text REFERENCES locations,             -- null = every Hub
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX production_sections_name ON production_sections (lower(name));

CREATE TABLE batches (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE,
  hub_id text NOT NULL,
  city_id text NOT NULL,
  machine_id text REFERENCES machines,
  programme text NOT NULL,
  weight_kg numeric(8, 2) NOT NULL,
  status text NOT NULL DEFAULT 'Building' CHECK (status IN ('Building', 'Running', 'Completed', 'Cancelled')),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz,
  FOREIGN KEY (hub_id, city_id) REFERENCES locations (id, city_id)
);
CREATE UNIQUE INDEX batches_one_running ON batches (machine_id) WHERE status = 'Running';
CREATE TABLE batch_garments (
  batch_id text NOT NULL REFERENCES batches,
  garment_id text NOT NULL REFERENCES garments,
  PRIMARY KEY (batch_id, garment_id)
);

ALTER TABLE garments
  ADD batch_id text REFERENCES batches,         -- only while the batch is being built or running
  ADD section_id text REFERENCES production_sections,
  ADD qc_status text NOT NULL DEFAULT 'Pending' CHECK (qc_status IN ('Pending', 'Passed', 'Failed')),
  ADD qc_attempts int NOT NULL DEFAULT 0,
  ADD qc_reason text NOT NULL DEFAULT '',
  ADD pack_scanned boolean NOT NULL DEFAULT false,
  ADD qr_prints int NOT NULL DEFAULT 0,
  ADD CHECK (stage IN ('Inspection', 'Awaiting Approval', 'Held', 'Sorting', 'Washing', 'Drying', 'Finishing / Ironing', 'QC', 'Folding / Packing', 'Ready')),
  ADD CHECK ((code IS NULL) = (stage IN ('Inspection', 'Awaiting Approval', 'Held'))),
  ADD CHECK (section_id IS NULL OR stage IN ('Sorting', 'Drying', 'Finishing / Ironing')),
  ADD CHECK (batch_id IS NULL OR stage IN ('Sorting', 'Washing')),
  ADD CHECK (stage NOT IN ('Folding / Packing', 'Ready') OR qc_status = 'Passed'),
  ADD CHECK (stage <> 'Ready' OR pack_scanned);
CREATE INDEX garments_batch ON garments (batch_id) WHERE batch_id IS NOT NULL;
CREATE INDEX garments_section ON garments (section_id) WHERE section_id IS NOT NULL;

-- Who moved each garment, and when.
CREATE TABLE garment_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  garment_id text NOT NULL REFERENCES garments ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  title text NOT NULL,
  by text NOT NULL,
  note text NOT NULL DEFAULT ''
);
CREATE INDEX garment_events_garment ON garment_events (garment_id);

-- Where the garments are now. It changes only when a transfer is received.
ALTER TABLE orders ADD location_id text;
UPDATE orders SET location_id = CASE WHEN stage = 'Received at Spoke' THEN receiving_location_id ELSE hub_id END;
ALTER TABLE orders ALTER location_id SET NOT NULL, ADD FOREIGN KEY (location_id, city_id) REFERENCES locations (id, city_id);

CREATE TABLE transfers (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE DEFAULT 'TR-' || nextval('transfer_no_seq'),
  kind text NOT NULL CHECK (kind IN ('Spoke → Hub', 'Hub → Spoke')),
  from_id text NOT NULL,
  to_id text NOT NULL,
  city_id text NOT NULL,
  rider_id text NOT NULL REFERENCES employees,
  status text NOT NULL DEFAULT 'Scheduled' CHECK (status IN ('Scheduled', 'In transit', 'Arrived', 'Count mismatch', 'Completed', 'Cancelled')),
  expected_bags int NOT NULL CHECK (expected_bags > 0),
  received_bags int,
  scheduled_at timestamptz NOT NULL,
  sender_id text REFERENCES employees,
  dispatched_at timestamptz,
  receiver_id text REFERENCES employees,
  received_at timestamptz,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (from_id, city_id) REFERENCES locations (id, city_id),
  FOREIGN KEY (to_id, city_id) REFERENCES locations (id, city_id),
  CHECK (from_id <> to_id),
  CHECK (sender_id <> receiver_id AND sender_id <> rider_id AND receiver_id <> rider_id),
  CHECK ((status IN ('Scheduled', 'Cancelled')) = (sender_id IS NULL)),
  CHECK ((status = 'Completed') = (receiver_id IS NOT NULL))
);
CREATE INDEX transfers_city ON transfers (city_id, scheduled_at DESC);
CREATE TABLE transfer_orders (
  transfer_id text NOT NULL REFERENCES transfers,
  order_id text NOT NULL REFERENCES orders,
  packages int NOT NULL CHECK (packages > 0),
  open boolean NOT NULL DEFAULT true,           -- false once the transfer is completed or cancelled
  PRIMARY KEY (transfer_id, order_id)
);
CREATE UNIQUE INDEX transfer_orders_one_open ON transfer_orders (order_id) WHERE open;

-- One record per order, reused if the customer switches to collection and back.
CREATE TABLE deliveries (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE,
  order_id text NOT NULL UNIQUE REFERENCES orders,
  rider_id text REFERENCES employees,
  scheduled_at timestamptz,
  status text NOT NULL DEFAULT 'To schedule' CHECK (status IN ('To schedule', 'Scheduled', 'Out for delivery', 'Delivered', 'Failed attempt', 'Cancelled')),
  otp text,                                     -- encrypted; only while the delivery is on the road
  otp_by text REFERENCES employees,
  otp_tries int NOT NULL DEFAULT 0,
  received_by text NOT NULL DEFAULT '',
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status NOT IN ('Scheduled', 'Out for delivery', 'Delivered') OR (rider_id IS NOT NULL AND scheduled_at IS NOT NULL)),
  CHECK (otp IS NULL OR status = 'Out for delivery'),
  CHECK ((status = 'Delivered') = (delivered_at IS NOT NULL))
);
CREATE INDEX deliveries_rider ON deliveries (rider_id);
CREATE TABLE delivery_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  delivery_id text NOT NULL REFERENCES deliveries ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL,
  by text NOT NULL
);
CREATE INDEX delivery_attempts_delivery ON delivery_attempts (delivery_id);
