-- Keep the local repository IDs used by existing executors, attempts and CLI callers.
-- A project repository owns the identity, while repository rows authorize specific local clones.
CREATE TABLE project_repository (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  project_id text REFERENCES project(id) ON DELETE SET NULL,
  git_address text,
  name text NOT NULL
);
CREATE INDEX project_repository_owner ON project_repository (account_id, project_id);

ALTER TABLE repository ADD COLUMN git_address text,
  ADD COLUMN project_repository_id text REFERENCES project_repository(id);
CREATE INDEX repository_clones ON repository (project_repository_id, device_id) WHERE removed_at IS NULL;
ALTER TABLE work_item ADD COLUMN project_repository_id text REFERENCES project_repository(id);
ALTER TABLE task ADD COLUMN project_repository_id text REFERENCES project_repository(id),
  ADD COLUMN routing text CHECK (routing IN ('any', 'named', 'moved')),
  ADD COLUMN required_labels text[] NOT NULL DEFAULT '{}',
  ADD COLUMN required_commit text,
  ADD COLUMN routing_request jsonb;
ALTER TABLE attempt ADD COLUMN repository_id text REFERENCES repository(id);
ALTER TABLE device ADD COLUMN labels text[] NOT NULL DEFAULT '{}';
CREATE INDEX attempt_repository_revision ON attempt (repository_id, (result->>'headCommit'))
WHERE repository_id IS NOT NULL AND result IS NOT NULL;

-- GitHub's HTTPS and SSH forms address the same path. Keep other servers' transport,
-- account and port, since those may identify different repositories.
CREATE FUNCTION project_git_address(address text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE
  github text[];
BEGIN
  IF length(address) > 500 OR address !~ '^(https://[a-zA-Z0-9_.-]+(:[0-9]+)?/|ssh://([a-zA-Z0-9_.-]+@)?[a-zA-Z0-9_.-]+(:[0-9]+)?/|[a-zA-Z0-9_.-]+@[a-zA-Z0-9_.-]+:)[a-zA-Z0-9_./~%+-]+$' THEN
    RETURN NULL;
  END IF;
  github := regexp_match(address, '^(https://|ssh://git@|git@)github\.com[:/]([a-z0-9_.-]+/[a-z0-9_.-]+)/?$', 'i');
  IF github IS NOT NULL THEN
    RETURN 'https://github.com/' || regexp_replace(lower(github[2]), '\.git$', '') || '.git';
  END IF;
  RETURN address;
END;
$$;

CREATE FUNCTION identify_project_repository() RETURNS trigger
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
  SELECT account_id INTO owner_id FROM device WHERE id = NEW.device_id;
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

CREATE TRIGGER identify_project_repository BEFORE INSERT OR UPDATE OF git_address, project_id ON repository
FOR EACH ROW EXECUTE FUNCTION identify_project_repository();

-- A completed clone request is the only remote evidence present in the old schema.
-- A CLI folder with no recorded address remains distinct until its executor reports the remote.
UPDATE repository r SET git_address = (
  SELECT project_git_address(q.url) FROM repository_request q
   WHERE q.repository_id = r.id AND q.device_id = r.device_id AND q.status = 'done' AND q.kind = 'clone'
   ORDER BY q.finished_at DESC NULLS LAST, q.id LIMIT 1
) WHERE r.kind = 'git';

UPDATE work_item w SET project_repository_id = r.project_repository_id FROM repository r WHERE r.id = w.repository_id;
UPDATE task t SET project_repository_id = r.project_repository_id FROM repository r WHERE r.id = t.repository_id;
UPDATE attempt a SET repository_id = t.repository_id FROM task t WHERE t.id = a.task_id;

CREATE FUNCTION inherit_project_repository() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.project_repository_id IS NULL THEN
    SELECT project_repository_id INTO NEW.project_repository_id FROM repository WHERE id = NEW.repository_id;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER work_item_project_repository BEFORE INSERT ON work_item
FOR EACH ROW EXECUTE FUNCTION inherit_project_repository();
CREATE TRIGGER task_project_repository BEFORE INSERT ON task
FOR EACH ROW EXECUTE FUNCTION inherit_project_repository();

-- Discover the identity of legacy folders in place. Moving clones between projects keeps
-- every work item and task on the logical repository (re-anchoring onto a remaining clone
-- while others stay, and moving all links together once the last clone leaves).
CREATE FUNCTION update_legacy_repository_links() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  remaining_clone text;
BEGIN
  IF OLD.project_repository_id IS NOT DISTINCT FROM NEW.project_repository_id THEN
    RETURN NEW;
  END IF;
  IF OLD.git_address IS NULL AND NEW.git_address IS NOT NULL THEN
    UPDATE work_item SET project_repository_id = NEW.project_repository_id
      WHERE repository_id = NEW.id AND project_repository_id = OLD.project_repository_id;
    UPDATE task SET project_repository_id = NEW.project_repository_id
      WHERE repository_id = NEW.id AND project_repository_id = OLD.project_repository_id;
    RETURN NEW;
  END IF;
  IF OLD.project_id IS DISTINCT FROM NEW.project_id THEN
    SELECT r.id INTO remaining_clone FROM repository r JOIN device d ON d.id = r.device_id
      WHERE r.project_repository_id = OLD.project_repository_id AND r.id <> OLD.id
        AND r.removed_at IS NULL AND d.revoked_at IS NULL
      ORDER BY r.id LIMIT 1;
    IF remaining_clone IS NULL THEN
      UPDATE work_item SET project_repository_id = NEW.project_repository_id,
        repository_id = CASE WHEN EXISTS (
          SELECT 1 FROM repository r JOIN device d ON d.id = r.device_id
          WHERE r.id = work_item.repository_id AND r.project_repository_id = NEW.project_repository_id
            AND r.removed_at IS NULL AND d.revoked_at IS NULL
        ) THEN work_item.repository_id ELSE NEW.id END
      WHERE project_repository_id = OLD.project_repository_id;
      UPDATE task SET project_repository_id = NEW.project_repository_id
        WHERE project_repository_id = OLD.project_repository_id;
    ELSE
      UPDATE work_item SET repository_id = remaining_clone
        WHERE project_repository_id = OLD.project_repository_id AND repository_id = OLD.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER update_legacy_repository_links AFTER UPDATE OF git_address, project_id ON repository
FOR EACH ROW EXECUTE FUNCTION update_legacy_repository_links();
