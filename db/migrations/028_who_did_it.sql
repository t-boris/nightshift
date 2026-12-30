-- Who did it (F86). A record a person causes keeps the account of that person. A record that is itself a step of a
-- history gets a column for it; a change that overwrites a setting or a limit leaves a row in `activity`. Nothing is
-- written for records made before this migration: who made them is not known, so they keep no author.

-- An answer to a request of an agent. `answered_by` still says whether a person, the project manager or a rule of
-- "Always allow" decided; only a person has an account.
ALTER TABLE approval ADD COLUMN answered_account text REFERENCES account(id);
-- The question whether to record a call: answered on the site by a person, or on the computer where it was asked.
ALTER TABLE call_notice ADD COLUMN answered_account text REFERENCES account(id);
ALTER TABLE call_notice ADD COLUMN answered_on text CHECK (answered_on IN ('site', 'computer'));
-- A verdict on a change.
ALTER TABLE review ADD COLUMN reviewer_account text REFERENCES account(id);
-- An approval gate of a workflow run, passed or refused.
ALTER TABLE run_step ADD COLUMN decided_account text REFERENCES account(id);
-- A note, decision or question of a work item, and who accepted or answered it.
ALTER TABLE work_note ADD COLUMN author_account text REFERENCES account(id);
ALTER TABLE work_note ADD COLUMN decided_account text REFERENCES account(id);
-- A move of a work item from one state to another.
ALTER TABLE work_event ADD COLUMN actor_account text REFERENCES account(id);
-- What a person wrote down in a call, and the proposals a person made or decided.
ALTER TABLE source ADD COLUMN author_account text REFERENCES account(id);
ALTER TABLE candidate ADD COLUMN author_account text REFERENCES account(id);
-- Tasks (submitted on the site by a person, or from a computer via MCP), follow-ups/delivery actions, work items,
-- criteria, transcript edits, public file links, workflows and runs keep who created or changed them.
ALTER TABLE task ADD COLUMN author_account text REFERENCES account(id);
ALTER TABLE task ADD COLUMN author_device text REFERENCES device(id);
ALTER TABLE task_message ADD COLUMN author_account text REFERENCES account(id);
ALTER TABLE work_item ADD COLUMN author_account text REFERENCES account(id);
ALTER TABLE criterion ADD COLUMN author_account text REFERENCES account(id);
ALTER TABLE passage ADD COLUMN edited_account text REFERENCES account(id);
ALTER TABLE call_share ADD COLUMN author_account text REFERENCES account(id);
ALTER TABLE workflow ADD COLUMN author_account text REFERENCES account(id);
ALTER TABLE run ADD COLUMN author_account text REFERENCES account(id);

-- A change of a setting, a limit or a state that overwrites what was there. `account_id` is whose thing it is; the actor
-- is a person (with an account), the computer the change was made on (with the computer), or the system (for automatic
-- workflow stops and cancellations, with neither). `detail` holds safe metadata, never a secret.
CREATE TABLE activity (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id       text NOT NULL REFERENCES account(id),
  subject          text NOT NULL,
  subject_id       text NOT NULL,
  action           text NOT NULL,
  actor            text NOT NULL CHECK (actor IN ('person', 'computer', 'system')),
  actor_account    text REFERENCES account(id),
  actor_device     text REFERENCES device(id),
  detail           jsonb NOT NULL DEFAULT '{}',
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((actor = 'person') = (actor_account IS NOT NULL)),
  CHECK ((actor = 'computer') = (actor_device IS NOT NULL))
);
CREATE INDEX activity_subject ON activity (subject, subject_id, id);
