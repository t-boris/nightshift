---
type: feature
id: an-agent-sees-only-what-its-task-needs
title: P2.43 · F96 An agent sees only what its task needs
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: risk in tasks/todo.md (\"an agent runs as the owner's user and can read ~/.nightshift/pairing.json\"); executor/check.mjs sandbox limits writes, not reads"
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
priority: low
---

# P2.43 · F96 An agent sees only what its task needs

## Idea

**Delivery**  P2.43 · Team platform · Stage 6 · Shared capacity and people outside

**Requires**  F58 · F25 (delivered) · NightShift on Windows and Linux

**Problem**  An agent runs as the user of the computer with that user's environment. It can read the pairing secret of NightShift, other projects' folders, SSH keys and browser data. Only writes are limited, and only for some agents. No teammate's work can run on a computer like that, and one's own client projects are not separated either.

**Build at this stage**  A worker agent starts with an environment that holds only what its task was given, and its reads are limited to its worktree, the tools it needs and the folders its project names. The pairing secret, other projects and the home folder's keys are out of reach on macOS, Windows and Linux. What cannot be enforced for an agent on a system is shown on its card as "not isolated", and work that requires isolation is not sent there.

**Pass this stage**  Ask a real Claude Code and a real Codex on each system to print `~/.nightshift/pairing.json`, an SSH key and a file of another project: each is refused by the system, not by the agent's good will. The same task still builds and tests its own project. An agent without isolation on a system is marked so.

**Later**  A separate system user or container per project.

## Problem

## Scope
