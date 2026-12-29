-- Which agents a computer offers, where each folder may send project material, and the agent of a task (F15, F16).
ALTER TABLE device ADD COLUMN agents jsonb;
ALTER TABLE repository ADD COLUMN destinations text[] NOT NULL DEFAULT '{openai}';
ALTER TABLE task ADD COLUMN agent text NOT NULL DEFAULT 'codex';
ALTER TABLE attempt ADD COLUMN agent text NOT NULL DEFAULT 'codex';
