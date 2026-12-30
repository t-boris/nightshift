---
type: bug
id: BUG-015
title: On a Linux computer with BusyBox the executor prints a ps usage error and loses its stale-lock check
status: backlog
severity: low
reporter: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView
---

# On a Linux computer with BusyBox the executor prints a ps usage error and loses its stale-lock check

## Summary

executor/state.mjs startedAt() runs `ps -o lstart= -p PID`. BusyBox ps (Alpine) has neither -p nor the lstart column, so the call fails: the usage text goes to the executor log at every start, startedAt() returns null, and runningPid() compares null with null. The check that tells a live executor apart from a later process that reused its PID is therefore off on such computers. Seen on the P2 stand L1 (Alpine container) in the baseline run at 62df3b8 and again at 122ff9e (F86); F86 did not change executor/.

## Steps to reproduce

1. Start the P2 stand (node stand.mjs up) so that L1 runs in its Alpine container
2. Read the L1 executor log (node stand.mjs collect, logs/executor-l1.log)

## Expected

The executor starts without a ps error, and on Linux it still records the start time of its process (for example from /proc/PID/stat) so a reused PID is not taken for a running executor.

## Actual

The log begins with "ps: unrecognized option: p" and the BusyBox usage text; the lock keeps started: null, so the start-time check never applies on that computer.

## Environment

P2 stand, computer L1: Alpine, BusyBox v1.38.0, executor from revisions 62df3b8 and 122ff9e
