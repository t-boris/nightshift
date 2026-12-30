---
type: feature
id: tell-me-when-work-finishes-fails-or-gets
title: P2.20 · F84 Tell me when work finishes, fails or gets stuck
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: server/push.mjs pushes only questions, requests and gates; vercel.json has no scheduled job; F77 \"Later: external alerting\""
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
priority: critical
---

# P2.20 · F84 Tell me when work finishes, fails or gets stuck

## Idea

**Delivery**  P2.20 · Team platform · Stage 2 · People and shared computers

**Requires**  Agent questions and notifications · Push notification when a workflow gate opens · F77 (delivered)

**Problem**  A push arrives only when an agent asks something or a gate opens. A task that finished or failed overnight, a run stopped by a limit and a computer that dropped off with work waiting are seen only by opening the site. On the hosted service nothing runs on a schedule, so a stuck item is noticed only when somebody makes a request.

**Build at this stage**  Each person chooses what they are told about, for the account and per project (in the project's Settings › General): finished, failed, stopped by a limit, waiting longer than a set time, a computer offline while it has work. A notification opens the exact item by its address. One summary can replace single notifications during chosen hours. The hosted service checks for stuck work on a schedule of its own, also when no computer is connected and no page is open.

**Pass this stage**  Close the site. A task finishes, a second one fails, a third is stopped by a limit: three notifications arrive on a Mac and on a phone, each opens its item. Turn a computer off while it holds a waiting task: a notification after the set time. Switch one project to "summary in the morning": nothing arrives at night, one summary arrives at the hour.

**Later**  Notifications in other places (GitHub comments, e-mail), rules per kind of work.

## Problem

## Scope
