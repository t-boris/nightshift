---
type: feature
id: nightshift-on-windows-and-linux
title: P2.01 · F79 NightShift on Windows and Linux
status: backlog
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

# P2.01 · F79 NightShift on Windows and Linux

## Idea

**Delivery**  P2.01 · Team platform · Stage 1 · Every computer

**Requires**  F11 · F12 · F58 · F25 · F26 (all delivered)

**Problem**  The team owns Macs, a Windows machine, a Linux machine and a Windows server. Today only macOS was ever run: the test sandbox is the macOS one, the app is a Mac app, and the executor was never verified elsewhere. Half of the team's hardware cannot take work.

**Build at this stage**  The executor runs on Windows 11, Windows Server and Linux as a background service without a window. It is paired with a code typed in a terminal, keeps a working folder, runs Claude Code and Codex in task worktrees and reports measurements. The test command runs in a sandbox that the system itself provides: no network by default, writes only inside the worktree. Paths, shells (PowerShell, bash) and line endings follow the system. What a system cannot do yet (call capture, dictation) is shown as unavailable on that computer, never as an error.

**Pass this stage**  Pair a Windows server and a Linux machine from their terminals. From the site run the same small fix on each: a worktree, a real agent, the test in the sandbox, the diff on the site. A test that tries to reach the network or to write outside its worktree fails on both. Reboot each: still paired. The Computers view shows the system of each computer and what is unavailable there.

**Later**  A tray app for Windows and Linux, call capture outside macOS, Windows on ARM.

## Problem

## Scope
