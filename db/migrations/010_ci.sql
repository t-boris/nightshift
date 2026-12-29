-- What the owner of a computer lets the site ask of a repository's CI, and which checks a merge needs.
ALTER TABLE repository ADD COLUMN ci jsonb;
