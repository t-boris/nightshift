-- P0 local MVP: one owner, one paired device, permitted checkouts, tasks, attempts and ordered streams.

CREATE TABLE owner_setup_secret (
  secret_hash text PRIMARY KEY,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);

CREATE TABLE owner_session (
  token_hash text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE TABLE pairing_code (
  code_hash  text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);

CREATE TABLE device (
  id                text PRIMARY KEY,
  name              text NOT NULL,
  platform          text NOT NULL,
  credential_hash   text NOT NULL UNIQUE,
  created_at        timestamptz NOT NULL DEFAULT now(),
  revoked_at        timestamptz,
  last_seen_at      timestamptz,
  next_command_seq  bigint NOT NULL DEFAULT 1,
  commands_through  bigint NOT NULL DEFAULT 0,
  events_through    bigint NOT NULL DEFAULT 0
);

-- The local installation has a single active executor.
CREATE UNIQUE INDEX device_single_active ON device ((true)) WHERE revoked_at IS NULL;

CREATE TABLE access_token (
  token_hash text PRIMARY KEY,
  device_id  text NOT NULL REFERENCES device(id),
  expires_at timestamptz NOT NULL
);

CREATE TABLE repository (
  id             text PRIMARY KEY,
  device_id      text NOT NULL REFERENCES device(id),
  name           text NOT NULL,
  path           text NOT NULL,
  default_branch text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  removed_at     timestamptz
);

CREATE TABLE task (
  id                  text PRIMARY KEY,
  number              bigint GENERATED ALWAYS AS IDENTITY,
  request_key         text NOT NULL UNIQUE,
  request_hash        text NOT NULL,
  repository_id       text NOT NULL REFERENCES repository(id),
  instruction         text NOT NULL,
  test_command        text NOT NULL,
  base_ref            text,
  status              text NOT NULL DEFAULT 'waiting' CHECK (status IN
    ('waiting','assigned','running','cancelling','succeeded','failed','cancelled','interrupted')),
  status_reason       text,
  generation          integer NOT NULL DEFAULT 0,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  cancel_requested_at timestamptz
);

CREATE TABLE attempt (
  id               text PRIMARY KEY,
  task_id          text NOT NULL REFERENCES task(id),
  device_id        text NOT NULL REFERENCES device(id),
  generation       integer NOT NULL,
  state            text NOT NULL DEFAULT 'open' CHECK (state IN ('open','finished','expired','revoked')),
  lease_expires_at timestamptz NOT NULL,
  invocation_id    text,
  thread_id        text,
  turn_id          text,
  branch           text,
  base_commit      text,
  worktree         text,
  result           jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  finished_at      timestamptz,
  UNIQUE (task_id, generation)
);

-- One local slot, and one open attempt per task.
CREATE UNIQUE INDEX attempt_single_slot ON attempt (device_id) WHERE state = 'open';
CREATE UNIQUE INDEX attempt_single_open ON attempt (task_id) WHERE state = 'open';

CREATE TABLE command (
  device_id  text NOT NULL REFERENCES device(id),
  seq        bigint NOT NULL,
  id         text NOT NULL UNIQUE,
  attempt_id text NOT NULL REFERENCES attempt(id),
  body       jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (device_id, seq)
);

CREATE TABLE event (
  device_id    text NOT NULL REFERENCES device(id),
  seq          bigint NOT NULL,
  id           text NOT NULL,
  attempt_id   text,
  generation   integer,
  kind         text NOT NULL,
  body         jsonb NOT NULL,
  payload_hash text NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now(),
  disposition  text CHECK (disposition IN ('applied','stale')),
  PRIMARY KEY (device_id, seq),
  UNIQUE (device_id, id)
);

CREATE INDEX event_attempt ON event (attempt_id, seq);

CREATE TABLE event_conflict (
  device_id   text NOT NULL REFERENCES device(id),
  event_id    text NOT NULL,
  seq         bigint NOT NULL,
  body        jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE approval (
  id          text PRIMARY KEY,
  attempt_id  text NOT NULL REFERENCES attempt(id),
  question    text NOT NULL,
  revision    integer NOT NULL,
  kind        text NOT NULL,
  detail      jsonb NOT NULL,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','answered','expired')),
  decision    text CHECK (decision IN ('accept','decline')),
  applied     boolean,
  created_at  timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  UNIQUE (attempt_id, question)
);
