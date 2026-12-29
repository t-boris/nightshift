---
type: feature
id: f46-recording-expiry-and-verified-erasure
title: P1.31 · F46 Recording expiry and verified erasure
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-10E · NS-10F · V39 · V40 · docs/architecture/storage.md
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

# P1.31 · F46 Recording expiry and verified erasure

## Idea

**Delivery**  P1.31 · Personal platform · Stage 4

**Requires**  [F44](../f44-private-interview-uploads/overview.md)

**Build at this stage**  Delete each recording as soon as its transcript is stored, or at the retention deadline if transcription never finishes. Verify removal of the file and its temporary copies and show the outcome.

**Pass this stage**  Interrupt a transcription and let the deadline pass. Simulate a failed delete and confirm it stays visible until removal is verified. Transcript references remain valid.

**Later**  Managed online storage, backups and derivative media.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Privacy owners need prompt removal of managed audio and video after successful transcript storage and an enforceable deadline when processing never finishes.

### Expected behavior

- **NS-10E** Delete all NightShift-managed meeting audio and video immediately after successful transcription for uploads and both live paths. Preserve authorized transcript references and decisions.
- **NS-10F** Let each project set a maximum retention period for unfinished recordings. Show the deadline and enforce it during outages, failures and retries.

Set maximum retention → Confirm durable transcript → Verify all copies removed.

A failed final save cannot count as success. At expiry, block reads and retry deletion even during outages. Keep incomplete transcript labels and deletion evidence.

### Design view

```mermaid
flowchart TD
    A["Set maximum retention"] --> B["Confirm durable transcript"]
    B -->|Normal path| C["Verify all copies removed"]
    B -->|Exception| D["One copy unconfirmed"]
```

#### Example in the preview

- **Retention** · 24 hours maximum
- **Transcript** · Saved · complete
- **Managed copies** · 2 pending removal

![Architecture context for F46](../../atlas/figures/21.en.svg)

[Component contract](../../architecture/storage.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Simulate interrupted transcription, a failed delete and a later restore. Verify removal from temporary storage, derivatives and accessible backups without deleting valid transcript references.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V39**  Interrupt transcription and fail the final save. Retry successfully before expiry with the summary paused and one temporary copy offline. Repeat the completion event, reconnect the host and restore a backup in isolation.

The verified transcript triggers immediate removal. Access closes and the offline copy stays pending until verified deletion. Count actual retry usage once. Replaying the event adds no charge. Deleted media stays unavailable after restore. Transcript links and the uploader's original file survive.

**V40**  Use the Retail and Atlas deadlines. Leave both jobs queued with all computers offline. Reconnect after 49 hours. Repeat with a failed Retail attempt, a partial transcript, an offline copy and a service restart just before expiry.

Retail expires at 48 hours in both runs. Its copy is removed on reconnect without further model calls. Partial text stays marked incomplete. Atlas can finish at hour 49 and deletes the recording immediately. Neither the retry nor the restart extends either deadline.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
