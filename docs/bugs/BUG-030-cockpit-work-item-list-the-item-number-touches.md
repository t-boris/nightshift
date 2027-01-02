---
type: bug
id: BUG-030
title: "Cockpit work-item list: the item number touches the title (\"Item #22Resume check 2\") and the state chips sit at a different x in every row"
status: done
severity: low
reporter: Boris Tsekinovsky
created: 2027-01-01
provenance: Created by an AI agent through MarkView
related: wave-1-nightshift-dogfood
schema: 1
---

# Cockpit work-item list: the item number touches the title ("Item #22Resume check 2") and the state chips sit at a different x in every row

## Summary

On the Cockpit page the list \"Ready work items\" draws the bold number and the title without a gap (\"Item #22Resume check 2\", \"Item #16Task behind the slow one\"), and the state chip is centred in the free space of the row, so its left edge moves from x 774 to 872 depending on the title length. The column of chips does not line up, which makes the list hard to scan. Seen at 1440 px; the row structure is the same at 1024 and 390. Evidence: verify/shots/site-cockpit-1440.png.

## Steps to reproduce

1. Open http://127.0.0.1:4398/#/projects/<project>/cockpit with at least 10 ready or implementing work items
2. Read the list under "Ready work items"

## Expected

A gap between the number and the title; state chips left-aligned in one column.

## Actual

The number and the title are joined; chips at different x positions.

## Environment

Candidate 5c6d569df9daaeba31bacee5e2fe8c15e45bb0c8, headless Chrome 1440×900.
