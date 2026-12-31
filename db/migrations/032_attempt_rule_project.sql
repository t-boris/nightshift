-- The scope follows the clone chosen for this attempt, not subsequent moves of the repository.
-- Older attempts have no proven project. They may use only the owner's computer-wide rules.
ALTER TABLE attempt ADD COLUMN rule_project_id text REFERENCES project(id) ON DELETE SET NULL;
CREATE INDEX attempt_rule_project ON attempt(rule_project_id) WHERE rule_project_id IS NOT NULL;
-- Project-scoped standing permissions live apart from device.allow_rules so a rolled-back service
-- never renders, rejects, applies or overwrites them while managing computer-wide rules.
ALTER TABLE device ADD COLUMN project_rules jsonb;
