---
type: feature
id: open-registration-and-password-recovery-by-email
title: P4.09 · F97 Open registration and password recovery by email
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

# P4.09 · F97 Open registration and password recovery by email

## Idea

**Delivery**  P4.09 · Knowledge, reuse and people outside · Stage 2 · People outside, and calls of our own

**Requires**  F04 (delivered) · F85 (the domain)

**Problem**  An account can be created only with a one-time code from somebody who has one, also when the person signs in with GitHub or Google, and a forgotten password is reset by a script the operator runs. For three friends this is enough; for anyone further it is not.

**Build at this stage**  The service sends e-mail through Resend, installed from the Vercel Marketplace, from the site's own domain. With registration open, a person creates an account without an invitation: with an address they confirm through a link, or with the existing GitHub or Google sign-in. "Forgot password" sends a link to the confirmed address; using it ends every session of the account, as the operator's reset does today. An invitation to a project can be sent by e-mail. Closed registration stays the default.

**Pass this stage**  With registration open, create an account with an e-mail address: it works only after the link was opened. Reset its password: the old sessions are gone. With registration closed, the same page says an invitation is needed.

**Later**  Leaving the installation with one's data, deleting an account.

**Needs the owner**  A service for sending e-mail (a new outside dependency).

## Problem

## Scope
