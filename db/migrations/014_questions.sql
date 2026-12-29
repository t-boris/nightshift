-- Agents may ask in their own words. The owner is told about every open question, also with the site closed.
ALTER TABLE approval ADD COLUMN answers jsonb;
ALTER TABLE approval ADD COLUMN announced_at timestamptz;
ALTER TABLE run_step ADD COLUMN announced_at timestamptz;
UPDATE approval SET announced_at = now();
UPDATE run_step SET announced_at = now() WHERE status = 'waiting';

-- The key pair that signs Web Push requests, made on first use.
CREATE TABLE push_key (
  id          integer PRIMARY KEY CHECK (id = 1),
  public_key  text NOT NULL,
  private_key text NOT NULL
);
CREATE TABLE push_subscription (
  endpoint   text PRIMARY KEY,
  account_id text NOT NULL REFERENCES account(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
