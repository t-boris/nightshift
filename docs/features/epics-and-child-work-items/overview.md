---
type: feature
id: epics-and-child-work-items
title: P3.01 · F99 Epics and child work items
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second refresh of the wave, 2026-12-30: MarkView parity and epics made from a call"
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

# P3.01 · F99 Epics and child work items

## Idea

**Delivery**  P3.01 · Product record, calls and communication · Stage 1 · The product record

**Requires**  F35 · F53 (delivered)

**Problem**  A work item is a feature or a bug, and the list is flat. Large work cannot be grouped, a plan cannot be split into pieces that several people and agents take in parallel, and a call that covers five things becomes one item.

**Build at this stage**  A work item gets the kind "epic", and any item may have a parent. An epic shows its children with their states, a progress line and the sum of their cost; it is done when its children are done or dropped. A project's Work items can be shown as a list, as a tree or grouped by epic. A workflow plan step may propose child items (title, criteria, order); a person accepts all or some, and they are created under the item. With GitHub issues (F38) an epic is an issue with sub-issues.

**Pass this stage**  Create an epic with three children in a project's Work items and finish two: the epic shows 2 of 3 and their cost. Run a plan step on a large item: it proposes four children; accept three: three items appear under it with their criteria. Drop the last open child: the epic becomes done. On GitHub the epic's issue lists its children.

**Later**  "Blocked by" between items, milestones, an epic across projects.

## Problem

## Scope
