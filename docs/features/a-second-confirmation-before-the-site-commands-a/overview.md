---
type: feature
id: a-second-confirmation-before-the-site-commands-a
title: P2.19 · F88 A second confirmation before the site commands a computer
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: risk listed in tasks/todo.md (\"a concierge is remote control of the computer\"); sessions last 30 days"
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

# P2.19 · F88 A second confirmation before the site commands a computer

## Idea

**Delivery**  P2.19 · Team platform · Stage 2 · People and shared computers

**Requires**  F04 · Computers view, concierge and speaking to agents (delivered) · F86

**Problem**  Whoever holds a signed-in browser session commands every computer of that account for thirty days: launch an agent, talk to the concierge, allow a command. With three accounts and about eight computers, one lost laptop or stolen session reaches a lot.

**Build at this stage**  An account can switch on a second factor (a passkey or a code from an authenticator app). Actions that command a computer (launching an agent, a message to the concierge, "always allow", changing a mode, pairing, lending a computer, and starting work on another member's computer) ask for it again when the last confirmation is older than a time the person sets. Each computer can also require its own approval, in its menu app or terminal, for a browser it has not seen before.

**Pass this stage**  Sign in on a new browser with the second factor. Launch an agent: confirmed once, then not again within the set time. Copy the session cookie to another browser: the first command asks for the factor and the computer shows "new browser". Lend a computer: the factor is asked.

**Later**  Hardware keys required for full access, sign-in alerts.

## Problem

## Scope
