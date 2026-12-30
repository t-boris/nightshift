---
type: bug
id: BUG-003
title: An agent opens in a narrow side drawer instead of the whole screen
status: in-progress
severity: medium
reporter: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView
related: mission-control-for-computers
schema: 1
---

# An agent opens in a narrow side drawer instead of the whole screen

## Summary

Opening an agent from its card shows its terminal in a drawer 27 rem wide, with the rest of the screen empty. Reading what an agent did and talking to it needs the whole screen.

## Steps to reproduce

1. Open Computers
2. Press the expand icon on an agent's card
3. The terminal appears in a narrow column on the right

## Expected

Opening an agent fills the whole screen with its terminal and the field to speak to it. An icon and the Escape key go back to all the agents. Speaking to an agent from its card does not leave the overview.

## Actual

The terminal shares the screen with the computer list and the cards in a narrow column.

## Environment

Production site, desktop Chrome
