-- Phase 7: complaints, browser push for the customer app, and what customers may change themselves.

CREATE SEQUENCE complaint_no_seq;
CREATE TABLE complaints (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE DEFAULT 'CMP-' || lpad(nextval('complaint_no_seq')::text, 4, '0'),
  customer_id text NOT NULL REFERENCES customers ON DELETE CASCADE,
  order_id text REFERENCES orders,
  city_id text REFERENCES cities,               -- of the order, or else of the default address
  category text NOT NULL CHECK (category IN ('Damaged item', 'Missing item', 'Not clean', 'Late', 'Payment', 'Something else')),
  status text NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Answered', 'Resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  CHECK ((status = 'Resolved') = (resolved_at IS NOT NULL))
);
CREATE INDEX complaints_customer ON complaints (customer_id, created_at DESC);
CREATE INDEX complaints_city ON complaints (city_id, created_at DESC);
CREATE TABLE complaint_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  complaint_id text NOT NULL REFERENCES complaints ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  by text NOT NULL,
  from_customer boolean NOT NULL,
  internal boolean NOT NULL DEFAULT false,      -- a note between staff, never shown to the customer
  text text NOT NULL,
  CHECK (NOT (internal AND from_customer))
);
CREATE INDEX complaint_messages_complaint ON complaint_messages (complaint_id, id);

-- A browser has its address in `token`, and these two keys to encrypt messages for it. A phone app has only the token.
ALTER TABLE push_devices ADD p256dh text, ADD auth text, ADD CHECK (num_nulls(p256dh, auth) <> 1);

-- Customers see the price of each item in a quotation. The Owner can show only the total instead.
ALTER TABLE company_settings ADD show_item_prices boolean NOT NULL DEFAULT true;

INSERT INTO notification_rules (event, audience, template, fields, whatsapp, sort) VALUES
  ('Pickup time changed', 'Staff', 'The customer moved pickup {{pickup_id}} to {{slot}}. It needs a rider again.', '{pickup_id,slot}', false, 18),
  ('Delivery choice changed', 'Staff', 'The customer changed {{order_id}} to {{destination}}.', '{order_id,destination}', false, 19),
  ('Complaint received', 'Staff', '{{customer}} wrote about {{complaint_id}}: {{category}}.', '{customer,complaint_id,category}', false, 20),
  ('Complaint answered', 'Customer', 'We answered your complaint {{complaint_id}}.', '{complaint_id}', false, 21);
