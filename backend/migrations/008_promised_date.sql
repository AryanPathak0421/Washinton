-- The promised date of an order is set when the customer approves the quotation. Empty days: staff set it themselves.
ALTER TABLE company_settings ADD promise_days int DEFAULT 3 CHECK (promise_days BETWEEN 1 AND 60);
-- True when the system set due_at. A date that staff typed is never replaced.
ALTER TABLE orders ADD due_auto boolean NOT NULL DEFAULT false;

-- Closing time of the n-th open day after start_at, at a place. Closed days and holidays do not count.
CREATE FUNCTION open_day_after(place text, city text, start_at timestamptz, days int) RETURNS timestamptz LANGUAGE plpgsql STABLE AS $$
DECLARE d date := (start_at AT TIME ZONE 'Asia/Kolkata')::date; rest int := days; h record;
BEGIN
  IF days IS NULL THEN RETURN NULL; END IF;
  FOR i IN 1..1500 LOOP
    d := d + 1;
    CONTINUE WHEN EXISTS (SELECT 1 FROM holidays x WHERE x.date = d AND (x.location_id = place OR x.city_id = city OR num_nonnulls(x.city_id, x.location_id) = 0));
    SELECT w.closed, w.close INTO h FROM working_hours w WHERE w.weekday = extract(isodow FROM d) AND (w.location_id = place OR w.city_id = city OR num_nonnulls(w.city_id, w.location_id) = 0) ORDER BY w.location_id IS NULL, w.city_id IS NULL LIMIT 1;
    CONTINUE WHEN FOUND AND h.closed;
    rest := rest - 1;
    IF rest = 0 THEN RETURN (d + COALESCE(h.close, time '18:00')) AT TIME ZONE 'Asia/Kolkata'; END IF;
  END LOOP;
  -- Closed for years: fall back to the plain calendar.
  RETURN start_at + make_interval(days => days);
END $$;
