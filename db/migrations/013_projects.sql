-- A project groups repositories. A repository belongs to at most one project.
CREATE TABLE project (
  id         text PRIMARY KEY,
  account_id text NOT NULL REFERENCES account(id),
  name       text NOT NULL,
  color      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX project_account ON project (account_id);

ALTER TABLE repository ADD COLUMN project_id text REFERENCES project(id) ON DELETE SET NULL;
ALTER TABLE discovery ADD COLUMN project_id text REFERENCES project(id) ON DELETE SET NULL;

-- A repository the owner asked a computer to clone or to create in its working folder.
CREATE TABLE repository_request (
  id            text PRIMARY KEY,
  account_id    text NOT NULL REFERENCES account(id),
  device_id     text NOT NULL REFERENCES device(id),
  project_id    text REFERENCES project(id) ON DELETE SET NULL,
  kind          text NOT NULL CHECK (kind IN ('clone','create')),
  url           text,
  name          text NOT NULL,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','failed')),
  error         text,
  repository_id text REFERENCES repository(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz
);
CREATE INDEX repository_request_device ON repository_request (device_id) WHERE status = 'pending';
