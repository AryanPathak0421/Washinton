-- Banners show at the top of the first screen, or in the row "In the spotlight" further down.
ALTER TABLE banners
  ADD COLUMN place text NOT NULL DEFAULT 'Top' CHECK (place IN ('Top', 'Spotlight')),
  -- The colour around a picture. At the top, the whole head of the screen takes it.
  ADD COLUMN tint text CHECK (tint ~ '^#[0-9a-f]{6}$');
