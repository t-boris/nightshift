---
type: feature
id: f26-additional-agent-integrations-and-compatibility-matrix
title: P1.05 · F26 Additional agent integrations and compatibility matrix
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from V35 · docs/architecture/agent-adapters.md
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

# P1.05 · F26 Additional agent integrations and compatibility matrix

## Idea

**Delivery**  P1.05 · Personal platform · Stage 1

**Requires**  [F16](../f16-managed-agent-cli-and-local-mcp-integration/overview.md)

**Build at this stage**  Add Claude Code as the second agent through the common interface. Then probe GitHub Copilot CLI, Cline and Antigravity and enable each one whose start, approval, cancellation and usage controls pass. Show the result as a capability matrix.

**Pass this stage**  Run the same fixture task with Codex and with Claude Code. Cancel one run and confirm it stops. A tool without token counters or a stop control appears as limited with the reason and is never selected for a step that needs the missing control.

**Later**  Custom adapters through the SDK, qualification of new versions and team-wide offers.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Teams need a second supported agent path and an honest capability report for candidates such as Claude Code or Antigravity. Enrollment depends on a proven interface and permitted usage.

### Expected behavior

Select installed tool → Validate version and controls → Publish tested capability.

An unsupported interactive interface is unavailable for unattended jobs. On version drift, rerun the adapter tests before accepting new work.

### Design view

```mermaid
flowchart TD
    A["Select installed tool"] --> B["Validate version and controls"]
    B -->|Normal path| C["Publish tested capability"]
    B -->|Exception| D["Tool version changed"]
```

#### Example in the preview

- **Tool** · Second reviewer
- **Probe** · Read-only · Linux
- **Usage support** · Unavailable

![Architecture context for F26](../../atlas/figures/08.en.svg)

[Component contract](../../architecture/agent-adapters.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Run a versioned fixture through a second eligible tool, simulate absent token counters and cancellation, and compare the resulting capability matrix against Codex.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V35**  Use the documented interface to add the sample reviewer without changing NightShift. Test before and after the owner offers it to the team. Replay its result. Request an interactive interview and a hard-capped task. Install an incompatible version, then disable it.

An eligible team review runs only after the offer. The known finding appears. One session reports 8,000 tokens and an unknown request count. Both incompatible tasks show reasons. The update cannot inherit qualification. Disabling blocks new use while the prior version, result and cost evidence remain visible.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
