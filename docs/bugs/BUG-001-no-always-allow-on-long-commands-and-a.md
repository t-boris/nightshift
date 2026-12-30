---
type: bug
id: BUG-001
title: No "Always allow" on long commands, and a pop-up covers the same request
status: in-progress
severity: high
reporter: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView
regression_of: concierge-settings-permission-modes-and-always-allow
schema: 1
---

# No "Always allow" on long commands, and a pop-up covers the same request

## Summary

A request with a multi-line script over 500 characters offered only Allow once and Decline. The same request was also shown in a pop-up over the page that already had it.

## Expected

Always allow is offered for any command; no pop-up for a request already on screen.

## Actual

No Always allow button; duplicate pop-up.

## Environment

Unknown
