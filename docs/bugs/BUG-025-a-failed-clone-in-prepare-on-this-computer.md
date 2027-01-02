---
type: bug
id: BUG-025
title: A failed clone in "Prepare on this computer" shows "madeParent is not defined" instead of the real reason
status: done
severity: medium
reporter: Boris Tsekinovsky
created: 2027-01-01
provenance: Created by an AI agent through MarkView
related: f49-x-ray-component-map-and-source-navigation
updated: 2027-01-01
schema: 1
---

# A failed clone in "Prepare on this computer" shows "madeParent is not defined" instead of the real reason

## Summary

executor/workspace.mjs line 185 (cloneGitHub error path) runs `if (madeParent) rmSync(parent, …)`, but `madeParent` is not declared anywhere (the cleanup just above uses `created`). Any clone failure, for example "GitHub could not clone this repository anonymously", throws a ReferenceError in the error handler. The repository request is finished as failed with the text "madeParent is not defined", and the site, the map and the Mac window show that text as the reason. The person cannot see that the repository is private or the address is wrong, and cannot act. The line is also in main 4cad6e8 (it is a latent defect that the wave's Prepare chain exposes). The successful path is untouched.

## Steps to reproduce

1. Pair a Mac, set its working folder, and add to a project a repository that the Mac cannot clone anonymously (a private or non-existing GitHub address)
2. In X-Ray press "Prepare on this computer" (or Prepare in the project readiness card)
3. Wait for the request to finish and read its error in the request list, in the readiness card and in the executor log

## Expected

The request fails with the reason from git, for example "GitHub could not clone this repository anonymously. Sign in with GitHub or check the address."

## Actual

Reproduced through the real page as member B: X-Ray, repository "tools", Mac B ("copy missing"), button "Prepare on this computer" shows "Queued repository clone on your computer. Your X-Ray selection is preserved." Four seconds later repository_request.status = failed and error = "madeParent is not defined"; the page is not told: it keeps the queued banner, "copy missing" and "Not prepared". Evidence: verify/shots/site-xray-prepare-before-1440.png and site-xray-prepare-after-1440.png under .nightshift/stand-5c6d569/. The real reason (git could not clone the address) is not shown anywhere.

## Environment

Candidate 5c6d569df9daaeba31bacee5e2fe8c15e45bb0c8 and main 4cad6e8; executor of Mac B on the stand (verify/home/mac-b), project repository example-fixture/tools which does not exist on GitHub.
