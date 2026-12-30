---
type: bug
id: BUG-013
title: The site and the menu say "unreachable" for every failure and do not name the part that failed
status: in-progress
severity: medium
reporter: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView
schema: 1
---

# The site and the menu say "unreachable" for every failure and do not name the part that failed

## Summary

The site shows "Service unreachable. Showing the last saved view" for a lost network, a timeout, a database that does not answer, a migration that is pending and even a mistake of the page itself. The menu app says "Running, site unreachable" and the command line "The service is unreachable". The owner cannot tell the site, the database or a time limit apart.

## Steps to reproduce

1. Make the database slow or stop it, or go offline, or break a page module
2. Open the site: the banner is always the same
3. Look at the menu app: its status line is always the same

## Expected

The message names the part: the device is offline, the site does not answer, the site timed out, the site cannot reach its database, the database took too long, the schema needs a migration, the gateway failed, or the page itself failed to draw.

## Actual

One sentence for everything, including mistakes of the page that have nothing to do with the service.

## Environment

Production site, Mac menu app, command line
