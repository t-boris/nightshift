-- A project role must never become personal when its project is deleted.
CREATE TABLE agent_role (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES account(id),
  project_id text REFERENCES project(id) ON DELETE CASCADE,
  starter text,
  version integer NOT NULL DEFAULT 1,
  removed_at timestamptz,
  removed_by text REFERENCES account(id)
);
CREATE UNIQUE INDEX agent_role_starter ON agent_role(account_id, project_id, starter)
  NULLS NOT DISTINCT WHERE starter IS NOT NULL;
CREATE TABLE agent_role_version (
  role_id text NOT NULL REFERENCES agent_role(id) ON DELETE CASCADE,
  version integer NOT NULL,
  name text NOT NULL,
  prompt text NOT NULL,
  settings jsonb NOT NULL,
  author_account text REFERENCES account(id),
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(role_id, version)
);
-- Freeze at submission, even for steps that start much later.
ALTER TABLE run ADD COLUMN role_snapshots jsonb NOT NULL DEFAULT '{}';
ALTER TABLE task ADD COLUMN agent_role jsonb;
ALTER TABLE attempt ADD COLUMN agent_role jsonb;
