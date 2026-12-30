---
type: feature
id: open-registration-and-password-recovery-by-email
title: P2.51 · F97 Open registration and password recovery by email
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: F04 \"Later\"; no code sends e-mail; recovery is an operator script"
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
priority: low
---

# P2.51 · F97 Open registration and password recovery by email

## Idea

**Delivery**  P2.51 · Team platform · Stage 6 · Shared capacity and people outside

**Requires**  F04 (delivered) · F05

**Problem**  An account can be created only with a one-time code from somebody who has one, and a forgotten password with no linked GitHub or Google sign-in locks the account: recovery is a script run by the operator. For three friends who sign in with GitHub this is enough; for anyone further it is not.

**Build at this stage**  The service can send e-mail. A person registers with an address they confirm, or with GitHub or Google. A forgotten password is reset through a link sent to the confirmed address, and every session of the account ends when it is used. The operator can keep registration closed (invitation only), which stays the default.

**Pass this stage**  With registration open, create an account with an e-mail address: it works only after the link was opened. Reset its password: the old sessions are gone. With registration closed, the same page says an invitation is needed.

**Later**  Leaving the installation with one's data, deleting an account.

**Needs the owner**  A service for sending e-mail (a new outside dependency).

## Problem

## Scope
