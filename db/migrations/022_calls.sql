-- A discovery space is shown to the owner as a call or a note: when it happens, for how long it is planned and where.
-- A space without a start keeps its place on the calendar by its first recording, then by the day it was made.
ALTER TABLE discovery ADD COLUMN starts_at timestamptz;
ALTER TABLE discovery ADD COLUMN planned_minutes int NOT NULL DEFAULT 30 CHECK (planned_minutes BETWEEN 5 AND 720);
ALTER TABLE discovery ADD COLUMN venue text NOT NULL DEFAULT '' CHECK (venue IN ('', 'zoom', 'meet', 'teams', 'phone', 'person', 'other'));

-- The Calls and Discovery pages read these every few seconds.
CREATE INDEX recording_by_call ON recording (discovery_id);
CREATE INDEX candidate_by_call ON candidate (discovery_id, status);
CREATE INDEX source_by_call ON source (discovery_id);
