-- Wave 1 pilot: F38 GitHub issue bindings on work items and F92 verified PR/review/CI/merge delivery state.

ALTER TABLE work_item
  ADD COLUMN labels text[] NOT NULL DEFAULT '{}',
  ADD COLUMN source_url text;

CREATE TABLE work_item_source (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  project_repository_id text NOT NULL REFERENCES project_repository(id) ON DELETE CASCADE,
  work_item_id text NOT NULL REFERENCES work_item(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider = 'github'),
  repository_slug text NOT NULL,
  provider_repo_id text,
  issue_number integer NOT NULL CHECK (issue_number > 0),
  source_url text NOT NULL,
  remote_state text NOT NULL DEFAULT 'open',
  remote_author text,
  remote_title text,
  remote_updated_at timestamptz,
  labels text[] NOT NULL DEFAULT '{}',
  imported_by text NOT NULL REFERENCES account(id),
  synced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, provider, repository_slug, issue_number),
  UNIQUE (work_item_id)
);

CREATE INDEX work_item_source_project ON work_item_source (project_id, repository_slug, issue_number);

CREATE TABLE pull_request_delivery (
  task_id text PRIMARY KEY REFERENCES task(id) ON DELETE CASCADE,
  project_id text REFERENCES project(id) ON DELETE SET NULL,
  project_repository_id text REFERENCES project_repository(id) ON DELETE SET NULL,
  work_item_id text REFERENCES work_item(id) ON DELETE SET NULL,
  repository_slug text NOT NULL,
  pr_number integer NOT NULL CHECK (pr_number > 0),
  pr_url text NOT NULL,
  head_repo text,
  head_branch text NOT NULL,
  head_sha text NOT NULL,
  base_repo text NOT NULL,
  base_branch text NOT NULL,
  pr_state text NOT NULL DEFAULT 'open',
  draft boolean NOT NULL DEFAULT false,
  github_author text,
  reviews jsonb NOT NULL DEFAULT '[]',
  ci_state text NOT NULL DEFAULT 'unknown',
  ci_checks jsonb NOT NULL DEFAULT '[]',
  required_checks text[] NOT NULL DEFAULT '{}',
  ci_head_sha text,
  ci_error text,
  merged_at timestamptz,
  merge_commit_sha text,
  merged_by text,
  closes_issue_number integer,
  issue_closed boolean,
  second_reviewer_account text REFERENCES account(id),
  second_reviewer_head_sha text,
  second_reviewer_note text,
  second_reviewer_at timestamptz,
  mismatch_reason text,
  synced_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX pull_request_delivery_project ON pull_request_delivery (project_id, updated_at DESC);
CREATE INDEX pull_request_delivery_work_item ON pull_request_delivery (work_item_id) WHERE work_item_id IS NOT NULL;
