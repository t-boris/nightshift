-- Presence and availability live in the database so that any service instance can answer for a device (F76),
-- and a paused or stopped executor advertises no slot (F11).
ALTER TABLE device ADD COLUMN connected_until timestamptz;
ALTER TABLE device ADD COLUMN accepting_work boolean NOT NULL DEFAULT true;
ALTER TABLE device ADD COLUMN transport text CHECK (transport IN ('websocket','https'));
