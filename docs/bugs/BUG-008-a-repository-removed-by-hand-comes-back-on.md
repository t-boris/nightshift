---
type: bug
id: BUG-008
title: A repository removed by hand comes back on the site after a concurrent sync
status: in-progress
severity: low
reporter: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView
schema: 1
---

# A repository removed by hand comes back on the site after a concurrent sync

## Summary

The executor posts its repositories one by one from a list it took at the start of a run. A repository removed meanwhile (the `repo remove` command in a terminal, or a folder that vanished and was withdrawn by another run) is posted again after the service had forgotten it, and stays on the site because no later run knows it.

## Steps to reproduce

1. Run test/projects.test.mjs under load (seen once in a full run): "a repository removed by hand stays away, and a vanished folder is withdrawn" ends with the removed repositories still listed

## Expected

A repository that was removed stays off the site.

## Actual

executor/client.mjs #syncRepositories can run twice side by side (welcome, timer, a request, the end of a task) and posts a list read before its awaits. Fixed by running one sync at a time and by withdrawing, at the end of a run, what was removed from the list while it ran. Not reproduced in 6 runs under load after the change; it was seen once in a full run before.

## Environment

Executor on the computer (Node 22)
