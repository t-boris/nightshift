-- A limit of kind "project" used to measure one repository folder. It is a folder limit now, and a project limit counts
-- every repository of a project together.
ALTER TABLE budget DROP CONSTRAINT IF EXISTS budget_scope_check;
UPDATE budget SET scope = 'folder' WHERE scope = 'project';
ALTER TABLE budget ADD CONSTRAINT budget_scope_check CHECK (scope IN ('task','run','day','folder','project'));
COMMENT ON COLUMN budget.scope_key IS 'One task, run, folder or project. Empty means each of them, or the whole account for a day.';
