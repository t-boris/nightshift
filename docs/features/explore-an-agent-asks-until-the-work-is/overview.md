---
type: feature
id: explore-an-agent-asks-until-the-work-is
title: P3.09 · F106 Explore, where an agent asks until the work is understood
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second refresh of the wave, 2026-12-30: MarkView parity (Explore), as a workflow step"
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

# P3.09 · F106 Explore, where an agent asks until the work is understood

## Idea

**Delivery**  P3.09 · Product record, calls and communication · Stage 2 · From a call to work

**Requires**  F53 · Agent questions and notifications (delivered) · The specification of a work item

**Problem**  MarkView asks questions until a feature is understood. In NightShift an item goes to an agent as it is, and what was unclear shows up later as a wrong implementation.

**Build at this stage**  A workflow step gets the role "explore". The agent reads the item, its sources and the repository and asks the owner of the item the questions that block it, one at a time, in the inbox and by push, each with suggested answers. Every answer is kept as an answered question on the item and may settle a decision or add a draft criterion. The step ends when the dimensions of the specification are known or the person says "enough", and it has a limit of its own. In a shared project the members who may answer are those the access allows.

**Pass this stage**  Run explore on a thin item: three questions arrive on a phone, each with options. Answer two and skip one: the item holds two answered questions, a new draft criterion and one open question, and its readiness says so. With a limit of 0.05 USD the step stops and names the limit.

**Later**  Questions to several people at once, explore by voice.

## Problem

## Scope
