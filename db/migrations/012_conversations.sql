-- Discovery before a project (F39), transcripts of recordings that stay on the owner's computer (F44, F46,
-- F43) and requirements a local agent proposes from them (F42).
CREATE TABLE discovery (
  id              text PRIMARY KEY,
  account_id      text NOT NULL REFERENCES account(id),
  title           text NOT NULL,
  -- How long a recording of this space may stay on a computer while it has no transcript.
  retention_hours int NOT NULL DEFAULT 72 CHECK (retention_hours BETWEEN 1 AND 720),
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- Metadata only. The media never reaches the service.
CREATE TABLE recording (
  id           text PRIMARY KEY,
  account_id   text NOT NULL REFERENCES account(id),
  device_id    text NOT NULL REFERENCES device(id),
  discovery_id text NOT NULL REFERENCES discovery(id),
  title        text NOT NULL,
  origin       text NOT NULL CHECK (origin IN ('microphone','file','call')),
  state        text NOT NULL,
  note         text NOT NULL DEFAULT '',
  -- Unknown until the computer says. 'verified' only after it found no file left.
  erasure      text NOT NULL DEFAULT 'pending' CHECK (erasure IN ('pending','verified','failed')),
  erased_at    timestamptz,
  deadline     timestamptz NOT NULL,
  duration_ms  bigint,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE source (
  id           text PRIMARY KEY,
  discovery_id text NOT NULL REFERENCES discovery(id),
  recording_id text UNIQUE REFERENCES recording(id),
  kind         text NOT NULL CHECK (kind IN ('note','transcript')),
  title        text NOT NULL,
  -- Raised by every correction, so that what was proposed from an earlier text can be told apart.
  revision     int NOT NULL DEFAULT 1,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE passage (
  id        text PRIMARY KEY,
  source_id text NOT NULL REFERENCES source(id),
  position  int NOT NULL,
  start_ms  bigint,
  end_ms    bigint,
  speaker   text NOT NULL DEFAULT '',
  body      text NOT NULL,
  UNIQUE (source_id, position)
);

CREATE TABLE analysis (
  id         text PRIMARY KEY,
  source_id  text NOT NULL REFERENCES source(id),
  revision   int NOT NULL,
  agent      text NOT NULL,
  device_id  text REFERENCES device(id),
  state      text NOT NULL DEFAULT 'queued',
  note       text NOT NULL DEFAULT '',
  usage      jsonb,
  cost       jsonb,
  claimed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- One reading of one revision. Asking again returns it and costs nothing.
  UNIQUE (source_id, revision)
);

CREATE TABLE candidate (
  id           text PRIMARY KEY,
  -- The order lines were written in.
  seq          bigserial,
  discovery_id text NOT NULL REFERENCES discovery(id),
  analysis_id  text REFERENCES analysis(id),
  kind         text NOT NULL CHECK (kind IN ('requirement','question','decision','contradiction')),
  body         text NOT NULL,
  status       text NOT NULL DEFAULT 'proposed'
    CHECK (status IN ('proposed','approved','rejected','deferred','unexplored')),
  origin       text NOT NULL CHECK (origin IN ('owner','agent')),
  -- The passages it came from, with the words as they were then.
  citations    jsonb NOT NULL DEFAULT '[]',
  work_item_id text REFERENCES work_item(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
