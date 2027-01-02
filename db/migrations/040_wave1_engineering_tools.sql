-- Wave 1 Step 5: Copilot Cockpit sequential plans & batches + durable feature workspaces,
-- project & task Discussions, End-to-End QA (F111), Files/Docs/Prototype/UI Preview (F111),
-- Environments & Deployment Verification (F110), and Desktop workspace sign-in requests.

-- 1. Desktop workspace explicit browser sign-in request (separate user session, never device pairing).
CREATE TABLE desktop_auth_request (
  id text PRIMARY KEY,
  secret_hash text NOT NULL,
  user_code text NOT NULL,
  account_id text REFERENCES account(id) ON DELETE CASCADE,
  approved_at timestamptz,
  claimed_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Durable feature workspace (one writable branch & worktree per feature/work item, single writer lease).
CREATE TABLE feature_workspace (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  project_repository_id text NOT NULL REFERENCES project_repository(id) ON DELETE CASCADE,
  feature_key text NOT NULL,
  feature_slug text NOT NULL,
  work_item_id text REFERENCES work_item(id) ON DELETE SET NULL,
  account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  device_id text NOT NULL REFERENCES device(id) ON DELETE CASCADE,
  repository_id text NOT NULL REFERENCES repository(id) ON DELETE CASCADE,
  branch text NOT NULL,
  worktree_path text,
  base_sha text,
  last_checkpoint_sha text,
  writer_task_id text REFERENCES task(id) ON DELETE SET NULL,
  writer_lease_generation integer NOT NULL DEFAULT 0,
  writer_locked_by text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'quarantined', 'released')),
  quarantine_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, project_repository_id, feature_key)
);

CREATE INDEX feature_workspace_project ON feature_workspace (project_id, status, updated_at DESC);

-- 3. Copilot Cockpit plans & sequential pilot batches (concurrency = 1, nested workflows, selective retry).
CREATE TABLE cockpit_plan (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  steps jsonb NOT NULL DEFAULT '[]',
  budget_usd numeric(12, 4),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX cockpit_plan_project ON cockpit_plan (project_id, updated_at DESC);

CREATE TABLE cockpit_batch (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  plan_id text REFERENCES cockpit_plan(id) ON DELETE SET NULL,
  plan_revision integer NOT NULL DEFAULT 1,
  account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  execution_account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  device_id text NOT NULL REFERENCES device(id) ON DELETE CASCADE,
  agent text NOT NULL DEFAULT 'codex',
  budget_usd numeric(12, 4),
  concurrency integer NOT NULL DEFAULT 1 CHECK (concurrency = 1),
  request_key text NOT NULL,
  request_hash text NOT NULL,
  frozen_plan jsonb NOT NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'paused', 'succeeded', 'failed', 'stopped')),
  reason text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, project_id, request_key)
);

CREATE INDEX cockpit_batch_project ON cockpit_batch (project_id, created_at DESC);
CREATE INDEX cockpit_batch_active ON cockpit_batch (status, created_at ASC) WHERE status = 'running';

CREATE TABLE cockpit_batch_step (
  id text PRIMARY KEY,
  batch_id text NOT NULL REFERENCES cockpit_batch(id) ON DELETE CASCADE,
  ordinal integer NOT NULL CHECK (ordinal >= 1),
  iteration integer NOT NULL DEFAULT 1 CHECK (iteration >= 1),
  current boolean NOT NULL DEFAULT true,
  plan_step_key text NOT NULL,
  title text NOT NULL,
  work_item_id text NOT NULL REFERENCES work_item(id) ON DELETE CASCADE,
  step_type text NOT NULL CHECK (step_type IN ('task', 'workflow')),
  workflow_id text REFERENCES workflow(id) ON DELETE SET NULL,
  workflow_version_id text REFERENCES workflow_version(id) ON DELETE SET NULL,
  workflow_version_number integer,
  dispatch_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'blocked', 'stopped', 'skipped')),
  reason text,
  task_id text REFERENCES task(id) ON DELETE SET NULL,
  child_run_id text REFERENCES run(id) ON DELETE SET NULL,
  feature_workspace_id text REFERENCES feature_workspace(id) ON DELETE SET NULL,
  output_sha text,
  prerequisite_keys text[] NOT NULL DEFAULT '{}',
  step_snapshot jsonb NOT NULL DEFAULT '{}',
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, ordinal, iteration)
);

CREATE UNIQUE INDEX cockpit_batch_step_active_item
  ON cockpit_batch_step (batch_id, plan_step_key)
  WHERE current = true;

CREATE INDEX cockpit_batch_step_lookup
  ON cockpit_batch_step (batch_id, ordinal, iteration);

-- 4. Project & task Discussions (threads, immutable messages, decisions/questions, idempotent work-item conversion).
CREATE TABLE discussion_thread (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  work_item_id text REFERENCES work_item(id) ON DELETE SET NULL,
  title text NOT NULL,
  scope text NOT NULL DEFAULT 'project',
  created_by text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX discussion_thread_project ON discussion_thread (project_id, updated_at DESC);
CREATE INDEX discussion_thread_item ON discussion_thread (work_item_id) WHERE work_item_id IS NOT NULL;

CREATE TABLE discussion_message (
  id text PRIMARY KEY,
  thread_id text NOT NULL REFERENCES discussion_thread(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  author_account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  body text NOT NULL,
  converted_work_item_id text REFERENCES work_item(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX discussion_message_thread ON discussion_message (thread_id, created_at ASC, id ASC);

CREATE TABLE discussion_item (
  id text PRIMARY KEY,
  thread_id text NOT NULL REFERENCES discussion_thread(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  message_id text REFERENCES discussion_message(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('decision', 'question', 'rejected')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  body text NOT NULL,
  resolution text,
  author_account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  resolved_by text REFERENCES account(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX discussion_item_thread ON discussion_item (thread_id, created_at ASC);

ALTER TABLE work_item
  ADD COLUMN IF NOT EXISTS source_discussion_message_id text UNIQUE REFERENCES discussion_message(id) ON DELETE SET NULL;

-- 5. Environments & Deployment Verification (F110: read-only probes, exact full SHA, smoke checks, bounded logs).
CREATE TABLE project_environment (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  project_repository_id text REFERENCES project_repository(id) ON DELETE SET NULL,
  account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'preview' CHECK (kind IN ('preview', 'staging', 'production')),
  base_url text NOT NULL,
  version_path text NOT NULL DEFAULT '/api/version',
  health_path text NOT NULL DEFAULT '/api/health',
  reader_device_id text NOT NULL REFERENCES device(id) ON DELETE CASCADE,
  expected_sha text,
  required_checks text[] NOT NULL DEFAULT ARRAY['version', 'health'],
  log_allowed boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, name)
);

CREATE INDEX project_environment_project ON project_environment (project_id, created_at ASC);

CREATE TABLE environment_observation (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  environment_id text NOT NULL REFERENCES project_environment(id) ON DELETE CASCADE,
  device_id text NOT NULL REFERENCES device(id) ON DELETE CASCADE,
  initiator_account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  work_item_id text REFERENCES work_item(id) ON DELETE SET NULL,
  task_id text REFERENCES task(id) ON DELETE SET NULL,
  expected_sha text,
  observed_sha text,
  served_revision text,
  comparison text NOT NULL DEFAULT 'unknownBoth' CHECK (comparison IN ('matched', 'mismatch', 'unknownExpected', 'unknownObserved', 'unknownBoth')),
  health_ready boolean,
  smoke_outcome text NOT NULL DEFAULT 'Unknown' CHECK (smoke_outcome IN ('Pass', 'Failed', 'Unknown')),
  smoke_summary text NOT NULL DEFAULT '',
  check_results jsonb NOT NULL DEFAULT '[]',
  logs text,
  include_logs boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  reason text,
  lease_id text,
  lease_expires_at timestamptz,
  observed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX env_observation_env ON environment_observation (environment_id, created_at DESC);
CREATE INDEX env_observation_queue ON environment_observation (device_id, status, created_at ASC) WHERE status IN ('queued', 'running');

-- 6. End-to-End QA (F111: versioned web & API scenarios, opt-in isolated browser, allowlist, step results, bug & Playwright export).
CREATE TABLE qa_scenario (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  work_item_id text REFERENCES work_item(id) ON DELETE SET NULL,
  project_repository_id text REFERENCES project_repository(id) ON DELETE SET NULL,
  account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('web', 'api')),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  target_url text NOT NULL,
  allowlist_origins text[] NOT NULL DEFAULT '{}',
  steps jsonb NOT NULL DEFAULT '[]',
  browser_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX qa_scenario_project ON qa_scenario (project_id, updated_at DESC);

CREATE TABLE qa_run (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  scenario_id text NOT NULL REFERENCES qa_scenario(id) ON DELETE CASCADE,
  scenario_version integer NOT NULL,
  work_item_id text REFERENCES work_item(id) ON DELETE SET NULL,
  device_id text NOT NULL REFERENCES device(id) ON DELETE CASCADE,
  initiator_account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  environment_id text REFERENCES project_environment(id) ON DELETE SET NULL,
  target_url text NOT NULL,
  allowlist_origins text[] NOT NULL DEFAULT '{}',
  expected_sha text,
  observed_sha text,
  request_key text NOT NULL,
  request_hash text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'passed', 'failed', 'blocked', 'cancelled')),
  reason text,
  browser_enabled boolean NOT NULL DEFAULT false,
  scenario_snapshot jsonb NOT NULL DEFAULT '{}',
  step_results jsonb NOT NULL DEFAULT '[]',
  summary jsonb NOT NULL DEFAULT '{}',
  linked_bug_item_id text REFERENCES work_item(id) ON DELETE SET NULL,
  lease_id text,
  lease_expires_at timestamptz,
  generation integer NOT NULL DEFAULT 0,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (initiator_account_id, project_id, request_key)
);

CREATE INDEX qa_run_project ON qa_run (project_id, created_at DESC);
CREATE INDEX qa_run_queue ON qa_run (device_id, status, created_at ASC) WHERE status IN ('queued', 'running');

-- 7. Permitted repository reads (Files & Docs by exact SHA), safe HTML Prototypes, and UI Preview snapshots.
CREATE TABLE repo_read_job (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  project_repository_id text NOT NULL REFERENCES project_repository(id) ON DELETE CASCADE,
  device_id text NOT NULL REFERENCES device(id) ON DELETE CASCADE,
  repository_id text NOT NULL REFERENCES repository(id) ON DELETE CASCADE,
  initiator_account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('tree', 'search', 'read_blob', 'preview_capture')),
  resolved_sha text NOT NULL,
  params jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'blocked')),
  reason text,
  result jsonb,
  lease_id text,
  lease_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX repo_read_job_queue ON repo_read_job (device_id, status, created_at ASC) WHERE status IN ('queued', 'running');

CREATE TABLE project_prototype (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  work_item_id text REFERENCES work_item(id) ON DELETE SET NULL,
  project_repository_id text REFERENCES project_repository(id) ON DELETE SET NULL,
  author_account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  title text NOT NULL,
  revision_sha text,
  html_bundle text NOT NULL,
  seed_data jsonb NOT NULL DEFAULT '{}',
  routes jsonb NOT NULL DEFAULT '[]',
  roles text[] NOT NULL DEFAULT ARRAY['User'],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX project_prototype_project ON project_prototype (project_id, updated_at DESC);

CREATE TABLE ui_preview_snapshot (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  work_item_id text REFERENCES work_item(id) ON DELETE SET NULL,
  prototype_id text REFERENCES project_prototype(id) ON DELETE SET NULL,
  author_account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  label text NOT NULL,
  route text NOT NULL DEFAULT '/',
  viewport_width integer NOT NULL DEFAULT 1440 CHECK (viewport_width BETWEEN 240 AND 4096),
  viewport_height integer NOT NULL DEFAULT 900 CHECK (viewport_height BETWEEN 240 AND 4096),
  revision_sha text NOT NULL,
  seed_key text NOT NULL DEFAULT 'default',
  png_base64 text NOT NULL,
  console_errors jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ui_preview_snapshot_project ON ui_preview_snapshot (project_id, created_at DESC);
