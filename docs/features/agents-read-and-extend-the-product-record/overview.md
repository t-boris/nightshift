---
type: feature
id: agents-read-and-extend-the-product-record
title: P3.05 · F103 Agents read and extend the product record
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second refresh of the wave, 2026-12-30: MarkView parity (MCP server over features, bugs and statuses)"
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
ui_change: no
priority: high
---

# P3.05 · F103 Agents read and extend the product record

## Idea

**Delivery**  P3.05 · Product record, calls and communication · Stage 1 · The product record

**Requires**  F16 (delivered) · F86

**Problem**  The MCP server of a computer offers four tools, all about tasks. An agent in a terminal of its own, or inside another tool, cannot read a work item's criteria, add a decision, file a bug or ask where an item stands, so the record is kept by hand or not at all.

**Build at this stage**  The MCP server adds tools for the record of the project the agent works in: list and read work items with their criteria, notes and status; create an item, a bug or a child item; add a criterion, a decision or a question; tick a criterion with its evidence; ask for a change of status, refused with the reason when the evidence is missing; read the approved proposals of calls; ask the person a question that reaches the inbox. Everything an agent writes is marked as written by an agent, and what records a person's approval cannot be set through the tools. The access function decides what the agent of a task may touch: its own project only.

**Pass this stage**  From a Claude Code session in a project folder list the items, read one, add a decision and file a bug: both appear on the site marked "by an agent". Ask for "done" without a merge: refused with the reason. Try to approve a criterion: refused. Read an item of another project: not found.

**Later**  The same tools on the hosted service for agents that run elsewhere, notifications to other systems.

## Problem

## Scope
