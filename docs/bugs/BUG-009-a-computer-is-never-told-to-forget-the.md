---
type: bug
id: BUG-009
title: A computer is never told to forget the last voice session that was given up
status: in-progress
severity: medium
reporter: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView
schema: 1
---

# A computer is never told to forget the last voice session that was given up

## Summary

Over the socket the service tells a computer to look at its voice sessions only when the list of pending sessions changed and is not empty. When the owner gives up the last session, the list becomes empty, no message is sent, and the computer keeps the sound it had already taken until some later session happens to nudge it. Sound stays on the owner's disk although the owner discarded it.

## Steps to reproduce

1. Pair a computer that is connected over the WebSocket
2. Open a voice session, send one piece of sound, wait until the computer has taken it
3. Discard the session (DELETE /api/voice/:id)
4. The computer is not told: the folder of the session stays in ~/.nightshift/voice until a later session nudges it
5. In the suite this shows as a flaky "what is given up is erased on the service and on the computer" (it failed in a full run after BUG-007 was fixed): it passes when the computer happens to ask after the delete and fails when it asked just before

## Expected

Whenever the set of pending sessions changes, including to empty, the computer is told, looks at the list and erases what is no longer wanted.

## Actual

server/channel.mjs nudgeVoice sends the frame only if rows.length is not zero. Fixed by sending it for every change. A scripted-device test in test/protocol.test.mjs holds the socket, discards the only session and expects a voice frame; it times out on the old code. BUG-007 was a real but narrower case (a failed run lost the repeat) and did not explain this failure.

## Environment

Service and executor over WebSocket (the HTTPS transport polls every 2 seconds and is not affected)
