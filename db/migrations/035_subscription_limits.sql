ALTER TABLE subscription ADD COLUMN IF NOT EXISTS plan_limit_at timestamptz;
ALTER TABLE subscription ADD COLUMN IF NOT EXISTS plan_reset_at timestamptz;

CREATE TABLE IF NOT EXISTS device_agent_billing (
  device_id text NOT NULL REFERENCES device(id),
  agent text NOT NULL,
  method text NOT NULL CHECK (method IN ('plan', 'api')),
  subscription_id text REFERENCES subscription(id),
  CHECK ((method = 'plan') = (subscription_id IS NOT NULL)),
  PRIMARY KEY (device_id, agent)
);

ALTER TABLE attempt ADD COLUMN IF NOT EXISTS billing_method text;
ALTER TABLE attempt ADD COLUMN IF NOT EXISTS subscription_id text REFERENCES subscription(id);

ALTER TABLE task ADD COLUMN IF NOT EXISTS plan_retry_subscription_id text REFERENCES subscription(id);

CREATE TABLE IF NOT EXISTS plan_limit_notice (
  id text PRIMARY KEY,
  subscription_id text NOT NULL REFERENCES subscription(id),
  account_id text NOT NULL REFERENCES account(id),
  task_id text NOT NULL REFERENCES task(id),
  observed_at timestamptz NOT NULL,
  announced_at timestamptz
);

CREATE INDEX IF NOT EXISTS pending_plan_limit_notice ON plan_limit_notice (account_id) WHERE announced_at IS NULL;
