---
type: feature
id: a-workflow-run-starts-by-itself-and-carries
title: P2.25 · F98 A workflow run starts by itself and carries the item to the end
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second refresh of the wave, 2026-12-30: the owner wants a fully automated development process for a team of three"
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

# P2.25 · F98 A workflow run starts by itself and carries the item to the end

## Idea

**Delivery**  P2.25 · Team platform · Stage 3 · From an issue to a merged pull request

**Requires**  F53 (delivered) · F92 · F20 · F34

**Problem**  A run is started by hand for one item, always with the newest version of its workflow, and ends "succeeded" while the item stays in "implementing". Review, merge and the release tag are separate hand actions. Nothing can be left to run overnight from a list of issues.

**Build at this stage**  A project can switch on "start by itself": an item that becomes ready (imported from a GitHub issue with a chosen label, promoted from a call, or made ready by a person) starts the project's default workflow, within the project's limits and at most N at a time. Two step kinds are added: "merge when the rules allow" (GitHub's own auto-merge under branch protection, only where the project's delivery rule for merge says allow) and "tag a release". A review step's verdict counts as the review of the item when the project says so; otherwise a person's gate stays. A finished run moves its item to done on the merge; a failed one leaves it with the reason and tells its owner. The project's Overview shows what runs by itself, what waits for a person and why.

**Pass this stage**  Label three issues on GitHub in a project with "start by itself" and at most two at a time: two runs start and the third waits. Each opens a pull request, passes its checks, is merged by GitHub and closes its item and issue with nobody pressing anything; a release tag lists the three. Set the delivery rule for merge to "ask": the run stops at a gate in the inbox. Use up the project's limit: the next run does not start and says why.

**Later**  Order by priority and by dependencies between items, a merge queue, starting on a schedule.

## Problem

## Scope
