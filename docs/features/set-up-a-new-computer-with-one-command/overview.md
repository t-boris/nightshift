---
type: feature
id: set-up-a-new-computer-with-one-command
title: P2.02 · F80 Set up a new computer with one command
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView from Second-wave review 2026-12-30; stage 5 of the concierge plan in tasks/todo.md (unticked); F11 and F12 "Later"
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

# P2.02 · F80 Set up a new computer with one command

## Idea

**Delivery**  P2.02 · Team platform · Stage 1 · Every computer

**Requires**  F11 · F12 (delivered) · NightShift on Windows and Linux

**Problem**  Adding a computer means a checkout of the repository, Node 22 and a build by hand, and after a reboot nothing starts the executor. Three people with about eight computers cannot work like that, and a teammate should not need the source at all.

**Build at this stage**  The site has "Add a computer" with one line to paste for macOS, Windows and Linux. It downloads a self-contained NightShift (its own runtime, no checkout, no build), pairs with the one-time code inside the line, registers itself to start with the computer (launchd, systemd, a Windows service) and reports which agents are installed and signed in. The settings of a computer live on the site: its name, its working folder, slots and hours. Full access and the concierge stay switches on the computer itself. At every start the executor removes recordings past their deadline.

**Pass this stage**  Paste the line on an empty Mac, an empty Windows machine and an empty Linux machine: each appears on the site within minutes with its name, its agents and what is missing. Reboot: each is back by itself and a waiting task starts. Rename one and change its working folder from the site. Paste the line a second time: nothing is duplicated.

**Later**  The concierge installs and signs in missing agents, enrolment of many computers at once.

## Problem

## Scope
