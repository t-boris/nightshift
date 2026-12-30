---
type: feature
id: search-and-export-what-agents-did
title: P3.15 · F95 Search and export what agents did
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: tasks/todo.md \"The data is kept; no tool reads it yet\"; search covers instructions and messages only; /api/export leaves output out"
understanding:
  Problem: unknown
  Target Users: unknown
  Primary Workflow: unknown
  Permissions: unknown
  Failure Scenarios: unknown
  Data Model: unknown
  Notifications: unknown
  Security: unknown
  Analytics: unknown
  Dependencies: unknown
  Acceptance Criteria: unknown
schema: 1
ui_change: yes
priority: high
---

# P3.15 · F95 Search and export what agents did

## Idea

**Delivery**  P3.15 · Product record, calls and communication · Stage 3 · The team talks

**Requires**  Agent terminals and computer operations · F09 (delivered) · Keep secrets out of stored agent output

**Problem**  The complete output of every agent is stored, and nothing reads it. Search covers only instructions and messages, and the export leaves output out. "Where did an agent last run this migration" and "which runs failed with this error" cannot be answered.

**Build at this stage**  The search of Tasks, across all projects and inside a project, also covers agent output, questions and answers, the notes of work items, review notes, the words of calls, the team chat and the GitHub threads of items, narrowed by project, person, computer, agent and time. A hit opens the exact step of the terminal or the line of the call. A selection can be exported as one file with its output. A member finds only what they may see.

**Pass this stage**  Search for an error text that appeared once in a command's output last week: the hit opens that step. Narrow to one project and one agent. Export the three hits: the file holds instructions, output and results. A second account searching the same words finds nothing of the first.

**Later**  Search by meaning, saved searches, questions to an agent about the collected work.

## Problem

## Scope
