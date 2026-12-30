-- How the owner wants the concierge of a computer to work, and what agents there may do without asking again.
ALTER TABLE device ADD COLUMN concierge_settings jsonb NOT NULL DEFAULT '{}';
ALTER TABLE device ADD COLUMN allow_rules jsonb NOT NULL DEFAULT '[]';
