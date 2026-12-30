-- A project manager answers the questions and permission requests of its workers first. A request waits "with the
-- manager" until it is answered, passed on, or the time runs out; then it belongs to the owner.
ALTER TABLE approval ADD COLUMN routed_to text CHECK (routed_to IN ('manager'));
ALTER TABLE approval ADD COLUMN routed_task text REFERENCES task(id);
ALTER TABLE approval ADD COLUMN routed_at timestamptz;
-- When the manager was told, and what it decided until that is applied (both are done by the tick, not by ingest).
ALTER TABLE approval ADD COLUMN routed_sent_at timestamptz;
ALTER TABLE approval ADD COLUMN manager_verdict jsonb;
ALTER TABLE approval ADD COLUMN manager_note text;
-- Who decided: the owner, the manager, or a rule of "Always allow".
ALTER TABLE approval ADD COLUMN answered_by text CHECK (answered_by IN ('owner', 'manager', 'rule'));
UPDATE approval SET answered_by = CASE WHEN detail ? 'byRule' THEN 'rule' ELSE 'owner' END WHERE status = 'answered';
CREATE INDEX approval_with_manager ON approval (routed_task) WHERE routed_to IS NOT NULL AND status = 'pending';
CREATE INDEX approval_with_verdict ON approval (routed_at) WHERE manager_verdict IS NOT NULL AND status = 'pending';
