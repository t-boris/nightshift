-- A workflow can be taken out of use (unpublished) and removed from the lists without losing the runs that used it.
-- A copy of a library workflow made for a project belongs to that project and remembers where it came from.
-- A call can be deleted: its words are erased, the row stays so that work items made from it keep their origin.
ALTER TABLE workflow ADD COLUMN project_id text REFERENCES project(id) ON DELETE SET NULL;
ALTER TABLE workflow ADD COLUMN source_id text REFERENCES workflow(id) ON DELETE SET NULL;
ALTER TABLE workflow ADD COLUMN unpublished_at timestamptz;
ALTER TABLE workflow ADD COLUMN removed_at timestamptz;
ALTER TABLE discovery ADD COLUMN removed_at timestamptz;

CREATE INDEX workflow_by_project ON workflow (account_id, project_id) WHERE removed_at IS NULL;
