---
type: bug
id: BUG-007
title: A voice session that was given up stays on the computer after a failed run
status: in-progress
severity: medium
reporter: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView
schema: 1
---

# A voice session that was given up stays on the computer after a failed run

## Summary

When the owner gives up a voice session while the computer is fetching its pieces, the fetch fails (the session is gone) and the run ends with the error. The nudge that arrived during the run, which tells the computer to forget the session, is dropped, so the folder with the sound stays until some later nudge.

## Steps to reproduce

1. Run test/voice.test.mjs while the machine is busy, a few times
2. Watch "what is given up is erased on the service and on the computer": it times out waiting for the computer to forget the session (2 of 6 runs under load)

## Expected

The sound of a session that was given up is erased on the computer, whatever the timing of the delete and of the fetch.

## Actual

executor/client.mjs #voice runs serveVoice in a do/while loop that repeats when a nudge came during the run, but the try/catch sits outside the loop: an error ends the loop and the pending repeat is lost. Fixed by catching the error inside the loop. Not reproduced in 10 runs under load after the change.

## Environment

Executor on the computer (Node 22); WebSocket transport, which has no polling of its own
