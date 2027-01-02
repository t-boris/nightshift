---
type: bug
id: BUG-029
title: Retrying a Cockpit step that has not failed answers 200 and adds an empty blocked iteration
status: done
severity: low
reporter: Boris Tsekinovsky
created: 2027-01-01
provenance: Created by an AI agent through MarkView
related: wave-1-nightshift-dogfood
schema: 1
---

# Retrying a Cockpit step that has not failed answers 200 and adds an empty blocked iteration

## Summary

POST /api/cockpit/batches/:id/retry with the stepKey of a step in status blocked (waiting behind a failed step) returns 200 and inserts a new `blocked` row in cockpit_batch_step (iteration 2 of the step) instead of refusing, as it does for queued, running and succeeded steps (409). Nothing starts early, but the history shows an iteration that never happened and the step list grows. Only the initiator may retry (other members get 404): that rule is by design and is recorded as a question for the owner, not as a bug.

## Steps to reproduce

1. Start a Cockpit batch of two dependent steps where the first one fails (the test command exits 1)
2. POST /api/cockpit/batches/<id>/retry with {"stepKey": "<second step>"} (status blocked)
3. Read cockpit_batch_step for the batch

## Expected

409 \"Step is blocked by a failed step; retry the failed step first.\" No new row.

## Actual

200; a second `blocked` row for the step (iteration 2).

## Environment

Candidate 5c6d569df9daaeba31bacee5e2fe8c15e45bb0c8, verification site, Mac A (verify/tools/scen3.mjs).
