---
type: bug
id: BUG-011
title: Background ticks on the production service fail with Query read timeout
status: backlog
severity: low
reporter: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView
---

# Background ticks on the production service fail with Query read timeout

## Summary

The runtime log of the production service shows "Query read timeout" every few minutes, written by the background ticks (Dispatch tick, Project manager, Workflow runs) under unrelated requests. No request of the owner was logged as failed in the same hour. Whether it can turn into a visible "Service unreachable" is not proven.

## Steps to reproduce

1. Read the log: vercel logs --environment production --since 1h --no-branch
2. Search it for 'Query read timeout'
3. Note that every line is a tick, not the request it is attached to

## Expected

Background ticks either finish or fail for a reason that is named, and the log holds no recurring timeout on a healthy, tiny database.

## Actual

vercel logs of 2026-12-30 (13:20-14:15 UTC, revision 44cd075): about 30 lines "Dispatch tick failed: Query read timeout", "Project manager: Query read timeout" and "Workflow runs: Query read timeout", each attached to a different request (/api/overview, /api/questions, /api/proposals, /api/executor/analyses/claim). The pool has query_timeout 10000 ms. The database is small (tables of tens of rows), had 7 idle connections and 1 active one when read, and its compute is fixed at 0.25 CU. No line "Request ... failed" in the same hour and no 5xx.

## Environment

Production https://nightshift-wheat-theta.vercel.app, revision 44cd075, schema 22, Neon free plan, compute 0.25 CU fixed, Vercel function runtime nodejs22.x
