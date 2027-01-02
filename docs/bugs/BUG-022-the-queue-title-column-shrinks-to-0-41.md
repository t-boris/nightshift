---
type: bug
id: BUG-022
title: The queue title column shrinks to 0–41 px between 820 and 1366 px, so the work-item titles cannot be read (site and Mac window)
status: done
severity: high
reporter: Boris Tsekinovsky
created: 2027-01-01
provenance: Created by an AI agent through MarkView
related: wave-1-nightshift-dogfood
schema: 1
---

# The queue title column shrinks to 0–41 px between 820 and 1366 px, so the work-item titles cannot be read (site and Mac window)

## Summary

In the project workbench the Queue table keeps fixed widths for Issue, State, Person, Computer, CI/PR and Actions (667 px together) and gives Title only what is left. The switch to the stacked-card layout is a container query at 620 px (web/style.css, `@container (max-width: 620px)`), below the 667 px the fixed columns need. Between about 620 and 850 px of list width the Title column is 0 to 180 px wide. Measured on the candidate: Title is 134 px at a 1600 px window, 122 at 1440, 77 at 1366, 25 at 1280, 0 (invisible, the header too) at 1200, and 41 at 820 px, which is the minimum width of the Mac window (tauri.conf.json minWidth 820). The Mac window shows the same web/workspace.js. The state chips are cut to "implementin…" in the same table. Found in the browser of MarkView (WebKit, 1280×800): the header reads "TIT" and every title is one letter. Evidence: verify/shots/site-workbench-1280x800.png, site-workbench-1440.png, site-workbench-1200x800.png, proxy-mac-window-size-820x520.png under .nightshift/stand-5c6d569/.

## Steps to reproduce

1. Build revision 5c6d569df9daaeba31bacee5e2fe8c15e45bb0c8 and start the site from the stand image
2. Sign in, open a project that has at least 10 work items, open Overview
3. Set the window width to 1280 px (or open the MarkView browser tab, which is 1280×800) and read the Queue table
4. Repeat at 1366, 1200 and 820 px and compare the width of the Title column (th.col-title)

## Expected

At every window width from the Mac minimum of 820 px upward the title of each row is readable (at least about 180 px, or the layout switches to cards before the title would be narrower). State chips show the whole word or have a title tooltip.

## Actual

Title is 25 px wide at 1280 px and 0 px at 1200 px; at 820 px it is 41 px. Rows show one letter or nothing as the title. The chips read "implementin…".

## Environment

Candidate 5c6d569df9daaeba31bacee5e2fe8c15e45bb0c8 (branch feat/wave-1-nightshift-dogfood), stand site http://127.0.0.1:4398, headless Chrome with a throw-away profile at exact viewports and the MarkView browser (WebKit 1280×800). The Mac window was not driven (see the step report); its width range is covered by the 820–1013 px measurements.
