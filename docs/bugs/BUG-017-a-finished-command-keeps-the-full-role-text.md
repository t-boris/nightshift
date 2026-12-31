---
type: bug
id: BUG-017
title: A finished command keeps the full role text in the database and in the executor's journal
status: backlog
severity: low
reporter: Boris Tsekinovsky
created: 2026-12-31
provenance: Created by an AI agent through MarkView
related: agent-roles-with-a-system-prompt-that-is
---

# A finished command keeps the full role text in the database and in the executor's journal

## Summary

Found by the separate security review of F115 (step 19, confidentiality note c). A start command carries the snapshot of the agent role, with its full prompt text. The service keeps the whole command in its command table after the attempt has ended, and the executor keeps it in its local journal of invocations (file mode 0600): acknowledging a command clears the outbox, but not the snapshot of the invocation. Role text is an instruction written by the owner, not a credential, and it is also kept on purpose in task.agent_role so that an old task shows its version. Still, how long a full command needs to stay after its attempt ended was never decided. This is a retention finding, not an access one: no other account can read either copy (F86 probes, 404). Agreed by the Cockpit supervisor as a separate finding outside F115; redaction of output values belongs to F87.

## Steps to reproduce

1. Start a task with a role whose prompt holds a synthetic marker
2. Wait until the task has ended
3. Search the command table of the service database and the executor's state folder for the marker: both still hold it

## Expected

A decided keeping period for finished commands: once an attempt has ended and recovery no longer needs its command, the command (or at least the role prompt inside it) is removed from the command table and from the executor's invocation journal, while the task keeps the role name and version it ran with.

## Actual

server/tasks.mjs appendCommand stores the full command and nothing removes it after the attempt ends; executor/state.mjs keeps the invocation snapshot after the acknowledgement.

## Environment

Branch feat/agent-roles-with-a-system-prompt-that-is at 102e342 (static finding of the review at c488220, still true)
