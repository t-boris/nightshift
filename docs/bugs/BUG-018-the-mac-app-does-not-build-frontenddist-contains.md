---
type: bug
id: BUG-018
title: "The Mac app does not build: frontendDist contains a generated node_modules folder"
status: done
severity: high
reporter: Boris Tsekinovsky
created: 2027-01-01
provenance: Created by an AI agent through MarkView
related: wave-1-nightshift-dogfood
schema: 1
---

# The Mac app does not build: frontendDist contains a generated node_modules folder

## Summary

On the Wave 1 candidate (feat/wave-1-nightshift-dogfood @ 7c6da59b642fd999f53b424212b8c155b9c4e0a5) `npm run build` in desktop fails before compiling: Tauri refuses a node_modules folder inside frontendDist. desktop/share.mjs copies marked.esm.js into desktop/ui/node_modules/marked/lib/ so that the shared web/markdown.js (which imports ../node_modules/marked/lib/marked.esm.js) works in the app window. Earlier steps ran only `cargo check`, so the defect was not seen; the required `macOS app build` job of NightShift CI would fail on this revision. The folder also stays behind in any checkout that has run share.mjs once, so removing the copy step is not enough: the stale folder must be removed too.

## Steps to reproduce

1. Check out 7c6da59b642fd999f53b424212b8c155b9c4e0a5 in a clean directory.
2. Run `npm ci` in the repository root and in desktop.
3. Run `npm run build` in desktop.

## Expected

`tauri build` compiles the app and writes desktop/src-tauri/target/release/bundle/macos/NightShift.app, as on main (4cad6e8).

## Actual

After `node share.mjs` the build stops with: "The configured frontendDist includes the [\"node_modules\"] folder. Please isolate your web assets on a separate folder and update tauri.conf.json > build > frontendDist." No app bundle is produced.

## Environment

macOS (Darwin 27.3.0, arm64), Node v22.22.3, npm 10.9.8, cargo/rustc 1.93.1, @tauri-apps/cli 2.13.1. Build log: .nightshift/stand-7c6da59/logs/mac-build.log in the nightshift-wave1 worktree.
