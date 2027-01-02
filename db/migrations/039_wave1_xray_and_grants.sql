-- Wave 1 Step 4: PR #92 F06 project default workflow, narrow F06/F23 Code Analyzer grants,
-- and F49 personal X-Ray settings, revision selections, static runs, Audit/Review findings and marks.

ALTER TABLE project
  ADD COLUMN IF NOT EXISTS default_workflow_id text REFERENCES workflow(id) ON DELETE SET NULL;

-- Narrow revocable Code Analyzer lending grant (F06 effective grant + F23 lending/withdrawal).
CREATE TABLE code_analyzer_grant (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  project_repository_id text NOT NULL REFERENCES project_repository(id) ON DELETE CASCADE,
  device_id text NOT NULL REFERENCES device(id) ON DELETE CASCADE,
  repository_id text REFERENCES repository(id) ON DELETE SET NULL,
  owner_account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  grantee_account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  capability text NOT NULL DEFAULT 'code.analyze.read' CHECK (capability = 'code.analyze.read'),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (owner_account_id <> grantee_account_id)
);

CREATE UNIQUE INDEX code_analyzer_grant_active_unique
  ON code_analyzer_grant (project_id, project_repository_id, device_id, grantee_account_id, capability)
  WHERE revoked_at IS NULL;

CREATE INDEX code_analyzer_grant_lookup
  ON code_analyzer_grant (grantee_account_id, project_id, device_id)
  WHERE revoked_at IS NULL;

-- Single-repo preparation requests for a lent Mac (never clones under a read grant; owner approves and prepares).
CREATE TABLE code_analyzer_prepare_request (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  project_repository_id text NOT NULL REFERENCES project_repository(id) ON DELETE CASCADE,
  device_id text NOT NULL REFERENCES device(id) ON DELETE CASCADE,
  grant_id text REFERENCES code_analyzer_grant(id) ON DELETE SET NULL,
  requester_account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  owner_account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'queued', 'done', 'declined', 'cancelled')),
  repository_request_id text REFERENCES repository_request(id) ON DELETE SET NULL,
  repository_id text REFERENCES repository(id) ON DELETE SET NULL,
  selection_snapshot jsonb NOT NULL DEFAULT '{}',
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX code_analyzer_prepare_owner
  ON code_analyzer_prepare_request (owner_account_id, status, created_at DESC);

-- Personal X-Ray preferences per member and project (with per-repository revision defaults).
CREATE TABLE xray_preference (
  account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  project_repository_id text REFERENCES project_repository(id) ON DELETE SET NULL,
  device_id text REFERENCES device(id) ON DELETE SET NULL,
  default_view text NOT NULL DEFAULT 'code',
  revision_by_repo jsonb NOT NULL DEFAULT '{}',
  filters jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, project_id)
);

-- Opaque verified selection snapshot from resolve(repo, selector, device) before submit.
CREATE TABLE xray_selection (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  project_repository_id text NOT NULL REFERENCES project_repository(id) ON DELETE CASCADE,
  device_id text NOT NULL REFERENCES device(id) ON DELETE CASCADE,
  device_owner_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  repository_id text REFERENCES repository(id) ON DELETE SET NULL,
  grant_id text REFERENCES code_analyzer_grant(id) ON DELETE SET NULL,
  grant_version integer,
  selector_kind text NOT NULL CHECK (selector_kind IN ('branch', 'commit', 'pr')),
  selector_value text NOT NULL,
  resolved_sha text NOT NULL,
  base_sha text,
  head_sha text,
  pr_number integer,
  pr_url text,
  task_id text REFERENCES task(id) ON DELETE SET NULL,
  work_item_id text REFERENCES work_item(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Private static X-Ray runs with explicit opt-in sharing (guarded by source repository rights) and zero model spend.
CREATE TABLE xray_run (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  project_repository_id text NOT NULL REFERENCES project_repository(id) ON DELETE CASCADE,
  device_id text NOT NULL REFERENCES device(id) ON DELETE CASCADE,
  device_owner_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  repository_id text REFERENCES repository(id) ON DELETE SET NULL,
  grant_id text REFERENCES code_analyzer_grant(id) ON DELETE SET NULL,
  grant_version integer,
  initiator_account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  selection_id text REFERENCES xray_selection(id) ON DELETE SET NULL,
  request_key text NOT NULL,
  request_hash text NOT NULL,
  task_id text REFERENCES task(id) ON DELETE SET NULL,
  work_item_id text REFERENCES work_item(id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'static_map' CHECK (kind IN ('static_map', 'pr_impact', 'audit')),
  selector_kind text NOT NULL CHECK (selector_kind IN ('branch', 'commit', 'pr')),
  selector_value text NOT NULL,
  resolved_sha text NOT NULL,
  base_sha text,
  head_sha text,
  pr_number integer,
  pr_url text,
  analyzer_name text NOT NULL DEFAULT 'nightshift-xray-static',
  analyzer_version text NOT NULL DEFAULT '1.0.0',
  schema_version integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'blocked', 'cancelled')),
  status_reason text,
  next_action text,
  lease_id text,
  lease_expires_at timestamptz,
  generation integer NOT NULL DEFAULT 0,
  cancel_requested_at timestamptz,
  cancelled_by text REFERENCES account(id) ON DELETE SET NULL,
  logs jsonb NOT NULL DEFAULT '[]',
  result jsonb,
  provider_calls integer NOT NULL DEFAULT 0 CHECK (provider_calls = 0),
  tokens_used integer NOT NULL DEFAULT 0 CHECK (tokens_used = 0),
  shared_with_project boolean NOT NULL DEFAULT false,
  shared_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (initiator_account_id, project_id, request_key)
);

CREATE INDEX xray_run_initiator ON xray_run (initiator_account_id, project_id, created_at DESC);
CREATE INDEX xray_run_device_queue ON xray_run (device_id, status, created_at ASC) WHERE status IN ('queued', 'running');
CREATE INDEX xray_run_grant ON xray_run (grant_id) WHERE grant_id IS NOT NULL;
CREATE INDEX xray_run_shared ON xray_run (project_id, project_repository_id, created_at DESC) WHERE shared_with_project = true;

-- Cited Audit and Review findings linked to exact repo/SHA/line ranges and optionally a work item or task.
CREATE TABLE xray_finding (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  project_repository_id text NOT NULL REFERENCES project_repository(id) ON DELETE CASCADE,
  xray_run_id text REFERENCES xray_run(id) ON DELETE SET NULL,
  work_item_id text REFERENCES work_item(id) ON DELETE SET NULL,
  task_id text REFERENCES task(id) ON DELETE SET NULL,
  author_account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  head_sha text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('audit', 'review', 'unresolved', 'impact')),
  severity text NOT NULL CHECK (severity IN ('info', 'warning', 'high', 'bug')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'kept', 'resolved', 'dismissed', 'superseded')),
  rule text,
  title text NOT NULL,
  detail text NOT NULL DEFAULT '',
  file_path text NOT NULL,
  blob_id text,
  start_line integer NOT NULL CHECK (start_line >= 1),
  end_line integer NOT NULL CHECK (end_line >= start_line),
  symbol text,
  pr_number integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX xray_finding_project ON xray_finding (project_id, created_at DESC);
CREATE INDEX xray_finding_task ON xray_finding (task_id) WHERE task_id IS NOT NULL;
CREATE INDEX xray_finding_work_item ON xray_finding (work_item_id) WHERE work_item_id IS NOT NULL;

-- Revision-pinned file review verdicts/marks (invalidated on head change so an old review cannot overwrite a new head).
CREATE TABLE xray_review_mark (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  project_repository_id text NOT NULL REFERENCES project_repository(id) ON DELETE CASCADE,
  task_id text REFERENCES task(id) ON DELETE CASCADE,
  work_item_id text REFERENCES work_item(id) ON DELETE SET NULL,
  reviewer_account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  head_sha text NOT NULL,
  file_path text NOT NULL,
  verdict text NOT NULL CHECK (verdict IN ('ok', 'concern', 'bug', 'reviewed')),
  note text NOT NULL DEFAULT '',
  stale boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, project_repository_id, reviewer_account_id, head_sha, file_path)
);

CREATE INDEX xray_review_mark_task ON xray_review_mark (task_id, head_sha) WHERE task_id IS NOT NULL;
