---
type: feature
id: one-place-for-access-checks-and-who-did
title: P2.01 · F86 One place for access checks, and who did what
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: server/app.mjs routes are one chain and each module filters by account_id itself; approval.answered_by holds a role, work_note and work_event have no author"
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
priority: critical
---

# P2.01 · F86 One place for access checks, and who did what

## Idea

**Delivery**  P2.01 · Team platform · Stage 1 · Foundations for sharing

**Requires**  F04 · Projects and working folder (delivered)

**Problem**  Every query filters by the account by itself, in about sixty routes, and records name a role ("owner", "manager", "rule") or nobody. Sharing a project on top of that would mean sixty places where a leak can hide, and a history that cannot say which of three people answered, approved or changed a limit. This card changes nothing the owner sees; it makes sharing safe to build.

**Build at this stage**  One function answers "may this account do this to this thing", and every route goes through it before its module runs. Today it answers from ownership only. Every record a person causes keeps who did it: answers, approvals, notes, state changes, settings and limits. A test walks every route as a second account and expects a refusal that does not reveal that the thing exists.

**Pass this stage**  The suite has a test that calls each signed-in route with another account's ids and gets "not found" each time; a route added without the check fails that test. Answer a question, approve a review, change a limit: the history of each shows the account that did it.

**Later**  Roles of members (F06), a readable audit view.

## Problem

## Scope
