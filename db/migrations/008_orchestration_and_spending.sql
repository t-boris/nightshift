-- Owner limits and the queue (F19, F21), API rates, budgets and subscriptions (F28, F29, F30).
ALTER TABLE device ADD COLUMN slots int NOT NULL DEFAULT 1 CHECK (slots BETWEEN 1 AND 8);
ALTER TABLE device ADD COLUMN hours_from time;
ALTER TABLE device ADD COLUMN hours_to time;
ALTER TABLE device ADD COLUMN hours_zone text;
ALTER TABLE device ADD COLUMN allowed_agents text[];
ALTER TABLE device ADD COLUMN paused boolean NOT NULL DEFAULT false;
-- Slots are counted by the dispatcher while it holds the device row.
DROP INDEX attempt_single_slot;
CREATE INDEX attempt_open_device ON attempt (device_id) WHERE state = 'open';

ALTER TABLE task ADD COLUMN priority int NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 2);
ALTER TABLE task ADD COLUMN fallback_agents text[] NOT NULL DEFAULT '{}';
ALTER TABLE attempt ADD COLUMN reason text;
ALTER TABLE attempt ADD COLUMN cost jsonb;

-- USD per million units. A row is never changed: a new price is a new row with its own date.
CREATE TABLE rate (
  id             text PRIMARY KEY,
  account_id     text REFERENCES account(id),
  provider       text NOT NULL,
  model          text NOT NULL,
  input          numeric NOT NULL,
  cache_read     numeric,
  cache_write    numeric,
  output         numeric NOT NULL,
  effective_from date NOT NULL,
  source         text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rate_model ON rate (model, effective_from);
INSERT INTO rate (id, provider, model, input, cache_read, cache_write, output, effective_from, source) VALUES
  ('rate_seed_gpt-6.3-astra', 'OpenAI', 'gpt-6.3-astra', 8, .4, NULL, 40, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-6.2-astra', 'OpenAI', 'gpt-6.2-astra', 8, .4, NULL, 40, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-6.2-sol', 'OpenAI', 'gpt-6.2-sol', 2, .1, NULL, 10, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-6.1-sol', 'OpenAI', 'gpt-6.1-sol', 2, .1, NULL, 10, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-6.1-terra', 'OpenAI', 'gpt-6.1-terra', 1, .05, NULL, 5, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-6-astra', 'OpenAI', 'gpt-6-astra', 10, 1, NULL, 50, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-6-sol', 'OpenAI', 'gpt-6-sol', 2, .2, NULL, 10, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-6-luna', 'OpenAI', 'gpt-6-luna', .1, .01, NULL, .5, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-5.6-sol', 'OpenAI', 'gpt-5.6-sol', 5, .5, NULL, 30, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-5.6-terra', 'OpenAI', 'gpt-5.6-terra', 2, .2, NULL, 12, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-5.6-luna', 'OpenAI', 'gpt-5.6-luna', .2, .02, NULL, 1.2, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-5.5', 'OpenAI', 'gpt-5.5', 5, .5, NULL, 30, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-5.5-pro', 'OpenAI', 'gpt-5.5-pro', 30, NULL, NULL, 180, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-5.4', 'OpenAI', 'gpt-5.4', 2.5, .25, NULL, 15, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-5.4-pro', 'OpenAI', 'gpt-5.4-pro', 30, NULL, NULL, 180, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-5.4-mini', 'OpenAI', 'gpt-5.4-mini', .75, .075, NULL, 4.5, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-5.4-nano', 'OpenAI', 'gpt-5.4-nano', .2, .02, NULL, 1.25, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-5.3-codex', 'OpenAI', 'gpt-5.3-codex', 1.75, .175, NULL, 14, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-5.2', 'OpenAI', 'gpt-5.2', 1.75, .175, NULL, 14, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-5.2-pro', 'OpenAI', 'gpt-5.2-pro', 21, NULL, NULL, 168, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_gpt-5.1', 'OpenAI', 'gpt-5.1', 1.25, .125, NULL, 10, '2026-12-01', 'https://developers.openai.com/api/docs/pricing (read 2026-12-29)'),
  ('rate_seed_claude-fable-5-2', 'Anthropic', 'claude-fable-5-2', 8, .2, 10, 40, '2026-12-01', 'https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-29)'),
  ('rate_seed_claude-opus-5-6', 'Anthropic', 'claude-opus-5-6', 4, .2, 5, 20, '2026-12-01', 'https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-29)'),
  ('rate_seed_claude-opus-5', 'Anthropic', 'claude-opus-5', 5, .5, 6.25, 25, '2026-12-01', 'https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-29)'),
  ('rate_seed_claude-opus-4-8', 'Anthropic', 'claude-opus-4-8', 5, .5, 6.25, 25, '2026-12-01', 'https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-29)'),
  ('rate_seed_claude-opus-4-7', 'Anthropic', 'claude-opus-4-7', 5, .5, 6.25, 25, '2026-12-01', 'https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-29)'),
  ('rate_seed_claude-opus-4-6', 'Anthropic', 'claude-opus-4-6', 5, .5, 6.25, 25, '2026-12-01', 'https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-29)'),
  ('rate_seed_claude-sonnet-5-6', 'Anthropic', 'claude-sonnet-5-6', 2, .1, 2.5, 10, '2026-12-01', 'https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-29)'),
  ('rate_seed_claude-sonnet-5', 'Anthropic', 'claude-sonnet-5', 2, .2, 2.5, 10, '2026-12-01', 'https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-29)'),
  ('rate_seed_claude-sonnet-4-6', 'Anthropic', 'claude-sonnet-4-6', 3, .3, 3.75, 15, '2026-12-01', 'https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-29)'),
  ('rate_seed_claude-haiku-5-5', 'Anthropic', 'claude-haiku-5-5', .1, .01, .125, .5, '2026-12-01', 'https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-29)');

CREATE TABLE budget (
  id         text PRIMARY KEY,
  account_id text NOT NULL REFERENCES account(id),
  scope      text NOT NULL CHECK (scope IN ('task','run','day','project')),
  -- One task, run or folder. Empty means each of them, or the whole account for a day.
  scope_key  text,
  metric     text NOT NULL CHECK (metric IN ('usd','tokens','requests','seconds','repairs')),
  amount     numeric NOT NULL CHECK (amount >= 0),
  -- What is held for one step while its real use is not known yet.
  per_step   numeric NOT NULL CHECK (per_step >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz
);
CREATE TABLE reservation (
  budget_id  text NOT NULL REFERENCES budget(id),
  attempt_id text NOT NULL REFERENCES attempt(id),
  bucket     text NOT NULL,
  held       numeric NOT NULL,
  settled    numeric,
  unknown    boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (budget_id, attempt_id)
);
CREATE TABLE budget_entry (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  budget_id  text NOT NULL REFERENCES budget(id),
  attempt_id text,
  task_id    text,
  kind       text NOT NULL CHECK (kind IN ('reserve','settle','release','warn','refuse')),
  amount     numeric,
  note       text NOT NULL DEFAULT '',
  at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subscription (
  id          text PRIMARY KEY,
  account_id  text NOT NULL REFERENCES account(id),
  name        text NOT NULL,
  provider    text NOT NULL,
  monthly_usd numeric NOT NULL CHECK (monthly_usd >= 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  removed_at  timestamptz
);
-- How much of a month's use happened outside NightShift. Every version is kept.
CREATE TABLE subscription_correction (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  subscription_id text NOT NULL REFERENCES subscription(id),
  period          text NOT NULL,
  outside_percent numeric NOT NULL CHECK (outside_percent BETWEEN 0 AND 100),
  source          text NOT NULL CHECK (source IN ('owner','provider')),
  request_key     text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subscription_id, request_key)
);

-- When the account last read the official price pages completely.
CREATE TABLE rate_check (
  account_id text PRIMARY KEY REFERENCES account(id),
  checked_at timestamptz NOT NULL DEFAULT now()
);
