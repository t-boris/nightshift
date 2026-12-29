---
type: feature
id: f37-decision-synchronization-to-git
title: P1.11 · F37 Decision synchronization to Git
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-08D · V27 · docs/architecture/storage.md
understanding:
  Problem: known
  Target Users: known
  Primary Workflow: known
  Permissions: partial
  Failure Scenarios: known
  Data Model: partial
  Notifications: partial
  Security: partial
  Analytics: partial
  Dependencies: known
  Acceptance Criteria: known
schema: 1
ui_change: yes
priority: high
updated: 2026-12-29
---

# P1.11 · F37 Decision synchronization to Git

## Idea

**Delivery**  P1.11 · Personal platform · Stage 1

**Requires**  [F35](../f35-work-items-and-evidence-links/overview.md) · [F36](../f36-project-repository-and-multi-repository-map/overview.md) · [F59](../f59-automatic-checkpoints-cancellation-and-handoff/overview.md)

**Build at this stage**  Write accepted engineering decisions back to the project documentation through the authorized local executor.

**Pass this stage**  Approve a decision offline, reconnect and verify one recorded Git change. Detect a conflicting edit before overwriting it.

**Later**  Synchronization with external issue trackers.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

An operator answering a question from a phone needs the accepted decision in Git when a permitted computer reconnects, with a visible online copy in the meantime.

### Expected behavior

- **NS-08D** Synchronize accepted engineering decisions to Git automatically through an authorized local app.

Save decision online → Queue Git synchronization → Verify published revision.

On a conflicting document change, keep both versions and request resolution. If push acknowledgment is lost, inspect the remote before repeating.

### Design view

```mermaid
flowchart TD
    A["Save decision online"] --> B["Queue Git synchronization"]
    B -->|Normal path| C["Verify published revision"]
    B -->|Exception| D["Document changed upstream"]
```

#### Example in the preview

- **Decision** · D8 · revision 7
- **Destination** · retail/spec
- **Sync** · Waiting for executor

![Architecture context for F37](../../atlas/figures/05.en.svg)

[Component contract](../../architecture/storage.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Answer while offline from executors, reconnect and replay the sync twice. Verify one commit reference and the original decision time.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V27**  Continue V26. Reconnect a permitted computer, sync the decision, lose the acknowledgment and reconnect again. Reopen the completed run. Repeat separately with an incompatible repository edit and revoked access.

One verified commit contains the accepted decision and excludes private discussion. The complete history stays online. A conflict or revoked access preserves the answer, exposes the blocker and prevents a false confirmation.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
