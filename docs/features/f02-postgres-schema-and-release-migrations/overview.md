---
type: feature
id: f02-postgres-schema-and-release-migrations
title: P0.02 · F02 Postgres schema and release migrations
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from V09 · docs/architecture/engine.md · Owner brief · Docker Compose, Vercel and Neon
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
priority: critical
updated: 2026-12-29
---

# P0.02 · F02 Postgres schema and release migrations

## Idea

**Delivery**  P0.02 · Local MVP

**Requires**  [F01](../f01-local-docker-installation/overview.md)

**Build at this stage**  Create the local schema for the owner, paired device, permitted checkout, task, attempt and ordered events. Apply schema upgrades once.

**Pass this stage**  Start from a clean database, run the migration twice, then restart with one saved task. The task still has the same ID and state.

**Later**  Cloud promotion, multi-environment compatibility and operational reporting.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Maintainers need one data model for local PostgreSQL and Neon, including version history and ownership across installations.

### Expected behavior

Check revision → Apply migration once → Record version.

If two deploys race, serialize migration and prevent an older process from starting against an incompatible revision.

### Design view

```mermaid
flowchart TD
    A["Check revision"] --> B["Apply migration once"]
    B -->|Normal path| C["Record version"]
    B -->|Exception| D["Migration in progress"]
```

[Installation and release notes](../../deployment.md)

![Architecture context for F02](../../atlas/figures/03.en.svg)

[Component contract](../../architecture/engine.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Run the same upgrade twice against a copy of a previous schema. Verify references, tenant isolation and row counts before switching traffic.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V09**  Restart the service between assignment and acknowledgment. Recover Git, analytics and materials separately.

Replay starts no duplicate task. Unavailable history is labeled. Recovered references respect revocations.

## Problem

## Scope
