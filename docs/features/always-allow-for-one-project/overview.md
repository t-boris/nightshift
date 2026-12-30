---
type: feature
id: always-allow-for-one-project
title: P2.28 · F94 Always allow for one project
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: device.allow_rules are per computer and applied to every task on it (server/channel.mjs)"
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
priority: medium
---

# P2.28 · F94 Always allow for one project

## Idea

**Delivery**  P2.28 · Team platform · Stage 4 · Rules and quality of the work

**Requires**  Concierge settings, permission modes and Always allow (delivered)

**Problem**  An "always allow" rule belongs to a computer. A command allowed while working on one project is then allowed for every other project on that computer, including a client's.

**Build at this stage**  "Always allow" offers two choices: for this project on this computer, or for everything on this computer. The list of rules shows the project of each and can be filtered. Existing rules stay as they are, marked "everything on this computer", and can be narrowed to a project.

**Pass this stage**  Allow `npm test` for project A. The same command in project B on the same computer still asks. Narrow an old rule to project A: B asks again. Remove the rule: A asks again.

**Later**  Rules proposed to all members of a project through the repository.

## Problem

## Scope
