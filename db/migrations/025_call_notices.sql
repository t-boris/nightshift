-- A computer noticed that an app holds its microphone like a call does, and asks the owner whether to record it.
-- Nothing is recorded before the owner answers on the site. The answer is what the computer reads next.
CREATE TABLE call_notice (
  id           text PRIMARY KEY,
  account_id   text NOT NULL REFERENCES account(id),
  device_id    text NOT NULL REFERENCES device(id),
  apps         text[] NOT NULL DEFAULT '{}',
  venue        text NOT NULL DEFAULT '',
  state        text NOT NULL DEFAULT 'asking' CHECK (state IN ('asking','accepted','declined','recording','ended','expired','failed')),
  note         text NOT NULL DEFAULT '',
  discovery_id text REFERENCES discovery(id),
  noticed_at   timestamptz NOT NULL DEFAULT now(),
  answered_at  timestamptz,
  announced_at timestamptz
);
-- One call at a time on one computer.
CREATE UNIQUE INDEX call_notice_one_open ON call_notice (device_id) WHERE state IN ('asking', 'accepted', 'recording');
