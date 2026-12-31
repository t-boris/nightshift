CREATE TABLE project_member (
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  account_id text NOT NULL REFERENCES account(id),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, account_id)
);

CREATE INDEX project_member_account ON project_member (account_id, project_id);

CREATE TABLE project_invitation (
  code_hash text PRIMARY KEY,
  project_id text NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  created_by text NOT NULL REFERENCES account(id),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

CREATE INDEX project_invitation_by_project ON project_invitation (project_id, created_by);

ALTER TABLE attempt ADD COLUMN output_redacted boolean NOT NULL DEFAULT false;

ALTER TABLE task ADD COLUMN shared_project_id text REFERENCES project(id) ON DELETE SET NULL;
CREATE INDEX task_shared_project ON task (shared_project_id, created_at DESC) WHERE shared_project_id IS NOT NULL;

CREATE OR REPLACE FUNCTION identify_project_repository() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  owner_id text;
  address text;
BEGIN
  IF NEW.kind <> 'git' THEN RETURN NEW; END IF;
  -- An upsert (`INSERT ... ON CONFLICT (id) DO UPDATE`) fires BEFORE INSERT with NEW.project_id = NULL
  -- before conflict detection; skip creating a stray project_repository row and let BEFORE UPDATE handle it.
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM repository WHERE id = NEW.id) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.project_repository_id IS NOT NULL
     AND NEW.git_address IS NOT DISTINCT FROM OLD.git_address
     AND NEW.project_id IS NOT DISTINCT FROM OLD.project_id THEN RETURN NEW; END IF;
  SELECT coalesce(p.account_id, d.account_id) INTO owner_id
    FROM device d LEFT JOIN project p ON p.id = NEW.project_id WHERE d.id = NEW.device_id;
  address := project_git_address(NEW.git_address);
  NEW.git_address := address;
  NEW.project_repository_id := 'prrepo_' || md5(json_build_array(owner_id, NEW.project_id, coalesce(address, NEW.id))::text);
  INSERT INTO project_repository (id, account_id, project_id, git_address, name)
  VALUES (NEW.project_repository_id, owner_id, NEW.project_id, address,
    coalesce(nullif(regexp_replace(regexp_replace(coalesce(address,''), '/+$',''), '^.*/|\.git$', '', 'g'), ''), NEW.name))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;
