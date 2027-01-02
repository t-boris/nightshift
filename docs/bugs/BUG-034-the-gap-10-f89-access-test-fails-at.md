---
type: bug
id: BUG-034
title: The Gap 10 (F89) access test fails at random because background work changes call_notice while it probes 141 routes
status: backlog
severity: medium
reporter: Boris Tsekinovsky
created: 2027-01-02
provenance: Created by an AI agent through MarkView
related: wave-1-nightshift-dogfood
---

# The Gap 10 (F89) access test fails at random because background work changes call_notice while it probes 141 routes

## Summary

test/access.test.mjs "Gap 10 (F89): every route taking kind repository refuses foreign project_repository ids identically to missing ones" takes a fingerprint of the tables, probes every signed-in route, and compares again. The service's own background dispatch (server/push.mjs sets call_notice.announced_at for rows in state 'asking') can change a call_notice row in between, so the test reports changed = ['call_notice'] although no probe wrote anything. The same code passes and fails on different runs.

## Steps to reproduce

1. Run the CI test shard that contains test/access.test.mjs (shard 2 of 4) several times on the same commit, for example the tree 07944b2a86a75a727d621cd473afdd125749abf2
2. Look at the result of the Gap 10 (F89) test

## Expected

The test passes whenever the routes did not change data: what it compares is only what the probes could have written, and background dispatch cannot move it.

## Actual

GitHub Actions run 53234584177 on main 465c41299dcf1ca3c192edf193a6cb482143ff94 failed shard 2 with "Expected values to be strictly deep-equal: + ['call_notice'] - []" at test/access.test.mjs:979. Pull request 105 ran the identical tree (07944b2a…, head 4b40c46) a few minutes earlier and shard 2 passed. Commit cfb58a4 ("Isolate synthetic push approvals from concurrent dispatch in the access test") fixed the same kind of race for another table.

## Environment

GitHub Actions ubuntu runner, Node 22, PostgreSQL 18, shard 2 of 4. Not related to #103: the failing test and server/push.mjs are untouched by the branch.
