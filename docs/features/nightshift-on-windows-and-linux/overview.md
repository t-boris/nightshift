---
type: feature
id: nightshift-on-windows-and-linux
title: P2.07 · F79 NightShift on Linux
status: in-review
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: team of three with a Mac Studio, a Windows machine, a Linux machine, Mac Pros and a Windows server; tasks/todo.md \"Not verified: Linux and Windows executors\""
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
ui_change: no
priority: critical
---

# P2.07 · F79 NightShift on Linux

## Idea

**Delivery**  P2.07 · Team platform · Stage 1 · Foundations for sharing

**Requires**  F11 · F12 · F58 · F25 · F26 · Set up a computer from the site with one line (all delivered)

**Problem**  The team owns Linux machines beside its Macs. The one-line installer and the service unit exist for Linux, but it was never run there: the test sandbox is the macOS one, and nothing says what a Linux computer cannot do.

**Build at this stage**  A Linux computer is installed with the one line and proved with real work: Claude Code and Codex in task worktrees, measurements, the systemd unit after a reboot. The test command runs in a sandbox of the system (no network by default, writes only inside the worktree); today only macOS has one. The Computers page shows the system of each computer and marks call capture, noticing calls and dictation as unavailable there, never as an error.

**Pass this stage**  Paste the line on an empty Linux machine: it appears on Computers with its agents. Run a small fix: a worktree, a real agent, the test in the sandbox, the diff on the site. A test that reaches the network or writes outside its worktree fails. Reboot: still paired, and a waiting task starts.

**Later**  Windows (its own card), a tray app, call capture outside macOS.

## Problem

## Scope
