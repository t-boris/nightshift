ALTER TABLE project ADD COLUMN IF NOT EXISTS output_policy jsonb NOT NULL DEFAULT '{}';
ALTER TABLE task ADD COLUMN IF NOT EXISTS output_purged_through integer NOT NULL DEFAULT 0;
ALTER TABLE task ADD COLUMN IF NOT EXISTS output_purged_at timestamptz;
