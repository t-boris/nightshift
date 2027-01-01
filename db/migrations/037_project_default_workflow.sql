ALTER TABLE project ADD COLUMN default_workflow_id text REFERENCES workflow(id) ON DELETE SET NULL;
