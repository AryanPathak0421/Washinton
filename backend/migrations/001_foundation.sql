-- Phase 1: locations, staff, access, company settings, sign-in and audit.
-- Money and rates are numeric. Every timestamp is stored in UTC (timestamptz).

CREATE FUNCTION new_id() RETURNS text LANGUAGE sql VOLATILE AS $$ SELECT gen_random_uuid()::text $$;
CREATE DOMAIN place_status AS text CHECK (VALUE IN ('Planned', 'Setup in Progress', 'Ready for Launch', 'Active', 'Temporarily Suspended', 'Closed'));
CREATE DOMAIN pin_code AS text CHECK (VALUE ~ '^[1-9][0-9]{5}$');

CREATE TABLE cities (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z]{2,5}$'),
  name text NOT NULL,
  state text NOT NULL,
  status place_status NOT NULL,
  manager_id text UNIQUE,                       -- one city per manager
  pins text[] NOT NULL DEFAULT '{}',
  launch_date date,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'Active' OR manager_id IS NOT NULL)
);
CREATE UNIQUE INDEX cities_name_key ON cities (lower(name));

CREATE TABLE locations (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('Hub', 'Spoke')),
  city_id text NOT NULL REFERENCES cities,
  status place_status NOT NULL,
  address text NOT NULL,
  locality text NOT NULL,
  pin pin_code NOT NULL,
  phone text NOT NULL,
  opened_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, city_id)
);
CREATE UNIQUE INDEX locations_one_hub_per_city ON locations (city_id) WHERE type = 'Hub';
CREATE INDEX locations_city ON locations (city_id);

CREATE TABLE roles (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  responsibility text NOT NULL,
  scope text NOT NULL CHECK (scope IN ('Company', 'Assigned city', 'Assigned location', 'Assigned tasks')),
  sort int NOT NULL
);
CREATE TABLE role_permissions (
  role_id text NOT NULL REFERENCES roles ON DELETE CASCADE,
  module text NOT NULL,
  action text NOT NULL CHECK (action IN ('view', 'create', 'edit', 'approve', 'delete', 'export')),
  PRIMARY KEY (role_id, module, action)
);

CREATE SEQUENCE employee_code_seq;
CREATE TABLE employees (
  id text PRIMARY KEY DEFAULT new_id(),
  code text NOT NULL UNIQUE DEFAULT 'EMP-' || lpad(nextval('employee_code_seq')::text, 3, '0'),
  name text NOT NULL,
  mobile text NOT NULL,
  email text NOT NULL,
  city_id text REFERENCES cities,               -- null = company-wide
  location_id text,                             -- null = every location in the city
  status text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Suspended', 'Deactivated')),
  joined_on date NOT NULL,
  last_active_at timestamptz,
  access_reviewed boolean NOT NULL DEFAULT true,
  password_hash text NOT NULL,
  must_change_password boolean NOT NULL DEFAULT true,
  mfa_secret text,                              -- encrypted with APP_KEY; null = MFA not set up
  mfa_last_step bigint,                         -- stops one code being used twice
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (location_id IS NULL OR city_id IS NOT NULL),
  FOREIGN KEY (location_id, city_id) REFERENCES locations (id, city_id)
);
CREATE UNIQUE INDEX employees_email_key ON employees (lower(email));
ALTER TABLE cities ADD FOREIGN KEY (manager_id) REFERENCES employees;

CREATE TABLE employee_roles (
  employee_id text NOT NULL REFERENCES employees ON DELETE CASCADE,
  role_id text NOT NULL REFERENCES roles,
  PRIMARY KEY (employee_id, role_id)
);
CREATE TABLE riders (
  employee_id text PRIMARY KEY REFERENCES employees ON DELETE CASCADE,
  vehicle text NOT NULL,
  on_duty boolean NOT NULL DEFAULT false,
  work_started_at timestamptz,
  cash_in_hand numeric(12, 2) NOT NULL DEFAULT 0 CHECK (cash_in_hand >= 0)
);

CREATE TABLE company_settings (
  id text PRIMARY KEY DEFAULT 'company' CHECK (id = 'company'),
  legal_name text NOT NULL,
  brand_name text NOT NULL,
  gstin text NOT NULL DEFAULT '',
  registered_state text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  support_phone text NOT NULL DEFAULT '',
  support_email text NOT NULL DEFAULT '',
  invoice_prefix text NOT NULL,
  credit_note_prefix text NOT NULL,
  -- Null until the business confirms them.
  expense_approval_limit numeric(12, 2) CHECK (expense_approval_limit >= 0),
  discount_approval_limit_pct numeric(5, 2) CHECK (discount_approval_limit_pct BETWEEN 0 AND 100),
  cgst_rate numeric(5, 2) CHECK (cgst_rate BETWEEN 0 AND 100),
  sgst_rate numeric(5, 2) CHECK (sgst_rate BETWEEN 0 AND 100),
  pickup_charge_policy text NOT NULL DEFAULT ''
);

-- Both place columns null = the company hours. A place without rows inherits: location, then city, then company.
CREATE TABLE working_hours (
  city_id text REFERENCES cities ON DELETE CASCADE,
  location_id text REFERENCES locations ON DELETE CASCADE,
  weekday int NOT NULL CHECK (weekday BETWEEN 1 AND 7),   -- 1 = Monday
  closed boolean NOT NULL,
  open time NOT NULL,
  close time NOT NULL,
  CHECK (num_nonnulls(city_id, location_id) <= 1),
  CHECK (closed OR open < close),
  UNIQUE NULLS NOT DISTINCT (city_id, location_id, weekday)
);
-- Both place columns null = every location.
CREATE TABLE holidays (
  id text PRIMARY KEY DEFAULT new_id(),
  name text NOT NULL,
  date date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('Holiday', 'Emergency closure')),
  city_id text REFERENCES cities ON DELETE CASCADE,
  location_id text REFERENCES locations ON DELETE CASCADE,
  reason text NOT NULL DEFAULT '',
  CHECK (num_nonnulls(city_id, location_id) <= 1),
  CHECK (kind <> 'Emergency closure' OR (num_nonnulls(city_id, location_id) = 1 AND reason <> ''))
);
CREATE INDEX holidays_date ON holidays (date);

-- Only the hash of a token is stored, so a leaked table cannot be used to sign in.
CREATE TABLE sessions (
  id text PRIMARY KEY DEFAULT new_id(),
  token_hash text NOT NULL UNIQUE,
  employee_id text NOT NULL REFERENCES employees ON DELETE CASCADE,
  device text NOT NULL,
  signed_in_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX sessions_employee ON sessions (employee_id) WHERE revoked_at IS NULL;
CREATE TABLE mfa_challenges (
  token_hash text PRIMARY KEY,
  employee_id text NOT NULL REFERENCES employees ON DELETE CASCADE,
  new_secret text,                              -- encrypted; set only while MFA is being set up
  attempts int NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL
);
CREATE TABLE login_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  employee_id text NOT NULL REFERENCES employees ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  result text NOT NULL CHECK (result IN ('Success', 'Wrong password', 'MFA failed')),
  device text NOT NULL
);
CREATE INDEX login_events_recent ON login_events (employee_id, at DESC);

CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor_id text REFERENCES employees,
  actor text NOT NULL,
  area text NOT NULL,
  action text NOT NULL,
  entity text NOT NULL,
  reason text NOT NULL DEFAULT '',
  before text NOT NULL DEFAULT '',
  after text NOT NULL DEFAULT '',
  city_id text REFERENCES cities
);
CREATE INDEX audit_logs_at ON audit_logs (at DESC);
CREATE FUNCTION audit_is_append_only() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Audit logs cannot be changed or deleted'; END $$;
CREATE TRIGGER audit_logs_locked BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_logs FOR EACH STATEMENT EXECUTE FUNCTION audit_is_append_only();
