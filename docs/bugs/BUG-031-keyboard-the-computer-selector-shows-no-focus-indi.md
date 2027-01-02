---
type: bug
id: BUG-031
title: "Keyboard: the computer selector shows no focus indicator, and the Import issue panel opens without taking the focus"
status: done
severity: low
reporter: Boris Tsekinovsky
created: 2027-01-01
provenance: Created by an AI agent through MarkView
related: wave-1-nightshift-dogfood
schema: 1
---

# Keyboard: the computer selector shows no focus indicator, and the Import issue panel opens without taking the focus

## Summary

Tabbing through the first 45 stops of the project Overview, every control has an outline or shadow on focus except the select \"Selected computer\" (no outline and no box-shadow; a border colour change was not measured, none is visible in the screenshots). Activating \"Import issue\" with Enter opens the panel but leaves document.activeElement on BODY: the next Tab stops at the panel's first button, so a keyboard user who presses Enter gets no sign of where they are, and a screen reader is not told that a panel opened. Escape closes the panel and returns to a button. The row action menu (Enter opens, Escape closes, focus returns to the button), the queue row button and the New task form (focus goes to its text area) behave correctly.

## Steps to reproduce

1. Open the project Overview at 1440 px with a keyboard only
2. Press Tab until the computer selector ("Verify Mac A (online)") is focused and look for a focus ring
3. Focus "Import issue", press Enter and read which element has the focus

## Expected

A visible focus indicator on every control, and the focus moves into a panel that opens.

## Actual

No indicator on the selector; focus is on BODY after Enter on Import issue.

## Environment

Candidate 5c6d569df9daaeba31bacee5e2fe8c15e45bb0c8, headless Chrome 1440×900 driven with real key events (verify/tools/keys1.mjs, keys2.mjs, keys3.mjs).
