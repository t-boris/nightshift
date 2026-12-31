-- Resolve project defaults at submission, and keep the executor's launch report separate from the request.
ALTER TABLE task ADD COLUMN worker_settings jsonb NOT NULL DEFAULT '{}';
ALTER TABLE run ADD COLUMN worker_defaults jsonb NOT NULL DEFAULT '{}';
ALTER TABLE attempt ADD COLUMN launch jsonb;
ALTER TABLE run_step ADD COLUMN attempt_id text REFERENCES attempt(id) ON DELETE SET NULL;
