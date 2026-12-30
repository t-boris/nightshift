---
type: feature
id: team-calls-audio-video-and-screen-sharing
title: P4.10 · F109 Team calls with audio, video and screen sharing
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Owner, 2026-12-30: internal calls, screen sharing, video and audio conferences built on an open-source product"
understanding:
  Problem: unknown
  Target Users: unknown
  Primary Workflow: unknown
  Permissions: unknown
  Failure Scenarios: unknown
  Data Model: unknown
  Notifications: unknown
  Security: unknown
  Analytics: unknown
  Dependencies: unknown
  Acceptance Criteria: unknown
schema: 1
ui_change: yes
priority: low
---

# P4.10 · F109 Team calls with audio, video and screen sharing

## Idea

**Delivery**  P4.10 · Knowledge, reuse and people outside · Stage 2 · People outside, and calls of our own

**Requires**  F05 · F41 · Live calls (delivered)

**Needs the owner**  Decided 2026-12-30: this comes last; the team uses Zoom until then, and the team chat (F41) carries everyday communication. When it is built: LiveKit, self-hosted, to be confirmed then, because it is a new service and a new library.

**Problem**  The team talks in Zoom or Meet, and NightShift only listens from one member's computer. A call cannot be started from the work item it is about, a screen cannot be shared beside it, and the recording belongs to whoever ran the capture.

**Build at this stage**  Members of a project start a call from the project, a work item or a pull request: audio, video and screen sharing in the browser and on a phone, on an open-source media server that the installation runs. Everyone sees who is in and that it is recorded. With that notice shown to all, the call is recorded once for the project, transcribed and kept in the project's Calls with its transcript, the lines under the members' names, and the same assistant, proposals and summary as a noticed call. An installation without the media server shows the feature as not set up; nothing else depends on it.

**Pass this stage**  Three members join a call from a work item on two laptops and a phone, and one shares a screen. The recording notice is shown to all. Afterwards the project's Calls holds the call with the three names on its lines, a summary and two proposals, and the item links to it. Stop the media server: the Call button says "not set up", and Calls still works.

**Later**  Calls with people outside by a link, calendars, captions while it runs.

## Problem

## Scope
