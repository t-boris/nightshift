-- Each computer may offer a concierge: an agent that looks after the computer itself. Its conversation is a
-- task in a directory of its own, so delivery, questions and history work as for any task.
ALTER TABLE repository ADD COLUMN kind text NOT NULL DEFAULT 'git';
