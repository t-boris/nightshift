---
type: bug
id: BUG-027
title: UI Preview "capture" saves a generated colour block, not a picture of the page, and the visual diff compares those blocks
status: done
severity: high
reporter: Boris Tsekinovsky
created: 2027-01-01
provenance: Created by an AI agent through MarkView
related: a-browser-the-agents-drive
updated: 2027-01-01
schema: 1
---

# UI Preview "capture" saves a generated colour block, not a picture of the page, and the visual diff compares those blocks

## Summary

executor/files-worker.mjs (job kind preview_capture, lines 108–147) fetches the HTML of the preview address with a plain `fetch`, never renders it, and draws a small flat PNG: a dark background with one coloured bar whose green value comes from the first byte of the SHA-256 of the HTML text (the code comment calls it a "visual fingerprint"); the size is the viewport divided by 8 (at most 320×240). The before/after "visual difference" the site offers for such captures therefore compares hash bytes of the markup, not what a person sees. A page whose layout changes through an external stylesheet or script keeps the same image; any byte change in the HTML, even a hidden comment, changes the bar. Uploading real PNG snapshots by hand and the pixel comparison of them work (diffRatio 0 for identical images, above 0 for different ones; verified on the candidate). The F111 text promises a view of the running interface that the agents drive. The supervisor decided to leave F111 in progress until a real capture exists and recommends a real screenshot through the opt-in QA browser; the fix needs a design decision (new dependency or a client-side capture), so no change was made in this step.

## Steps to reproduce

1. Start the local test target of the stand (verify/tools/target.mjs) and put its origin on the project allow-list of UI Preview
2. Request a capture of the page at a viewport of 1440×900 in Files & Preview
3. Open the saved image: it is a flat image of about 180×113 pixels with one coloured bar, not a picture of the page
4. Request the capture again after changing only a byte of the HTML (for example an HTML comment): the bar colour changes although nothing visible changed

## Expected

The capture is a screenshot of the rendered page at the chosen viewport; the difference reflects pixels.

## Actual

The saved capture is a generated 180×113 image (viewport/8) with a bar coloured by sha256(html)[0]; its size and content do not depend on what the page looks like.

## Environment

Candidate 5c6d569df9daaeba31bacee5e2fe8c15e45bb0c8, Mac A executor, local test target on 127.0.0.1:4396 (verify/tools/target.mjs, scen5.mjs, dbg8.mjs).
