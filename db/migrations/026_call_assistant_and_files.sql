-- The assistant of a call is an agent conversation started for the call. What it hears and what it has been told is kept here.
CREATE TABLE call_assistant (
  task_id       text PRIMARY KEY REFERENCES task(id),
  discovery_id  text NOT NULL REFERENCES discovery(id),
  -- Words of the call up to this one have been given to the assistant.
  heard_cursor  bigint NOT NULL DEFAULT 0,
  heard_at      timestamptz,
  -- The owner can stop the call from going to the assistant.
  listening     boolean NOT NULL DEFAULT true,
  -- The assistant was told that the call ended, with its transcript.
  ended_told    boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX call_assistant_by_call ON call_assistant (discovery_id);

-- What the assistant wrote into the folder of the call. It stays with the call and goes with it when the call is deleted.
CREATE TABLE call_file (
  id           text PRIMARY KEY,
  discovery_id text NOT NULL REFERENCES discovery(id),
  name         text NOT NULL,
  mime         text NOT NULL,
  size         integer NOT NULL,
  body         bytea NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (discovery_id, name)
);

-- A link the owner made to one file: read-only, with an end, and revocable. Only a hash of the secret part is kept.
CREATE TABLE call_share (
  id          text PRIMARY KEY,
  file_id     text NOT NULL REFERENCES call_file(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX call_share_by_file ON call_share (file_id);
