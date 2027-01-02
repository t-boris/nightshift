---
type: bug
id: BUG-026
title: Pressing "Prepare on this computer" again queues a second clone request for the same repository
status: done
severity: medium
reporter: Boris Tsekinovsky
created: 2027-01-01
provenance: Created by an AI agent through MarkView
related: f49-x-ray-component-map-and-source-navigation
schema: 1
---

# Pressing "Prepare on this computer" again queues a second clone request for the same repository

## Summary

server/xray.mjs requestPrepare, in the branch for the caller's own Mac, inserts a repository_request of kind clone without looking for a request that is still pending for the same computer, project and address. A second click (or a second tab) queues a second clone. The project readiness path (projects.prepare) and the lent-Mac branch of the same function already return the pending request. With a slow clone the executor clones twice into the same folder, and the second finishes as a failure that is shown to the person.

## Steps to reproduce

1. Pair a Mac, set its working folder, add a repository that is not yet cloned
2. In X-Ray press "Prepare on this computer" twice within a few seconds
3. Read repository_request for the device: two rows with status pending, same url

## Expected

The second press returns the pending request and queues nothing.

## Actual

Two pending clone requests for the same computer and address.

## Environment

Candidate 5c6d569df9daaeba31bacee5e2fe8c15e45bb0c8, verification site, Mac B (verify/tools/scen4.mjs).
