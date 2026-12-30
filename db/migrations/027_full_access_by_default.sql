-- The owner decided that agents work with full access everywhere (2026-12-30). What was saved before as a mode
-- (a computer's modes for its concierge, a project's mode for its manager) is dropped so that the default applies.
UPDATE device SET concierge_settings = concierge_settings - 'modes' WHERE concierge_settings ? 'modes';
UPDATE project SET settings = settings - 'permission' WHERE settings ? 'permission';
