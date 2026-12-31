---
type: bug
id: BUG-016
title: GET /api/tasks/:task can return a torn read of task.status and attempt.result
status: in-progress
severity: medium
reporter: Boris Tsekinovsky
created: 2026-12-31
provenance: Created by an AI agent through MarkView
related: f33-activity-tabs-and-project-selection
schema: 1
---

# GET /api/tasks/:task can return a torn read of task.status and attempt.result

## Summary

server/tasks.mjs:taskDetail queries task, attempts, approvals, events, messages, reviews and computer via separate Read Committed pool.query calls without a repeatable-read snapshot. When GET /api/tasks/:task overlaps with the finished-event commit in server/channel.mjs, it returns a torn snapshot (task.status = 'running' alongside a non-null attempt.result). Also server/tasks.mjs:taskDetailOn omitted d.id from its computer query.

## Steps to reproduce

1. Start a task on a paired executor that finishes with a result.
2. Issue GET /api/tasks/:task concurrently with the executor's finished event transaction in server/channel.mjs (which updates attempt.result and task.status atomically).
3. Observe server/tasks.mjs:taskDetail running separate Read Committed pool.query calls for task and attempt: task is read before commit ('running') and attempt is read after commit (result populated).

## Expected

GET /api/tasks/:task reads task, attempts, approvals, events, messages, reviews and computer from one REPEATABLE READ READ ONLY snapshot so task.status and attempt.result are always mutually consistent.

## Actual

GET /api/tasks/:task can return task.status = 'running' together with attempt.result populated (caught in test/history.test.mjs:73 during full npm test on 855cfc1d8aed).

## Environment

Node 22.22.3, PostgreSQL 18.7, macOS arm64, commit 855cfc1d8aedec97b357ca69438d646f82374d60
