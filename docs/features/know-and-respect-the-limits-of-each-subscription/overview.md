---
type: feature
id: know-and-respect-the-limits-of-each-subscription
title: P2.10 · F83 Know and respect the limits of each subscription
status: in-review
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: the personal half of F24; nothing in executor/ or server/ detects a plan limit; server/subscriptions.mjs matches by provider name only"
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
updated: 2026-12-31
---

# P2.10 · F83 Know and respect the limits of each subscription

## Idea

**Delivery**  P2.10 · Team platform · Stage 1 · Foundations for sharing

**Requires**  F30 · F29 · F21 · F26 (delivered)

**Problem**  Nothing knows that a subscription has a limit. An agent that reaches its plan limit at night ends as an ordinary failed attempt, and the queue keeps sending it work. A subscription is tied only to a provider name, so two plans of one provider, a plan used on several computers and runs paid by an API key are mixed together. In a team every person has their own plans.

**Build at this stage**  A subscription says whose it is, which agent on which computers uses it, and whether that agent runs on the plan or on an API key. Adapters recognise "plan limit reached" and report it with the reset time when the agent gives one. The service then marks that agent on those computers as out until that time, stops sending it work, moves a waiting task to its fallback agent or leaves it waiting with that reason, and never switches to paid API use by itself. Limits and costs, and a project's Settings › Costs, show per subscription what is known of the current window and when it resets.

**Pass this stage**  With a stand-in and once with the real agent: start two tasks, the second with a fallback agent. After the limit the first waits with "plan limit, resets 14:00" and its owner is told; the second runs on the fallback and says why. After the reset the first starts by itself. A run paid by an API key adds nothing to the subscription's share.

**Later**  A reserve for one's own interactive use, spending what is left before a reset on low-priority work.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
