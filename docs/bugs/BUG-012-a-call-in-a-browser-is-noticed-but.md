---
type: bug
id: BUG-012
title: A call in a browser is noticed, but the owner is not told on the computer, and a second watcher leaks
status: in-progress
severity: high
reporter: Boris Tsekinovsky
created: 2026-12-30
provenance: Created by an AI agent through MarkView
related: live-calls-words-while-it-goes-on-noticing
schema: 1
---

# A call in a browser is noticed, but the owner is not told on the computer, and a second watcher leaks

## Summary

Google Meet in Chrome was noticed by the computer (executor log: "A call was noticed (Chrome)", call_notice row in state asking), but the owner saw nothing happen: the question only reaches the site (inbox card, push), and the menu app shows only "Noticing calls: on". Also two micwatch helpers run for one executor, and MarkView (the owner's own app holding the microphone) is taken for a call.

## Steps to reproduce

1. Turn on Noticing calls in the menu app
2. Start a Google Meet in Chrome and join
3. Wait ten seconds and look at the Mac and at the site

## Expected

The owner is told on the Mac itself (menu bar, notification) that a call is on, and can answer there without opening the site.

## Actual

The computer asked on the site only. Nothing changed in the menu bar or on the Mac. The ps list showed two nightshift-micwatch processes under one executor (a race in CallWatcher.sync starts a second helper while the first is being compiled or opened), and MarkView was asked about as if it were a call.

## Environment

Mac app rebuilt at c7d505d/cace7a8, production schema 26, Chrome with Meet, executor 11892
