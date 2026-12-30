-- Speaking to agents: the browser records and sends the sound while the owner talks, the chosen computer turns it
-- into text with its own speech model. Sound is kept here only until that computer has taken it.
CREATE TABLE voice_session (
  id         text PRIMARY KEY,
  account_id text NOT NULL REFERENCES account(id),
  device_id  text NOT NULL REFERENCES device(id),
  mime       text NOT NULL,
  state      text NOT NULL DEFAULT 'recording' CHECK (state IN ('recording','ended','done','failed')),
  received   integer NOT NULL DEFAULT 0,
  total      integer,
  text       text,
  error      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX voice_session_open ON voice_session (device_id) WHERE state IN ('recording', 'ended');

CREATE TABLE voice_chunk (
  session_id text NOT NULL REFERENCES voice_session(id) ON DELETE CASCADE,
  n          integer NOT NULL,
  data       bytea NOT NULL,
  PRIMARY KEY (session_id, n)
);
