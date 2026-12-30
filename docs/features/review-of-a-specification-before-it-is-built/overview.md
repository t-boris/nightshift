---
type: feature
id: review-of-a-specification-before-it-is-built
title: P3.10 · F107 Review of a specification before it is built
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second refresh of the wave, 2026-12-30: MarkView parity (Review and findings), as a workflow step"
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

# P3.10 · F107 Review of a specification before it is built

## Idea

**Delivery**  P3.10 · Product record, calls and communication · Stage 2 · From a call to work

**Requires**  F53 (delivered) · F82 · The specification of a work item

**Problem**  A review step exists only after an implementation. Nobody reads the specification for gaps before an agent spends a night on it.

**Build at this stage**  A review step may stand before implement, with a purpose per reviewer (security, data, failure cases, UX, cost) and a model. Each reviewer returns findings bound to a criterion, to a dimension or to something that is missing. A finding is resolved by changing the specification, accepted as a risk with a reason, or rejected. Open blocking findings refuse "ready". Findings and how each was resolved are kept on the item.

**Pass this stage**  Review an item that says nothing about failure: the "failure cases" reviewer returns a finding, and "ready" is refused naming it. Add a criterion and resolve the finding: "ready" is accepted. Accept a second finding as a risk with a reason: the history shows who did.

**Later**  Reviewers proposed from the risk of the item, review of a whole epic.

## Problem

## Scope
