---
type: bug
id: BUG-023
title: At 390 px the Start button and four page actions of the project Overview are outside the screen
status: done
severity: medium
reporter: Boris Tsekinovsky
created: 2027-01-01
provenance: Created by an AI agent through MarkView
related: wave-1-nightshift-dogfood
schema: 1
---

# At 390 px the Start button and four page actions of the project Overview are outside the screen

## Summary

On a 390 px wide screen the action row in the project header (div.ws-top) is 578 px wide in a 370 px box. The primary action Start (x 496–588), "Recheck project", "Toggle readiness" and "Repositories and…" are beyond the right edge. The page itself does not scroll sideways: the scroll happens inside the main element (overflow-x auto, scrollWidth 588 against 390), so the controls are reachable only by a sideways swipe that nothing invites. The same row fits at 1024 px and up. Evidence: verify/shots/site-overview-390.png (the icon row is cut after the chart icon) and the DOM measurement in tools/peek390b.mjs under .nightshift/stand-5c6d569/.

## Steps to reproduce

1. Open http://127.0.0.1:4398/#/projects/<project>/overview on a 390 px wide viewport (phone or browser emulation)
2. Look at the row of round icon buttons under the project title: the row ends with a half-cut icon and the blue Start button is missing
3. Scroll the main area sideways: Start appears at x 496–588

## Expected

Every page action, and Start above all, is visible or wraps to a second line at 390 px; no control of the page sits beyond the viewport.

## Actual

4 controls are off screen (Start, Recheck project, Toggle readiness, Repositories and…); main scrolls sideways by 198 px.

## Environment

Candidate 5c6d569df9daaeba31bacee5e2fe8c15e45bb0c8, stand site http://127.0.0.1:4398, headless Chrome with a throw-away profile, viewport 390×844 (mobile emulation).
