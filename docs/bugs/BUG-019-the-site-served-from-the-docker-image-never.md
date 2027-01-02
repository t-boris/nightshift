---
type: bug
id: BUG-019
title: "The site served from the Docker image never starts: backdrops, icons, manifest and NOTICES.txt are not in the image"
status: done
severity: high
reporter: Boris Tsekinovsky
created: 2027-01-01
provenance: Created by an AI agent through MarkView
related: wave-1-nightshift-dogfood
schema: 1
---

# The site served from the Docker image never starts: backdrops, icons, manifest and NOTICES.txt are not in the image

## Summary

A defect of main, not a regression of Wave 1. The allowlist in .dockerignore (since 369a7e6, 2026-12-29) lets only web/*.html, web/*.js and web/*.css into the image. The server maps nine more files under web/ (backdrops/dev.js, host.js, nature.js, science.js, signal.js, icons/app-192.png, icons/app-512.png, manifest.webmanifest, NOTICES.txt) and web/appearance.js imports the five backdrop modules statically. In a browser the import graph of /app.js fails, so the page stays on "Opening…" while /api/health answers ready:true and /api/version reports the right revision. `node scripts/release.mjs verify` did not see it: it requests only .js and .css files from the page and follows only imports of the form ./name.js, never subfolders, ../node_modules, icons or the manifest. Found while building the Wave 1 candidate stand (feat/wave-1-nightshift-dogfood); the images of main (ns-p2-release-check-web:264e7d3, ns-site-mac-candidate-web) have the same gap, Vercel is not affected because it serves web/ directly.

## Steps to reproduce

1. Check out main (4cad6e8) or the Wave 1 candidate in a clean directory.
2. Run `docker compose -p check up -d --build` with NIGHTSHIFT_PORT=4399 and open http://127.0.0.1:4399/ in a browser.
3. Request /backdrops/host.js, /icons/app-192.png, /manifest.webmanifest and /NOTICES.txt.

## Expected

The page loads and shows the sign-in or the workspace. The four paths answer 200, as they do from the repository on Vercel. `release.mjs verify` fails when any module or asset of the page is missing from the image.

## Actual

The page shows "Opening…" for ever; import('/app.js') fails with "Importing a module script failed". The four paths answer 404. `release.mjs verify` reports success.

## Environment

Docker 29.10.2, node:22-alpine image built from the Dockerfile and .dockerignore of 4cad6e8 and of the Wave 1 candidate f040a5c; checked with the MarkView browser on http://127.0.0.1:4399. Log: .nightshift/stand-f040a5c/logs/site-check.log in the nightshift-wave1 worktree.
