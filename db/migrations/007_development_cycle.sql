-- Work items with criteria, decisions and evidence, and every computer operation as an attempt with a mode.
CREATE TABLE work_item (
  id            text PRIMARY KEY,
  account_id    text NOT NULL REFERENCES account(id),
  repository_id text NOT NULL REFERENCES repository(id),
  number        bigint GENERATED ALWAYS AS IDENTITY,
  kind          text NOT NULL CHECK (kind IN ('feature','bug')),
  title         text NOT NULL,
  description   text NOT NULL DEFAULT '',
  state         text NOT NULL DEFAULT 'draft' CHECK (state IN
    ('draft','ready','implementing','checking','review','done','dropped')),
  -- The failed check a bug was made from. It is never removed.
  source_evidence text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE criterion (
  id            text PRIMARY KEY,
  work_item_id  text NOT NULL REFERENCES work_item(id),
  position      integer NOT NULL,
  body          text NOT NULL,
  check_command text,
  removed_at    timestamptz,
  UNIQUE (work_item_id, position)
);

CREATE TABLE work_note (
  id           text PRIMARY KEY,
  work_item_id text NOT NULL REFERENCES work_item(id),
  kind         text NOT NULL CHECK (kind IN ('decision','question','note')),
  body         text NOT NULL,
  answer       text,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  decided_at   timestamptz,
  -- For an accepted decision: the task that publishes it to Git.
  sync_task_id text REFERENCES task(id)
);

CREATE TABLE work_event (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  work_item_id text NOT NULL REFERENCES work_item(id),
  from_state   text NOT NULL,
  to_state     text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE evidence (
  id           text PRIMARY KEY,
  work_item_id text NOT NULL REFERENCES work_item(id),
  criterion_id text NOT NULL REFERENCES criterion(id),
  attempt_id   text NOT NULL REFERENCES attempt(id),
  revision     text,
  command      text NOT NULL,
  exit_code    integer NOT NULL,
  outcome      text NOT NULL CHECK (outcome IN ('passed','failed','unavailable')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (criterion_id, attempt_id)
);

ALTER TABLE task ADD COLUMN mode text NOT NULL DEFAULT 'change';
ALTER TABLE task ADD COLUMN data jsonb NOT NULL DEFAULT '{}';
ALTER TABLE task ALTER COLUMN test_command DROP NOT NULL;
ALTER TABLE task ADD COLUMN work_item_id text REFERENCES work_item(id);
ALTER TABLE task ADD COLUMN criteria text[] NOT NULL DEFAULT '{}';
ALTER TABLE task ADD COLUMN integrated_commit text;
ALTER TABLE task ADD COLUMN integrated_at timestamptz;
ALTER TABLE task_message ADD COLUMN mode text NOT NULL DEFAULT 'change';
ALTER TABLE task_message ADD COLUMN data jsonb NOT NULL DEFAULT '{}';
ALTER TABLE attempt ADD COLUMN mode text NOT NULL DEFAULT 'change';
ALTER TABLE repository ADD COLUMN head_commit text;

CREATE TABLE review (
  id          text PRIMARY KEY,
  task_id     text NOT NULL REFERENCES task(id),
  attempt_id  text NOT NULL REFERENCES attempt(id),
  head_commit text NOT NULL,
  base_commit text NOT NULL,
  verdict     text NOT NULL CHECK (verdict IN ('approved','changes_requested')),
  note        text NOT NULL DEFAULT '',
  risk        jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
