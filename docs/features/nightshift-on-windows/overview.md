---
type: feature
id: nightshift-on-windows
title: P3.24 · F112 NightShift on Windows
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second refresh of the wave, 2026-12-30: split from \"NightShift on Windows and Linux\" after the installer was released for macOS and Linux"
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
priority: medium
---

# P3.24 · F112 NightShift on Windows

## Idea

**Delivery**  P3.24 · Product record, calls and communication · Stage 5 · Around the project

**Requires**  F79 · F80 · F85

**Problem**  A Windows machine and a teammate's Windows server cannot take work: the installer is a POSIX script, there is no Windows service, no process lock and no sandbox for tests there.

**Build at this stage**  The executor runs on Windows 11 and Windows Server as a service: an install line for PowerShell, pairing, a working folder, Claude Code and Codex in task worktrees, PowerShell and line endings handled, and tests in a sandbox the system provides (no network, writes only inside the worktree). The Computers page marks what is unavailable there (call capture, noticing calls, dictation). NightShift's own tests run on Windows on GitHub. The checks of a project can name Windows.

**Pass this stage**  Paste the line on a Windows server: it appears on Computers. Run a small fix with a real agent: a worktree, the test in the sandbox, the diff on the site. A test that reaches the network or writes outside its worktree fails. Reboot: still paired, and a waiting task starts. A project's check names Windows and gets a result of its own.

**Later**  A tray app, call capture on Windows, Windows on ARM.

## Problem

## Scope
