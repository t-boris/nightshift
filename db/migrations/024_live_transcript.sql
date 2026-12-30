-- Words of a call that is still being recorded, as the computer hears them. They exist only while the recording runs:
-- the transcript made from the whole recording replaces them, and any report that the recording has ended removes them.
CREATE TABLE live_segment (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  recording_id text NOT NULL REFERENCES recording(id) ON DELETE CASCADE,
  speaker      text NOT NULL DEFAULT '',
  start_ms     bigint,
  end_ms       bigint,
  body         text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX live_segment_by_recording ON live_segment (recording_id, start_ms, id);
