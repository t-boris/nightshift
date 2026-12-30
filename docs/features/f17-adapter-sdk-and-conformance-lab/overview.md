---
type: feature
id: f17-adapter-sdk-and-conformance-lab
title: P3.27 · F17 Adapter contract and capability matrix
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-06C · V35 · docs/architecture/agent-adapters.md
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
priority: medium
updated: 2026-12-30
---

# P3.27 · F17 Adapter contract and capability matrix

## Idea

**Delivery**  P3.27 · Product record, calls and communication · Stage 5 · Around the project

**Requires**  [F16](../f16-managed-agent-cli-and-local-mcp-integration/overview.md) · [F26](../f26-additional-agent-integrations-and-compatibility-matrix/overview.md)

**Build at this stage**  Write the adapter interface down and make each adapter declare what it supports: speaking while it works, questions, skills, resume, choice of model, modes, token counters per model. The check proves each declared item with a real run on that computer and system and stores the result per item; each attempt records the version of the agent and of the adapter. A new agent that speaks ACP is added from a small file in `~/.nightshift`, without rebuilding the app, and takes work only after its check passed. The matrix is shown per agent on the Computers page. The scheduler and workflow validation refuse a step that needs a control the agent lacks there.

**Pass this stage**  Add an ACP agent by a file on a Mac and on Windows: it shows "not checked yet"; run the check and read the matrix per computer. A task for it under a token limit is refused with "reports no token counters". Speaking to it shows "cannot be spoken to" before sending. Remove the file: no new work goes to it, and its past attempts and costs stay.

**Later**  Adapters for other protocols as loadable code, a published SDK with a reference adapter, sharing an adapter with other people.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A developer needs to add a private reviewer without a new service build and know exactly which operations are safe to advertise.

### Expected behavior

- **NS-06C** Let developers create, test and enable their own agent adapters through a documented common interface. Apply the same qualification, permissions and metering rules to bundled and custom adapters.

Load manifest → Run fixture suite → Enable reviewer.

Quarantine an incompatible manifest or a tool whose declared cancellation fails. Preserve the last working version for existing sessions.

### Design view

```mermaid
flowchart TD
    A["Load manifest"] --> B["Run fixture suite"]
    B -->|Normal path| C["Enable reviewer"]
    B -->|Exception| D["Cancel failed to stop tool"]
```

#### Example in the preview

- **Adapter** · Internal reviewer
- **Manifest** · Version 1.2
- **Fixture checks** · 7 of 8 passed

![Architecture context for F17](../../atlas/figures/08.en.svg)

[Component contract](../../architecture/agent-adapters.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Test start, input, cancel, collect and reconcile. Register a read-only reviewer and verify that it cannot receive an implementation step.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V35**  Use the documented interface to add the sample reviewer without changing NightShift. Test before and after the owner offers it to the team. Replay its result. Request an interactive interview and a hard-capped task. Install an incompatible version, then disable it.

An eligible team review runs only after the offer. The known finding appears. One session reports 8,000 tokens and an unknown request count. Both incompatible tasks show reasons. The update cannot inherit qualification. Disabling blocks new use while the prior version, result and cost evidence remain visible.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
