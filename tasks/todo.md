# P0 local MVP implementation plan

Source of scope: `docs/backlog.md` (P0.01–P0.11) and the "Build at this stage" / "Pass this stage" text of each feature. The owner's goal ("implement all of P0, do not stop") approves this plan.

## Constraints

- Keep the documented architecture: Node 22 ESM, PostgreSQL 18, Docker Compose for web and database, a native executor outside the containers, outbound WebSocket, managed `codex app-server`.
- No new libraries. `pg` stays the only dependency. The WebSocket server side is a small module.
- `api/health.js` was folded into `server/app.mjs` when the whole service became one Vercel function (stage 3).

## Steps

- [x] F02 Schema and migrations (`db/migrations`, `server/db.mjs`)
- [x] F01 Compose service, readiness, one-time setup secret, owner session (`server/`, `scripts/`)
- [x] F12 Pairing, device identity, revocation
- [x] F08 Idempotent task submission and durable dispatch
- [x] F13 Command outbox, lease, renewal, cancellation
- [x] F14 Durable local journal, contiguous event cursor, gap replay
- [x] F76 Authenticated WebSocket, cursor resume, refuse remote plaintext
- [x] F11 Native executor CLI: one slot, visible running/stopped state
- [x] F58 Permitted repositories and task worktrees
- [x] F25 Codex app-server bridge: prompt, approvals, sandboxed test, interrupt, final status
- [x] F55 Cockpit: one browser screen
- [x] Automated tests (migrations, protocol, end to end with a fake app-server)
- [x] Run the five-step MVP acceptance on Compose with the real installed Codex
- [x] Documentation: local run guide, deployment notes

## Outside P0 (not built here)

Native tray menu, HTTPS poll fallback, multi-instance routing, guest clones, replanning, teams, pricing.

## Review

All P0 steps are implemented. Evidence, 2026-12-29:

- `npm test`: 23 passed (protocol, migrations, acceptance with a stand-in for Codex, failure cases).
- MVP acceptance with Codex CLI 0.180.0 on an isolated Compose project: offline queue with a repeated request ID, service restart during an approval, one attempt, real diff and `node --test` exit 0, unchanged owner checkout, cancellation with a preserved file, revocation.
- Independent code review found eight defects (unsandboxed Git filter through a nested repository, truncated approval text, event stream stall, two stuck task states, lock PID reuse, stop races, a bad repository entry). All fixed; tests cover the first five and the lock.
- The acceptance run was repeated after the fixes through the API.

Not verified: Linux and Windows executors, Vercel deployment (no change to its handler).

# Re-prioritization: P1 becomes the personal platform (2026-12-29)

Owner decision: the second phase covers accounts with GitHub and Google sign-in, the menu app, all agents, workflow distribution, monitoring, spending, the Vercel-hosted service and requirements from microphone and recorded Zoom or Meet calls. No teams. Stage order approved.

- [x] Reorder the backlog: P0 11, P1 33 in four stages, P2 34 (`docs/backlog.md`, `docs/gallery.html`, `.nightshift/plan/order.json`)
- [x] Stage scope, passing check and later scope on the 17 cards promoted from P2
- [x] MarkView titles and priorities for 67 cards; F04 REQ-004 sign-in with GitHub or Google (draft)
- [x] `scripts/check-backlog.mjs` passes (78 features, 1044 links)
- [x] D07 wording in `docs/decisions.md`, `README.md`, `docs/first-release.md`
- [x] P0 cards moved to `in-progress` in MarkView
- [ ] Owner confirms the stage 1 picture before implementation starts

# Finish the four partial P0 cards (2026-12-29)

Owner decision: complete F11, F58, F55 and F76 inside P0 in the proposed scope, keep statuses current, deliver as one pull request and close the cards before P1.

- [x] F76 HTTPS fallback: `/api/executor/poll` and `/api/executor/events` with the socket's frames, automatic switch after refused upgrades
- [x] F76 several instances on one database: presence and availability in `device`, revocation noticed by the instance holding the connection
- [x] F11 pause and resume, `status --json --tools`, menu bar app for macOS in `desktop/` (Tauri 2)
- [x] F58 folder selection in the app, `worktree list` and `worktree remove` with verified cleanup, `worktree_removed` reported to the site
- [x] F55 live "Running now" view with step, last output, open question and stop
- [x] Tests: `test/transport.test.mjs`, HTTPS exchange in `test/protocol.test.mjs`
- [x] Real check: app-started executor ran a Codex task on an isolated Compose project; pause, resume, worktree removal and stop from the window; live view in a browser
- [x] Independent code review and fixes
- [x] One pull request (#1), merged, eleven P0 cards set to `done` in MarkView

## Review

- `npm test`: 30 of 30 pass. `node scripts/check-backlog.mjs` passes. The Tauri bundle builds without warnings.
- Real check on an isolated Compose project (port 4318): the executor started from the app's window ran a Codex task to `succeeded`; pause, resume, removal of the finished worktree and stop were clicked in the window; the live view showed the step, last output and question in a browser, and its Stop ended a second task as `cancelled`.
- Review found no broken invariant. Fixed: an oversized HTTPS request is refused instead of shortened, and the sender splits at the same limit; cleanup no longer prunes the owner's other worktrees; a short report no longer shortens presence; a stopping executor withdraws its slot first; the app forwards only named subcommands; the credential is checked before the exchange body is read.
- Known and left: pairing was typed by command in the real check, because scripted keystrokes into the window were unreliable; the form itself returned the service's errors correctly. A stale socket closing on one instance can show a device offline for one ping interval after it reconnected to another. Ignored files are deleted with a removed worktree, which the app and the guide state.
- Not built in this stage: Windows and Linux menu apps, start at login, a signed build, guest clones and parallel slots, plan revisions, Vercel deployment and the 100-machine transport measurement.

# Phase 1: personal platform (started 2026-12-29)

Owner instruction: implement all of Phase 1 (P1.01 to P1.33) and verify it on production. No shortcuts.

Working rules: one branch and pull request per feature, `Feature: <slug>` in commits and pull requests, card `in-progress` when work starts and `done` after the merge. `npm test` green before every merge.

Design choices that hold for the whole phase:

- No new runtime dependency without the owner's approval. Passwords use `scrypt`, OAuth and transports use `node:` modules.
- Every row an account can see is reached through its account id. Production runs the same code as Compose.
- The service keeps no state that a second instance or a cold start would lose (needed for Vercel).
- One-time setup secret creates the first account only. Further accounts need a one-time invitation from a signed-in account. No open registration (P2).
- Production: Vercel project `nightshift` and its Neon database, both already provisioned.

Stages: 1 workspace (P1.01 to P1.16), 2 orchestration and spending (P1.17 to P1.22), 3 cloud (P1.23 to P1.28), 4 requirements from conversations (P1.29 to P1.33).

Needs the owner (work goes on around it):

- [ ] GitHub and Google OAuth client ids and secrets for localhost and the production domain
- [ ] Approval of a local speech-to-text tool for stage 4 (proposal to follow before stage 4)

## P1.01 F04 accounts and sessions

- [x] Migration: account, identity, session with account and browser label, account-owned devices and pairing codes, several devices
- [x] Email and password sign-in with attempt limit; first account from the setup secret; invitations
- [x] GitHub and Google sign-in (stand-in provider; real providers checked on production): state and PKCE, identity scopes only, linking only while signed in
- [x] Profile, session list and revoke, unlink (never the last method)
- [x] Account isolation on every owner endpoint, with tests
- [x] Cockpit screens and browser-approved pairing

## P1.06-P1.16 development cycle

Design: every operation a computer performs is an attempt with a `mode`, so checks, base refresh, merge and
decision publication reuse leases, the journal, recovery and idempotency. No new protocol and no new dependency.

| Mode | What the computer does |
|---|---|
| `change` | agent edits a worktree, then the test command runs |
| `investigate` | agent answers, no test command |
| `check` | the command runs on an exact revision, no agent |
| `refresh` | the current base is merged into the task branch, then the test runs |
| `merge` | squash of the reviewed head onto the reviewed base, refused if either moved |
| `decision` | an accepted decision is committed under `docs/decisions/` |

- [x] A: F18 investigation, F36 revisions, F35 work items and evidence, F52 gated lifecycle
- [x] B: F59 checkpoints and push, F37 decisions, F62 checks, F63 bugs, F60 review, F61 merge, F27 usage

Review (development cycle): `npm test` 56/56. Walked through in a browser with a stand-in Codex: work item,
failing test, repair, review, squash merge, done, decision in Git, usage. Real Codex and Claude Code ran a
change and a resumed follow-up earlier the same day. Not yet verified: the flow with a real agent on production.

## P1.17-P1.22 orchestration and spending

- [x] F19 computer limits: slots, hours, allowed agents, pause; several attempts per executor
- [x] F21 priority queue with recorded reasons and fallback agents
- [x] F53 workflow graph, validation, versions, runs, bounded repair
- [x] F28 dated rates, estimate per attempt, price refresh from official pages (requested by the owner)
- [x] F29 budgets with reservation before each step
- [x] F30 subscription split and corrections

Review: `npm test` 66/66, `cargo check` of the menu app passes. Walked through in a browser with stand-in
agents; the price refresh read the live pages. Not verified: workflows with real agents, production.

## P1.23-P1.28 cloud

- [x] F03 one Vercel function, migration job, preview branch, production
- [x] F64 required CI checks through the computer's `gh`, separate grant to restart runs
- [x] F65 verify an exact build, promote, roll back (also fixed: the Docker image lacked three web modules)
- [x] F10 backup, restore into an empty database, reconciliation
- [x] F77 health view, correlation ids
- [x] F31 operating expenses and cost per project

## P1.29-P1.33 requirements from conversations

- [x] F39 discovery spaces, candidate lines with cited passages, promotion into a work item
- [x] F44 dictation and files transcribed on the computer with whisper.cpp
- [x] F46 removal after storage or at the deadline, verified, retried, visible
- [x] F43 microphone and system sound capture on macOS (Swift, system frameworks only)
- [x] F42 readings by a local agent, one per revision, with stale marking

### Review

- Uses `ffmpeg` and `whisper-cli` already installed on the computer; no new package dependency. Both can be replaced through environment variables.
- Recording runs only on the computer: the service never receives media, so there is no browser upload.
- Not covered: spending limits for readings, speaker identification beyond the two sides of a call, removal while the executor is stopped.

## Phase 1 acceptance on production

- [x] Stage 1: work item through real Claude Code and Codex, a failing and repaired test, review, merge, usage per attempt
- [x] Stage 2: two agents and two approvals; a stopped run; a run refused by a limit that it names
- [x] Stage 3: task queued from a phone-sized browser with the computer off, run once; rollback; backup restored into a disposable database
- [x] Stage 4: real capture, whisper.cpp and Claude Code with synthetic speech; approval, promotion, recordings removed
- [x] Verification account and its data removed from production

Left for the owner's testing:

- [ ] A real Zoom and Meet call with another participant
- [x] GitHub OAuth App and Google OAuth client (project nightshift-519219, testing mode, one test user) configured on production; both providers send the browser to the right client and callback
- [x] First sign-up by the owner (production reports that setup is done)
- [x] Menu app buttons, driven through accessibility on a local stand: pairing, Add folder, Start and Stop executor, Dictate, Record call with consent, Stop recording, Add file; a folder without Git is now refused in plain words
- [ ] Watch both agents in the browser during a run

## Redesign of the site after MarkView (approved: installable app, all 18 scenes, straight to production)

Vanilla HTML, CSS and JS stay; no new packages; no API changes. The only server change: the new static files are added to the served list.

- [x] Themes: port MarkView's theme palettes and accent swatches (MIT, keep the notice); picker in the header; stored per browser
- [x] Shell: 44px header with grouped icon buttons for the views, project band, resizable side panes, 24px tabs for open items, status bar with computer and agent state
- [x] Icons: copy the needed Lucide SVGs into the repository (ISC notice); SF Symbols cannot be used on the web
- [x] Backgrounds: port MarkView's scenes, drawn in code; transparency slider 0-70%; stop under Reduce Motion
- [x] Components: dense type, buttons, inputs, list rows, status badges, cards
- [x] Every view restyled: Tasks, Work items, Discovery, Workflows, Usage, Limits and costs, Health, Account, sign-in
- [x] Run as an app: web app manifest and icon (installable window)
- [x] Phone width (390px) still works
- [x] Verify: tests, screenshots of every view in a dark and a light theme, then production (b7185ce; signed-in views checked on a local stand, sign-in page checked on production)

### Review

- 17 MarkView themes and 18 scenes redrawn on canvas; notices for MarkView and Lucide are in `web/NOTICES.txt`.
- A test walks every file the page asks for, so a file missing from the served list fails the build.
- Checked in headless Chrome: every view, every scene, tabs, theme picker, pane resizing, reload, 390 px width; no console errors.
- Not checked: installing the app window by hand, and the processor cost of the heavier scenes on a large display.

## Working folder instead of single repositories (approved, together with projects)

Owner's decisions: the program on the Mac clones; on the site a repository is added by pasting a Git address or
by creating a new project; code may be sent to every agent configured on the computer.

- [x] Executor: one working folder per computer (`workspace set <path>`); every direct child that is a Git
      repository with a commit is offered to the site, rescanned while the executor runs; `repo remove` excludes one
- [x] Default destinations: the providers of the agents that are ready on this computer, so a newly configured
      agent is included; `repo allow` still narrows one repository
- [x] Service: migration 013 `repository_request` (clone or create, pending, done, failed with the reason);
      the computer receives pending requests when it syncs and reports the result. Task commands are unchanged
- [x] Executor clones into the working folder with the owner's own Git access: https and ssh addresses only,
      no hooks, no submodules, the folder name cannot leave the working folder, an existing folder is never overwritten
- [x] New project: `git init` with a README and a first commit
- [x] Cockpit: "Add repository" next to the repository list (paste address or new project) with progress and errors
- [x] Menu app: "Working folder" with Choose, the list of repositories found; "Add folder" is removed
- [x] Repositories already permitted outside the working folder keep working
- [x] Projects: a project groups several repositories (migration 013); switcher in the header; Projects view; every
      view follows the chosen project; usage totals "by repository" keep the old API name
- [x] Verify: tests for the scan, the address checks and both requests; full suite; production; rebuild the app

### Review

- 89/89 tests pass. PR #19 merged (39efb08). Migration 013 applied to production; production serves 39efb08 and is ready.
- The menu app was rebuilt and installed in /Applications.
- Not verified: the signed-in Projects view on production, and a clone with the owner's own Git access on this Mac
  (no working folder is chosen yet). Both belong to the owner's testing.

## Questions to the site, computer concierge, project manager (approved 2026-12-29)

Owner decisions: the manager answers questions and permission requests; the concierge asks before changes;
notifications also arrive when the site is closed.

Owner's request: every question of a headless agent reaches the site and pops up there. Each computer runs a
concierge that keeps the computer and NightShift healthy and always talks to the person. Each project has a manager
on one computer, in the project's own folder, that answers other agents' questions and passes on what it cannot.

Today: only command and file-change approvals reach the site, without any notification; free-text questions of
agents are refused.

Roles
- Concierge (one per computer): runs in `~/.nightshift/concierge/`; checks installs and sign-ins, runs other agents
  to verify; its questions go straight to the person and wait for an answer. It does not use a task slot.
- Manager (one per project, on a chosen computer): runs in `<working folder>/<project>/`, clones and updates the
  project's repositories, receives workers' questions first. When it is off or offline, they go to the person.
- Neither is a constantly running model: a session starts on a message or a question and is resumed.

Stages (one pull request each, verified before the next)
- [x] 1. Questions and notifications: free-text questions from Claude Code and Codex (check what each supports),
      one inbox for all open questions, pop-ups, system notifications when the window is in the background
- [x] 2. Concierge: a conversation per computer on the site with a choice of agent and model; permissions per the
      owner's decision; off until enabled on the computer itself; every command recorded
- [x] 3. Project folder: `<working folder>/<project>/<repository>`; repositories found one level deeper; existing
      repositories stay where they are
- [x] 4. Manager and routing: worker -> manager -> person; the answer's author is shown (PR #50; checked with real Claude Code in PR #52;
      the owner's own check on the real computer is still owed)
- [x] 5. Install button, a one-line installer for an empty computer, computer settings on the site

Risks
- A concierge is remote control of the computer: whoever signs in to the site account can use it.
- An agent runs as the owner's user and can technically read `~/.nightshift/pairing.json`.

### Stage 1 review

- Real Claude Code 2.1.352 and Codex 0.180.0 each asked a question, got the answer and continued. Codex asks with an
  `agentMessage` carrying `questions` and takes the answer through `turn/steer`.
- 96 tests pass, 4 of them for questions and push. Pop-up, panel and answering checked in headless Chrome.
- Not checked: a real push arriving on the owner's Mac or phone (it needs the owner to allow notifications).
- Copilot and Cline ask permission only; they have no question tool here.

## Stage 2: Computers, the concierge and speaking to agents (owner request, 2026-12-29)

- [x] Concierge per computer: off until allowed on the computer; runs in `~/.nightshift/concierge`; reuses the task pipeline; takes no task slot
- [x] Say something to a working agent (Codex `turn/steer`, Claude stream input; ACP agents cannot be spoken to mid-run)
- [x] Site: Computers view with computers, their agents and a conversation with each
- [x] App: Working now page (transcript and input) and the concierge switch
- [x] Tests, real-agent check, screenshots
- [x] Release, production check, MarkView card, rebuilt app

Review: PR #25, revision 3c364da, schema 15. npm test 101/101; concierge checked with real Claude Code and Codex.
Not checked: the signed-in Computers view on production and the Working now page inside the real app window.
Open: a workflow gate that opens without an agent request sends no push (`announce` is not called after `advance`).

## Stage 2b: agents as terminals and computer operations (owner request, 2026-12-29)

- [x] Command and tool output goes to the site (owner: send everything if it is not large); 64 KB per step, fetched apart
- [x] Concierge offered by every paired computer; can be forbidden on the computer
- [x] Computer operations: start and write to the concierge, stop one or all agents, pause and resume
- [x] Terminal view on the site and in the app; stop an agent from the app
- [x] Tests 103/103, real-agent check, screenshots
- [x] Release, production check, rebuilt app

Review: PR #27, revision b6f2c8b, no schema change. The concierge of the owner's Mac is offered and online.
Not checked: the signed-in Computers view on production, clicks inside the real app window.

Later: a way to analyse the collected work (export with output, search). The data is kept; no tool reads it yet.

## Stage 2c: how much the concierge asks (owner request, 2026-12-29)

- [x] Per computer: which agent is the concierge; per agent a model from a list and a mode (ask, auto, full)
- [x] Full access only for agents allowed on the computer itself
- [x] "Always allow" on requests, rules listed and removable
- [x] Fix: the chosen mode never reached Claude Code and ACP agents (a function shadowed the parameter)
- [x] Release, production check, rebuilt app (PR #29, revision 87ae8e4, schema 16)

- [x] Fix (BUG-001): long commands had no "Always allow" button (PR #31, revision bab3a84)

## Mission control for computers (owner request, 2026-12-29/30) — mockup approved; A delivered

Owner: the Computers view must read like a mission control. Icons, not text buttons. Choose a computer and see all of
its agents at once, plus statistics of the computer with a comment from the concierge. Launch, stop, restart, speak
to any agent. Voice input, recognised on the computer. A computer is a host for agents: how many, how long they run,
errors, what they returned, idle / exited / needs update, memory, CPU, free disk. Agents have skills that we can
develop and add; the owner picks skills when launching, and the configured agents already have some.

Mockup: /private/tmp/claude-501/s/130145915488/scratchpad/mockup.html

Verified on this Mac: Codex app-server answers `skills/list` (name, description, path); Claude Code loads a set of
skills from `--plugin-dir` without loading anyone's settings (our permission settings stay in force).

- [x] A. Control centre on the site
  - [x] Executor measures the computer (load, memory, free disk, uptime, versions) and reports it about every 30 s;
        migration 017 `device.stats` and `device.note`
  - [x] Several agents per computer: "+" launches one (role, agent, model, mode, first message); model and mode are
        kept on the task and override the computer's defaults, which become the defaults of the launch form
  - [x] Agent cards: state (working, idle, exited, failed, needs you, needs update), running time, steps, what it
        returned, last lines of output; icons to say, open the terminal, stop, start again
  - [x] Computer strip: statistics tiles, icon toolbar (launch, report, pause, stop all, settings), concierge comment
        (the concierge is asked for a short comment on the measurements; the answer is stored as the note)
  - [x] No text buttons left in the view; every icon has a title and an accessible name
- [x] B. Voice: a microphone icon at every message field, no limit on how long one phrase is. The browser records
      compressed audio (Opus) and sends it in small pieces while the owner is still speaking; the service holds the
      pieces only until the chosen computer has fetched them (and drops anything older than an hour); the computer
      joins them, converts with ffmpeg, transcribes with the local whisper model and returns the text into the
      field. The audio is erased on the computer and on the service as soon as the text is back.
      Verified with real Chrome (real MediaRecorder), the real whisper model and Russian and English speech: a
      60-second phrase became text 3 seconds after the stop.
- [x] C. Skills: each agent reports the skills it has (Codex `skills/list`, Claude Code from its skill folders and
      plugins); NightShift's own (`skills/computer-check`, `skills/computer-cleanup`) are part of the Mac app; the
      launch form offers ours as chips and the agent's own behind a search; Claude Code gets the chosen set through
      `--plugin-dir` and the Skill tool, Codex through skill input items and `.agents/skills` of its working folder.
      Verified with the real Claude Code and the real Codex: both used the skill chosen at launch
- [x] Fixes asked for while testing: icons in message fields crooked (BUG-002, a wrapper shared a class with its
      button); an agent opens on the whole screen, Escape goes back (BUG-003); a concierge works with full access where
      the computer allows it and its card shows the mode it really has (BUG-004); delete a stopped agent or all stopped
      agents (log and costs stay)
- [x] Release and production check (PR #38, revision 02bd5bc, schema 18): a real Codex and a real Claude Code, launched
      on production with the skill chosen, both used it from the rebuilt Mac app; a concierge with no mode chosen ran
      `ps` with full access and no approval
- [x] D. The same control centre in the menu app (Working now page): measurements, cards, terminal on the whole
      window, a microphone that uses the computer's own microphone and speech model (`dictate start | stop`). Launching
      stays on the site, which holds the accounts. Checked in a real browser against a real executor with fake agents
      and a fake microphone; the macOS microphone permission needs the owner's first press
- [x] Release D (PR #40, main 259073c, no server change, schema 18): the Mac app rebuilt and running (executor
      connected); `live overview` and `dictate state` answer from the packaged app
- [x] Fixes after the owner's tests: the delete icon of an agent card (BUG-005, PR #43, guard test PR #44); a workflow
      gate that opens by itself is now pushed once (the owner agreed), `announce` runs after every workflow pass
- [x] Project manager appears in the role list when stage 4 delivers it (delivered in PR #50)
- [x] Stage 3 released (PR #48, revision 626cd95, schema 18, Mac app rebuilt)
- [x] Then continue: stage 4, 5 (both delivered; stage 5 in PR #68)

## Stage 3: project folders (approved order, 2026-12-29)

Owner's plan: a project lives in its own folder of the working folder, `<working folder>/<project>/<repository>`.

- [x] Service: a pending request carries the folder of its project (the project's name made safe as a folder name)
- [x] Executor: clone or create into the project's folder; the folder is created when needed and removed again if
      the attempt fails and it was new; a project folder that is itself a repository is refused with a clear reason
- [x] Executor scan: a direct child with its own `.git` is a repository and is never entered; any other folder is
      a project folder and the repositories directly in it are offered, named `<folder>/<repository>`
- [x] Repositories already in the working folder stay where they are and keep their names
- [x] Tests: scan one level deeper, clone and create into the project folder, a repository in the way, the old
      layout unchanged; docs; release; MarkView card

## Stage 4: project manager and routing (2026-12-30, owner: "continue, ask me only when there are questions")

Owner's earlier decisions: the manager answers questions and permission requests; notifications also arrive when the
site is closed; worker -> manager -> person, the answer's author is shown.

Design (no new libraries, same architecture):
- A manager is a concierge-mode conversation on a chosen computer with `task.data.manager = {project, folder}`; the
  computer runs it in `<working folder>/<project folder>/` with a manager prompt. One live manager per project.
- Routing: when a worker's question (or a plain command / file-change request, never one that needs network or a new
  root) arrives and its repository's project has a live manager on an online computer, the approval is marked
  `routed_to = 'manager'` and the manager is sent a message naming the request `[#id]`. While routed, the owner is not
  pushed and the request is listed as "with the manager"; the owner may still answer it at any time.
- The manager answers with lines the service reads (`ANSWER [#id] q1: text`, `ACCEPT [#id]`, `DECLINE [#id]: why`,
  `ESCALATE [#id]: why`), in any of its messages. An answer is applied as the owner's click would be, with
  `answered_by = 'manager'`; never "always allow".
- Escalation: the manager says so, finishes without answering, is stopped, or does not answer within
  `NIGHTSHIFT_MANAGER_SECONDS` (default 300): the request goes to the owner with the manager's note and is pushed then.
- Schema 19: approval.routed_to, routed_task, routed_at, answered_by, manager_note.

Steps (one pull request, tests first, then the launch UI)
- [x] 4a. Schema, routing, resolving, escalation, sweep; manager launch in `talk()`; the computer's folder and prompt
- [x] 4a. Tests with a fake manager (test/manager.test.mjs, 15): answers a question, accepts/declines a command, escalates,
      finishes silently, times out, is stopped, owner answers meanwhile, concierge requests never routed, one manager per
      project, conflicting decisions, a download goes to the owner, a burst of requests, no full access, destinations
- [x] 4b. Launch form: Project manager role; cards "Manager · <project>", "asked the manager"; the terminal shows who
      answered; the inbox leaves out what the manager has (checked in real Chrome)
- [x] Independent review found that routing trusted `network`/`grantRoot` (only Codex sets them), a cross-computer lock
      inversion in ingest, a destinations bypass, full access for managers and a starved sweep; all fixed (routing is read
      from the command and files; delivery and decisions are applied by the tick; see `tasks/lessons.md`)
- [x] Docs, MarkView card (done), release (PR #50, production 325e72a, schema 19), Mac app rebuilt and restarted
- [x] Real Claude Code as manager and as workers, on a local service (2026-12-30): a question was answered by the manager
      from `CONVENTIONS.md` in the project folder, the worker's write in its own worktree was allowed by it, read-only
      commands needed nobody, a `curl` went straight to the owner and never to the manager. First run: a question with
      nothing to go on was handed to the owner with the manager's reason. Not checked: Codex as manager or worker.
- [ ] Owner's own test on the real computer (list in the report)

## Stage 4c: the project workspace on the site (owner request, 2026-12-30) — released (PR #53, schema 21)

Owner: the Projects view is "New project" and a list; a project cannot be opened, its repositories and computers cannot
be seen, and the project chooser is at the top, so project settings do not belong on that page. Wanted: choose the
project in the header ("All projects", each project, "+ Add project" right there); the chosen project shows everything
about it (computers, repositories, agents, tasks, manager, costs) with real settings, and work can be started from it
(a project manager, a task).

Mockup (4 screens, drawn with the site's own colours and icons): `docs/features/the-project-workspace-on-the-site/preview/`.
Approved by the owner on 2026-12-30 with three answers: limits and settings live on the site (the computer only needs
its working folder); Agents, Tasks, Discovery and Costs are embedded in the project page, not jumps; real per-project
limits now.

Design (as built)
- Header: the `<select>` is a menu: All projects, each project (colour dot, state), divider, "Add project…" with the
  name field right in the menu. The "New project" section of the Projects page is gone.
- Projects view with "All projects": one card per project (repositories, computers, working, waiting; manager state;
  Open, Manager, Task) and an "Add project" card, then the repositories that belong to no project.
- Projects view with a project chosen = its workspace: a left list (Overview, Repositories, Computers, Agents, Tasks,
  Discovery, Costs; Settings below) and the content. Tasks, Discovery and Costs are the site's own screens shown next to
  the list (the page keeps one set of containers; `screen()` in app.js says which one is on show). On a phone the list
  becomes a row on top.
- Overview: tiles (waiting for you, agents working, tasks this week, spend so far, repositories), the manager card
  (state, computer, last line, open on the computer, stop; or "no manager" with Start), recent agents and tasks,
  repositories.
- "Start" menu: Project manager…, New task…, Discovery conversation…, Add repository….
- Computers: per computer that holds the project: its project folder, repositories there, manager and agents,
  "Add repository here", "New task".
- Settings: name, colour, folder (read-only), manager defaults (computer, agent, model, ask or auto, never full),
  limits of the whole project, delete (two presses).

Server: schema 21 `project.settings jsonb` (manager defaults), validated on `PATCH /api/projects/:id` (a computer of the owner that is not
revoked, an agent name, a model name, ask or auto only; anything else is dropped or refused); the project
list carries each project's `folder`. Spend of a project is read from `/api/usage?project=` when its page is opened.
Limits of a whole project: schema 20, committed earlier (`limits-of-a-whole-project`). It adds a scope of its own
(`project_total`) and leaves the scope `project` (one repository folder) and every existing row as they were, so a
rolled-back build keeps enforcing what it wrote (migrations only add). A project manager works at the computer's desk
and counts toward the project it manages. Deleting a project retires its limit.
Review (independent, before merge) found and the page now fixes: the "Add project…" row closed its own menu, the
manager form's computer flipped back to the saved one, an armed delete followed the owner to another project, Escape
leaked to the screen under the menu, unsaved settings were lost on a redraw, a render after an await could draw the
earlier project.

Known gaps (said to the owner, not hidden)
- The path of the project folder on a computer is shown as `<working folder>/<folder>`: the working folder of a
  computer is not part of what the service knows.
- The overview returns the newest 100 tasks of the whole account, and the page narrows them to the project, so a quiet
  project whose tasks are older than the newest 100 of the others shows "no task yet" and zero for the week. Costs and
  the Tasks section read the service directly and are not affected.
- Spend in the Overview tile adds only attempts that reported a price; Costs lists the rest.
- Tasks inside a project show the site's whole task screen (computer list, task list, task, new task), as agreed
  ("embed"), not a rebuilt, narrower one.

Steps (branch `feat/project-workspace`)
- [x] Header project menu with "Add project…" (select removed, stored choice kept)
- [x] All-projects cards; workspace shell with the left list; Overview with Start menu
- [x] Repositories, Computers and Agents sections (take out, add existing, add here, start a manager)
- [x] Settings (schema 21, validation, tests); manager launched from the project uses its defaults
- [x] Limits of a whole project (schema 20)
- [x] Real Chrome pass on every screen, every icon and button clicked once, phone width
- [x] Full test suite (166/166), one PR (#53), independent review, release to production (schema 21, revision 08cd87f)
- [ ] Owner test list (given 2026-12-30); Mac app not rebuilt: the menu app does not share the site page

## Refresh of the second wave (P2) before it starts (owner request, 2026-12-30)

Owner: review every remaining card of the second wave against what is built and against the approaches adopted since
the cards were written; update what changed; add the cards that are missing.

"Second wave" is read as P2 (34 cards in `backlog`): everything else in MarkView is done or in progress.

- [x] Research, read-only, one group of cards per reviewer: what is already built, what contradicts today's approach,
      dependencies, a stage scope and passing check per card, what no card covers
- [x] Collect the leftovers of P0 and P1 (unticked steps, "Later", "Not verified", known gaps) that have no card
- [x] Proposal to the owner: per card keep / rewrite / merge / park, the new order, the new cards
- [x] Apply: 19 new cards through MarkView, stage blocks on the 32 numbered cards, `docs/backlog.md`,
      `docs/gallery.html`; `node scripts/check-backlog.mjs` passes (`.nightshift/plan/order.json` is an ignored scratch
      file and was left)

Owner's answers (2026-12-30): the wave is P2; personal stages of every card first, people and teams as a separate
block after them; show the proposal before changing MarkView.

### What the review found

- All 34 cards were written for teams, before the product existed: none has "Build at this stage / Pass this stage /
  Later", and their examples (Retail F17, Maya, Jo) collide with real names (card F17 is the adapter SDK).
- Words changed meaning: invitation, permission, role, rule, inbox, channel, approval, project manager.
- Built outside the backlog and unknown to the cards: projects with a workspace, manager, concierge, questions and
  push, skills, voice, terminals, limits of a whole project.
- Gaps that several cards trip over: workers and workflow steps get no model, mode or skills; a workflow run does not
  finish the work item; a task and a work item are tied to one repository on one computer; nothing knows a
  subscription's limit; stored agent output cannot be searched.

### First proposal, for one person (superseded the same day by the team plan below)

Stage 1 · Solid ground
- NEW The executor starts with the computer (also removes expired recordings after a reboot)
- NEW Tell me when work finishes, fails or gets stuck (push; a scheduled sweep on the hosted service)
- NEW Know and respect my plan limits (the personal half of F24)
- NEW Model, mode and skills for ordinary tasks and workflow steps
- F33 Addresses for every screen, tabs for every kind of item (choosing several projects: Later)
- F32 What happened since my last visit: catch-up on "All projects", archive, inbox by project, figures per project
  counted by the service (closes the newest-100-tasks gap)
- F22 The queue, visible and steerable: priority button, source, two rules, start at a time (AI priority: Later)
- F78 Qualification of the personal platform: a check stand in the repository with a real browser and real agents
- NEW Close the books on P0 and P1: tick what each finished card passed, the owner's own acceptance list

Stage 2 · Computers and installation
- NEW Set up a new computer with one command; computer settings on the site (stage 5 of the concierge plan)
- NEW A signed Mac app that updates itself
- NEW Release to production with one command, own domain, backups on a schedule
- NEW A second confirmation before the site commands a computer
- NEW Keep secrets out of stored agent output, and choose how long it is kept
- NEW Search and export what agents did
- F17 Adapter contract, full capability matrix, a new ACP agent from a file (third-party SDK: Later)

Stage 3 · Rules and quality of the work
- F57 Project rules: Tell, Report, Require (drops F06)
- F34 Project defaults (workflow, agent, model, mode, test command, skills); templates: Later
- NEW "Always allow" for one project
- F20 Rules for delivery actions per project (work on another person's computer: Later, people block)
- NEW A workflow can finish the work: review bound to a revision, pull request, merge
- F54 Complexity and risk before work starts, forecast against actual (planner drafts a workflow: Later)
- F56 A reviewer with a purpose on a workflow step (the manager watching agents: Later; no Supervisor role)
- F66 Releases and trace; a finding is a regression or a new requirement
- F51 Approved preview before ready; screenshots as evidence
- F69 Workflow version in use, trial, go back
- F67 Compare runs, suggestions on request (targets and tolerances: Later)
- F68 Replay a version on past runs under its own limit (authority, forecasts: Later)

Stage 4 · Knowledge and reuse
- F70 My skill library across computers
- F72 Skill versions and where they came from; pinned or follow the newest (absorbs the useful part of F73)
- F50 Read this repository: depth, estimate, a brief for the manager (comparison moves into F49)
- F40 Research questions in a discovery space; readings count against limits
- F38 GitHub issues become work items (Jira: Later)
- F41 Discussion of a project and a work item, with the manager (people, mentions, calls: Later)
- F45 Live transcript and a reading on request during a call
- F49 Project map made by an agent, every edge checked against the code

Stage 5 · Other people
- NEW One place for access checks, and who did what
- NEW One repository on several computers; one change across several repositories
- NEW Open registration and password recovery by email
- F05 Share a project with a person (teams and overlapping access: Later)
- F06 What a member may do: fixed presets
- F48 Review link without sign-in
- F07 Admission by vote, F23 lending idle capacity, F24 team shares, F47 presenter mode, F71 closed projects,
  F73 reuse comparison: kept, last, each marked "needs people"

After the wave: NEW NightShift on Windows and Linux. Parked as today: F74, F75.

### Housekeeping to do together with the refresh

- Stale boxes in this file (stage 4 and the role list are delivered; OAuth and the speech tool are settled)
- Guides that still describe P1 as future (`docs/backlog.md:5`, `docs/local-mvp.md:153-160`, README, deployment.md)

### Second pass: a team of three (owner, 2026-12-30)

Owner: think as a staff engineer in a team of three who build large software with NightShift. Own computers: a Mac
Studio, a Windows machine, a Linux machine; the teammates have Mac Pros and one Windows server. GitHub is used for
everything (issues, pull requests, reviews, checks, releases); no Jira.

What that changes
- Windows and Linux are not "after the wave": half of the hardware is unusable without them. Stage 1.
- People are not the last block: sharing a project is stage 2, on two foundations that come first (one access
  function with authors on records; a repository known by its Git address, not by one computer's row).
- GitHub is the backbone, not an integration: issues are the list of work, a pull request is the delivery, the issue
  thread is the discussion, a tag is the release. Reviews, required checks and "a second person approves" are GitHub's
  branch protection, which NightShift reads instead of rebuilding. This also removes the 400 KB diff limit as a
  review problem. No service token: every call goes through a member's own `gh` on their computer.
- Each person keeps their own computers, agents, subscriptions and costs. Nobody launches on another person's
  computer. A manager is per member. Shared knowledge lives in the repository (rules file, skills, agent instructions),
  so it is versioned and reviewed like code.
- The team's own computers are a test matrix: checks on macOS, Windows and Linux before review. The first thing a
  teammate lends is a computer for checks (no agent, no subscription), not agent runs.

Answers to the questions of the first proposal
1. Order: six stages (every computer; three people, one project; GitHub; rules and quality; knowledge and reuse;
   shared capacity and people outside). See `docs/backlog.md`.
2. F48 review link for clients: stage 6. No client was named.
3. Jira: dropped from F38, which is renamed "GitHub issues and work items".
4. F74 and F75: left parked as they are; merging them buys nothing.
5. Windows and Linux: stage 1, required.
6. Ticking the criteria of finished cards: done by the qualification run (F78), not as a card of its own.

Result
- 19 cards added as F79 to F97; 32 original cards reordered with "Build at this stage / Pass this stage / Later" and
  new dependencies. Every P2 card is titled `P2.NN · Fnn <what its stage is>` in one order, P2.01 to P2.51, with the
  two parked ones at P2.52 and P2.53 (owner's request). Priority follows the stage: 1 critical, 2 and 3 high, 4 and 5
  medium, 6 and parked low. `scripts/check-backlog.mjs` knows the added cards and the priorities.
- The old requirement files of the original cards are unchanged: they are the later scope, as on the P1 cards. Folder
  names (slugs) are unchanged too, so links and `Feature: <slug>` lines keep working.
- Not done: the stale boxes above in this file, and the guides that still describe P1 as future.

Needs the owner before the stage that uses it
- [ ] Apple Developer ID for signing and notarization (stage 1)
- [ ] A domain for the site (stage 1)
- [ ] Whether members may read each other's agent output by default (stage 2; the cards say no, a switch per member)
- [ ] A service for sending e-mail (stage 6 only)

## Stage 4d: icons, Calls and Discovery in the project workspace (owner request, 2026-12-30)

Owner: the left list of a project repeats the top bar (Tasks, Discovery, Costs), words are used where icons would do,
and Discovery looks the same inside and outside a project. Mockups approved (MarkView card
`calls-and-discovery-in-the-project-workspace`); answers: the section is called **Calls**; planned calls are typed in
by hand first, Google Calendar later; everything in one release.

Design (no architecture change; one additive migration)
- Left list: icons, 56 px, count badge, name on hover/focus (CSS from `data-label`, plus `aria-label`), a button at the
  bottom opens it into words (kept in localStorage). The project is a tile of its colour and first letter. The top bar
  drops Tasks, Discovery and Usage while a project is chosen; opening one of those views with a project chosen opens the
  matching section of the project instead.
- Data: a discovery space stays the unit (it holds recordings, notes, requirement lines). The site calls it a *call*
  (or a note when it has no recording). Migration 022 adds `starts_at`, `planned_minutes` and `venue` to `discovery`.
  A call's place on the calendar is `coalesce(starts_at, first recording, created_at)`; planned = start in the future
  with no recording yet.
- Server: create takes `startsAt`, `minutes`, `venue`; `PATCH /api/discoveries/:id` changes title, start, length, venue
  and project (null = no project); `POST /api/discoveries/:id/project` makes a project from an idea and moves it in;
  the list carries the new fields plus the state of its recordings and the count of lines to review.
- Site: `web/calendar.js` (day, week, month; pure drawing + navigation), Calls page in a project, Discovery page
  outside, one call page. The word "space" goes.
- Not built (said to the owner): reading Google Calendar; erasing a whole call at once (a source can be withdrawn and a
  recording erased, as before); starting a recording from the site (a computer records: the menu app or the CLI).

Steps (branch `feat/calls-in-projects`)
- [x] Mockups, questions answered, MarkView card with requirements
- [x] Migration 022 and server: create/patch/project/list fields, tests
- [x] `web/calendar.js` and the Calls / Discovery / call pages
- [x] Icon list and the top bar
- [x] Real Chrome pass on every screen (empty, one call, many, planned, phone width), console errors read
- [x] Independent review (code-reviewer agent): 4 major and 11 minor findings; fixed: compact calendar is always a month,
  withdrawn/changed sources in the proposals list, keyboard focus kept over redraws, no 500-call cap, one aggregate query
  with indexes, strict ISO start, failed recordings do not count as heard, open panels kept, phone week scrolls sideways
- [x] Full test suite: 188 tests; two timing-sensitive ones (projects, voice) failed once under load and passed alone twice
- [x] PR #55 merged, released at 44cd075 (schema 22); owner test list given

## Stage 4e: live calls (owner request, 2026-12-30; proceeding under the owner's mandate "continue until all stages are finished", with the conservative defaults below)

Owner's idea (his words, shortened): on the site calls are not created or edited, only opened, read and moved to a project.
The app on the computer notices a call by itself (any app: Zoom, Meet, Skype, Telegram, WhatsApp, a plain call), offers a
project or "outside of projects", and records quietly. While the call runs the site shows the transcript almost as it is
spoken, and the owner can attach an assistant agent (on the computer, in the project folder or a default folder) and write
to it during the call ("make a demo site for this"). When the call ends: a summary, and the call is kept in Calls as a
dialogue with its pictures. What the agent makes is kept as HTML files that can be shared.

What exists (kept): `executor/capture` (mic + the computer's sound), whisper on the computer (`executor/recordings.mjs`),
passages and requirement lines (`discovery`), the Calls page and calendar (stage 4d), agents started in a folder, the
Tauri menu app. What is new:

1. **Noticing a call (menu app).** macOS tells which processes use the microphone (CoreAudio "device is running
   somewhere", and the audio process list). The app asks "Record this call? Project / outside / not now" in a
   notification. Nothing is recorded before the owner answers. Decision for the owner: the app has to be told the call
   app is a call (a microphone in use by a dictation tool is not one): proposal, a short list of known call apps plus
   "any app that holds the microphone for more than 20 seconds", editable in the app.
2. **Recording without showing.** The capture program already writes `mic.m4a` and `system.m4a`; a call starts it with
   `--system`. Nothing is shown on the site until the call is over, except the live transcript below.
3. **Live transcript.** The capture program also writes short pieces (about 10 seconds, with a little overlap); the
   computer turns each into text with whisper at once and sends it as events of the call; the site follows them through
   the channel it already has. Speakers are "me" (microphone) and "them" (computer sound), as for recorded calls today.
   Cost to say plainly: a big model may not keep up in real time on every Mac; the app measures it and falls back to the
   small model or to "text at the end" (a warning on the call).
4. **Assistant of the call.** A normal agent task started by the call, in the project folder (or the default folder
   `~/.nightshift/calls/<call>`), that receives the transcript as it grows and the owner's lines typed on the call page.
   Same permission rules as every agent (stage 4 worker mode); the project manager is not involved.
5. **Results as HTML.** Whatever the agent shows (a demo page, a table, a generated picture) is written as a file in the
   call's folder, uploaded to the call and opened inline on its page, and shared by a link the owner makes (read-only,
   revocable, expires). Nothing is published without the owner pressing "Share".
6. **After the call.** Summary (decisions, open questions, who promised what) by the agent that is already on the call
   or, without one, by the manager of the project; kept with the transcript, pictures and files as one dialogue.
7. **Site.** Calls loses the create/edit forms (the call page keeps title, project and delete). The Calls page shows
   running calls first. A call page has: live transcript, a line to write to the assistant, files, summary.

Not decided (the owner is asked, with a recommendation):
- Consent of the people on the call. The owner records for himself; some places require telling the other side.
  Recommendation: a visible "recording" state in the menu bar (exists) and a one-line reminder in the notification,
  nothing automatic is said to the other side.
- Phone calls from a phone: out of scope (only calls that go through this computer's microphone and sound).
- Sound of the other side for apps that block system capture (some hide it): the call then has "me" only; shown on the call.

Defaults taken (the owner may change any of them; each is the conservative choice):
- Noticing calls is OFF until the owner turns it on for a computer (`record watch on`, or "Noticing calls" in the menu app). Nothing is
  recorded before the owner answers on the site; the answer is the owner's word that everyone in the call was told.
- Which programs count: a short list of call programs (Zoom, Teams, Slack, FaceTime, Discord, WhatsApp, Webex, Skype, browsers) after
  8 seconds on the microphone, any other program after 20 seconds; dictation tools and NightShift itself never.
- A recording started for a noticed call stops by itself 90 seconds after the call program lets go of the microphone.
- The words are read on the computer with the speech model it already has; a computer without one records and transcribes at the end.
- The forms to plan, note and record a call stay on the Calls page (the owner chose manual calendar entries earlier; live is additive).
- The assistant of a call is an ordinary concierge-mode conversation (never full access unless the owner chose it for the computer),
  started by the owner from the call page. It works in `<project folder>/calls/<call>` or `<concierge folder>/calls/<call>`.
- Files the assistant writes into its call folder are uploaded to the call (pictures, HTML, text; at most 1 MB each, 30 per call). They
  are shown in a sandbox that cannot reach any network. A link is made only when the owner presses "Share" (read-only, expires in 7 days
  unless the owner chooses less, revocable). Deleting the call deletes the files and revokes the links.
- The summary is written by the assistant of the call when the call ends (decisions, open questions, who promised what), as a file in the
  same folder; without an assistant, the owner can ask for it with one button.

Order:
- [x] A. Live transcript on the call page for a call started from the computer (released with B)
- [x] B. Noticing a call and asking for a project (server, executor, inbox card, push, menu app toggle)
- [x] C. Assistant of the call (agent in the call folder, transcript delivered as it grows, lines from the site)
- [x] D. Files of the call: upload, inline view in a sandbox, sharing by link
- [x] E. Summary when the call ends, and the call as one dialogue
- [x] Release: migrations 024 to 026 first, then the site (production at c7d505d, schema 26, health ready); MarkView card done

### Stage 4e: what was built (review)

- Live words: `capture.swift --live` cuts each track into 10-second pieces (`live/mic-<ms>.m4a`, `live/system-<ms>.m4a`, renamed from `.part`
  only when complete); the computer reads each piece with its speech model, sends the words to `POST /api/executor/recordings/:id/live`
  and removes the piece. Table `live_segment` (at most 2000 lines per call, dropped when the recording ends or the call is deleted).
  The transcript of the whole recording is still the source of truth. `record live on|off` turns it off per computer.
- Noticing a call: `capture/micwatch.swift` lists the programs that run an input (CoreAudio process list, no permission, no sound read);
  `executor/callwatch.mjs` decides (call programs 8 s, others 20 s, dictation tools and NightShift never), asks once per call
  (`call_notice`, `/api/executor/call-notices`), shows it in the inbox and pushes it, starts the capture after a yes and stops it 90 s after the
  call program lets go. Off until `record watch on` (menu app: "Noticing calls"). The card says to tell everyone in the call.
- Assistant: `talk()` launches a concierge-mode conversation with `data.call`; it works in `<project folder>/calls/<call>` (or the concierge
  folder). `tickCalls` hands it the words in batches (20 s idle, 5 s busy) and, once, the whole transcript when the call ends with the request
  for `summary.html`. `call_assistant` keeps the cursor, the listening switch and whether the end was told.
- Files: `executor/callfiles.mjs` sends kept kinds (`shared/call-files.mjs`) up to 1 MB, 30 per call; `call_file`, `call_share` (hash of the
  secret only). Served with `sandbox`, `default-src 'none'`, no network. Public `/s/<secret>` until it expires or is revoked.
- Not done, said plainly: no real Zoom/Meet call was recorded here (owner's check); the real speech model's speed on live pieces is
  unmeasured (a computer that cannot keep up drops the oldest pieces, the final transcript is unaffected); the menu app shows no native
  notification of its own (the site notification and push carry the question).

## Stage 5: install a computer from the site (owner's request in the concierge plan, line "5. Install button, a one-line installer for an empty computer, computer settings on the site"; proceeding under the owner's mandate, conservative design)

What exists: pairing by code (`/api/pairing-codes`, `executor pair <site> <code>`), the Add a computer panel, limits and removal in computer settings, the menu app.
What the owner asked for: an install button, a one-line installer for an empty computer, computer settings on the site.

Design, and why it is the careful one:
- The installer is a short, readable shell script served by the site itself at `/install.sh` (public, text, no secrets in it). The site shows the one
  line and a link to read the script first. The line is run by the owner in a terminal of the new computer; the site never runs anything there.
  `curl -fsSL <site>/install.sh | sh -s -- --code <one-time code>`.
- It installs no system packages. It needs `git` and Node 22; when one is missing it stops and says exactly what to install.
- It clones the public repository into `~/.nightshift/app`, checks out the exact commit the site runs (the site publishes it in `/api/version`)
  and refuses to go on unless `git rev-parse HEAD` is that commit: git's own content hashes are the checksum. The executor has no packages to
  download (Node's own modules only), so nothing else is fetched.
- It makes `~/.nightshift/bin/nightshift` (a launcher) and pairs with the one-time code (the code expires in minutes and is used once). It does
  not edit shell profiles, and it starts nothing at login unless the owner says so (`--service`, or "Start at login" ticked on the site).
- New CLI commands: `version`, `update` (fetch the commit the paired site runs, verify it, refuse when there are local changes, restart the
  service), `service install|uninstall|status` (a LaunchAgent on macOS, a systemd user unit on Linux; plain files the owner can read).
- Computer settings on the site: the revision this computer runs and whether it differs from the site (with the command to update; the site does
  not update a computer by itself), the name (rename), and what is already there (limits, concierge, allowed agents, remove).
- The site knows its own commit through `NIGHTSHIFT_COMMIT` set at release (`vercel deploy --env NIGHTSHIFT_COMMIT=$(git rev-parse HEAD)`).
  Without it the install panel says so and offers only the manual commands.
- Not in this stage: building or signing the Mac app on a new computer (the Tauri app needs Rust and a signing identity: a separate backlog item).

Review (done)
- The installer was run for real against production and GitHub into a temporary home (no pairing): it cloned, moved to the site's commit
  (cace7a8), wrote the launcher, and `version` reported "made by the installer". Pairing and the code that works once are covered by the test
  against a local repository and the real service.
- Not verified: a second physical computer, `service install` for real (only `--dry-run`: a real LaunchAgent would fight the menu app that
  runs the executor on this Mac), the script on Linux.
- The release command now carries `NIGHTSHIFT_COMMIT` (docs/deployment.md, docs/install-a-computer.md). A site released without it switches
  the one line off and says why.

Steps
- [x] 1. Site: `commit` in `/api/version`, `GET /install.sh`, the revision in a computer's stats, rename of a computer
- [x] 2. CLI: `version`, `update`, `service install|uninstall|status`
- [x] 3. Installer script and its tests (a temporary home, a local copy of the repository, a real pairing against the test service)
- [x] 4. Site: the install panel with the one line, copy, options, the script link; computer settings with revision and rename
- [x] 5. Full suite (227/227), headless Chrome pass, MarkView card with preview, release (production at cace7a8, no migration, `NIGHTSHIFT_COMMIT` set), docs PR, lessons

## Stage 4f: the site's top level and the project as a place of its own (owner request, 2026-12-30; 4f-1 built on branch feat/top-level-and-project-templates; 4f-2 (import/export, project templates) not started)

Owner: the top bar mixes things of the whole account and things of a project, and the project is chosen "at the top".
Inside a project it should look like MarkView with a folder open. Choosing a project belongs to Projects.

Top level after the change (everything of the account, nothing of one project):
| Now | After |
|---|---|
| Project picker in the top bar | gone; Projects is the list of projects, opening one enters its workspace |
| Computers + Health | Computers, with the service health and the computers' health on the same page (Health leaves the bar) |
| Projects | Projects: list, "New project", open |
| Tasks | Tasks of all projects at once (the project filter of the bar is gone; a project's own tasks are in its workspace) |
| Work items | gone from the top; a section of the project |
| Discovery | only ideas that belong to no project; open, read, move into a project or start a project from it; no creating |
| Workflows | the templates and their settings only; a run is started from a project |
| Usage | the whole account |
| Limits and costs | stays |

Inside a project (left rail of icons, stage 4d): Overview, Repositories, Computers, Agents, Tasks, **Work items** (new),
**Workflows** (new: choose a template, start a run, see the runs of this project), Calls, Costs, Settings. A way back
to "All projects" at the top of the rail. Nothing of another project is shown in it.

Code: `project` is the project that is open in the workspace and nothing else (no account-wide choice that filters the
top-level screens); `SECTIONS`/`settle()` and the top bar's hiding of Tasks/Discovery/Usage go; Work items and Workflows
screens are borrowed by the workspace and filtered by its project; Health's cards move into the Computers page; Discovery
loses "start space". No server change expected except filters that exist already (`?project=`) and, for Discovery, a
filter for calls without a project.

- [x] Plan agreed with the owner (the owner's messages of 2026-12-30 settle the top bar and the rail; the HTML preview is in docs/features/top-level-of-the-site-and-the-project/preview)
- [x] Top bar, Projects, Tasks (all projects), Computers + Health (headless pass: top bar, back link, health card; no errors)
- [x] Project sections Work items and Workflows; runs started only there (top-level Workflows has no run form; runs outside projects are listed only when they exist)
- [x] Discovery outside projects only (move to a project or start a project, no creation); Workflows templates only at the top
- [x] Computers and Settings of a project only configure: no Start menu, no New task, no live agent count (owner's remark of 2026-12-30)
- [x] Workflows are shared: export a template as one file (versioned JSON: steps, gates, agents by role, limits; no ids of
      the account, no computers, no secrets, no run history) and import it from a file as a new template (validated by the
      same rules as a template made on the site; a name that exists gets a suffix; an unknown version or a field the site
      does not know is refused with the reason). Owner's answer, 2026-12-30: templates are edited at the top level.
- [x] A library at the top and a copy in each project: a template made at the top is *added to a project* and becomes that
      project's template (its own copy, editable there without touching the library or other projects; it remembers
      where it came from). Runs are started from the project's templates. Proposal for what the owner did not say: the copy
      is independent (no silent changes of a project's workflow when the library changes); "Update from library" is a
      later button that shows the difference first. A project's template can be exported and imported like any other.
- [x] 4f-1 tests (full suite 191 of 191, headless pass), released: PR #62 merged, production at 19969c9 (schema 22, no migration); owner test list given. 4f-2 (the two items above) is still to do.

## Stage 4g: controls and the sections of a project (owner's comments after the 4f-1 release, 2026-12-30; branch feat/workflow-controls-and-project-sections)

Owner's comments: no "Edit <step>" button on every step, one Edit on the workflow itself; Publish, Unpublish and Delete
are missing; a call cannot be deleted; a project's rail holds too much (Repositories, Computers and Costs belong to
Settings); the Tasks screen must not hold the Computer section; running a workflow in a project is unclear.

Decisions (to disclose in the report; none changes the model or a library):
- A workflow has one header: Edit (a toggle; in edit mode a click on a step opens its editor and "Add a step" appears),
  Publish, Unpublish (no new run; runs that are going finish), Export, Delete (two presses; refused while a run of it is going;
  finished runs keep its name). Import is a button of the list. State is shown: draft, published vN, unpublished.
- Library at the top (editable there) and a copy in each project: "Add to a project" on a library workflow or "Add from
  the library" in the project. The copy is independent; it shows how it differs from the library one and "Take the library
  version into the draft" copies the draft only (never publishes). A project's copies are removed with the project.
- A run starts from the project's Workflows page: choose the workflow, then the work item; empty states say what to do.
- Deleting a call erases its words and candidates here and the recording on the computer (the computer learns of it from
  a 404); the row stays so work items keep their origin and analysis costs stay; refused while recording.
- Rail of a project: Overview, Agents, Tasks, Work items, Workflows, Calls, Settings. Settings has General,
  Repositories, Computers, Costs (spend by repository plus the limits). Pairing, limits and removal of a computer moved
  from the Tasks screen to the Computers page, whose settings panel now holds the limits and the removal.

- [x] Migration 023 (workflow: project, source, unpublished, removed; discovery: removed), server, executor wipe
- [x] Tests: test/library.test.mjs (9), test/calls.test.mjs (3 more), test/discovery.test.mjs (1 more)
- [x] Web: workflow header, project copies, run panel, import/export, call delete, Settings sections, Computers page, Tasks screen
- [x] Headless pass (workflows at the top and in a project, calls, Settings sections, Tasks, Computers): no errors
- [x] Full suite 204 of 204, MarkView card, PR #64 merged, released: production at 6545239, schema 23


## Second refresh of P2: a whole product for a team (owner request, 2026-12-30, after stages 4d to 5 were released)

Owner: on the current code and the new design go through every P2 card again, order them by priority and fill them in
until they match reality. The result of the wave must be an application with which three people run a fully automated
software development process: resources of the team that members share within limits (a member's agents may run on
another member's computer), practically everything MarkView does (workflows replace its cockpit), requirements taken
from calls (features, bugs, epics made from a call), a project configured from start to end, new people added.

- [x] Research: what stages 4d to 5 changed for each P2 card; what MarkView does that NightShift lacks; what running on
      a teammate's computer needs in the code (four read-only reviews, all with file references)
- [x] Decide the order and the missing cards; say what changed against the first refresh (sharing moves up)
- [x] Apply: card texts and priorities, 16 new cards through MarkView, backlog, gallery; `node scripts/check-backlog.mjs` passes
- [x] Review section and report to the owner: what is missing, what needs his decision

Owner, while the work ran: split what is left into two or three waves and think about the order; and add communication
inside the team (calls, screen sharing, video and audio conferences on an open-source product).

### Result: three waves

- **P2 · Team platform** (31 cards, critical then high). Stage 1 foundations for sharing (access function, addresses,
  one repository on many computers, model/mode/skills on tasks and steps, roles with prompts that are edited in Settings,
  always allow per project, Linux, the rest of
  the installer, secrets, subscription limits). Stage 2 people and shared computers (share a project, rights, own
  manager, isolation, **lend a computer within a limit**, a share of a subscription, second factor, notifications,
  catch-up, hand-over). Stage 3 from an issue to a merged pull request (issues, pull request, **a run that starts by
  itself**, delivery rules, project defaults and templates, checks per system, releases, CI of NightShift, qualification).
- **P3 · Product record, calls and communication** (29 cards, high then medium). The product record (epics,
  specification, bugs, statuses, MCP tools, files); from a call to work (features, bugs and epics proposed from a call,
  reading during a call, explore, specification review, research, previews, prototypes); the team talks (GitHub thread,
  **team calls with video and screen sharing**, follow one screen, search); rules and quality; around the project
  (deployments, a browser for agents, Windows, update from the site, signed Mac app, adapters).
- **P4 · Knowledge, reuse and people outside** (10 cards and the 2 parked, low).

### What changed against the first refresh, and why

- "Nobody launches on another person's computer" is gone: the owner wants members to run work on each other's
  computers within limits. F23 became "Lend a computer to the project within a limit" (agent runs, not only checks) and
  F24 the share of a subscription; both moved from the last stage into P2, with isolation (F96) before them.
- Cards overtaken by releases of the same day were cut to what remains: F80 (installer), F81 (update; signing split
  off as F113), F45 (live words are delivered; the reading during a call remains), F34 (project workflows exist), F69.
- F79 is Linux only; Windows is its own card (F112) in P3. The owner has Windows machines: this order puts sharing and
  automation before a third system, and he may want it the other way round.
- Texts name the screens of the new design (Projects list, the project's rail and Settings tabs, Computers with health).
- New cards F98 to F113: the run that starts by itself; the MarkView record (epics, specification, bugs, statuses, MCP
  tools, files, explore, specification review, prototypes, deployments, browser); work from a call; team calls;
  Windows; the signed Mac app.

### Not done, said plainly

- The requirement files of the 32 original cards are still the pre-product text (their "later scope"); only the stage
  block of each was rewritten. The new cards have one requirement each, all draft: none is approved by the owner.
- No card has an HTML preview yet for its new scope; MarkView will ask for one before a UI card becomes ready.
- Nothing was built or tested; this is a plan. `npm test` was not run (no code changed).

### Needs the owner

- [x] Who answers the questions of an agent that a guest started on a lent computer: the guest (owner, 2026-12-30; F23 DEC-001)
- [x] The owner of a project is a role that is handed to another member: while held it cannot be removed by vote; after the
      handover the former owner is an ordinary member who can be voted out (owner, 2026-12-30; F07 DEC-001, REQ-004, Q-001)
- [x] Agent roles with an editable system prompt (F115, P2.05 right after F82; the supervisor is only a role, launching of
      agents by an agent is later; starter roles are edited in place with "reset to the original") (owner, 2026-12-30)
- [ ] The media server for team calls: LiveKit (proposed) or Jitsi, and where it runs (a new service and a library)
- [ ] Windows in P3, or earlier
- [ ] May members read each other's agent output by default (cards say no: a switch per member)
- [ ] Apple Developer ID (F113), a domain (F85), an e-mail service (F97)

## Follow-ups of 2026-12-30 (after the Stage 5 report)

The owner tried a real Google Meet call and wrote three things.

### BUG-012 · A call in a browser is noticed, but the owner is not told on the computer

- [x] Evidence: the executor noticed Chrome at 11:15:45 and the service held the question (`asking`, push sent); nothing on the
      Mac told the owner. Also two micwatch helpers under one executor (a race in `CallWatcher.sync`), and MarkView (the
      owner's own app, holding the microphone all day) was asked about as a call.
- [x] The computer tells the owner itself: tray title `● CALL?`, menu items *Record* / *Not this call*, a note on the screen
      (`osascript`), `calls.json` heartbeat, `record answer record|decline`, `record watch` shows what is seen and asked.
- [x] The service accepts the answer from the computer (`POST /api/executor/call-notices/:id/answer`), only for a question
      of that computer; an open question of another origin never makes this computer record.
- [x] One helper only (`#opening` guard); `record watch ignore <name>` for programs that are not calls; slower polling.
- [x] Tests in `test/callnotice.test.mjs` (10 pass).
- [ ] Owner: a real Meet call after the new Mac app is installed. Run `record watch ignore MarkView` once.

### Agents work with full access everywhere (owner's decision)

- [x] Default `full` for the concierge, managers, ordinary tasks and workflow steps (`server/agents.mjs`: `conciergeMode`,
      `taskMode`); the executor allows it unless the computer forbids it (`noFullAccess` in `concierge.json`).
- [x] A manager may have full access; the site's selects offer it and default to it.
- [x] Migration 027 drops saved `modes` of computers and `permission` of project managers.
- [x] `NIGHTSHIFT_DEFAULT_PERMISSION=ask|auto` brings the questions back for an installation. Tests: `test/fullaccess.test.mjs`.
- Said plainly to the owner: anyone signed in to the site can run a command on a paired computer without an approval.

### BUG-013 · "Service unreachable" names no part

- [x] The service answers 503 with a coarse `cause` (`not_ready`, `schema`, `database`, `database_timeout`, `internal`),
      `/api/health` too; never a host, a query or a driver message.
- [x] The site: a 30 s time limit on every request, causes `offline`, `network`, `timeout`, gateway, and a mistake of the page
      is told as such (`web/outage.js`). The executor writes `outage` into `status.json`; the menu line, `status` and the
      desktop UI show it (`executor/outage.mjs`). Tests: `test/outage.test.mjs`.

### Owner's decisions after the report (2026-12-30), applied to the cards

- A guest's agent on a lent computer is answered by whoever started it; no manager between. The owner of the computer
  can stop it. (F23, F90)
- A group has no chief: every member may do everything, any member invites by a link and the person is in at once.
  F06 shrank to what stays with the owner of a computer (lending and limits, full access, the record of who did what).
- A member is removed only by a vote of all the others (F07, moved into P2 beside F05). Ownership is a role, first the
  creator's: not removable by vote while held; it is handed to a member who accepts, after which the former owner can be
  voted out (owner's decision, 2026-12-30).
- Agent roles (supervisor, project manager, coder, tester, UI designer, staff engineer, ...) with a system prompt that is
  seen and edited in Settings: new card F115 at P2.05; the cards from P2.05 up moved down by one (P2 holds 31). The three
  prompts built into the program become its first roles; the lines NightShift reads stay fixed and read-only.
- Members see every agent of the team and may write to it: new card F114, after the removal of secrets (F87).
- Communication is a chat first: project chat, direct chats, files, voice messages, "share with the team" (F41,
  rewritten). Calls of our own (F109) and following a screen (F47) are last in P4; Zoom until then.
- Mail: Resend through the Vercel Marketplace (F97). Domain: nightshiftdev.app through Vercel (F85), free on
  2026-12-30 at 9.99 USD for the first year and 15 USD to renew; NOT bought yet: the registrar needs the owner's
  contact details and his approval of the quote.
- Apple: a Developer ID Application certificate is on the owner's Mac; notarization still needs a credential (F113).

Counts now: P2 30, P3 27, P4 11 and 2 parked; F79 to F114 added. `node scripts/check-backlog.mjs` passes.
