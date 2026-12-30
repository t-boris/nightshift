---
type: bug
id: BUG-014
title: The Computers list shows the word "null" under "Add a computer"
status: in-progress
severity: low
reporter: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView
schema: 1
---

# The Computers list shows the word "null" under "Add a computer"

## Summary

On the Computers page the left list ends with the literal text "null" right after the "Add a computer" button whenever no pairing panel is open. Found on the P2 stage 1 acceptance stand at revision 62df3b8 (main), in the MarkView browser, dark and light theme. Cause read from the code: web/computers.js:573 passes `pairing && pairingPanel()` to the native replaceChildren, and with pairing = null the browser writes the word "null" (the same class of mistake as the lesson "Page code that builds lists": write `cond ? el(...) : null` only for the page's own el(), never for native DOM methods).

## Steps to reproduce

1. Sign in and open Computers with at least one paired computer
2. Do not press "Add a computer"
3. Look under the list of computers, next to the "Add a computer" button

## Expected

Nothing is shown after the "Add a computer" button until the pairing panel is opened.

## Actual

The text "null" is shown after the button (the aside's HTML ends with `Add a computer</button>null`).

## Environment

Local stand, service at 62df3b84a922 (main), PostgreSQL 18.7, MarkView 9.2.0 browser (WebKit), page width 659 px and 1142 px. Screenshot kept outside the repository: ~/nightshift-p2-stage1/evidence/baseline/62df3b84a922/browser/03-computers-dark-659-null-text.png
