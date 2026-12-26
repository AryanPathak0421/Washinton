-- Banners on the first screen of the customer app. Staff with the Company settings permission manage them.
CREATE TABLE banners (
  id text PRIMARY KEY DEFAULT new_id(),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  -- Without a button text, the whole banner still opens its screen.
  button text NOT NULL DEFAULT '',
  colour text NOT NULL DEFAULT 'Blue' CHECK (colour IN ('Blue', 'Mint', 'Amber', 'Violet')),
  -- File name in the upload folder. It is random, so it also serves as the address of the picture.
  image text UNIQUE,
  show_text boolean NOT NULL DEFAULT true,
  -- The screen of the app that it opens. Empty: none.
  opens text NOT NULL DEFAULT '',
  city_id text REFERENCES cities ON DELETE CASCADE,
  starts_on date,
  ends_on date,
  active boolean NOT NULL DEFAULT true,
  position int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on)
);
CREATE INDEX banners_city ON banners (city_id);
