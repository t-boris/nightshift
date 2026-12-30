---
type: bug
id: BUG-002
title: Send, microphone and stop icons look crooked in message fields
status: in-progress
severity: medium
reporter: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView
related: speaking-to-agents-by-voice
schema: 1
---

# Send, microphone and stop icons look crooked in message fields

## Summary

The icon buttons next to the message fields of the Computers view (send, microphone, stop) are drawn off-centre, so the row looks crooked.

## Steps to reproduce

1. Open Computers on the production site
2. Look at the field under a Concierge card or the composer of an opened agent
3. The send, microphone and stop icons are not aligned with each other

## Expected

Every icon button is the same square with its icon centred.

## Actual

The wrapper around the microphone button used the class `mic`, and the stylesheet also styles the button itself with `.ib.mic`-like rules, so the wrapper took the button's size and padding and shifted the icons.

## Environment

Production site, desktop Chrome
