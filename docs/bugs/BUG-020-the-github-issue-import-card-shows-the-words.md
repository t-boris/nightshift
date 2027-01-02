---
type: bug
id: BUG-020
title: Stray "null" and "false" text is drawn by the GitHub issue import card and the task evidence card
status: done
severity: high
reporter: Boris Tsekinovsky
created: 2027-01-01
provenance: Created by an AI agent through MarkView
regression_of: wave-1-nightshift-dogfood
schema: 1
updated: 2027-01-01
---

# Stray "null" and "false" text is drawn by the GitHub issue import card and the task evidence card

## Summary

A regression of Wave 1 (F38 import card, commit 3b6f862; the task evidence card, commit f3af615). web/work.js passes optional elements straight to the native replaceChildren, which turns null and false into literal text (only el() skips them). In the import card the sources are previewCard (`p && el(...)`, null while nothing is previewed) and issueList (`... : !loading && repositories.length > 0 && el(...)`, false once the repositories are loaded). The lint test BUG-014 in test/outage.test.mjs names five more arguments written as `x && el(...)` in three calls (lines 104, 387, 491); it fails on the candidate and passes on main.

## Steps to reproduce

1. Build revision 076604db816ba56b53dd3cdeceb12d07d103884a and start the site (candidate.sh site)
2. Sign in, open a project, open the work items (or any project page that shows the GitHub import card)
3. Read the text of the card "Import GitHub issue": it contains the words null and false
4. Run `node scripts/test.mjs test/outage.test.mjs`: test 7 (BUG-014) fails and names web/work.js lines 104, 387 and 491; the same file passes on main 4cad6e8

## Expected

An absent optional element draws nothing. No page of the site or of the Mac workspace contains a text node that is exactly null, false, undefined or NaN.

## Actual

The card "Import GitHub issue" contains the text nodes "null" (previewCard) and "false" (issueList), found in the page of the stand in the MarkView browser. The task evidence card shows "false" when it has only findings or only review marks. `overview.project && githubImportPanel(...)` would draw the same when there is no project. The DOM harness of the tests skips null and undefined in append/prepend/before/after/replaceChildren (a browser turns them into text), so it hid the null.

## Environment

Revision 076604d of branch feat/wave-1-nightshift-dogfood, site from the Docker image of the stand at http://127.0.0.1:4399, MarkView browser (WebKit). Found by the full test suite in a pristine checkout and confirmed in the browser.
