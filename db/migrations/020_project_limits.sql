-- A limit can now cover a whole project: every repository of one project together. It has a scope of its own,
-- "project_total". The scope "project" keeps what it always measured, one repository folder, so rows written before
-- this migration mean the same to the build that wrote them, and a rolled-back build keeps enforcing them.
ALTER TABLE budget DROP CONSTRAINT IF EXISTS budget_scope_check;
ALTER TABLE budget ADD CONSTRAINT budget_scope_check CHECK (scope IN ('task','run','day','project','project_total'));
COMMENT ON COLUMN budget.scope_key IS 'One task, run, repository folder (scope project) or whole project (scope project_total). Empty means each of them, or the whole account for a day.';
