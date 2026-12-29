---
type: feature
id: f11-desktop-tray-and-headless-service
title: P0.03 · F11 Desktop tray and headless service
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-06D · V36 · docs/architecture/workers.md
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
priority: critical
updated: 2026-12-29
---

# P0.03 · F11 Desktop tray and headless service

## Idea

**Delivery**  P0.03 · Local MVP

**Requires**  [F01](../f01-local-docker-installation/overview.md)

**Build at this stage**  Run one native executor on the developer's computer, from the command line or from a macOS menu bar app that shares its state. Show running, paused or stopped. Pair, permit folders, pause new work and probe the installed Codex from the menu. Permit one local slot. Keep installed tools and credentials on the host.

**Pass this stage**  Stop and start the executor independently of Compose, from the menu and from the terminal. The local site remains reachable and gives a stopped or paused executor no new work. A second executor process on the same profile is refused.

**Later**  Windows and Linux menu apps, start at login, unattended service management and the six OS and mode combinations.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A machine owner needs one local runtime for unattended servers and interactive workstations on macOS, Windows and Linux.

### Expected behavior

- **NS-06D** Deliver Desktop and Headless modes on macOS, Windows and Linux in the first release. Allow browser management in both modes and local menu controls on the desktop.

Install runtime → Select desktop or headless → Report availability.

A stopped service must not advertise slots. Switching mode must preserve the pairing and prevent two local processes from claiming the same resources.

### Design view

```mermaid
flowchart TD
    A["Install runtime"] --> B["Select desktop or headless"]
    B -->|Normal path| C["Report availability"]
    B -->|Exception| D["Local service stopped"]
```

#### Example in the preview

- **Platform** · macOS · desktop
- **Runtime** · 1 of 3 slots busy
- **Next start** · On sign-in

![Architecture context for F11](../../atlas/figures/01.en.svg)

[Component contract](../../architecture/workers.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Run the same review in all six combinations. Restart the host, inspect startup status and show which local tools actually passed a probe.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V36**  Connect a machine in each OS and mode. Use the desktop menu or enroll without a graphical login. Offer one slot to Retail with idle sharing off. Queue two reviews from a phone. Close the views. Disconnect the machine during the first review, pause new work from the website and reconnect. Try a desktop-only tool on a headless host.

Only one review starts. The browser shows the pending pause until the machine confirms it. The first attempt reconciles without duplicate usage. The second review waits until the owner resumes the offer. A required graphical session appears as a blocker. Verify the result, consumption and cleanup for each completed review.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
