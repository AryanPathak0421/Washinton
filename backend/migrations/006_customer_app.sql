-- Phase 6: customer sign-in, online payments, push, rider location, backups, and time limits that count working hours only.

-- Codes and tokens are stored as hashes. A code also needs APP_KEY to be guessed from a leaked table.
CREATE TABLE customer_codes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mobile_key text NOT NULL,
  code_hash text NOT NULL,
  ip text NOT NULL,
  tries int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz
);
CREATE INDEX customer_codes_mobile ON customer_codes (mobile_key, id DESC);
CREATE INDEX customer_codes_ip ON customer_codes (ip, created_at);
-- A verified mobile that has no customer yet.
CREATE TABLE customer_signups (
  token_hash text PRIMARY KEY,
  mobile_key text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE TABLE customer_sessions (
  id text PRIMARY KEY DEFAULT new_id(),
  token_hash text NOT NULL UNIQUE,
  customer_id text NOT NULL REFERENCES customers ON DELETE CASCADE,
  device text NOT NULL,
  signed_in_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX customer_sessions_customer ON customer_sessions (customer_id) WHERE revoked_at IS NULL;

ALTER TABLE request_keys DROP CONSTRAINT request_keys_pkey;
ALTER TABLE request_keys ALTER employee_id DROP NOT NULL, ADD customer_id text REFERENCES customers ON DELETE CASCADE, ADD CHECK (num_nonnulls(employee_id, customer_id) = 1);
CREATE UNIQUE INDEX request_keys_once ON request_keys (COALESCE(employee_id, customer_id), request_id);

-- Optional: the exact point on the map, sent by the customer app.
ALTER TABLE addresses ADD lat double precision CHECK (lat BETWEEN -90 AND 90), ADD lng double precision CHECK (lng BETWEEN -180 AND 180), ADD CHECK (num_nulls(lat, lng) <> 1);
-- Only the latest position is kept, and it is removed when the rider goes off duty.
ALTER TABLE riders ADD lat double precision CHECK (lat BETWEEN -90 AND 90), ADD lng double precision CHECK (lng BETWEEN -180 AND 180), ADD located_at timestamptz, ADD CHECK (num_nulls(lat, lng, located_at) IN (0, 3));

CREATE TABLE push_devices (
  token text PRIMARY KEY,
  employee_id text REFERENCES employees ON DELETE CASCADE,
  customer_id text REFERENCES customers ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(employee_id, customer_id) = 1)
);
CREATE INDEX push_devices_employee ON push_devices (employee_id);
CREATE INDEX push_devices_customer ON push_devices (customer_id);
-- Set while a push is still to be sent.
ALTER TABLE notifications ADD push_next_at timestamptz, ADD push_tries int NOT NULL DEFAULT 0;
CREATE INDEX notifications_push ON notifications (push_next_at) WHERE push_next_at IS NOT NULL;

UPDATE notification_rules SET fields = '{order_id,amount,link}', template = CASE WHEN template = 'Your quotation for {{order_id}} is {{amount}}. Our team will contact you for your approval.' THEN 'Your quotation for {{order_id}} is {{amount}}. To approve it: {{link}}' ELSE template END WHERE event = 'Quotation sent';
UPDATE notification_rules SET fields = '{invoice_id,amount,link}', template = CASE WHEN template = 'Invoice {{invoice_id}} has {{amount}} due.' THEN 'Invoice {{invoice_id}} has {{amount}} due. To see or pay it: {{link}}' ELSE template END WHERE event = 'Payment reminder';
INSERT INTO notification_rules (event, audience, template, fields, whatsapp, sort) VALUES ('Online payment to check', 'Staff', '{{amount}} was paid online for {{invoice_id}}, but the invoice no longer needed it.', '{amount,invoice_id}', false, 15),
  ('Task assigned', 'Staff', '{{task}} is yours for {{slot}}.', '{task,slot}', false, 16),
  ('Quotation rejected', 'Staff', 'The quotation for {{order_id}} was rejected. Return the garments unprocessed.', '{order_id}', false, 17);

CREATE SEQUENCE online_payment_no_seq;
CREATE TABLE online_payments (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE DEFAULT 'ONL-' || lpad(nextval('online_payment_no_seq')::text, 4, '0'),
  invoice_id text NOT NULL REFERENCES invoices,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  gateway_order_id text NOT NULL UNIQUE,
  gateway_payment_id text UNIQUE,
  -- 'To check': the money arrived but the invoice did not need it any more. A person refunds it at the gateway, then marks it 'Settled'.
  status text NOT NULL DEFAULT 'Started' CHECK (status IN ('Started', 'Paid', 'To check', 'Settled')),
  payment_id text UNIQUE REFERENCES payments,
  note text NOT NULL DEFAULT '',
  settled_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  CHECK ((status = 'Started') = (gateway_payment_id IS NULL AND paid_at IS NULL)),
  CHECK ((status = 'Paid') = (payment_id IS NOT NULL)),
  CHECK ((status = 'Settled') = (note <> ''))
);
CREATE INDEX online_payments_invoice ON online_payments (invoice_id);
CREATE INDEX online_payments_started ON online_payments (created_at) WHERE status = 'Started';

CREATE TABLE backup_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  file text NOT NULL DEFAULT '',
  bytes bigint,
  status text NOT NULL DEFAULT 'Running' CHECK (status IN ('Running', 'Done', 'Failed')),
  restored_at timestamptz,                      -- when this file was restored into an empty database as a test
  error text NOT NULL DEFAULT ''
);

/*
 * The time that is `minutes` working minutes after `start_at` at one place. The clock stands still outside its hours and on holidays.
 * Own hours win over the city's, then the company's, as in closedReason(). Without any hours it never stops. Closing at 23:59 means midnight.
 */
CREATE FUNCTION working_due(place text, city text, start_at timestamptz, minutes int) RETURNS timestamptz LANGUAGE plpgsql STABLE AS $$
DECLARE d date := (start_at AT TIME ZONE 'Asia/Kolkata')::date; rest interval := make_interval(mins => minutes); h record; a timestamptz; b timestamptz;
BEGIN
  IF minutes IS NULL THEN RETURN NULL; END IF;
  FOR i IN 1..1500 LOOP
    IF NOT EXISTS (SELECT 1 FROM holidays x WHERE x.date = d AND (x.location_id = place OR x.city_id = city OR num_nonnulls(x.city_id, x.location_id) = 0)) THEN
      SELECT w.closed, w.open, w.close INTO h FROM working_hours w WHERE w.weekday = extract(isodow FROM d) AND (w.location_id = place OR w.city_id = city OR num_nonnulls(w.city_id, w.location_id) = 0) ORDER BY w.location_id IS NULL, w.city_id IS NULL LIMIT 1;
      IF NOT FOUND THEN RETURN greatest(start_at, d::timestamp AT TIME ZONE 'Asia/Kolkata') + rest; END IF;
      IF NOT h.closed THEN
        a := greatest(start_at, (d + h.open) AT TIME ZONE 'Asia/Kolkata');
        b := (CASE WHEN h.close >= '23:59' THEN (d + 1)::timestamp ELSE d + h.close END) AT TIME ZONE 'Asia/Kolkata';
        IF b > a THEN
          IF b - a >= rest THEN RETURN a + rest; END IF;
          rest := rest - (b - a);
        END IF;
      END IF;
    END IF;
    d := d + 1;
  END LOOP;
  -- Closed for years: fall back to the plain clock.
  RETURN start_at + make_interval(mins => minutes);
END $$;
