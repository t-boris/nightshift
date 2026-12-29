-- An executor may launch only after a lease renewal. Without one, an expired attempt never ran.
ALTER TABLE attempt ADD COLUMN launch_granted_at timestamptz;
