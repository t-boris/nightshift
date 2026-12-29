-- Accounts, several sign-in methods and browser sessions (F04). Every computer and task belongs to one account.

CREATE TABLE account (
  id            text PRIMARY KEY,
  name          text NOT NULL,
  email         text,
  password_hash text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX account_email ON account (lower(email));

CREATE TABLE identity (
  provider   text NOT NULL CHECK (provider IN ('github','google')),
  subject    text NOT NULL,
  account_id text NOT NULL REFERENCES account(id),
  label      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, subject),
  UNIQUE (account_id, provider)
);

-- The P0 sessions had no account. Their browsers sign in again.
DROP TABLE owner_session;
CREATE TABLE session (
  id           text PRIMARY KEY,
  token_hash   text NOT NULL UNIQUE,
  account_id   text NOT NULL REFERENCES account(id),
  label        text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);

CREATE TABLE invitation (
  code_hash  text PRIMARY KEY,
  created_by text NOT NULL REFERENCES account(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);

-- One provider sign-in in flight. The verifier never leaves the service.
CREATE TABLE oauth_state (
  state_hash text PRIMARY KEY,
  provider   text NOT NULL,
  verifier   text NOT NULL,
  purpose    text NOT NULL CHECK (purpose IN ('signin','link','setup','invitation')),
  account_id text REFERENCES account(id),
  grant_hash text,
  expires_at timestamptz NOT NULL
);

CREATE TABLE login_failure (
  key text NOT NULL,
  at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_failure_key ON login_failure (key, at);

-- A computer asks to be paired and a signed-in person approves it in the browser.
CREATE TABLE pairing_request (
  id          text PRIMARY KEY,
  secret_hash text NOT NULL,
  user_code   text NOT NULL,
  name        text NOT NULL,
  platform    text NOT NULL,
  account_id  text REFERENCES account(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);

-- Rows written before accounts existed are adopted by the first account.
ALTER TABLE device ADD COLUMN account_id text REFERENCES account(id);
ALTER TABLE pairing_code ADD COLUMN account_id text REFERENCES account(id);
ALTER TABLE task ADD COLUMN account_id text REFERENCES account(id);
DROP INDEX device_single_active;
CREATE INDEX device_account ON device (account_id);
ALTER TABLE task DROP CONSTRAINT task_request_key_key;
ALTER TABLE task ADD CONSTRAINT task_request_key UNIQUE (account_id, request_key);
