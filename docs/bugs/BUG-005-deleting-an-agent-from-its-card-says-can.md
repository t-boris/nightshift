---
type: bug
id: BUG-005
title: "Deleting an agent from its card says \"Can't find variable: api\""
status: in-progress
severity: high
reporter: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView
regression_of: delete-stopped-agents-from-the-list
schema: 1
---

# Deleting an agent from its card says "Can't find variable: api"

## Summary

The trash icon on an idle or stopped agent card calls api() inside card(), where api was never taken from the page helpers. The click raises a ReferenceError ("Can't find variable: api" in WebKit) and the agent stays in the list.

## Steps to reproduce

1. Open Computers and choose a computer with an idle or stopped agent
2. Press the trash icon on the agent's card

## Expected

The agent leaves the list; its log and costs stay

## Actual

The page shows "Can't find variable: api" and nothing is deleted

## Environment

Unknown
