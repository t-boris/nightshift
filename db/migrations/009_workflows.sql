-- Versioned workflow graphs and their runs (F53). A run keeps the version it started with.
CREATE TABLE workflow (
  id         text PRIMARY KEY,
  account_id text NOT NULL REFERENCES account(id),
  name       text NOT NULL,
  draft      jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE workflow_version (
  id           text PRIMARY KEY,
  workflow_id  text NOT NULL REFERENCES workflow(id),
  number       int NOT NULL,
  definition   jsonb NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workflow_id, number)
);
CREATE TABLE run (
  id            text PRIMARY KEY,
  number        bigint GENERATED ALWAYS AS IDENTITY,
  account_id    text NOT NULL REFERENCES account(id),
  request_key   text NOT NULL,
  version_id    text NOT NULL REFERENCES workflow_version(id),
  work_item_id  text NOT NULL REFERENCES work_item(id),
  repository_id text NOT NULL REFERENCES repository(id),
  priority      int NOT NULL DEFAULT 0,
  status        text NOT NULL DEFAULT 'running' CHECK (status IN ('running','succeeded','failed','stopped')),
  reason        text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  UNIQUE (account_id, request_key)
);
-- One execution of a step. A repair starts a new iteration and keeps the earlier one.
CREATE TABLE run_step (
  run_id      text NOT NULL REFERENCES run(id),
  step_id     text NOT NULL,
  iteration   int NOT NULL,
  current     boolean NOT NULL DEFAULT true,
  status      text NOT NULL CHECK (status IN ('active','waiting','passed','failed','skipped','stopped')),
  task_id     text REFERENCES task(id),
  output      text,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  PRIMARY KEY (run_id, step_id, iteration)
);
ALTER TABLE task ADD COLUMN run_id text REFERENCES run(id);
