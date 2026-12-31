-- Pending and acknowledged working-folder settings. Older executors leave the pending request intact.
ALTER TABLE device ADD COLUMN IF NOT EXISTS workspace_settings jsonb NOT NULL DEFAULT '{}';
