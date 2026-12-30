-- What a computer measures about itself, and the concierge's short comment on it.
ALTER TABLE device ADD COLUMN stats jsonb NOT NULL DEFAULT '{}';
ALTER TABLE device ADD COLUMN note jsonb;
