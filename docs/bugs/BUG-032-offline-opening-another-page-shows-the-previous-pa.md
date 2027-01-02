---
type: bug
id: BUG-032
title: "Offline: opening another page shows the previous page under the new page's highlighted tab, with only a small footer note"
status: done
severity: low
reporter: Boris Tsekinovsky
created: 2027-01-01
provenance: Created by an AI agent through MarkView
related: wave-1-nightshift-dogfood
updated: 2027-01-01
schema: 1
---

# Offline: opening another page shows the previous page under the new page's highlighted tab, with only a small footer note

## Summary

With the network cut after a good load, choosing AI Usage in the project menu keeps showing the Overview (queue, details) while the rail highlights Usage. The only hint is the orange 10 px line at the bottom left "This device is offline. Showing the last saved view". A person who pressed Usage sees a page that is not Usage and can read the Overview numbers as usage numbers. What the page shows after the network returns was not checked. Also found in the same run: the row of open tabs ("Cockpit ×  Cockpit ×  Discussion A…") is cut at 1024 and 390 px with the close button of the last tab outside the screen and no scroll cue. Evidence: verify/shots/site-offline-1440.png, site-usage-390.png under .nightshift/stand-5c6d569/.

## Steps to reproduce

1. Open the project Overview at 1440 px
2. Switch the network to offline (browser devtools)
3. Press AI Usage in the project menu and read the page and the footer
4. Switch the network on again

## Expected

An offline page that is not cached shows a clear \"not available offline\" state for Usage (or the last saved Usage), never another page under its name.

## Actual

The Overview is shown with Usage highlighted; a 10 px footer text is the only note.

## Environment

Candidate 5c6d569df9daaeba31bacee5e2fe8c15e45bb0c8, headless Chrome with Network.emulateNetworkConditions offline (verify/tools/shots6.mjs).
