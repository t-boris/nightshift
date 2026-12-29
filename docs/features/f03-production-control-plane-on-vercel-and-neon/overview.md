---
type: feature
id: f03-production-control-plane-on-vercel-and-neon
title: P1.26 · F03 Production control plane on Vercel and Neon
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from V11 · docs/architecture/hosting.md · Owner brief · Docker Compose, Vercel and Neon
understanding:
  Problem: known
  Target Users: known
  Primary Workflow: known
  Permissions: partial
  Failure Scenarios: known
  Data Model: partial
  Notifications: n/a
  Security: partial
  Analytics: partial
  Dependencies: known
  Acceptance Criteria: known
schema: 1
ui_change: no
priority: high
updated: 2026-12-29
---

# P1.26 · F03 Production control plane on Vercel and Neon

## Idea

**Delivery**  P1.26 · Personal platform · Stage 3

**Requires**  [F02](../f02-postgres-schema-and-release-migrations/overview.md) · [F65](../f65-build-verification-deployment-and-rollback/overview.md) · [F10](../f10-backup-restoration-and-reconciliation/overview.md) · [F04](../f04-free-registration-and-account-sessions/overview.md) · [F76](../f76-websocket-transport-and-https-fallback/overview.md)

**Build at this stage**  Deploy the site and API to Vercel with Neon as the database. Run migrations as a separate controlled job. Deliver commands to a connected computer from any instance, reconnect at the function time limit and fall back to HTTPS polling when the upgrade is blocked. Reach the site from a phone over HTTPS with account sign-in.

**Pass this stage**  Deploy a preview with synthetic data, pair a computer and complete one task from a phone. Force a cold start and a socket rotation during a run with no duplicate launch. Roll back to the previous deployment and confirm the records survive.

**Later**  Custom domain, open registration and load qualification.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Operators need a deployable browser and bounded API in Vercel backed by durable Neon data. Work must survive an invocation ending or a release being rolled back.

### Expected behavior

Check candidate → Vercel API to Neon → Promote verified build.

If a preview lacks isolated database credentials, fail its database check without connecting to production. Block promotion on contract mismatch.

### Design view

```mermaid
flowchart TD
    A["Check candidate"] --> B["Vercel API to Neon"]
    B -->|Normal path| C["Promote verified build"]
    B -->|Exception| D["Revision mismatch"]
```

[Installation and release notes](../../deployment.md)

![Architecture context for F03](../../atlas/figures/22.en.svg)

[Component contract](../../architecture/hosting.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Run a production smoke probe, reconnect after a cold start and compare the served build with the release record. Demonstrate rollback on an isolated deployment.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V11**  Queue CI for seven minutes and run for four. Lose a deployment acknowledgment and serve an old release.

End-to-end CI fails a ten-minute goal. Check target state before retry. Recovery leaves the change open. Test independent rebuild where contracted.

## Problem

## Scope
