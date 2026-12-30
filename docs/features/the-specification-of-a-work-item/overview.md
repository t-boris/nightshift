---
type: feature
id: the-specification-of-a-work-item
title: P3.02 · F100 The specification of a work item
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second refresh of the wave, 2026-12-30: MarkView parity (overview, requirements, decisions, readiness)"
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

# P3.02 · F100 The specification of a work item

## Idea

**Delivery**  P3.02 · Product record, calls and communication · Stage 1 · The product record

**Requires**  F35 · F37 (delivered) · F86

**Problem**  MarkView keeps for every feature an overview, what is understood and what is not, typed requirements that a person approves, and decisions with their alternatives. A NightShift work item has a title, a free description and criteria; a decision is one line. The team cannot see whether an item is understood well enough to be built, and an agent builds from whatever is there.

**Build at this stage**  A work item gets an owner, a priority, related items and an overview with the dimensions that matter (problem, users, main flow, permissions, failures, data, security), each marked known, partly known or unknown. A criterion gets a type (functional, security, UX, performance and so on) and is approved by a person; only approved criteria bind a run. A decision keeps its context, the alternatives, the choice, the reason and the consequences, as proposed or accepted. Readiness is computed from approved criteria, open questions and known dimensions and shown on the item and in lists; "ready" is refused below a threshold the project sets, with what is missing. The specification is published to the repository as Markdown by a task, as decisions are today, so it is versioned and readable without NightShift.

**Pass this stage**  Open an item promoted from a call: its criteria are drafts and its readiness is low and says why. Approve the criteria, answer the open question and mark two dimensions known: readiness rises and "ready" is accepted. Start a run: the agent's instruction holds the approved criteria and accepted decisions and none of the drafts. Publish: a Markdown file of the item arrives in the repository through a pull request.

**Later**  Overview templates per kind of work, comparison of two versions of a specification.

## Problem

## Scope
