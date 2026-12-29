-- Hosting and other operating expenses of a month, and the part of each that belongs to a project (F31).
-- This is money the owner paid, kept apart from the AI estimate: allocating it changes neither.
CREATE TABLE expense (
  id          text PRIMARY KEY,
  account_id  text NOT NULL REFERENCES account(id),
  period      text NOT NULL,
  name        text NOT NULL,
  usd         numeric NOT NULL CHECK (usd >= 0),
  shares      jsonb NOT NULL DEFAULT '[]',
  request_key text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  removed_at  timestamptz,
  UNIQUE (account_id, request_key)
);
