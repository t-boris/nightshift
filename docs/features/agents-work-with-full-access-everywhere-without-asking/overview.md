---
type: feature
id: agents-work-with-full-access-everywhere-without-asking
title: Agents work with full access everywhere, without asking
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Owner, 2026-12-30: \"Везде DangerouslySkipPermissions, и все, без всяких асков\""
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

# Agents work with full access everywhere, without asking

## Idea

The owner decided (2026-12-30) that every agent works with full access, with no questions: the concierge, a project manager, the agent of an ordinary task and each step of a workflow. Before, only a concierge on a computer that had switched full access on was trusted, a manager never was, and a task always asked. Now full access is the default everywhere. Only the computer itself can forbid it for one agent (concierge full-access <agent> off), a launch can still choose ask or auto, and an installation can bring the questions back with NIGHTSHIFT_DEFAULT_PERMISSION. Saved modes of computers and projects are dropped by a migration so that the default applies. Consequence stated to the owner: anyone signed in to the site can have a command run on a paired computer without an approval.

## Problem

## Scope
