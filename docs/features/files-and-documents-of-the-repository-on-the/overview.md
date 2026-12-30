---
type: feature
id: files-and-documents-of-the-repository-on-the
title: P3.06 · F104 Files and documents of the repository on the site
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second refresh of the wave, 2026-12-30: MarkView parity (files and Markdown of the project)"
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
priority: high
---

# P3.06 · F104 Files and documents of the repository on the site

## Idea

**Delivery**  P3.06 · Product record, calls and communication · Stage 1 · The product record

**Requires**  F36 (delivered) · F89 · F92

**Problem**  Nothing of a repository can be read on the site except a diff. The team's documents, the Markdown of a specification, a decision file or a README are opened elsewhere, and a phone cannot look at them at all.

**Build at this stage**  A project gets a Files section: the tree of a repository at its default branch or at a task's branch, fetched on demand from a computer that holds a clone and kept by commit. Markdown is rendered with its diagrams, code is shown with line numbers, and HTML opens in the sandbox used for call files. A Markdown file can be edited on the site; saving makes a commit on a branch and a pull request through the person's own computer. Links from a work item, a decision or a call open the file at that revision.

**Pass this stage**  Open a project's Files on a phone and read a Markdown document with a diagram and a source file at a task's branch. Edit a paragraph: a pull request with that one change appears under your name. Turn off every computer that holds a clone: the tree says which computer is needed, and files already read stay readable.

**Later**  Search inside files, comments on lines, editing code.

## Problem

## Scope
