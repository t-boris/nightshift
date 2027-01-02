---
type: bug
id: BUG-021
title: A Wave 1 test needs desktop/ui/shared, which the CI test shards never generate
status: done
severity: high
reporter: Boris Tsekinovsky
created: 2027-01-01
provenance: Created by an AI agent through MarkView
regression_of: wave-1-nightshift-dogfood
schema: 1
---

# A Wave 1 test needs desktop/ui/shared, which the CI test shards never generate

## Summary

test/wave1-engineering-tools.test.mjs test 7 (the Mac embedded workspace) imports desktop/ui/workspace-host.js, which imports ./shared/*.js. That folder is generated and ignored by Git; only desktop/share.mjs creates it. The CI test job runs `npm ci` and `npm test -- <files>` and never generates it, so the shard that holds this file (shard 1 of 4) fails with ERR_MODULE_NOT_FOUND. The suite passed locally only because desktop-share.test.mjs (shard 2) ran earlier in the same checkout.

## Steps to reproduce

1. Check out revision 076604db816ba56b53dd3cdeceb12d07d103884a, run `npm ci`, make sure desktop/ui/shared does not exist
2. Run `node scripts/test.mjs test/wave1-engineering-tools.test.mjs`
3. Test 7 fails: Cannot find module .../desktop/ui/shared/navigation.js imported from .../desktop/ui/workspace-host.js (ERR_MODULE_NOT_FOUND)

## Expected

Every test file passes alone in a fresh checkout. The desktop part of the test harness creates desktop/ui/shared itself when it is missing, and several processes that do it at the same time never see a half-written folder.

## Actual

The test passes only when something else generated desktop/ui/shared first. In the CI shard split (test/*.test.mjs, index modulo 4) wave1-engineering-tools is in shard 1 and desktop-share in shard 2, so shard 1 fails and the required check NightShift CI is red.

## Environment

Revision 076604d, pristine checkout after `npm ci`, Node 22.22.3, macOS. The CI workflow .github/workflows/checks.yml does not run desktop/share.mjs before the test shards.
