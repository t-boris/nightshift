---
type: feature
id: a-change-is-delivered-as-a-pull-request
title: P2.21 · F92 A change is delivered as a pull request
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: owner uses GitHub for everything; server/delivery.mjs merges by a local squash; no code opens a pull request; a workflow run leaves the work item in \"implementing\"; F61 REQ-002 merge modes"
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

# P2.21 · F92 A change is delivered as a pull request

## Idea

**Delivery**  P2.21 · Team platform · Stage 3 · GitHub is the backbone

**Requires**  F61 · F64 · F59 · F53 (delivered) · F38

**Problem**  Delivery today is a squash merge on one computer after a click of the owner, with a diff on the site cut at 400 KB. A team reviews on GitHub: a pull request, comments, required checks and branch protection. And a workflow run does not finish the work: it ends "succeeded" while the item stays in "implementing", and review and merge are separate hand actions.

**Build at this stage**  With a grant given on the computer, a finished task pushes its branch and opens a pull request through that person's own `gh`, linked to the work item and its issue, with the summary, the evidence and the cost. The site shows the state of the pull request: reviews, checks, conflicts. Review comments on GitHub can be sent back to the agent as a follow-up with one press. Merging happens through GitHub under its branch protection; the work item becomes done when the pull request is merged. A workflow gets two step kinds, "open pull request" and "wait for merge", so a run can carry an item to the end. The local squash merge stays for repositories without a remote.

**Pass this stage**  Run a work item through a workflow in a repository with branch protection: a pull request appears under the member's name, with required checks. A teammate requests a change on GitHub: one press sends it to the agent, a new commit arrives. The teammate approves and merges on GitHub: the item is done, the run succeeded, the issue is closed. Cut the connection while the pull request is being opened: exactly one exists.

**Later**  Automatic merge when the rules allow it, a merge queue, one change across several repositories.

## Problem

## Scope
