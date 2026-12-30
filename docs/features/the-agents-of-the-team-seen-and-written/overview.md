---
type: feature
id: the-agents-of-the-team-seen-and-written
title: P2.18 · F114 The agents of the team, seen and written to by every member
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Owner, 2026-12-30: members see all agents of the team wherever they run and can go in and write"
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

# P2.18 · F114 The agents of the team, seen and written to by every member

## Idea

**Delivery**  P2.18 · Team platform · Stage 2 · People and shared computers

**Requires**  F05 · F86 · Keep secrets out of stored agent output · Agent terminals and computer operations (delivered)

**Problem**  Each person sees only their own agents. In a team the work of a night is spread over eight computers and three people, and a teammate who sees an agent going wrong can do nothing about it.

**Build at this stage**  A project's Agents shows every agent working for the project, on whose computer and started by whom, as it runs. Any member opens any of them, reads its terminal, writes to it, answers its question and stops it. Every line and every action carries the name of who did it, and the starter is told when somebody else stepped in. Output passes the removal of secrets before it leaves the computer. Two things stay with the owner of the computer: switching an agent to full access, and "always allow" rules for that computer. A member can mark a conversation of their own as private before it starts; it is then listed without its content.

**Pass this stage**  Three members run agents on five computers: the project's Agents lists all of them with owner, starter and state. A teammate opens another member's agent, writes a correction and answers its question: the agent goes on, the terminal shows the teammate's name, and the starter gets a notification. The teammate tries "always allow" on that computer: refused. A token printed by the agent is shown as removed for everyone. A private conversation shows only that it exists.

**Later**  Following an agent with notifications, a wall of all agents for a screen in the room.

## Problem

## Scope
