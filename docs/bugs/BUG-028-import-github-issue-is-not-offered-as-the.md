---
type: bug
id: BUG-028
title: Import GitHub issue is not offered as the next action when every copy is ready but no working folder is set
status: done
severity: low
reporter: Boris Tsekinovsky
created: 2027-01-01
provenance: Created by an AI agent through MarkView
related: where-the-project-runs-environments-status-and-logs
schema: 1
---

# Import GitHub issue is not offered as the next action when every copy is ready but no working folder is set

## Summary

server/workbench.mjs computeNextAction checks the working folder (choose_folder, folder_pending) before it looks at whether any repository is missing. A project whose repositories are all prepared and whose agent is ready, but whose Mac has no working folder chosen, gets the next action "Set a working folder on <Mac> before preparing copies" (tone wait) and never reaches "ready" (Import GitHub issue / Start). The folder is only needed to prepare missing copies. The same wording appears in the site and the Mac window.

## Steps to reproduce

1. Prepare every repository of a project on a Mac (copies ready) and make sure the agent is signed in
2. Clear the working folder of that Mac (workspace settings) or use a project whose Mac never had one
3. Open the project Overview and read the readiness card next action

## Expected

All copies ready and agent ready gives the next action ready (import an issue, start work); the folder question appears only when at least one repository still has to be prepared.

## Actual

The card shows \"Choose folder\" and \"Set a working folder on Verify Mac A.\" while \"3 permitted clones\" are ready and \"Executor ready · Codex\" is shown next to it (verify/shots/site-workbench-1440.png).

## Environment

Candidate 5c6d569df9daaeba31bacee5e2fe8c15e45bb0c8, verification site http://127.0.0.1:4398, project \"NightShift pilot\", Mac A.
