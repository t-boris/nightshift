CREATE TABLE github_connection (
  account_id text PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
  github_id text NOT NULL UNIQUE,
  login text NOT NULL,
  credentials text NOT NULL,
  expires_at timestamptz NOT NULL,
  refresh_expires_at timestamptz NOT NULL
);

CREATE TABLE github_authorization (
  state_hash text PRIMARY KEY,
  session_id text NOT NULL REFERENCES session(id) ON DELETE CASCADE,
  verifier text NOT NULL,
  expires_at timestamptz NOT NULL
);
