-- Follow-up instructions, so that a task keeps one history across corrections and attempts (F09).
CREATE TABLE task_message (
  id           text PRIMARY KEY,
  task_id      text NOT NULL REFERENCES task(id),
  account_id   text NOT NULL REFERENCES account(id),
  request_key  text NOT NULL,
  request_hash text NOT NULL,
  body         text NOT NULL,
  -- The attempt this instruction led to is the first one with a higher generation.
  after_generation integer NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, request_key)
);
