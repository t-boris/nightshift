---
type: bug
id: BUG-010
title: Sound kept on a computer is not erased when a voice session comes and goes unseen, or when the computer connects
status: in-progress
severity: medium
reporter: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView
schema: 1
---

# Sound kept on a computer is not erased when a voice session comes and goes unseen, or when the computer connects

## Summary

The service tells a computer about voice sessions only when its own periodic look sees a change. A session that is opened and given up between two looks is never seen, yet the computer may have looked in between (for an unrelated nudge) and created the folder for it; and after a restart or a reconnect the computer does not look at all. The sound of a discarded recording then stays on the owner's disk until some later session happens to nudge the computer.

## Steps to reproduce

1. Run test/voice.test.mjs a few dozen times while the machine is busy (several spinning processes); 3 of 12 and 1 of 23 runs failed in "what is given up is erased on the service and on the computer"
2. The debug log of a failing run shows one nudge arriving late, the computer looking at the list while the new session existed (received 0) and creating its folder, no nudge for the session itself (the service never saw it), and no later look
3. Restart the computer app while a folder of sound is kept in ~/.nightshift/voice: nothing removes it after the connection is back

## Expected

Sound is erased on the computer once the service no longer wants it, whatever the timing of nudges, restarts and reconnects.

## Actual

executor/client.mjs looked at its voice sessions only when nudged (or every 2 seconds over HTTPS requests). Fixed: it looks once after every connection (welcome), and again every 2 seconds for as long as any sound is kept. A test restarts the computer with a leftover folder and nothing pending on the service; it times out on the old code. The race itself is shown by the 30 runs under heavy load: 0 failures with the change, against 3 of 12 and 1 of 23 before.

## Environment

Executor on the computer, WebSocket transport; the machine busy enough to delay frames
