---
type: bug
id: BUG-006
title: Answering a request can deadlock with the project manager's tick
status: in-progress
severity: medium
reporter: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView
schema: 1
---

# Answering a request can deadlock with the project manager's tick

## Summary

When the owner answers a request at the moment the service hands that request to the project manager, Postgres reports "deadlock detected" and the answer fails with 503. The same race makes a manager test fail now and then, and the tests after it time out.

## Steps to reproduce

1. Run test/manager.test.mjs while the machine is busy (several CPU-bound processes), a few times
2. Watch the test "the owner may answer a request while it is with the manager" (the answer returns 503) and the tests after it (they time out)
3. Run with NIGHTSHIFT_TEST_LOG=1: the service logs "Request ... failed: deadlock detected"

## Expected

Answering a request waits for the manager's tick and then succeeds. Every writer takes the locks in one order: the computer, then the task, then the request.

## Actual

answerApproval locks the request first and then the computer (appendCommand updates the device row); deliverRouted and applyVerdicts lock the computer first and then the request. Two transactions that cross wait for each other and Postgres kills one. A second weakness: the test that stops a manager "while it holds" a request does not wait until the manager was told, and fails when the request is handed over as "could not be reached".

## Environment

Service on Node 22 and PostgreSQL; seen 4 times in 8 runs of the manager tests under load, and once in the full suite
