---
type: bug
id: BUG-004
title: The concierge asks permission for ordinary commands, and its card shows the wrong mode
status: in-progress
severity: high
reporter: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView
related: concierge-settings-permission-modes-and-always-allow
schema: 1
---

# The concierge asks permission for ordinary commands, and its card shows the wrong mode

## Summary

A concierge looks after the whole computer, yet it ran in Auto mode and asked for approval of read-only commands such as ps and du. Its card said "ask" although it was working in Auto.

## Steps to reproduce

1. Allow full access for Codex under This computer in the NightShift app
2. Launch a concierge on the computer with the default mode
3. It asks to approve `ps` and `du` and the card says ask

## Expected

Where the owner has allowed full access for an agent on the computer itself, a concierge that nobody set up otherwise works with full access and does not ask. The card shows the mode the agent really works in. Starting an agent again follows the settings as they are now.

## Actual

With Auto, Codex runs in the sandbox of its working folder and asks for every command outside it. The card showed "ask" for any conversation whose launch had not named a mode, even though the computer's settings said Auto. Starting again repeated the old mode.

## Environment

Production site with the Mac app
