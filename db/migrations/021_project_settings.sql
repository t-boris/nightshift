-- What a project manager is launched with from the project: computer, agent, model and mode. Kept with the project.
ALTER TABLE project ADD COLUMN settings jsonb NOT NULL DEFAULT '{}';
