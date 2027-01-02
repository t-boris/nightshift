---
type: bug
id: BUG-024
title: Several requests with the same Idempotency-Key answer 503 instead of returning the existing Cockpit batch, X-Ray run or QA run
status: done
severity: medium
reporter: Boris Tsekinovsky
created: 2027-01-01
provenance: Created by an AI agent through MarkView
related: wave-1-nightshift-dogfood
schema: 1
---

# Several requests with the same Idempotency-Key answer 503 instead of returning the existing Cockpit batch, X-Ray run or QA run

## Summary

The start of a Cockpit batch (server/cockpit.mjs startBatch), of an X-Ray run (server/xray.mjs, about lines 995–1044) and of an E2E QA run (server/qa.mjs, about lines 155–203) reads "is there a row with this request key?" and then inserts. Two simultaneous requests with the same key both see nothing, and the second insert fails on the unique constraint (cockpit_batch_account_id_project_id_request_key_key). The caller gets 503 "The service failed while handling the request. Try again" although the first request succeeded. No duplicate row is written, but a double click or a retry of a slow request shows an error for a start that worked. Four simultaneous starts gave [201, 503, 503, 503] for X-Ray and for QA, and the same for a Cockpit batch. Tasks (ON CONFLICT DO NOTHING) and the F38 importer (8 simultaneous imports of the same issue gave one item and one source row) already do this correctly.

## Steps to reproduce

1. Sign in as a member of a project with a paired Mac
2. Send 4 simultaneous POST /api/projects/<project>/xray/runs (or /qa/runs, or /cockpit/batches) with the same Idempotency-Key and the same body
3. Read the four statuses and the server log

## Expected

One 201 and three 200 (or 201) answers with the same run or batch id; no error.

## Actual

[201, 503, 503, 503]; the server log shows `duplicate key value violates unique constraint "cockpit_batch_account_id_project_id_request_key_key"` (and the matching keys of X-Ray and QA).

## Environment

Candidate 5c6d569df9daaeba31bacee5e2fe8c15e45bb0c8, verification site on the stand image with PostgreSQL 18, two accounts, Mac A online. Script: verify/tools/scen3.mjs, scen4.mjs, scen5.mjs.
