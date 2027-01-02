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

## P2 · Team platform · Стадия 1. План реализации и приёмки (2026-12-30)

План Cockpit. Исходная ревизия сверки `62df3b84a92231197fe5b7b6cd7aa96afad1be69` совпадает с локальным и удалённым `main`. Порядок и объём заданы в [backlog](../docs/backlog.md), в разделах **Build at this stage** и **Pass this stage** каждой карточки и в матрице ниже. Уроки проекта и процедуру выпуска см. в [lessons.md](lessons.md) и [deployment.md](../docs/deployment.md). Отметки REQ остаются в исходном статусе draft. Сверка исходников ниже устанавливает базу для тестов, а фактическую приёмку предстоит записать на ревизии каждой карточки.

### Порядок карточек

| Ранг | Карточка и ветка | Исходных пунктов REQ | Объём для владельца |
| --- | --- | ---: | --- |
| P2.01 | [F86](../docs/features/one-place-for-access-checks-and-who-did/overview.md) · `feat/one-place-for-access-checks-and-who-did` | 4 | Единое решение по доступу до обработчика каждой защищённой операции, история действий с фактическим автором. Прежний интерфейс. |
| P2.02 | [F33](../docs/features/f33-activity-tabs-and-project-selection/overview.md) · `feat/f33-activity-tabs-and-project-selection` | 6 | URL верхних страниц, проекта, раздела, вкладки Settings и объекта. Вкладки задач, work items, workflow runs, calls и разговоров с агентами. Черновики по проектам и ссылки из уведомлений. |
| P2.03 | [F89](../docs/features/one-repository-on-many-computers/overview.md) · `feat/one-repository-on-many-computers` | 5 | Репозиторий проекта по Git-адресу и список клонов с компьютерами и владельцами. Work items привязаны к репозиторию. Именованный компьютер или подходящий свободный, метки ОС, процессора и инструментов для задач и шагов, объяснение и предложение переноса ожидающей задачи. |
| P2.04 | [F82](../docs/features/model-mode-and-skills-for-every-task-and/overview.md) · `feat/model-mode-and-skills-for-every-task-and` | 5 | Модель, режим и навыки в New task и редакторе шага библиотеки и проекта, дефолты Settings › General, ожидание при отсутствии выбранного, фактическая конфигурация попытки, версионный импорт и экспорт. |
| P2.05 | [F115](../docs/features/agent-roles-with-a-system-prompt-that-is/overview.md) · `feat/agent-roles-with-a-system-prompt-that-is` | 17 | Девять ролей, редактирование личных и проектных ролей владельцем с версиями, импорт и экспорт с подтверждением. Роль в задаче, шаге, менеджере и concierge, сохранение трёх встроенных сценариев, фиксированный протокол и границы компьютера. |
| P2.06 | [F94](../docs/features/always-allow-for-one-project/overview.md) · `feat/always-allow-for-one-project` | 4 | Always allow для проекта на компьютере или для всего компьютера. Область, фильтр, сужение и удаление правил, сохранение области старых правил. |
| P2.07 | [F79](../docs/features/nightshift-on-windows-and-linux/overview.md) · `feat/nightshift-on-windows-and-linux` | 5 | Установка Linux одной строкой, работа Claude Code и Codex в worktree с измерениями, проверка под системной песочницей и восстановление службы. В Computers видны ОС и недоступные функции. |
| P2.08 | [F80](../docs/features/set-up-a-new-computer-with-one-command/overview.md) · `feat/set-up-a-new-computer-with-one-command` | 4 | Обновление той же пары при повторной установке, рабочая папка в Computers, установка отсутствующих Git и Node с одним вопросом или точные инструкции, описание действий до копирования строки. |
| P2.09 | [F87](../docs/features/keep-secrets-out-of-stored-agent-output-and/overview.md) · `feat/keep-secrets-out-of-stored-agent-output-and` | 4 | Очистка вывода на компьютере с видимой отметкой, срок хранения проекта, немедленная очистка вывода задачи с сохранением результата, diff, доказательств и стоимости. |
| P2.10 | [F83](../docs/features/know-and-respect-the-limits-of-each-subscription/overview.md) · `feat/know-and-respect-the-limits-of-each-subscription` | 5 | Личная подписка, агент, компьютеры и способ оплаты, обнаружение лимита и время сброса при наличии, ожидание или fallback, уведомление, возобновление и видимость окна в затратах. |
| | **Всего** | **59** | **16 файлов REQ и 10 разделов Pass this stage.** |

### Компоненты и технологии

| Компонент | Текущая технология и место изменений |
| --- | --- |
| Сайт и PWA | HTML, CSS и нативные JavaScript-модули в `web/`, без нового фреймворка. URL и состояние вкладок, настройки проекта и компьютера, роли и история задач остаются в существующем интерфейсе. Тестовый браузер — вкладка проекта MarkView Browser. |
| Сервис | Node.js 22 ESM, существующий HTTP API в `server/app.mjs` и профильные модули. Доступ, записи об авторе, правила и планирование работают в существующих маршрутах, авторизации и транзакциях. Существующий обмен с исполнителем по WSS и HTTP poll/events остаётся рабочим при переподключении. |
| Хранилище и выпуск | PostgreSQL 18, SQL в `db/migrations/`, серверный пакет `pg` 8.23.1. Локально Docker Compose или одноразовая БД, на production Vercel Functions и Neon. Только добавляющие миграции, новая и предыдущая версии сервиса совместимы с обновлённой схемой. |
| Исполнитель, MCP и агенты | Команда `nightshift` и фоновый процесс на Node.js, Git worktree и локальный журнал. MCP через JSON-RPC по stdio использует тот же сервис с ограничениями пары. Существующие адаптеры Claude Code, Codex и ACP (Copilot, Antigravity, Cline); наблюдаем фактические параметры запуска, решения о доступе и события адаптеров. |
| Установка и фоновые службы | `web/install.sh` и launcher на POSIX sh, управление службой на Node.js, macOS launchd и Linux systemd. Проверки задач используют возможности ОС, с отказом при отсутствии требуемой изоляции. |
| Приложение Mac | Пользователь запускает окно и приложение в строке меню NightShift на Tauri/Rust с HTML/JS. Приложение управляет отдельным процессом исполнителя Node.js. Нативные помощники macOS для захвата и наблюдения за звонками написаны на Swift. |
| Проверки | Существующий `npm test` / Node test runner, HTTP, PostgreSQL и отдельные процессы исполнителя, живой MarkView Browser. Управляемые фикстуры для отказов, отдельные запуски с установленными агентами там, где требуется реальное поведение. |

### Границы и согласованные решения

- В стадии 1 проектом управляет его владелец. Три аккаунта на стенде проверяют изоляцию, а один владелец может открыть два своих проекта и использовать свои компьютеры. Общая формулировка P2 acceptance про трёх участников одного проекта и клоны каждого проверяется после появления членства в F05. В стадии 1 сохраняются проверка владельца, чужого URL и прямого ID, три клона для F89 и редактирование Tester до фактического запуска.
- **F05 (P2.11)** принимает общие ссылки и доступ вступившего участника для F33, совместное редактирование и применение проектных ролей другими участниками для F115, включая видимость личной роли при явном переносе в проект. Доступ владельца к своим ролям, разделение личных и проектных записей, отказ другим аккаунтам и подтверждённый импорт роли в другой собственный проект остаются сейчас. Проектное членство отсутствует в исходной модели.
- **F07 (P2.13)** принимает повторные проверки F33, F115, F94 и затронутых стадией маршрутов для исключённого участника. После принятия решения проверить следующий запрос по прямому ID и по доступным MCP-операциям, отзыв доступа и остановку работы на заимствованном компьютере вместе с F23. Действительный отзыв уже сопряжённого устройства независимо проверяется в стадии 1.
- **F23 (P2.16)** принимает гостевые проверки на предоставленном компьютере, в частности F94: глобальное правило само по себе не распространяется на гостя; действует только правило, которое владелец компьютера сделал для этого проекта. Доступ к личным ресурсам, остановка гостевой работы и отзыв предоставления проверяются там, где появится модель предоставления компьютера. Сопоставление правила с проектом на своём компьютере остаётся сейчас.
- **F33 Later** включает множественный и all-eligible выбор, сохранённые наборы, операции bulk, пересчёт агрегатов и бюджетов при изменении состава доступных проектов. Открытие независимых однопроектных экранов, фильтры, история и пустой/недоступный проект остаются в стадии 1. Сценарий V01 с портфельной операцией ждёт Later.
- Остальные границы из карточек: роли участников и отдельный экран аудита F86; изменение нескольких репозиториев и перенос уже запущенной работы F89; выбор модели по риску или стоимости F82; самозапуск других агентов и сравнение ролей по цене F115; предложение общих правил из Git F94; Windows (F112), Linux tray и функции захвата вне macOS в F79; массовое сопряжение и установка/вход агентов в F80; правила очистки из Git и отчёт об очистке в F87; резерв интерактивного потребления и использование остатка перед сбросом в F83. Эти части остаются открытыми.
- Ограничения среды относятся к доказательствам. Отдельный HOME или контейнер дают отдельного исполнителя, но физическая машина, телефон и другой человек требуют прямого наблюдения. Linux с реальными CLI и системный рестарт проверяются настолько, насколько доступна настоящая среда systemd. Контейнер без CLI или PID 1 systemd доказывает только наблюдавшиеся свойства. F89 проверяет требование Windows на управляемой метке и Linux на доступном Linux-исполнителе. Реальный лимит F83 фиксируется при естественном событии. Не провоцировать его, не подключать платный API, не создавать расходы.
- Для записи плана согласования и новые доступы не нужны. Docker, стенд с тремя аккаунтами, MarkView PNG и изолированная сборка Mac были подтверждены предыдущим шагом Cockpit. Путь PNG и лога предшествующей проверки см. в отчёте Cockpit `F2B9471C-1C29-4C9B-BB86-189149108AB8`. Установленный Mac-исполнитель и production в том шаге не менялись. Перед релизом ещё требуется пройти полную уборку на стенде с задачами, звонками и workflow и повторить сборку на релизном SHA.

### Правила для каждой карточки

1. Перед кодом сверить актуальный удалённый `main`, своё чистое дерево, карточку, зависимости, уроки, порядок и фактическое поведение. Если нужны решения владельца, доступы, ключи, деньги или новая библиотека, собрать вопросы одним списком до начала и передать через `markview_cockpit_ask` с тикетом текущего шага. Рутинные решения принять и записать с причиной. Отказ инструмента или решение «вне плана» записать как блокер.
2. Одна карточка — `feat/<slug>` от актуального `main` и один PR. В MarkView прочитать `guide process` и `lifecycle`, проверить состояние карточки, прикрепить сессию через `attach_issue` и поставить `in-progress` штатным переходом. До старта дать рабочий HTML preview через `update_feature` для F89, F82, F115, F94, F80, F87, F83. F33 уже имеет preview, проверить соответствие новому объёму. У F79 метка `ui_change: no`, индикация на Computers всё равно входит в живую приёмку.
3. Связать каждый применимый пункт REQ и каждый фрагмент Pass со сквозным тестом через HTTP и отдельный исполнитель. Для UI проверить также URL, состояние и действия в браузере. Запустить новый тест на исходном коде и сохранить содержательное падение на проверке нового поведения. Ошибка подготовки, ошибка авторизации фикстуры или таймаут без установленной причины не заменяют это падение. Для существующего поведения снять исходное проходящее доказательство и сохранить его как регрессию. Повторить тот же тест после полной реализации карточки. Где сценарий зависит от ОС, версии агента или времени, фиксировать и управляемый тест, и доступный реальный прогон.
4. Сохранить архитектуру, не добавлять зависимостей сверх `pg`, использовать только добавляющие миграции. Проверить совместимость прежнего кода на новой схеме, существующие записи и повтор/переподключение. Проверить текущий `npm test` целиком, проверки ветки/PR, которые реально требуются на тот момент, и привязать результаты к окончательному SHA. Исходный preflight не обнаружил обязательных GitHub checks. Если финальная ревизия изменилась после проверки, повторить относящиеся к ней доказательства.
5. Составить таблицу доступа по каждому новому и изменённому маршруту (метод, URL, тело, субъект, ресурс, ответ и эффекты). Для F86 охватить весь инвентарь защищённых маршрутов и проверку дрейфа инвентаря. Проверять разрешённого владельца, чужой аккаунт и участника другого проекта в применимой модели, прямые ID в URL и теле, и применимый эквивалент через `nightshift mcp`. До F05/F07/F23 записать конкретные неприменимые варианты и карточку, которая их примет. Для чужого или отсутствующего объекта единый результат HTTP 404/«not found», ноль утечек из списков и ноль побочных записей, выдачи работы, outbox-команд и уведомлений. Для account-scoped списков проверить фильтрацию и отсутствие чужих строк; маршруты без параметра чужого ресурса тестировать по их собственному контракту. Для MCP проверить workspace, submit, read, cancel в рамках разрешённых клонов пары и явно отметить операции без MCP-аналога. Отдельно от ответа об объекте сохранить транспортный сигнал `403` / `CLOSE_REVOKED` для самого отозванного устройства и доказать остановку исполнителя и отсутствие новых действий по старой паре.
6. На том же стенде пройти каждую карточку в MarkView Browser с тремя аккаунтами и минимум двумя исполнителями, для F89 — с тремя. Проверить телефонную ширину, обе темы, перезагрузку в середине сценария и обрыв/восстановление связи исполнителя. Снять PNG значимых состояний, кликнуть новые и изменённые контролы и проверить эффект, отсутствие ошибок и пустые/заполненные состояния. Для снимков выбрать нативную вкладку проекта NightShift и нужную вкладку браузера, проверить `visibilityState=visible`, затем `browser_screenshot`. На том же стенде пройти P0–P1: вход, сопряжение, задача от начала до результата, звонок, workflow.
7. Привязать независимый разбор diff к SHA отдельным шагом Cockpit без объяснений разработчика. Для доступа, разрешений, ролей, секретов и второй проверки организовать отдельный защитный разбор через предусмотренный шаг плана. Внутри текущего задания исполнитель сам агентов не запускает. Каждый подтверждённый дефект исправить и покрыть регрессией до принятия карточки.
8. В каждом коммите карточки, описании PR и сообщении коммита, который окажется в `main`, отдельная строка `Feature: <slug>`. Исправления зарегистрированных багов указывают ключ `BUG-nnn`. Перевести в `in-review` с доказательствами, после merge сверить SHA и строку Feature в `main`, запросить `done` и перепроверить карточку. Следующая карточка стартует от актуального `main` после принятия предыдущей.
9. Хранить очищенные доказательства вне публичного репозитория. Для каждой карточки записывать SHA исходника, кандидата, принятого PR и `main`, UTC, версии окружения, команды без секретов, коды выхода, строки диагностики, ответы HTTP/MCP, состояние до/после, записи живого прогона и PNG. Привязать путь доказательства к критерию и различать управляемый стенд, реальный агент, контейнер и физическое устройство. Не сохранять ключи, cookies, pairing-коды и личные данные даже в снимках. Использовать синтетические данные, особенно для F87. В `tasks/todo.md` оставить таблицу «пункт приёмки → тест → результат живого прогона» с PR, SHA и ссылками на доступные материалы.
10. При провале сначала найти причину по наблюдениям и исправить её. Нестабильность считать дефектом и сохранять исходное воспроизведение. Тест не ослаблять. После двух безрезультатных попыток диагностики остановить карточку, записать команды, наблюдения и блокер. Если обязательный объём не помещается, остановить карточку вместо временной реализации. Не переходить дальше при непокрытом обязательном сценарии, отказавшей проверке или неподтверждённом изменении доступа.

### Выпуск после принятия десяти карточек

- Выполнить [процедуру выпуска](../docs/deployment.md) из новой чистой копии актуального `main`. Отдельно проверить preview, добавляющие миграции и совместимость предыдущей версии; production мигрировать отдельной ролью, деплоить с точными `NIGHTSHIFT_REVISION` и `NIGHTSHIFT_COMMIT`. Сверить оба значения на `https://nightshiftdev.app/api/version`, ожидаемую схему, готовность и версию Node.
- Реальный Mac обновить по `mac-app-restart-procedure.md`. Пересобрать на релизном SHA, проверить отсутствие активной работы, сохранить резерв приложения и остановить только его процессы. После замены проверить меню, процесс исполнителя, сопряжение и подключение. Отдельно записать события реального прогона и состояние восстановления при сбое.
- Повторить применимые сценарии стадии на production с тестовыми аккаунтами и реальным Mac-исполнителем. По размеченному UTC-интервалу проверить логи новых маршрутов, объяснить отклонения. До записи в production отрепетировать очистку на релизной схеме с задачами, звонками и workflow. Вести точный реестр созданных ID, остановить только тестовые устройства и удалить только отмеченные данные от зависимостей к родителям в транзакции с проверкой принадлежности и ожидаемых количеств. При чужой связи или несовпадении откатить, после успеха подтвердить отсутствие остатков.
- В ревью стадии перечислить для каждой карточки принятую реализацию, PR, SHA, таблицу критериев, выводы независимого разбора и их регрессии, применённые решения и причины. Записать производство, логи и результат очистки. Отдельно назвать согласованные переносы и объективно непроверенные вещи. Фактические уроки добавить в `tasks/lessons.md`. Стадия сдана при выполнении всех доступных проверок и отсутствии нерешённых дефектов.

### Матрица исходных требований и Pass this stage

Ключ `REQ-nnn.k` — файл требования данной карточки и порядковый номер исходного checkbox. Текст критерия и Pass приведён из оригинала. Столбец исходного состояния отражает чтение кода на указанном SHA. Столбец работы задаёт ожидаемое сквозное доказательство, которое будет связано с фактическим тестом и живым прогоном. **Сейчас** означает проверку в этой стадии, **частично** — применимую часть и именованный перенос, **Later** — критерий остаётся открытым. Ограничение среды отмечается отдельно от продуктового переноса.

#### P2.01 · F86

[REQ-001](../docs/features/one-place-for-access-checks-and-who-did/requirements/REQ-001.md) · [Pass this stage](../docs/features/one-place-for-access-checks-and-who-did/overview.md)

| Пункт | Исходный текст | Применимость | Состояние на исходной ревизии | Работа и доказательство |
| --- | --- | --- | --- | --- |
| REQ-001.1 | A test calls every signed-in route with another account's ids and gets "not found" each time. | Сейчас | Сессионные и парные маршруты проверяют владение разрозненно. Чужой repo в MCP submit даёт 400. | Обойти полный защищённый HTTP-инвентарь с ID второго аккаунта. Доступ владельца работает, чужой объект даёт 404 без эффектов. Сопоставить все четыре операции MCP и отдельно проверить отзыв пары. |
| REQ-001.2 | A route added without the check fails that test. | Сейчас | В `server/app.mjs` цепочка обработчиков без общей декларации политики и проверки полноты. | Доказать, что контроль инвентаря падает при появлении зарегистрированного защищённого маршрута без политики. Добавление маршрута требует соответствующей HTTP-проверки. |
| REQ-001.3 | The history of an answer, a review, a limit and a project setting shows the account that did it. | Сейчас | В 019 `answered_by` обозначает роль. В 007 у work notes и events нет автора. Существуют операции изменения лимитов и Settings. | Через HTTP и исполнитель ответить на вопрос, одобрить review, записать заметку, изменить состояние, лимит и настройку. История хранит фактический account ID, прежний тип актёра и отличает автоматическое действие от ответа человека. |
| REQ-001.4 | Nothing the owner sees changes, and the existing suite passes. | Сейчас | Интерфейс, журнал и сценарии P0–P1 существуют. | Сравнить прежние законные ответы и экраны, сохранить действующий интерфейс без нового экрана аудита. Проверить P0–P1 и весь `npm test`. |
| Pass | The suite has a test that calls each signed-in route with another account's ids and gets "not found" each time; a route added without the check fails that test. Answer a question, approve a review, change a limit: the history of each shows the account that did it. | Сейчас | Частичные owner-фильтры и история есть, общего контроля и идентичности автора нет. | Показать обход всех авторизованных маршрутов, отказ нового маршрута без политики и записи об аккаунте для вопроса, review и лимита. Проверка настройки и прочих записей остаётся в REQ-001.3. |

#### P2.02 · F33

[REQ-001](../docs/features/f33-activity-tabs-and-project-selection/requirements/REQ-001.md) · [REQ-002](../docs/features/f33-activity-tabs-and-project-selection/requirements/REQ-002.md) · [REQ-003](../docs/features/f33-activity-tabs-and-project-selection/requirements/REQ-003.md) · [REQ-004](../docs/features/f33-activity-tabs-and-project-selection/requirements/REQ-004.md) · [Pass this stage](../docs/features/f33-activity-tabs-and-project-selection/overview.md)

| Пункт | Исходный текст | Применимость | Состояние на исходной ревизии | Работа и доказательство |
| --- | --- | --- | --- | --- |
| REQ-001.1 | Two tabs for one project preserve separate panels, drafts and filters. | Сейчас | `web/app.js` хранит проект/раздел и ключ черновика в localStorage, открывает задачу через hash, имеет task tabs. | Две вкладки одного проекта сохраняют свои панели, фильтры и черновики при восстановлении. Разделить черновики по проектам, адрес и навигация определяют экран; проверить окно, reload, Back и Forward. |
| REQ-001.2 | Closing one leaves its run active. | Сейчас | В `web/app.js` есть отдельное закрытие task tab, workflow run хранится на сервере. | Открыть и закрыть вкладку активного workflow run, убедиться через HTTP и исполнитель, что он продолжил и завершился. Сохранить поведение task tabs. |
| REQ-002.1 | A bulk investigation previews scope, checks each project's rights and budget, reports separate outcomes and restores the selection after drill-down. | Later | Есть одиночный выбор проекта; bulk с портфельным предпросмотром не найден. | Открыть с Later целиком: множественный выбор, проверка права и бюджета каждого проекта, отдельные результаты и восстановление набора после drill-down требуют общей области нескольких проектов. |
| REQ-003.1 | Open costs for two projects and tests for one. | Частично · Later | Costs уже есть в проекте; независимый экран из URL не обеспечен. | Сейчас открыть Costs A, Costs B и однопроектный вид проверок/задач с тестами в независимых адресах. Объединённые Costs для двух проектов относятся к портфельным операциям Later. |
| REQ-003.2 | Reload, change the test selection and compare both filters and back navigation. | Частично · Later | Проект и раздел восстанавливаются из общего localStorage, hash покрывает задачу. | Сейчас reload, смена однопроектного фильтра/контекста проверок, независимость обоих Costs, Back и Forward. Смена состава нескольких выбранных проектов и восстановление их набора остаются в Later. |
| REQ-004.1 | An empty selection cannot silently mean all. | Частично · Later, F05/F07 | Есть персональный выбор проекта и owner-фильтры; набора доступных проектов и пересчёта агрегатов нет. | Сейчас пустой или чужой ID не открывает все проекты и не запускает работу. Право вновь вступившего и отказ исключённому проверить в F05/F07. Пустой набор, удаление элементов агрегата и предварительный показ суженной bulk-области проверить в Later. |
| Pass | Open Settings › Costs of project A in one window and Tasks of project B in another and reload both: each returns to its own screen. Open a task, a work item and a run as tabs and close the run's tab: the run goes on. Send a work item's link to a teammate: it opens the same item; a person outside the project gets "not found". | Частично · F05/F07 | Существуют разделы и hash задачи, но адрес не задаёт все экраны и виды вкладок. Членства нет. | Costs A и Tasks B в двух окнах переживают reload; задача, work item, run, call и разговор адресуются и открываются вкладками; закрытие run не отменяет работу; notification открывает сам объект. Второе окно владельца открывает его ссылку, чужой получает 404. Ссылку участнику проверить после вступления в F05 и после исключения в F07. |

#### P2.03 · F89

[REQ-001](../docs/features/one-repository-on-many-computers/requirements/REQ-001.md) · [Pass this stage](../docs/features/one-repository-on-many-computers/overview.md)

| Пункт | Исходный текст | Применимость | Состояние на исходной ревизии | Работа и доказательство |
| --- | --- | --- | --- | --- |
| REQ-001.1 | One GitHub repository cloned on three computers is listed once, with three computers and their owners. | Сейчас | Строка `repository` привязана к устройству, канонический Git-адрес проекта и список клонов отсутствуют. | Зарегистрировать один Git-репозиторий на трёх исполнителях одного владельца. В Settings одна запись репозитория, три компьютера и владельцы. Новый проект не получает чужой клон по совпадению адреса. |
| REQ-001.2 | A work item belongs to the repository and can be run on any clone of its starter. | Сейчас | `work_item.repository_id` указывает на строку клона. `server/scheduler.mjs` фильтрует по `r.device_id`. | Один work item сохраняет идентификатор репозитория проекта при выполнении на разных допустимых клонах стартовавшего владельца. Отклонить чужой и непригодный клон, включая прямой ID и применимые MCP операции. |
| REQ-001.3 | "Any that fits" picks a free computer and records why; a required label such as Windows is respected. | Сейчас · ограничение Windows | Планировщик учитывает доступность слота и агентов на одном устройстве, пишет объяснение и имеет fallback агента. | Проверить именованный выбор и any that fits, занятый/свободный слот, объявленные ОС, процессор и инструменты, требования задачи и workflow, исключение неподходящих, запись причины. Windows доказать как метку в управляемом тесте, Linux — доступным Linux-исполнителем. |
| REQ-001.4 | A waiting task whose computer went offline can be moved to another computer and runs once. | Сейчас | Строка клона закрепляет задачу за одним компьютером. Очередь и блокировки транзакций существуют. | Отключить выбранный компьютер до старта, получить предложение переноса и подтвердить его. При одновременном возврате прежнего компьютера и повторе подтверждения — одна попытка выполнения. Перенос уже запущенной работы оставлен в Later. |
| REQ-001.5 | Existing repositories, work items and tasks keep working after the migration. | Сейчас | В схеме уже есть clone-scoped ссылки work items и tasks, включая старые записи без Git-адреса. | Проверить добавляющую миграцию на исходных записях, открытие и выполнение существующих задач и work items, повторную регистрацию клона и работу прежней версии на обновлённой схеме. |
| Pass | Clone one GitHub repository on three computers: the project lists it once with three computers. Start a task with "any that fits": it runs on the free one and says why. Require Linux: it goes to the Linux machine. Turn the chosen computer off before the start: the offer to move appears, and after accepting the task runs once. | Сейчас · ограничение железа | Регистрация отдельных клонов и очередь есть, общей записи и выбора между компьютерами нет. | Три исполнителя: один Git-репозиторий и три записи компьютеров; свободный с объяснением, отдельный выбор Linux, офлайн до старта, принятие переноса и одно выполнение. Зафиксировать, какие устройства физические. |

#### P2.04 · F82

[REQ-001](../docs/features/model-mode-and-skills-for-every-task-and/requirements/REQ-001.md) · [Pass this stage](../docs/features/model-mode-and-skills-for-every-task-and/overview.md)

| Пункт | Исходный текст | Применимость | Состояние на исходной ревизии | Работа и доказательство |
| --- | --- | --- | --- | --- |
| REQ-001.1 | Two steps of one workflow run with different models, and each attempt shows its model, mode and skills. | Сейчас | Настройки агента и модель есть у разговоров/менеджера. `server/graph.mjs` хранит роль шага и список агентов; `executor/runner.mjs` выбирает навыки только для concierge. | Настроить дефолты в Settings › General, переопределить New task и шаги library/project copy; опубликовать два шага с разными моделями. Фактические модель, режим и навыки каждой попытки видны по её запуску. |
| REQ-001.2 | A test reads what the real agent was started with, for Claude Code and for Codex. | Сейчас | Адаптеры Claude Code и Codex принимают настройки; путь от обычной задачи и workflow неполон. | Запустить сквозной тест для обоих адаптеров с наблюдением реальных параметров процесса или протокола. Запись в UI сопоставить с фактическим запуском; управляемый тест проверить отдельно. |
| REQ-001.3 | A step naming a model or skill that the computer lacks waits with that reason before any agent starts. | Сейчас | `blockReason` проверяет готовность агента, а runner у concierge пишет про отсутствующий навык при запуске. | Задать отдельно отсутствующие модель и навык. Через HTTP увидеть точную причину ожидания и доказать ноль запусков агента; убедиться, что другие доступные задачи идут. |
| REQ-001.4 | Full access is offered only where the computer itself allows it. | Сейчас | `server/agents.mjs` и локальная проверка `fullAccessAllowed` уже поддерживают решение компьютера. | Проверить, что UI предлагает full лишь там, где разрешено, а API и исполнитель не расширяют права при сохранённом старом выборе, прямом запросе или локальном запрете. |
| REQ-001.5 | A task sent with no model, mode or skills behaves as today. | Сейчас · регрессия | `server/agents.mjs` и `server/channel.mjs` дают full по умолчанию где разрешено, учитывают override установки и локальный запрет. `test/fullaccess.test.mjs` фиксирует текущее поведение. Описание «always ask» устарело. | Снять проходящий базовый пример без настроек и сохранить фактический дефолт с его ограничениями. Версия экспорта с новыми полями и импорт старого формата workflow проверяются отдельно. |
| Pass | Publish a workflow whose plan step uses one model and whose implement step uses another with a skill. Run it with the real Claude Code and the real Codex: each attempt shows the model, mode and skill it ran with, read from what the agent was started with. Name a skill that the computer lacks: the step waits with that reason. | Сейчас | Есть исполнение workflow и выбор адаптера, конфигурация шага сбрасывается в текущей модели. | Опубликовать plan и implement с разными моделями и навыком. Запустить реальные Claude Code и Codex, увидеть фактические параметры попыток. Повторить со skill, отсутствующим на компьютере, и проверить ожидание до запуска. |

#### P2.05 · F115

[REQ-001](../docs/features/agent-roles-with-a-system-prompt-that-is/requirements/REQ-001.md) · [REQ-002](../docs/features/agent-roles-with-a-system-prompt-that-is/requirements/REQ-002.md) · [REQ-003](../docs/features/agent-roles-with-a-system-prompt-that-is/requirements/REQ-003.md) · [REQ-004](../docs/features/agent-roles-with-a-system-prompt-that-is/requirements/REQ-004.md) · [Pass this stage](../docs/features/agent-roles-with-a-system-prompt-that-is/overview.md)

| Пункт | Исходный текст | Применимость | Состояние на исходной ревизии | Работа и доказательство |
| --- | --- | --- | --- | --- |
| REQ-001.1 | Settings lists every role of the starter set with its complete system prompt | Сейчас | `executor/runner.mjs` имеет три встроенных промпта, Settings › Roles отсутствует. | Открыть личные и проектные Settings › Roles владельца. Девять ролей: concierge, project manager, supervisor, coder, tester, UI designer, staff engineer, reviewer, call assistant. Видны полный редактируемый текст и фиксированная часть. |
| REQ-001.2 | A person edits the text, the default model, mode and skills of a role and saves; the next agent launched with that role gets the saved text | Сейчас | Настройки запуска вынесены частично; изменяемого профиля с текстом и версией нет. | Сохранить пользовательский текст, модель, режим и навыки роли, увидеть их при следующем фактическом запуске. Запуск, начатый раньше, сохраняет свою конфигурацию и версию. |
| REQ-001.3 | A role can be duplicated, and a person creates a role of their own and removes it; a role of the starter set can be reset to its original text | Сейчас | Встроенные промпты нельзя копировать, создавать или сбрасывать из Settings. | Дублировать роль, создать и удалить свою, восстановить исходную версию starter role. Новую поставляемую редакцию предложить явно, не применять автоматически. Защитить используемую роль по REQ-004.4. |
| REQ-001.4 | Each saved change keeps who changed it and when, and an earlier text can be seen | Сейчас | Встроенный текст версионируется вместе с кодом; пользовательской истории нет. | Редактировать и сбросить с двумя различимыми сохранениями. История показывает автора, время и предшествующий текст, предыдущий запуск продолжает ссылаться на свою версию. |
| REQ-001.5 | The three prompts that are built into the program today (concierge, project manager, call assistant) become roles of the starter set with the same text | Сейчас · регрессия | Три существующих текста `PROMPT`, `MANAGER_PROMPT` и `CALL_PROMPT` используются на первом ходе. | Снять исходные тексты на базовом SHA и сравнить тексты трёх начальных ролей побайтно. Проверить прежние сценарии concierge, manager и call assistant с прежними настройками. |
| REQ-002.1 | The New task form and a workflow step offer a role; the model, mode and skills are filled from it and may be overridden for that task or step | Сейчас | В графе есть вид шага plan/implement/review; F82 доставляет настройки запуска. | Выбрать роль в New task, шагах library и project copy, настройках manager и concierge. Проверить заполнение трёх полей из роли, переопределения и независимость вида шага от роли агента. |
| REQ-002.2 | A worker task started with the role Tester receives the Tester prompt; a task with no role behaves as it does today | Сейчас · регрессия без роли | Рабочая задача получает инструкцию в `runner`; роль Tester отсутствует. | Сравнить запуск без роли с исходным. У Tester увидеть текст в системном параметре поддерживающего адаптера или в первом сообщении другого и увидеть фиксированную часть в фактически доставленном вводе. |
| REQ-002.3 | A continued conversation is not given the prompt a second time | Сейчас · регрессия | `executor/runner.mjs` уже пропускает встроенный промпт на resume того же агента. | Снять исходный resume, затем продолжить разговор с новой ролью без повтора её текста. Новый сеанс по-прежнему получает ввод ровно один раз. |
| REQ-002.4 | A role that names a model or skill that the computer lacks is reported at launch, not silently replaced | Сейчас | Прямой профиль отсутствует; после F82 есть ожидание недоступной модели или навыка. | Задать роль с отсутствующей моделью и роль с отсутствующим навыком. Проверить точную причину до запуска и отсутствие тихой замены. |
| REQ-002.5 | The record of a task shows which role (and which version of it) it ran with | Сейчас | Есть история задач/попыток, но нет идентификатора и версии роли. | Запустить задачу, изменить или сбросить роль, перечитать обе задачи и увидеть оригинальный идентификатор и фактическую версию каждой. |
| REQ-003.1 | Whatever a person writes in a role, a manager still answers in the lines ANSWER, ACCEPT, DECLINE or ESCALATE, and a reviewer still ends with the VERDICT line | Сейчас | Существуют встроенные тексты manager и review и обработчики строк. Смешаны с изменяемым по будущему замыслу текстом. | Изменить/очистить пользовательский текст и запустить manager и reviewer. Доказать доставку фиксированных инструкций, обработку ANSWER, ACCEPT, DECLINE, ESCALATE и VERDICT, включая правило о чужом выводе и секретах. |
| REQ-003.2 | The fixed part is visible under the editable text and cannot be changed or removed from the page or the request | Сейчас | Тексты лежат в программе, редактора и отдельного неизменяемого блока нет. | Подтвердить read-only блок в UI, отказ изменения/удаления через HTTP или импорт и сохранение фиксированного текста при фактическом старте. |
| REQ-003.3 | A role cannot change the mode, the allowed services or the full-access decision of a computer; those stay with the computer | Сейчас | Есть локальный запрет full и текущие ограничения адаптеров/песочницы. | При попытке расширить ролью режим, allowed services, full access или sandbox убедиться, что компьютер удерживает свои ограничения через API и исполнитель. Добавить регрессию разрешённого запуска. |
| REQ-004.1 | A member edits a role of the project and every member's next launch uses the new text | Частично · F05/F07 | Проект принадлежит одному владельцу, хранилища версий ролей и членства нет. | Сейчас владелец редактирует проектную роль, следующий запуск владельца берёт новую версию, чужому запись недоступна. Изменение любым участником и использование всеми проверить в F05, прекращение доступа у исключённого — в F07. |
| REQ-004.2 | A personal role is not seen by other members until it is moved to the project | Частично · F05/F07 | Персональный и проектный контексты существуют, записи ролей ещё отсутствуют. | Сейчас личная роль отделена от проектных, чужому аккаунту личный текст не выдаётся, явный перенос фиксирует смену области. Видимость до и после переноса для другого участника проверить в F05, отказ исключённому — в F07. |
| REQ-004.3 | Exporting a workflow includes the roles its steps name; importing creates them or maps them to existing roles after the person confirms | Сейчас | `server/workflow.mjs` поддерживает версионные файлы workflow без ролей. | Экспортировать Tester и его используемую ревизию, в другом проекте владельца подтвердить создание или явное сопоставление с существующей ролью. Без подтверждения ни ролей, ни скрытых изменений. Импортированный шаг использует ожидаемый текст. |
| REQ-004.4 | A role used by a workflow of a project cannot be removed without saying which workflows use it | Сейчас | Удаление workflow существует, ссылок на роли пока нет. | Связать роль с несколькими разрешёнными проектными workflow, увидеть список зависимостей и отказ удаления с сохранением запусков. Удалить неиспользуемую роль без побочных эффектов. |
| Pass | Open Settings › Roles: nine roles with their prompts, the manager's with its fixed lines below the text. Edit Tester to add "run the existing tests first" and start a task with it: the agent's first message holds the edited text and the fixed part, the model and mode come from the role, and the task shows "Tester, version 2". Reset the role: the original text is back, and the task started before keeps its version. Empty the manager's prompt of everything about answering: it still answers in the lines the service reads. Export a workflow with a Tester step and import it into another project: the role comes with it after a confirmation. Name a skill the computer lacks in a role: the launch says so and does not start without it. | Сейчас | Три встроенных промпта, resume и импорт workflow служат базой; редактора, версий и переноса ролей пока нет. | Девять ролей и read-only строки manager; отредактировать Tester, увидеть текст, режим, модель и версию 2 в фактическом запуске; сбросить с сохранением старой версии в задаче; очистить пользовательский текст manager, проверить фиксированные ответы; экспортировать и подтвердить импорт Tester в другом собственном проекте; отсутствующий skill блокирует пуск. |

#### P2.06 · F94

[REQ-001](../docs/features/always-allow-for-one-project/requirements/REQ-001.md) · [Pass this stage](../docs/features/always-allow-for-one-project/overview.md)

| Пункт | Исходный текст | Применимость | Состояние на исходной ревизии | Работа и доказательство |
| --- | --- | --- | --- | --- |
| REQ-001.1 | A command allowed for project A still asks in project B on the same computer. | Сейчас | `server/channel.mjs` и `server/rules.mjs` сопоставляют запрос с `device.allow_rules` без проекта. | В режиме ask правило для A на том же компьютере пропускает команду A, B по-прежнему получает вопрос. При одинаковом тексте команды подложенный ID проекта не меняет привязку попытки. |
| REQ-001.2 | An existing rule can be narrowed to a project. | Сейчас | Глобальные правила уже хранятся в настройках устройства. | Доказать сохранение старого правила как «всё на этом компьютере». Сузить его до A с экрана, проверить, что B снова спрашивает; удаление возвращает вопрос и для A. |
| REQ-001.3 | The list of rules shows the project of each rule. | Сейчас | `web/computers.js` показывает список Always allowed и удаление, область не указана. | В Waiting for you выбрать проект или весь компьютер, увидеть область в Computers, фильтр по проекту и сохранение после reload. Проверить отсутствие чужого проекта в списке. |
| REQ-001.4 | The rule is applied where the request is read, tested with the request shapes of every adapter. | Частично · F23/F07 | Проверка уже выполняется на приёме `approval_requested`, но не учитывает проект и модели гостя нет. | Проверять применимость авторитетным проектом попытки на входе и на фактических формах запросов Claude, Codex и ACP, включая отсутствие полей. Для гостя глобальное правило не действует, проектное действует по решению владельца в F23; прекращение доступа исключённому проверить в F07/F23. |
| Pass | Allow `npm test` for project A. The same command in project B on the same computer still asks. Narrow an old rule to project A: B asks again. Remove the rule: A asks again. | Сейчас | Глобальная настройка применяется ко всем запросам устройства. | Один компьютер и проекты A/B: разрешить `npm test` только в A; B спросит. Проверить тот же эффект после сужения прежнего глобального правила, а после удаления снова спросит A. |

#### P2.07 · F79

[REQ-001](../docs/features/nightshift-on-windows-and-linux/requirements/REQ-001.md) · [Pass this stage](../docs/features/nightshift-on-windows-and-linux/overview.md)

| Пункт | Исходный текст | Применимость | Состояние на исходной ревизии | Работа и доказательство |
| --- | --- | --- | --- | --- |
| REQ-001.1 | The one line installs and pairs an empty Linux machine, which appears on the Computers page with its agents. | Сейчас · ограничение среды | `web/install.sh` и `executor/install.mjs` уже поддерживают установку и unit systemd; живой пустой Linux с агентами не доказан. | Проверить установку одной строкой, pairing, регистрацию, heartbeat, обнаруженных агентов на новом Linux HOME. Проверка пустой Linux-среды отдельно от подтверждения реального компьютера. |
| REQ-001.2 | A small fix runs with a real agent: worktree, test, diff on the site. | Сейчас · ограничение среды | Git worktree, выполнение и измерения есть. Реальная работа обоих агентов на Linux не наблюдалась на исходной базе. | Пройти небольшое изменение отдельно Claude Code и Codex с worktree, тестом, diff и замерами через сайт. Отметить доступность реальных CLI и границу доказательства контейнера. |
| REQ-001.3 | A test that reaches for the network or writes outside its worktree fails. | Сейчас | `executor/check.mjs` использует macOS Seatbelt; вне macOS есть fallback через Codex, не подтверждён системный Linux-контур. | Проверить разрешённую запись в worktree, отказ сети по умолчанию и записи за его пределами, отсутствие внешнего изменения, безопасный отказ без доступной системной изоляции. Сохранить регрессию проверки macOS. |
| REQ-001.4 | After a reboot the computer is still paired and a waiting task starts. | Сейчас · ограничение среды | План systemd существует, загрузка настоящей машины и первый claim после неё не подтверждены. | Проверить unit и перезапуск в подходящем стенде, затем при доступности реальной systemd-машины выполнить reboot и зафиксировать сохранённый pairing и однократный старт ожидающей задачи. |
| REQ-001.5 | The Computers page shows the system of each computer and marks call capture, noticing calls and dictation as unavailable on Linux instead of failing. | Сейчас | Есть отчёты агентов/health Computers, помощники захвата macOS. Требуемые явные признаки недоступности не доказаны. | На Computers показать ОС каждого исполнителя, на Linux отдельно отметить call capture, noticing calls, dictation как недоступные без ошибки. macOS сохраняет рабочие действия. |
| Pass | Paste the line on an empty Linux machine: it appears on Computers with its agents. Run a small fix: a worktree, a real agent, the test in the sandbox, the diff on the site. A test that reaches the network or writes outside its worktree fails. Reboot: still paired, and a waiting task starts. | Сейчас · ограничение среды | Installer и unit есть, полноценный Linux-прогон не подтверждён. | Пустое Linux-окружение → установка → Computers и агенты → маленький fix с worktree, реальным агентом, проверкой и diff. Пробы сети и внешней записи остановлены. После наблюдаемой загрузки задача стартует на той же паре. Каждый заменитель отмечен явно. |

#### P2.08 · F80

[REQ-001](../docs/features/set-up-a-new-computer-with-one-command/requirements/REQ-001.md) · [Pass this stage](../docs/features/set-up-a-new-computer-with-one-command/overview.md)

| Пункт | Исходный текст | Применимость | Состояние на исходной ревизии | Работа и доказательство |
| --- | --- | --- | --- | --- |
| REQ-001.1 | Pasting the line on a paired computer leaves one computer on the site, on the new revision. | Сейчас | `web/install.sh` обновляет checkout, затем повторяет pair. `executor/cli.mjs` останавливается на Already paired, дубль не подтверждён. | Дважды применить строку на изолированном компьютере к двум ревизиям. Проверить тот же device ID и пару, ровно одну запись, переход на новую ревизию и работающую службу без повторного расхода кода. |
| REQ-001.2 | The working folder changed in a computer's settings on the Computers page is used for the next project. | Сейчас | `workspace set` и выбор папки уже существуют локально, Computers настройку не отправляет. | Изменить папку в Computers, увидеть доставку и подтверждение исполнителя, создать следующий проект в новой папке. Проверить недоступный/отозванный компьютер, отказ неподходящего пути и восстановление после переподключения. |
| REQ-001.3 | On a machine without git or Node the installer asks once and installs them, or prints exact instructions where it cannot. | Сейчас | Installer прерывается с общей подсказкой при отсутствии git/Node или старом Node. | На поддерживаемой системе без Node и/или Git проверить один запрос, подтверждённую установку и pairing. Проверить отказ и точные инструкции для недоступной автоматической установки. Реальные расходы и новый доступ не требуются. |
| REQ-001.4 | The install panel says what the line will do before it is copied. | Сейчас · регрессия текста | `web/computers.js` уже объясняет Git, Node, ревизию, проверку и сопряжение рядом с Copy. | Сохранить объяснение, дописать последствия первого и повторного запуска, зависимостей и флага старта службы. Проверить до копирования, что текст соответствует фактическому исполнению. |
| Pass | Paste the line twice on one machine: one computer on the site, on the new revision. Change the working folder from the site: the next project is created there. Run the line on a machine without Node: one question, then it is installed and paired. | Сейчас | Checkout обновляется, второй pair отвергается, папка меняется только локально, отсутствующий Node останавливает установку. | Две установки одной пары на новой ревизии, новая папка следующего проекта после изменения с сайта, одна интеракция на поддерживаемой чистой машине без Node и успешная регистрация. |

#### P2.09 · F87

[REQ-001](../docs/features/keep-secrets-out-of-stored-agent-output-and/requirements/REQ-001.md) · [Pass this stage](../docs/features/keep-secrets-out-of-stored-agent-output-and/overview.md)

| Пункт | Исходный текст | Применимость | Состояние на исходной ревизии | Работа и доказательство |
| --- | --- | --- | --- | --- |
| REQ-001.1 | A token printed from the agent's environment and a file marked secret arrive with their values removed, and the database holds no copy. | Сейчас | `executor/runner.mjs` ограничивает длину progress и check output, это не очистка. | Подать синтетический env token, подходящие под известные шаблоны токены и строки файла, помеченного secret. Проверить очистку до отправки, в потоке/после replay и отсутствие исходных значений в сохраняемом выводе, логах и БД. |
| REQ-001.2 | The place of a removal is visible as "removed on the computer". | Сейчас | Терминал и история прогресса уже показывают вывод, специальной отметки нет. | Проверить «removed on the computer» на месте удаления в live и после reload. Соседний обычный текст сохраняется, очищенные значения не появляются в подсказках и альтернативных представлениях. |
| REQ-001.3 | Output older than the project's keeping time is gone; the task still shows result, diff, evidence and cost. | Сейчас | Ограничение размера не управляет сроком. Результаты, diff, доказательства и расходы существуют. | Через проектные Settings задать срок один день, контролируемо пройти границу и выполнить штатную очистку. Исчезает только просроченный вывод целевого проекта, результат, diff, evidence и стоимость доступны. |
| REQ-001.4 | The output of one task can be erased at once by its owner. | Сейчас | Скрытие завершённых разговоров существует, отдельной немедленной очистки вывода задачи нет. | Владелец очищает вывод одной задачи, событие не восстанавливается после replay или reload. Результат и соседние задачи остаются. Чужой ID даёт 404 без удаления. |
| Pass | An agent prints a token from its environment and reads a file marked secret: the site shows the lines with the values removed, and the database holds no copy. Set keeping to one day on a test project: the next day the output is gone and the task still shows its result and cost. Erase one task's output by hand. | Сейчас | Есть обрезка вывода и экран истории, нет локального удаления секретов, настраиваемого срока или ручной очистки задачи. | Без настоящих секретов показать env и помеченный файл, UI-отметку и отсутствие сырого значения в БД. Проверить однодневный срок по управляемому времени плюс действие ручной очистки с сохранением результата и затрат. |

#### P2.10 · F83

[REQ-001](../docs/features/know-and-respect-the-limits-of-each-subscription/requirements/REQ-001.md) · [Pass this stage](../docs/features/know-and-respect-the-limits-of-each-subscription/overview.md)

| Пункт | Исходный текст | Применимость | Состояние на исходной ревизии | Работа и доказательство |
| --- | --- | --- | --- | --- |
| REQ-001.1 | After a reported limit the agent is marked out until the reset time on every computer that uses that subscription. | Сейчас | `server/subscriptions.mjs` хранит владельца и provider, но не привязывает агент/компьютеры, способ оплаты и окно reset к подписке. | Через фактический путь адаптер → исполнитель → сервис передать событие лимита и reset. Два компьютера одной подписки недоступны до reset, вторая подписка провайдера независима. Показать окно в Limits and costs и проектных Costs; неизвестный reset не выдумывать. |
| REQ-001.2 | A waiting task with a fallback agent runs on it and its reason says why; one without waits and its owner is notified. | Сейчас | `server/scheduler.mjs` умеет fallback агента и хранит причину выбора. Нет сигнала лимита конкретного плана. | Поставить две задачи: без fallback ждёт с причиной и уведомлением владельцу, с fallback запускает разрешённого агента и объясняет выбор. Проверить, что система сама не переходит к платному API. |
| REQ-001.3 | After the reset the waiting task starts by itself, once. | Сейчас | Очередь переоценивает доступность слота; механизма reset подписки нет. | Перевести часы через reset, не меняя задачу вручную. Два polling исполнителя и повтор события не создают дубль. После сброса первая задача стартует автоматически один раз. |
| REQ-001.4 | A run paid by an API key adds nothing to the subscription's share. | Сейчас | Доли считаются по provider, без устойчивого различения оплаты; текущие коррекции и история существуют. | Сопоставить планы одного провайдера и API-key попытку. Последняя не входит в долю плана, её стоимость учитывается по своему способу оплаты. Сохранить существующую историю и отображение неизвестных данных. |
| REQ-001.5 | How each supported agent signals its limit was read from the real agent, and the result is recorded. | Сейчас · естественное событие | Есть Claude Code, Codex и ACP-адаптеры, но распознавание событий лимита и наблюдения по каждому не подтверждены. | Сопоставить для каждого поддерживаемого адаптера фактические доступные сигналы с управляемым тестом, записать версию и известность reset. Реальное исчерпание фиксировать только при естественном событии; для ненаблюдавшихся агентов оставить точный пробел. |
| Pass | With a stand-in and once with the real agent: start two tasks, the second with a fallback agent. After the limit the first waits with "plan limit, resets 14:00" and its owner is told; the second runs on the fallback and says why. After the reset the first starts by itself. A run paid by an API key adds nothing to the subscription's share. | Сейчас · естественное событие | Fallback уже есть, лимит и возобновление по reset подписки отсутствуют. | Со stand-in провести две задачи, ожидание до 14:00 и уведомление, fallback с причиной, затем автозапуск ровно один раз. Проверить отсутствие доли у API-key попытки. Повторить доступные наблюдения с реальным агентом при естественном лимите, без расходования квоты ради теста. |

### Ревью шага планирования

Матрица сверена по 10 overview и 16 исходным REQ. Планирование завершено. Результаты реализации, первоначальных и итоговых тестов, PR, живой приёмки, независимого разбора и production заполняются в соответствующих шагах Cockpit.

### Acceptance stand and the one procedure for every pull request (2026-12-30)

Prepared by the Cockpit step "stand and record of checks" on `62df3b84a922`. The stand, its scripts and all evidence live
outside the repository in `~/nightshift-p2-stage1/` (owner-only): `stand/` scripts, `run/` data of a running stand,
`evidence/<card>/<revision>/` screenshots, reports and logs with secrets removed. The product was not changed.

- What runs: PostgreSQL 18.7 in a throwaway container, the service from the checkout under test at `127.0.0.1:4420`,
  accounts `a`, `b`, `c` (`stage1-<x>@example.test`), executors `m1`, `m2` (account `a`, macOS, own home folders),
  `m3` (account `b`), `l1` (account `a`, Linux container). Projects Alpha and Beta of `a`, Bravo of `b`; `c` has nothing.
  The repository `sum` is cloned on m1, m2, l1 (and m3 of `b`) under one Git address. Each executor has its own network
  link that can be cut and restored. Agents and sound tools are the stand-ins of the test suite: nothing is spent.
- Procedure for each card, on the final revision of its branch and before the merge: `npm test`, then in
  `~/nightshift-p2-stage1/stand`: `node stand.mjs down`, `node stand.mjs up --source <checkout>`,
  `node smoke.mjs --card <card>`, the card's scenario in the MarkView browser, `node stand.mjs collect <card>`,
  `node stand.mjs down`. Details in `stand/README.md`; the scenario, access probes and screenshots of each card in
  `stand/CARDS.md`.
- `smoke.mjs` is the P0–P1 baseline and the access check: sign-in, pairing, a task to its result, a lost link, a call,
  a workflow on the Linux executor, 84 requests with another account's ids plus 11 lists, the four MCP tools, a revoked
  computer. On the base revision: 57 of 57 passed, twice on a stand taken down and brought up again
  (`evidence/baseline/62df3b84a922/smoke-20261230T200422Z` and `…T202220Z`).
- Browser pass on the base revision (MarkView browser, never Chrome): page 659 px wide, Classic Dark and Classic Light,
  a reload in the middle of a task, the link of m2 cut and restored, no console messages. Five PNG in
  `evidence/baseline/62df3b84a922/browser/`.

Known differences of the base revision from the target of F86 (they are its starting point, not failures of the stand):
8 of the 42 probed requests answer another refusal than 404 for another account's id: `GET /api/tasks/:id/output` answers
200 with an empty list; `POST /api/tasks/:id/priority`, `/review`, `/api/computers/:id/voice`,
`/api/discoveries/:id/notes`, `/api/tasks` and `/api/items` with a foreign repository answer 400;
`POST /api/computers/:id/concierge` answers 409. MCP `nightshift_submit_task` with a foreign repository says
"This computer does not permit that repository". No request returned data or changed anything.

Found on the base revision and filed: BUG-014, the Computers list shows the word "null" under "Add a computer"
(`web/computers.js:573`).

Limits of this environment (not product errors):

- Phone width: the MarkView window does not go below 900 px, so the narrowest page is 659 px. The phone layout
  (`max-width: 800px`) is on; 390 px and a real phone are not checked.
- The MarkView window is shared by all open projects and their agents. A screenshot needs MarkView in front and the
  nightshift project selected; narrowing it changes the window for everyone until it is restored.
- `l1` is a container (Alpine, no systemd, root, stand-in agents). m1, m2, m3 are processes on one Mac. A second
  physical computer, Windows, a real Linux machine with real agents, a reboot, another person and a real plan limit are
  not proven by the stand.
- Cases moved by agreement: a member of the same project (F05), a removed member (F07), a guest on a lent computer
  (F23), several projects at once (F33 Later).

## P2.01 · F86 · Access decided in one place and who did each change (2026-12-30)

Branch `feat/one-place-for-access-checks-and-who-did`, [PR #78](https://github.com/t-boris/nightshift/pull/78) **merged into `main`** at `ee9cfd8016cdbbb913fc3f7c6c895c17fe1d87f8`, final code revision `769deeee1629` (`122ff9e` initial implementation, `149b0b5` start-order fix, `d458ab6` independent review & security fixes, `769deee` BUG-014 fix). MarkView statuses `one-place-for-access-checks-and-who-did` and `BUG-014`: `done` (`verified completion`, all REQ-001 acceptance criteria ticked). Evidence outside the repository in `~/nightshift-p2-stage1/evidence/F86/769deeee1629/` (plus red runs in `~/nightshift-p2-stage1/evidence/F86/red/`).
Supervisor decisions: migration 028 amended in place before merge (verified never applied to any permanent DB, 027→028 upgrade and `62df3b8` compatibility verified); author decided by server, old rows get NULL; change and history written atomically with no secrets; `GET /api/activity` for acceptance with object access check first; no audit screen; foreign `PUT /api/push` returns 404; З4 closed with 404 for foreign executor IDs while keeping 409 for own conflicts; BUG-014 fixed in PR #78 in a separate commit.

### What was built

- [x] `server/access.mjs`: one decision `check(db, who, action, kind, ids)` for 26 kinds of things (`pushSubscription` and `rate` added; `Object.hasOwn` guards against prototype keys). Supports `read`, `change`, `claim` (`PUT /api/push`: unclaimed or caller's own, foreign → 404), and `history` (owner reads deleted project and discarded voice history; foreign/missing → identical 404). `ON_COMPUTER` enforces one uniform policy across all 4 MCP operations (`removed_at IS NULL AND kind = 'git' AND revoked_at IS NULL` and `mode <> 'concierge'`).
- [x] `server/router.mjs`: every signed-in route (108) and computer MCP route (4) declares checked IDs (`path`, `query`, `body`), plain non-ID inputs (`queryFields`, `fields`), and optional `action` or `own` reason. `table()` refuses undeclared routes and refuses ID-like names (`id`, `endpoint`, `*Id`, `remove*`, kind names) in plain fields. `pickBody` and `pickSearch` strip every undeclared field before handlers run. `requireSession` is called in one place only (`signedInRequest`).
- [x] `server/app.mjs`, `server/auth.mjs`, `server/callnotice.mjs`, `server/tasks.mjs`: active-device checks are serialized with `FOR SHARE`/`FOR UPDATE` device row locks inside MCP, call-notice, token, repository, recording, and file transactions; `revokeDevice` also expires open `call_notice` rows; `pendingPairing` re-checks `account_id` against concurrent approval; `403` / `CLOSE_REVOKED` preserved.
- [x] Migration `028_who_did_it.sql` (additive, no backfill): nullable author columns on `approval`, `call_notice`, `review`, `run_step`, `work_note`, `work_event`, `source`, `candidate`, `task` (`author_account`, `author_device`), `task_message`, `work_item`, `criterion`, `passage` (`edited_account`), `call_share`, `workflow`, `run`; append-only `activity` table with `actor IN ('person', 'computer', 'system')` written atomically across every person and computer mutation (15 subjects) with safe metadata only and `system` for automatic workflow cancellations.
- [x] `web/computers.js` (`769deee`, `BUG-014`): filtered falsy `pairingPanel()` out of native `replaceChildren` on the Computers rail, plus a static regression test across all `web/*.js` in `test/outage.test.mjs`.

### Acceptance item → test → live run

| Item | Automatic test (red first, then green) | Live run |
| --- | --- | --- |
| REQ-001.1 every signed-in route with another account's ids → "not found" | `test/access.test.mjs`: generic signed-in walker (all 108 routes, all 26 kinds, 404 identical to missing, DB fingerprint unchanged), lists leak check, generic MCP computer walker (all 4 routes), Sec 1 push protection, З1/Sec 2 `PATCH /api/items/:item` `removeCriterion` atomic rollback, Sec 3 MCP withdrawn repo & concierge, Sec 4 deterministic revocation barrier (5 operations), З4 `/api/executor/*` foreign 404 / own 409, М1 `scope: 'constructor'`, repeated query params, mixed arrays, concurrent pairing; red: `red/access-without-checks.txt`, `red/review-fixes-red.txt` | stand smoke 59/59 on `769deeee1629` (0 known differences): 90 requests of `b` and `c` with `a`'s IDs all 404, 11 lists clean, MCP foreign submit/read/cancel "not found", revoked computer 403 and stops; browser as `c` confirmed 404 on `a`'s live project, deleted project, device, and task history |
| REQ-001.2 a route added without the check fails that test | `test/access.test.mjs`: `problems()` / `table()` rejects missing declarations, ID-like plain fields, false `own`; loader test proves real service refuses to start with an undeclared route and exits cleanly; loader test proves removing `removeCriterion` from declaration strips it before handler runs; `requireSession` single-caller guard; red: `red/route-without-declaration-122ff9e.txt`, `red/refused-start-keeps-process-122ff9e.txt`, `red/route-by-hand-outside-router.txt`, `red/review-fixes-red.txt` | — (enforced at service start and router boundary; verified by automated tests) |
| REQ-001.3 the history of an answer, a review, a limit and a project setting shows the account | `test/authorship.test.mjs` (11 tests): answer, one-time vs Always allow (`allow_rule_add`, repeat, auto-apply `rule`/`null`, exact DB removal counts, rollback), review, work item/note/move/gate, limits (site & computer CLI), budgets, projects (incl. deleted project history З3), all З2/З5/М2 mutations (task site vs MCP, follow-up/say/refresh/merge/ci/cancel, workflow CRUD/import/copy/library/publish/unpublish/remove, discovery/share/passage/candidate/promote with agent `author_account = null`, call_notice site vs computer, expense, subscription, rate, voice, executor repos), atomicity rollbacks, no secrets, 027→028 populated upgrade; `test/orchestration.test.mjs` (manual vs automatic workflow stop/parallel cancel `system` actor); red: `red/authorship-before-implementation.txt`, `red/review-fixes-red.txt` | browser on `769deeee1629` as `a`: Task #9 question answered `"Blue"` (`answered_account` Stand A), Task #1 review approved (`reviewer_account` & `activity` Stand A), L1 limit changed on site (`person` Stand A, `slots: 2`) and via CLI (`computer` Stand L1, `slots: 3`), Alpha colour & settings saved (`person` Stand A), deleted project history `[create, change, remove]` readable by Stand A and 404 to Stand C |
| REQ-001.4 nothing the owner sees changes, the suite passes | Full `npm test`: **270/270 passed** on `769deeee1629` (`evidence/F86/769deeee1629/npm-test.txt`); `62df3b8` compatibility on 028 schema verified (7/7 checks + health 200); `test/outage.test.mjs` BUG-014 regression | MarkView Browser on `769deeee1629`: desktop 1411 px and phone layout 739 px, Classic Dark and Classic Light, reload mid-task, M1 link down/up (offline banner & recovery), wrong-password error feedback, empty state as `c`, BUG-014 verified fixed in populated & empty lists, 0 console messages, 9 PNGs in `evidence/F86/769deeee1629/browser/` |
| Pass | All tests above | Smoke 59/59 + browser pass above |

### Closure of independent review and security review findings

| Finding | Source | Resolution | Regression test |
| --- | --- | --- | --- |
| З1 & Sec 2: `PATCH /api/items/:item` skipped `removeCriterion`, partial save | Review 1 & 2 | Declared `removeCriterion: 'criterion'`, checked `rowCount` (`removed_at IS NULL`) inside tx so wrong/foreign/other-item criterion rolls back whole PATCH with 404 | `test/access.test.mjs` (`З1 & Sec 2`) |
| З2 & З5: Missing authors/history on remaining mutations & test coverage gaps | Review 1 | Amended `028_who_did_it.sql` with nullable author columns (`task`, `task_message`, `work_item`, `criterion`, `passage`, `call_share`, `workflow`, `run`); added atomic `activity` recording across all 15 subjects (no secrets) | `test/authorship.test.mjs` (`З2, З5 & М2`, atomicity & no-secrets) |
| З3: Deleted project history returned 404 to owner | Review 1 | Added `history` action in `server/access.mjs` checking `activity` ownership for deleted objects while keeping 404 for foreign/missing | `test/authorship.test.mjs` (`З3`) |
| З4: `/api/executor/recordings` (403) and `/repositories` (409) revealed foreign IDs | Review 1 | Return 404 on cross-account ID collision; preserve 409 for own-account conflicts | `test/access.test.mjs` (`З4`) |
| М1: Prototype lookup in `SCOPE_KINDS` / `GROUPS` / `METRICS` / `OWNERS` | Review 1 | Switched to `Object.hasOwn` guards; `scope: 'constructor'` returns 400 | `test/access.test.mjs` (`М1`) |
| М2: `promote` attributed agent-origin candidate notes to promoter | Review 1 | Preserved `work_note.author_account = null` for `origin === 'agent'` while recording promoter in `activity` | `test/authorship.test.mjs` (`З2, З5 & М2`) |
| Sec 1: `PUT /api/push` could reassign another account's push subscription | Review 2 | Atomic `ON CONFLICT ... WHERE account_id = EXCLUDED.account_id` (404 on foreign) + `pushSubscription` kind in `access.mjs` (`claim`/`change`) | `test/access.test.mjs` (`Sec 1`) |
| Sec 3: MCP read/cancelled tasks in withdrawn folders & concierge | Review 2 | Unified `ON_COMPUTER` SQL (`removed_at IS NULL AND kind = 'git' AND revoked_at IS NULL AND mode <> 'concierge'`) | `test/access.test.mjs` (`Sec 3`) |
| Sec 4: Revocation during body read raced past MCP & call-notice handlers | Review 2 | Serialized `FOR SHARE`/`FOR UPDATE` active-device locks inside MCP & call-notice txs, post-body `requireActiveDevice`, `revokeDevice` expires open `call_notice` | `test/access.test.mjs` (`Sec 4` deterministic barrier) |
| Sec 5: Automatic workflow cancellation blamed owner in `activity` | Review 2 | Added `system` actor to `activity`, required explicit `by` on `cancelTask`, passed `system('workflow')` from `advance` | `test/orchestration.test.mjs` (manual vs budget & parallel-sibling auto-cancel) |
| Sec 6: History did not separate one-time approval from Always allow; wrong removal count | Review 2 | Record `allow_rule_add` (no command text, idempotent on repeat, atomic rollback) and exact DB `{ before, after, removed }` counts on removal | `test/authorship.test.mjs` (`Sec 6`) |
| Sec 7: Walker missed incomplete declarations & false `own` | Review 2 | `pickBody`/`pickSearch` strip all undeclared inputs; `problems()` rejects ID-like plain fields; independent inventory check & generic MCP route walker | `test/access.test.mjs` (`Sec 7`) |
| Sec extra: 027→028 upgrade, repeated params, mixed arrays, concurrent pairing | Review 2 | `pendingPairing` filters `account_id IS NULL OR account_id = $2`; full tests added | `test/access.test.mjs`, `test/authorship.test.mjs` |
| BUG-014: Computers rail printed `"null"` under `Add a computer` | Baseline / Supervisor | Filtered falsy elements before `replaceChildren` in `web/computers.js`; verified in Dark & Light, wide & narrow, populated & empty | `test/outage.test.mjs` (`BUG-014`) + PNGs 02, 03, 09 |

### Boundaries and limits

- No audit screen (supervisor). Members, roles, removed members, and guests are covered by F05, F07, and F23.
- Narrowest MarkView browser width checked: 739 px (phone layout `max-width: 800px` active); 390 px and a real phone remain unchecked.
- Stand executors are macOS processes on one Mac plus an Alpine Linux container (`l1`) with stand-in agents; physical second computers, Windows, real Linux systemd/reboot, and real agents are outside F86's stand scope.
- `BUG-015` (BusyBox `ps` on Alpine) remains logged outside F86.

## P2.02 · F33 · Activity tabs and project selection (2026-12-30)

Branch `feat/f33-activity-tabs-and-project-selection`, [PR #79](https://github.com/t-boris/nightshift/pull/79) **merged into `main`** at [`6ae711f5e823589bf126ea27175de628c69c7612`](https://github.com/t-boris/nightshift/commit/6ae711f5e823589bf126ea27175de628c69c7612) (base `2fb877e`), final code revision [`4d61c16eb9ad`](https://github.com/t-boris/nightshift/commit/4d61c16eb9adee8e080550eec15b84cf042ca5e9) (`ad406fb` / `b84c8ce` initial implementation & layout pass, `855cfc1` independent review fixes Z1–Z8 & M1–M3, `ede7711` `BUG-016` torn-read fix, `4d61c16` live visual polish). MarkView statuses `f33-activity-tabs-and-project-selection` (`REQ-001` criteria `[1, 2]` ticked; `REQ-002..004` intentionally unticked for deferred scope) and `BUG-016`: `done` (`verified completion`). Evidence outside the repository in `~/nightshift-p2-stage1/evidence/F33/4d61c16eb9ad/` (red-first runs in `~/nightshift-p2-stage1/evidence/F33/red/`).

Supervisor decisions applied:
- **Z7 (`web/sw.js` `notificationclick`)**: focus an existing browser window only on exact URL match (including query and fragment); otherwise open a new window. Remove the dead `'inbox'` Service Worker message listener in `web/app.js`.
- **`BUG-016`**: file a MarkView bug and fix the pre-existing torn read in `server/tasks.mjs:taskDetail` in a separate commit inside PR #79 using a single `REPEATABLE READ READ ONLY` transaction snapshot reusing `taskDetailOn`, covered by a deterministic HTTP + executor regression.
- **MarkView completion criteria**: tick only the two verified `REQ-001` acceptance criteria (`criteria_done: [1, 2]`); leave `REQ-002`, `REQ-003`, `REQ-004` unticked with deferred scope (`Later`, `F05`, `F07`) explicitly recorded.

### What was built

- [x] Fragment routing and authoritative resolution (`web/navigation.js`, `web/app.js`): top-level views, project/facet/Settings-section routes, and direct object addresses for tasks, work items, workflow runs, workflows, calls, agent conversations, and call notices. Every object resolves via its authenticated server endpoint; missing or mismatched parents fail closed with `"Not found"` and focus the heading.
- [x] Per-window session state (`web/navigation.js`, `web/app.js`): open activity tabs (deduplicated by `(kind, id)` across top-level and project links, closed by `{ kind, id }`), filters, and per-project drafts live in `sessionStorage` keyed by account and project; obsolete legacy `localStorage` keys are cleaned up on startup; unconfirmed task idempotency keys live in account+signature-scoped `localStorage`.
- [x] Authoritative server parent IDs (`server/tasks.mjs`, `server/work.mjs`, `server/workflow.mjs`, `server/callnotice.mjs`, `server/app.mjs`): `taskDetail`/`overview`, `itemDetail`/`listItems`, `runDetail`/`listWorkflows` return authoritative `project_id` even after a repository is withdrawn or a computer is revoked; added access-checked `GET /api/call-notices/:callNotice` so notification links keep working after a call is declined, accepted, recording, ended, expired, failed, or revoked.
- [x] Non-blanking SPA transitions, focus & scroll preservation, and OAuth fragment survival (`web/app.js`, `web/computers.js`, `web/inbox.js`, `web/style.css`, `server/app.mjs`, `web/sw.js`): in-app navigation preserves `#stage`, scroll position on Settings section switches, and focus on active controls (moving focus to the primary heading when a trigger hides or on Not found, without stray focus rings on non-interactive headings); `ns_oauth_return` HttpOnly `SameSite=Lax` cookie preserves validated fragments through OAuth sign-in, linking, and same-browser error redirects; `web/sw.js` focuses only on exact URL match and opens a new window otherwise.
- [x] `BUG-016` (`ede7711`, `server/db.mjs`, `server/tasks.mjs`, `test/history.test.mjs`): added `readSnapshot(pool, work)` (`REPEATABLE READ READ ONLY`) and unified `taskDetail` on `taskDetailOn` so concurrent status and attempt commits can never produce a torn `GET /api/tasks/:task` response.
- [x] Live visual polish (`4d61c16`, `web/style.css`): centered single-card `#waiting-page` (`28rem`) at desktop and phone widths, hidden collapsed `#project-nav` `<hr>` dividers on mobile, anchored `#status-bar` on short phone views (`#stage { flex: 1 0 auto }`), and suppressed WebKit outlines on programmatic `[tabindex="-1"]` heading focus.

### Acceptance item → test → live run

| Item | Automatic test (red first, then green) | Live run on `4d61c16eb9ad` (MarkView Browser & stand) |
| --- | --- | --- |
| REQ-001.1 Two tabs for one project preserve separate panels, drafts and filters | `test/navigation.test.mjs` (two real `Worker` browser contexts via `test/dom-harness.mjs` running `web/app.js` over HTTP: separate Alpha drafts, filters, Settings sections, Back/Forward, reload, sign-out cleanup); red: `red/browser.txt`, `red/http.txt`, `red/review-fixes-red.txt` | Two MarkView tabs (`F33-Alpha`, `F33-Beta`) held independent projects, drafts, and `#task-search` filters across `browser_reload` and `history.back()`/`forward()`; sign-out cleared session and idempotency keys in both tabs |
| REQ-001.2 Closing one leaves its run active | `test/navigation.test.mjs` (real workflow run on executor: open all 5 tab kinds, deduplicate top-level + project routes to 5 tabs, close active run tab via close button, reopen via Inbox/notification address, approve gate, finish `succeeded` on executor); red: `red/http.txt`, `red/review-fixes-red.txt` | Opened all 5 tab kinds (`Item #2`, `Task #8`, `Chat #9`, `Run #2`, `Call Release planning`) deduplicated across top-level + project links (`10-five-tabs-desktop-light.png`); closing active `Run #2` tab kept run `running` on server, Inbox reopened it, gate approval finished `succeeded` on executor |
| REQ-002.1 Bulk investigation across projects | **Deferred to Later** (multi-project selection, cross-project rights/budget preview, bulk execution, saved sets) | Not applicable in Stage 1 (explicitly unticked in MarkView) |
| REQ-003.1 Open costs for two projects and tests for one | `test/navigation.test.mjs` (independent Alpha & Beta Settings › Costs and single-project Tasks with test command); `test/navigation.browser.js` (7 phone-width layout checks); combined multi-project costs **deferred to Later** | Alpha Settings › Costs opened at 400 px in Classic Dark & Light (7/7 `navigation.browser.js` checks pass, `total: "300"`, `hrVisible: false`, `01`–`02`), while second tab opened Beta Tasks independently (`09`) |
| REQ-003.2 Reload, change the test selection and compare both filters and back navigation | `test/navigation.test.mjs` (reload both tabs, independent task search filters, Back/Forward isolation); multi-project set selection **deferred to Later** | Reload preserved Alpha & Beta screens, drafts, and filters independently; Back/Forward restored only the active tab |
| REQ-004.1 An empty selection cannot silently mean all | `test/navigation.test.mjs` (malformed `#/projects//tasks`, unknown/mismatched project & object links, outsider accounts → `"Not found"`, focus on `H2`, 0 side effects); multi-project set narrowing **deferred to Later**; teammate/removed-member access **deferred to F05/F07** | Empty account `c` (`06`–`08`) and Bravo owner `b` got `"Not found"` (`activeTag: "H2"`, 0 leaks) on `#/projects//tasks` and all of `a`'s addresses; direct HTTP `access.mjs` verified identical 404 for foreign & missing IDs across 7 routes with 0 DB changes |
| Pass this stage | All tests in `test/navigation.test.mjs`, `test/accounts.test.mjs`, `test/callnotice.test.mjs`, `test/history.test.mjs`; full `npm test` **282/282 passed** (`4d61c16eb9ad/npm-test.txt`) | Stand smoke **59/59** (`smoke-20261231T010114Z`: P0–P1 regression, 90 foreign-ID 404s, 4 MCP tools, revocation 403 + stop); MarkView Browser 12 PNGs (`01`–`12`, 0 console errors): 400 px & 1455 px, Dark & Light, mid-task reload + M1/M2 link down/up recovery (`04`–`05`), declined & accepted call notices (`03`, `11`–`12`), removed-repo Z4 item under Beta vs Alpha, empty state (`06`), Not found (`07`–`08`) |

### Closure of independent review findings, `BUG-016`, and live visual defects

| Finding | Source | Resolution | Regression test / proof |
| --- | --- | --- | --- |
| Z1: Call-notice link became `"Not found"` after answer/expiry/revocation | Review (`c28d528`) | Added `callnotice.detail()` + access-checked `GET /api/call-notices/:callNotice`, `renderNotice` status card with `Open call` / `View calls`, and synchronous project select | `test/navigation.test.mjs` (`Z1`), `access.mjs`, live PNGs `03`, `11`, `12` |
| Z2 & Z6: Every navigation blanked `#stage` to `"Opening…"`, reset scroll and lost focus | Review (`c28d528`) | Cached `rawOverview`, kept `#stage` visible in-app, skipped scroll reset on same-project Settings sections, preserved focus on active controls (`data-focus` on computer rails), focused primary heading on hidden trigger/Not found | `test/navigation.test.mjs` (`Z2 & Z6`), live MutationObserver (`stageHiddenEvents: 0`, `destTexts: []`) |
| Z3: OAuth sign-in/link dropped `#/...` fragment | Review (`c28d528`) | Added `safeFragment()` and HttpOnly `SameSite=Lax` cookie `ns_oauth_return` in `server/app.mjs` + `returnTo: location.hash` in `web/app.js` | `test/accounts.test.mjs` (`Z3`: sign-in, link, error redirect, unsafe rejection) |
| Z4: Objects on removed repo or revoked computer resolved to `"Not found"` | Review (`c28d528`) | Returned authoritative `project_id` on task/item/run/overview responses; `resolve()` & `narrow()` trust `detail.project_id` (even `null`) | `test/navigation.test.mjs` (`Z4`), live removed-repo `notes` check under Beta vs Alpha |
| Z5: Same object opened via top-level and project links created duplicate tabs | Review (`c28d528`) | Stored `id` in tab entries, deduplicated and closed by `(kind, id)` | `test/navigation.test.mjs` (`Z5`), live 5-tab deduplication (`10`) |
| Z7: Service Worker `notificationclick` stole focus of unrelated tabs; dead `'inbox'` listener | Review (`c28d528`) & Supervisor | Focus existing client only on exact `client.url === targetUrl` (`includeUncontrolled: true`), else `openWindow`; removed dead `'inbox'` listener in `web/app.js` | `test/navigation.test.mjs` (`Z7`) |
| Z8: Tests did not run real `web/app.js` or multi-window DOM | Review (`c28d528`) | Added zero-dependency `Worker` DOM harness `test/dom-harness.mjs` executing real `web/app.js` + modules over real HTTP against `Service` & `Executor` | `test/navigation.test.mjs` (multi-window `Worker` tests) |
| M1: Unconfirmed task `requestId` lived in per-tab `sessionStorage` | Review (`c28d528`) | Moved to account+signature-scoped `localStorage` (`nightshift.request.<owner>`), cleared on confirm, 4xx, and sign-out | `test/navigation.test.mjs` (`M1`) |
| M2: Legacy `localStorage` keys lingered on upgraded browsers | Review (`c28d528`) | Removed the 5 legacy `nightshift.*` keys on startup in `web/app.js` | `test/navigation.test.mjs` (`M2`) |
| M3: Notice navigation doubled `/api/questions` polling | Review (`c28d528`) | Routed `endpoints.notice` to `/api/call-notices/:id` | `test/navigation.test.mjs` (`Z1 & M3`) |
| `BUG-016`: `GET /api/tasks/:task` could return torn `status="running"` with populated `attempt.result` | Full `npm test` (`test/history.test.mjs:73`) | Added `readSnapshot(pool, work)` (`REPEATABLE READ READ ONLY`) in `server/db.mjs`; unified `taskDetail` on `taskDetailOn` | `test/history.test.mjs` deterministic HTTP + executor barrier (`red/bug-016-red.txt` → green) |
| Live visual defects (3): `#waiting-page` stretched double-box, WebKit outline on static `[tabindex="-1"]` headings, mobile collapsed `#project-nav hr` & floating status bar | Live MarkView Browser PNG audit | Single centered `28rem` `#waiting-page`, `:is(h1,h2,h3)[tabindex="-1"]:focus { outline: none }`, mobile `#project-nav.collapsed hr { display: none }` & `#stage { flex: 1 0 auto }` (`4d61c16`) | Re-verified visually across all 12 PNGs on `4d61c16eb9ad` (400 px & 1455 px, Dark & Light) |

### Agreed deferrals and environment limits

- **Deferred by agreement**: multi-project selection, bulk investigation, saved sets, cross-project costs and aggregate narrowing (`REQ-002.1`, multi-project parts of `REQ-003.1`, `REQ-003.2`, `REQ-004.1` → **F33 Later**); project teammate links and member access (**F05**); removed-member refusal (**F07**); guest checks on lent computers (**F23**).
- **Environment limits**: stand uses separate `HOME` folders on one Mac plus an Alpine container (`l1`) with stand-in agents and synthetic audio (no second physical computer, Windows, real Linux systemd/reboot, physical phone, real teammate, or OS push delivery); real-device OAuth providers (GitHub/Google) were verified against a local stand-in OAuth server in `test/accounts.test.mjs`; `BUG-015` (BusyBox `ps` on Alpine) remains logged outside F33.
- **No migrations or new dependencies**: `package.json` unchanged (`pg` only); schema unchanged (`028`). Secret scan on `~/nightshift-p2-stage1/evidence/F33/4d61c16eb9ad/`: 0 matches. Stand torn down, Docker containers and temporary test folders verified cleaned (`0`), MarkView window geometry and `splitter=249.0` restored.

## P2.03 · F89 · One repository on many computers (2026-12-30)

Merged into `main` at `6fa024dfcfe7a80c15ec28c1a4ec81f3d49dc0cb` ([PR #80](https://github.com/t-boris/nightshift/pull/80), branch `feat/one-repository-on-many-computers`, MarkView status `done` — `verified completion`, `REQ-001` criteria 1–5 ticked), final code revision `6633b14b4a74` (`5e33d97` / `7481d4d` / `4a33a78` initial implementation and focus fix; `6633b14` closure of independent review findings `З1`–`З6`, `Н1`, `Н3`–`Н5`, all 10 test gaps, and UI defects). Evidence outside the repository in `~/nightshift-p2-stage1/evidence/F89/6633b14b4a74/` (initial red runs in `~/nightshift-p2-stage1/evidence/F89/red/routing.txt` and `~/nightshift-p2-stage1/evidence/F89/red/review-fixes-red.txt`; independent review report in `~/nightshift-p2-stage1/evidence/F89/independent-review-4392496/F89-independent-review-4392496.md`).

Supervisor decisions applied (ticket `0F867736-FD41-4869-B562-A391F4057C82`):
- **Migration 029**: amended `db/migrations/029_project_repositories.sql` in place before merge after verifying it was never applied to any permanent DB (`ns_web=27`, `nightshift-db-1=4`, Neon `main=27`); re-verified populated `028→029` upgrade, orphan prevention (`Н5`), and isolated `e5f7332` old-server compatibility.
- **`З3`**: keep `named`/`moved` tasks waiting with an explicit Git-address mismatch reason, preserve known `git_address` on null/unreadable origin, and resume only after verifying the match.
- **`З6`**: cancel waiting `'any'` tasks only upon confirmed removal or revocation of the last permitted clone (temporary disconnection/unavailability keeps them waiting).
- **`Н1`**: fail explicitly without automatic requeue, resync repositories on executor address mismatch, and cover both refusal paths with tests.
- **MarkView `REQ-001`**: tick all 5 criteria (`[1, 2, 3, 4, 5]`) after merge and `Feature: one-repository-on-many-computers` verification on `main`, with substitutions and physical-environment limits documented explicitly.

### Acceptance

| Criterion | Automated evidence (`6633b14b4a74`) | MarkView Browser and stand (`6633b14b4a74`) |
| --- | --- | --- |
| REQ-001.1 One GitHub repository is listed with three computers and their owners | `test/routing.test.mjs` registers HTTPS and SSH clones, assigns them over HTTP, asserts one logical `project_repository`, three device IDs, owner `Owner`, and zero stray `project_id IS NULL` rows on repeated syncs (`Н5`). `access.mjs` confirms a second account with the same origin has a separate record. | Projects card shows Alpha `1 repository · 3 computers` (`01`), expanded left nav shows `3 computers · 1 repository` (`02`), Settings › Repositories lists `sum` once with `Stand L1`, `Stand M1`, `Stand M2` owned by `Stand A` (`06`–`07`, 400 px Light & Dark), Settings › Computers lists only each computer's own clone (`02`). |
| REQ-001.2 The work item belongs to the project repository and may run on any of the starter's clones | `test/routing.test.mjs` covers item creation by logical ID, running on a free clone, moving/removing a three-clone repository (clone-by-clone & atomic logical `PUT`) with all items preserved and runnable (`З1`), manual `Run check` (`requiredCommit`), `bugFromEvidence`, and `acceptNote` on non-anchor clones (`З2`). `test/access.test.mjs` walks all repository routes with foreign `prrepo_` IDs (Gap 10). | Created Alpha work item on logical `sum`, implemented on non-anchor `Stand L1`, clicked `Run check` → routed to `Stand L1` with exact commit and `passed` (`04`). Published workflow started from that item ran on `Stand L1` (`05b`). |
| REQ-001.3 Any suitable free computer, recorded reason and required labels | `test/routing.test.mjs` covers free-slot selection & recorded reason, whole-pool `automaticWaits` in detail & overview without per-computer DB pollution (`З4`), 50-blocker queue-starvation prevention (`З5`), 400 on malformed labels across all 4 endpoints (Gap 8), managed `os:win32` label via real HTTP `PUT /api/executor/agents`, exact-commit waiting, and `transferredHead` continuation & mismatch refusal (`Н3` / Gap 9). | Free-slot task ran on `Stand L1` while `M1` held `slow`; `З4` paused `M1`/`L1` + disallowed `M2` showed paused `L1`/`M1` in both list & detail (`03`); `os:linux, cpu:arm64, tool:git` ran on Alpine `L1` (`08`); `tool:unsupported` stayed `waiting` (0 attempts) in detail & list (`09`); malformed label showed validation error (`10`); workflow step labels `os:linux, tool:git` ran on `L1` (`05`, `05b`). |
| REQ-001.4 A waiting task moves from an offline computer and executes once | `test/routing.test.mjs` covers concurrent `/move` confirmations with source returning (1 attempt, 1 turn), deterministic `dispatch` vs `moveTask` race (1 attempt, 1 turn), all `/move` 409/404 branches and source return before acceptance (Gap 7), origin mismatch waiting & resume + unreadable origin preservation (`З3`), executor mismatch/missing-commit refusals (`Н1`), and last-clone revocation/removal cancellation (`З6`). | Paused `M2`, cut `m2` link (`link m2 down`), reloaded page mid-scenario: single non-conflicting offline banner (`Н4`, `11`–`12`, 400 px Dark & Light) and offline list text; accepted `Move to Stand L1`, restored `m2` link & unpaused: **1 attempt**, **1 `turn_started`**, live `L1` `turns.log` `5→6` (`+1`), `M2` `turns.log` `1→1` (`+0`), keyboard focus retained on `H2` across polling (`13`). |
| REQ-001.5 Existing repositories, items and tasks still work | Populated `028→029` PostgreSQL upgrade test (`test/routing.test.mjs`) verifies preserved IDs, task status, request hash, proven-origin grouping, separate unknown local folders, and old-shaped writes. Isolated `e5f7332` old-server rehearsal (`6633b14b4a74/old-server-compatibility.txt`: 1/1 passed) executes queued 028 work under amended 029, reuses its idempotency key, and runs new work from the actual old `e5f7332` server and old executor on 029 with `allowNewerSchema` (2 turns total). | Local stand smoke **59/59** (0 known differences) passed sign-in, pairing, task, lost link, call, workflow on Linux `l1`, 90 foreign-ID 404s, 11 lists, 4 MCP tools, and revoked computer 403/stop. |
| Pass this stage | Full `npm test`: **293/293 passed** (0 failed, 0 skipped) on `6633b14b4a74` (`6633b14b4a74/npm-test.txt`). Red traces captured before initial implementation (`red/routing.txt`) and before review fixes (`red/review-fixes-red.txt`, 7/7 failing review tests). `node scripts/check-backlog.mjs` and `git diff --check` passed; `package.json` unchanged (`pg` only). | Smoke **59/59** (`smoke-20261231T024034Z`), expanded `access.mjs` (**28 HTTP 404s** incl. foreign `prrepo_` `PUT /project`, **2 anonymous 401s**, **8 MCP refusals**, `L1` own read OK, owner fingerprint unchanged), **16 high-res PNGs** visually audited at 400 px & 1455 px in Classic Dark & Light (0 console messages, 0 overflow, empty state `14`, foreign `Not found` `15`). |

### Closure of independent review findings (`4392496`) and UI defects

| Finding | Source | Resolution (`6633b14b4a74`) | Regression test / proof |
| --- | --- | --- | --- |
| `З1`: Taking a multi-clone repo out of a project (or moving it) clone-by-clone left work items on the old logical record | Review (`4392496`) | Amended `029_project_repositories.sql` `update_legacy_repository_links` to re-anchor items while clones stay and move all logical `work_item`/`task` links when the last clone leaves; extended `server/projects.mjs:assign` for atomic logical `PUT /api/repositories/:prrepo/project` and updated `web/workspace.js` | `test/routing.test.mjs` (`З1 & Н5`: 3 clones, split, clone-by-clone remove/move, atomic logical remove) |
| `З2`: `Run check`, `acceptNote`, and `bugFromEvidence` were pinned to anchor clone | Review (`4392496`) | Routed `runCheck` (with `requiredCommit`) and `acceptNote` across `project_repository` clones (`routing: 'any'`); updated `bugFromEvidence`, `discovery.mjs:promote`, `insertTask` fallback, and `web/work.js:linkSection` | `test/routing.test.mjs` (`З2`), live browser PNG `04` |
| `З3`: Changed or unreadable clone `origin` left `named`/`moved` waiting tasks stuck with stale reason | Review (`4392496`) | `executor/git.mjs:gitAddress` distinguishes absent (`null`) vs unreadable (`undefined`); `addRepository` uses `coalesce(EXCLUDED.git_address, repository.git_address)`, sets/clears explicit mismatch reason, and triggers `channel.tick()`; `scheduler.mjs` reports mismatch explicitly and resumes once restored | `test/routing.test.mjs` (`З3 & Н1`) |
| `З4`: `'any'` tasks showed one computer's refusal and no reason in task list | Review (`4392496`) | Stopped writing per-computer agent/slot/pause refusals to DB for `'any'`; implemented deterministic batch `automaticWaits()` in `server/routing.mjs` used by both `taskDetailOn` and `overview` | `test/routing.test.mjs` (`З4 & Н4`), live browser PNGs `03`, `09` |
| `З5`: 50 unreachable `'any'` tasks starved later runnable tasks behind `LIMIT 50` | Review (`4392496`) | Pre-filtered `'any'` tasks in SQL (`canTakeAny`, `labels`, `required_commit`, available `agents` + `destinations`) and added keyset pagination in `server/scheduler.mjs` | `test/routing.test.mjs` (`З5`: 50 unreachable blockers + busy slot reason + immediate execution) |
| `З6`: Revoking/removing all clones left `'any'` tasks waiting forever | Review (`4392496`) & Supervisor | `revokeDevice` and `removeRepository` cancel waiting `'any'` tasks only when `NOT EXISTS` any remaining active permitted clone (offline remaining clones keep them waiting) | `test/routing.test.mjs` (`З6`: revoke & `repo remove` with offline remaining vs last clone) |
| `Н1`: Executor address/commit refusal paths untested and did not resync drifted origin | Review (`4392496`) & Supervisor | Kept explicit `failed` refusal (no requeue loop), added `this.#syncRepositories()` before declining on address mismatch in `executor/client.mjs` | `test/routing.test.mjs` (`З3 & Н1`: both refusal paths + DB resync) |
| `Н2`: Rolling deploy window note for old `e5f7332` instance | Review (`4392496`) | Documented release note: Vercel cutover deploys new code before F89 routing fields are emitted; `029` remains additive & compatible for pre-existing records | `old-server-compatibility.txt` (1/1 passed) |
| `Н3` / Gap 9: `transferredHead` untested | Review (`4392496`) | Verified two-`implement` workflow continuing across clones via `transferredHead` and `continueWorktree` mismatched-branch refusal | `test/routing.test.mjs` (`Gap 9 (Н3)`) |
| `Н4`: Conflicting stale `"Paused on the site"` + `"is offline"` banners | Review (`4392496`) | Suppressed stale online-only `status_reason` banner in `web/app.js` and reported `<device> is offline` in `overview` when a waiting named task's computer is offline | `test/routing.test.mjs` (`З4 & Н4`), live browser PNGs `11`, `12` |
| `Н5`: `BEFORE INSERT` trigger created orphan `project_id IS NULL` rows on every `ON CONFLICT DO UPDATE` sync | Review (`4392496`) | Skipped `BEFORE INSERT` `project_repository` creation when `EXISTS (SELECT 1 FROM repository WHERE id = NEW.id)` in `029_project_repositories.sql`; documented `project_repository` table for production test-data cleanup | `test/routing.test.mjs` (`З1 & Н5`) |
| Gap 7, 8 & 10: `/move` error branches & dispatch race, malformed labels 400, foreign `prrepo_` route walk | Review (`4392496`) | Made `/move` deterministically return 404 for `'any'`/`concierge` before checking `source.online`; added full `/move`, race, 400-label, HTTP `os:win32` report, and generic `prrepo_` access-walker tests | `test/routing.test.mjs` (`Gap 7 & Gap 8`), `test/access.test.mjs` (`Gap 10`) |
| UI defects found during audit: `Settings › Computers` listed all clones on every card; Projects card & nav showed clone count instead of logical repository count; `linkSection` ignored `project_repository_id` | Pre-merge audit | Filtered `mine.projectRepositories` per device in `web/workspace.js`, used logical repository count in `web/projects.js` & `web/workspace.js`, added `d.labels`/`projectRepositories` to draw signatures, matched `project_repository_id` in `web/work.js` | Live browser PNGs `01`, `02`, `08`, `11`–`13` |

### Substitutions, limits, and cleanup

- **Substitutions & physical limits**: three isolated executors (`m1`, `m2` macOS processes on one Mac and Alpine Linux container `l1`) with one GitHub remote rewritten to a local bare repo and stand-in model CLIs; `os:win32` exercised via a managed label reported through HTTP `PUT /api/executor/agents`. Physical Windows/Linux hosts, systemd reboot, a second physical Mac, a physical phone, and real model runs remain unchecked in this environment.
- **Deferred scope**: project membership (`F05`), removed members (`F07`), guest computers (`F23`), multi-repository changes and moving running work (`Later`). `BUG-015` (BusyBox `ps` on Alpine) remains outside F89.
- **Production cleanup note (`Н5`)**: when rehearsing production test-data cleanup before Stage 1 release, include the new `project_repository` table and foreign keys from `repository`, `work_item`, and `task`.
- **Cleanup verified**: zero matches in `secret-scan.txt` across 22 non-binary files, stand torn down (`0` stand containers, ports 4420–4440 free), `0` newly created temp directories left after `npm test` and compatibility runs, MarkView `splitter=249.0` and all 3 window geometries restored.

## P2.04 · F82 · Agent settings in tasks and workflow steps (2026-12-31)

Merged into `main` at `edeb2066c7d187c4d6f84b349f60a5a5ad0a136a` ([PR #81](https://github.com/t-boris/nightshift/pull/81), branch `feat/model-mode-and-skills-for-every-task-and`, MarkView status `done` — `verified completion`, `REQ-001` criteria 1–5 ticked), carrying initial implementation (`d1b5bdb`–`7ada216`), closure of independent review findings `З1`–`З8` and all 16 review test gaps (`57e3159`), forced capability refresh before `launch_blocked` (`a9351dc`), standalone test-race fixes (`e2a8d6d` for `test/navigation.test.mjs`, `93f0cc1` for `test/fullaccess.test.mjs`), and live browser visual polish (`b8ef1f0`). Final code revision verified before merge is `b8ef1f0fa85b7dadd0b6264656ae64decba6e0cb` (server, executor, and tests are byte-identical to `93f0cc1c4c07`; `git diff --stat 93f0cc1c4c07..b8ef1f0fa85b` changes only `web/flow.js` and `web/style.css`).

Supervisor decisions applied (ticket `E8E2511B-492C-44BD-A0A9-B52DCA00B55C`):
- **`З1` & `З2`**: store project defaults and multi-agent workflow step settings per agent (`agents: { [id]: { model, skills } }`) alongside shared `permission`; support optional follow-up `settings` overrides; on follow-up agent switch, preserve task `permission` (never silently escalate) and reset agent-specific fields to the new agent's project defaults while enforcing computer restrictions throughout.
- **`З3`**: inherit authorized project worker defaults on both `POST /api/items/:item/implement` (with optional settings API/UI) and MCP `POST /api/executor/tasks` while keeping empty-default behavior (`{}`).
- **`З7`**: export workflows as format `version: 2` only when at least one step carries `settings` (`version: 1` otherwise); keep backward-compatible v1/v2 import; require an explicit pre-import disclosure card naming step settings and `Full access` before calling `POST /api/workflows/import`.
- **F33 flaky test (`test/navigation.test.mjs:290`)**: fix the confirmed render/fetch race in a separate commit (`e2a8d6d`) without weakening `qCount === 1`.
- **Real CLI check (`З5`)**: repeat the minimal synthetic 2-step real Claude Code + real Codex workflow on the final code revision (`93f0cc1c4c07/real-cli.txt`) using already-authenticated subscriptions only, recording observed vs requested launch fields separately.

### Acceptance

| Criterion | Automated & real-CLI evidence (`93f0cc1c4c07` / `b8ef1f0fa85b`) | MarkView Browser and stand (`b8ef1f0fa85b`) |
| --- | --- | --- |
| REQ-001.1 · Two different models and the settings on both attempts | `test/worker-settings.test.mjs` covers per-agent project defaults & overrides, multi-agent workflow steps, `work.implement` & MCP inheritance, follow-up settings & agent-switch permission preservation, conditional v1/v2 export/import, and two-step execution. | MarkView Browser configured per-agent Alpha defaults (`03`, `07`), published and ran a two-step workflow showing both launches with observed/requested tags (`04`), and verified live follow-up switching Task #8 from Claude Code to Codex (`gpt-5.4-mini`, `Ask`, `observed`). |
| REQ-001.2 · Observe real Claude Code and real Codex | `~/nightshift-p2-stage1/evidence/F82/93f0cc1c4c07/real-cli.txt` (identical server/executor/test to `b8ef1f0fa85b`, `TMP_EXISTS=no`): Plan (`Claude Code 2.1.352`) reported `launch: { model: "claude-haiku-5-5", permission: "ask", skills: [], source: { model: "agent", permission: "agent", skills: "agent" } }` (`0` approvals, `0` tools, `F82_PLAN_OK`); Implement (`codex-cli 0.180.0`) reported `launch: { model: "gpt-6-luna", permission: "ask", skills: ["computer-check"], source: { model: "agent", permission: "agent", skills: "requested" } }` (`0` approvals, `0` tools, `F82_IMPLEMENT_OK`). | Real CLI observations are strictly separated from stand-in tests; UI displays `observed` vs `requested` tags per launch field (`04`). |
| REQ-001.3 · Missing model or skill waits before launch | `test/worker-settings.test.mjs` verifies missing model/skill waits with `0` attempts, fresh skill rescan bypassing the 5-minute cache before `workerBlock` (`З6`), `launch_blocked` forced capability refresh preventing re-dispatch loops (`a9351dc`), and `moveOptions` / `canTakeAny` gating. | Run #3 (`F82 missing skill check`) waited on `f82-not-installed` with explicit reasons across Stand L1 (Linux), Stand M1 (Mac), and Stand M2 (Mac), `0` attempts, and unchanged executor turn logs (`02`, `09`). |
| REQ-001.4 · Full requires the computer's consent | `test/worker-settings.test.mjs` verifies explicit `full` is blocked when the computer forbids it (`0` attempts), executor rechecks local permissions before launch (`launch_blocked`), follow-up agent switches preserve permission without silent escalation, and imported `full` workflows disclose full access before import and remain drafts. | M1 Codex `full-access off` hid `Full access` in New task when Stand M1 was selected; pre-import disclosure card displayed `Full access` warning and step settings at 400 px Dark (`01`) and 1199 px Light (`08`); stand smoke verified revoked computer stop + `403`. |
| REQ-001.5 · No settings preserves current behavior | `test/fullaccess.test.mjs` (race-fixed in `93f0cc1`) preserves default/override/restriction semantics; `test/worker-settings.test.mjs` verifies populated `029→030` PostgreSQL upgrade, old-server compatibility on schema `030`, and setting-less workflows exporting as `version: 1` (`test/library.test.mjs`). | Stand smoke **59/59** (`0` known differences) passed sign-in, pairing, task, lost link, call, Linux workflow, 90 foreign-ID 404s, 11 lists, 4 MCP operations, and revoked-computer stop/`403`. |
| Pass this stage | Full `npm test` on `b8ef1f0fa85b`: **303/303 passed** (`0` failed, `0` skipped, `TMP_EXISTS=no`, `b8ef1f0fa85b/npm-test.txt`). Red-first review regressions failed **11/11** on `7ada216` (`red/review-fixes-red.txt`). `node scripts/check-backlog.mjs` and `git diff --check` passed; `package.json` unchanged (`pg` only). | Stand smoke **59/59** (`b8ef1f0fa85b/smoke-20261231T045038Z`), targeted F82 access matrix **28 identical 404 pairs** (`14` probes × accounts `b`/`c`, `3` anonymous `401`s, `3` owner `200`s, DB fingerprint unchanged, `b8ef1f0fa85b/access.txt`), **9/9 high-res MarkView Browser PNGs** audited in Classic Dark & Light at `400 px` & `1199 px` (`0` console messages, reload + M1 link drop/recovery verified, `b8ef1f0fa85b/browser/`). |

### Closure of independent review findings (`7ada216`), test races, and live visual defects

| Finding | Source | Resolution | Regression test / proof |
| --- | --- | --- | --- |
| `З1`: Flat project/multi-agent settings applied one CLI's model/skills to another CLI | Review (`7ada216`) & Supervisor | Added per-agent `agents: { [id]: { model, skills } }` alongside shared `permission` in `server/worker-settings.mjs`, `server/projects.mjs`, `server/routing.mjs`, `server/scheduler.mjs`, `server/channel.mjs`, and `web/worker-settings.js` / `web/workspace.js` / `web/flow.js`; project defaults reject flat `model`/`skills` with `400` (`57e3159`) | `test/worker-settings.test.mjs` (`З1`), browser PNGs `03`, `07` |
| `З2`: Follow-ups could not override settings and carried old agent's model/skills across agent switches | Review (`7ada216`) & Supervisor | Added optional `settings` on `POST /api/tasks/:task/follow-ups` (`server/app.mjs`, `server/tasks.mjs`, `web/app.js`); on agent switch, task `permission` is preserved and agent-specific fields reset to the new agent's project defaults (`57e3159`) | `test/worker-settings.test.mjs` (`З2`), live Task #8 follow-up, PNG `09` |
| `З3`: `POST /api/items/:item/implement` and MCP `POST /api/executor/tasks` ignored project defaults | Review (`7ada216`) & Supervisor | Inherited authorized project worker defaults in `work.implement` (plus optional API/UI settings) and `submitTaskIn` (`57e3159`) | `test/worker-settings.test.mjs` (`З3`) |
| `З4`: Later `implement` / `review` workflow steps ignored step `agents`/`settings`, and repair loop dropped iteration 2 instruction (`requestKey` missing `iteration`) | Review (`7ada216`) + Testing | Fixed `stepLaunch` to apply each step's own `agents` & resolved `settings`, included `iteration` in later-implement `requestKey`, and guarded `runDetail` waiting attempt join (`57e3159`) | `test/worker-settings.test.mjs` (`З4`: implement/review/repair) |
| `З5`: `launch` echoed requested values instead of provider start metadata and lacked provenance | Review (`7ada216`) & Supervisor | Read observed `model`, `permissionMode`/`approvalPolicy`+`sandbox`, and Claude `init` `skills`/`slash_commands` with per-field `source` (`agent`/`requested`/`default`); validated `reportedLaunch` fields independently and allowed `[1m]` model suffixes (`57e3159`) | `test/worker-settings.test.mjs` (`З5`), `93f0cc1c4c07/real-cli.txt`, PNG `04` |
| `З6`: Stale 5-minute skill cache missed newly installed/removed skills before `workerBlock`, and `launch_blocked` could loop on stale server capabilities | Review (`7ada216`) + Full suite | Added `{ fresh: true }` rescan in `executor/skills.mjs` & `executor/capabilities.mjs` before `workerBlock` (`57e3159`) and forced `this.#reportAgents({ always: true, fresh: true })` before emitting `launch_blocked` in `executor/client.mjs` (`a9351dc`) | `test/worker-settings.test.mjs` (`З6`, loop-prevention assertion) |
| `З7`: Setting-less workflows always exported as `version: 2`, and imported files with `full` had no pre-import disclosure | Review (`7ada216`) & Supervisor | Export `version: 2` only when at least one step has `settings` (`version: 1` otherwise); added pre-import `.import-preview` disclosure card in `web/flow.js` before `POST /api/workflows/import` (`57e3159`) | `test/library.test.mjs`, `test/worker-settings.test.mjs` (`З7`, UI harness), PNGs `01`, `08` |
| `З8`: Custom model waiting hint was ambiguous when model name did not match advertised list | Review (`7ada216`) | Clarified custom model hint and waiting copy in `web/worker-settings.js` (`57e3159`) | `test/worker-settings.test.mjs` (`UI harness`), PNG `07` |
| Standalone test races (`test/navigation.test.mjs:290` & `test/fullaccess.test.mjs:58`) | Review (`7ada216`) + Full suite | Awaited inbox render (`!#inbox-count.hidden`) before asserting `qCount === 1` (`e2a8d6d`, 3/3 green) and awaited `d.concierge` alongside `claude.available` (`93f0cc1`) | Full `npm test` 303/303 (`b8ef1f0fa85b/npm-test.txt`) |
| Live visual defects: `.import-preview.note` inherited horizontal flex and clipped in 260 px sidebar; desktop Settings `Skill names` narrower than column; tight `#follow-up` spacing | Live PNG audit | Removed `.note` flex inheritance, styled `.import-preview` as vertical grid card, set `#projects .worker-settings input { max-width: none; }`, added `#follow-up { margin-bottom: .85rem; }`, trimmed double space in step summaries (`b8ef1f0`) | High-res PNGs `01`, `07`, `08`, `09` (`0` overflow, `fitsSidebar: true`) |

### Substitutions, limits, and cleanup

- **Dependencies & schema**: `package.json` and `package-lock.json` remain unchanged (`pg` only). Migration `030_worker_settings.sql` is additive (`jsonb` columns only). Older executors continue taking work without explicit settings and visibly wait on explicit-setting tasks until upgraded.
- **Substitutions & environment limits**: Stand acceptance used three accounts and four isolated executors (`m1`, `m2`, `m3` macOS processes on one Mac and Alpine Linux container `l1`) with stand-in CLIs; real Claude Code (`2.1.352`, Max) and Codex (`0.180.0`, ChatGPT) were verified once via the minimal synthetic two-step workflow (`93f0cc1c4c07/real-cli.txt`). Physical phones, a second physical computer, Windows, and real Linux hosts with systemd reboot remain outside this environment.
- **Deferred scope**: Project membership (`F05`), member removal (`F07`), guest computer sharing (`F23`), and model selection by risk/cost (`Later`). `BUG-015` (BusyBox `ps` on Alpine) remains outside F82. Release actions and production acceptance belong to later Cockpit steps.
- **Evidence & cleanup verified**: Evidence is preserved outside the repo under `~/nightshift-p2-stage1/evidence/F82/` (`red/review-fixes-red.txt`, `93f0cc1c4c07/real-cli.txt`, `b8ef1f0fa85b/`). Secret scan on `b8ef1f0fa85b/` checked 18 non-binary files against 7 stand secrets (`0` matches). Stand torn down (`0` stand containers, ports `4420–4440` free), all temporary test directories removed and verified (`TMP_EXISTS=no`), and MarkView `splitter=505.0` plus all 3 window geometries verified restored.

### P2.05 · F115 · Editable agent roles

[PR #82](https://github.com/t-boris/nightshift/pull/82) from `feat/agent-roles-with-a-system-prompt-that-is` targets `main` at `f9fd9dd`. The implementation ends at `f73adf5`. The next three commits address independent test races as agreed with the supervisor. The PR stays open for independent and security review.

#### How to verify this card

The private evidence directory is `~/nightshift-p2-stage1/evidence/F115/`. The paths below are relative to it. Stand recordings use synthetic data. Keep raw account sessions, pairing credentials and local machine settings out of the repository.

- `db69fa4ff10f/npm-test.txt` covers the final checkout. Full `npm test` passed 312/312 with zero failures and zero skips on `db69fa4ff10feab87d22c01b6e3e775f53afe69c`. `git diff --check`, syntax checks of changed JS and MJS files and `node scripts/check-backlog.mjs` passed. GitHub main reported no required checks and zero configured workflows.
- `28213242f611/browser/checks.jsonl` records the browser interactions and `browser/01` through `browser/19` below refer to the PNGs alongside it. `28213242f611` and the final tested revision have identical product files. Two later commits change only `test/access.test.mjs` and `test/projects.test.mjs`.
- `cfb58a4806e7/real-cli.txt` records a real Claude Code 2.1.352 turn through the service and executor. `0e1b99ca8d1e/real.test.mjs` and `restrict-test.cjs` are the reusable probe and launch guard. The guard captured the system argument, required Ask and an isolated synthetic working tree, disabled tools and session persistence, and left the prompt and model alone. The existing subscription was used. The launch argument, edited text and fixed suffix were checked separately from the reply.
- `cfb58a4806e7/compatibility.txt` records the populated 030 → 031 upgrade. The old attempt ID and result survived. Both the new service and the old service with `allowNewerSchema` completed ordinary work on 031. The existing executor received no attempt for an explicit role and the service asked for an update. Migration 031 only adds tables, indexes and columns. No dependencies changed.
- The numbered tests below are the nine cases in source order in [test/roles.test.mjs](../test/roles.test.mjs). Supplement A–C are the three HTTP and executor probes in `db69fa4ff10f/supplement.test.mjs` with results in `supplement.txt`. The two scope rows distinguish owner access in this stage from future member access.

| Criterion | Automated check | Observed result |
| --- | --- | --- |
| 001.1 · complete starter set | 1, Settings via the browser harness | 01, 16. Opened all nine prompts in Alpha. The manager's four response formats remain readable even with an empty editor. |
| 001.2 · edit and launch | 2, saved model, mode and computer-check skill | 02–04. Saved “Please run the existing tests first.” with haiku and Ask. Both values reached the attempt. The real CLI returned the marker from the edited role. |
| 001.3 · duplicate, create, remove, reset | 2–3 | Duplicated Tester as Release QA and removed the copy. Created QA on call and copied it to Alpha. Reset restored the shipped prompt at v3, retaining the chosen defaults. |
| 001.4 · author and previous versions | 2, stale writes return 409 | 09. The history shows NightShift v1 and Stand A v2 and v3, timestamps and the earlier text. |
| 001.5 · original prompts | 1 and source comparison against `f9fd9dd` | `db69fa4ff10f/original-prompts.txt` confirms identical definitions and records hashes. Concierge, project manager and call assistant have 832, 1344 and 1508 bytes respectively. |
| 002.1 · pick and override | 2, 4, 5, 8 | 03, 06, 11, 13–14. The library offers personal roles. The project offers both scopes. The imported step changed to sonnet while its role retained haiku. The manager picked up the role defaults. A concierge launched as Staff engineer. |
| 002.2 · worker and unchanged default | 2, 7, Supplement A | The real task `task_kYItYWY9oEjV` ran Tester v2 with observed claude-haiku-5-5 and Ask. An ordinary worker received no role prompt. |
| 002.3 · only once | 2, 7, Supplement A | Captured first launch and continuation through Claude, ACP and Codex test adapters. Resume received no second copy. The live manager handled four subsequent requests. |
| 002.4 · unavailable model or skill | 9 | 08. Missing f115-absent left task 9 waiting with the precise reason and zero attempts. The model case also waited without a fallback. |
| 002.5 · role version in history | 2, 6 | 04, 09–10. After reload, offline and reconnect, task 8 succeeded with Blue. After reset and Resend same request, task and attempt still showed Tester v2, one attempt. |
| 003.1 · response formats | 4, 8 | 11–12, 15–16. Stand manager v2 with empty prompt produced ANSWER, ACCEPT, DECLINE and ESCALATE with request IDs. The owner answered the escalation. Run 2 used Tester v3 for review and ended in `VERDICT: approve`, all three steps passed. |
| 003.2 · immutable suffix | 1, 2, 8, Supplement C | 16. Read-only fixed block below the prompt. Extra HTTP and import fields could not replace it. The actual launch included rules for secrets and untrusted agent and call text. |
| 003.3 · computer policy | 9 and Supplements A–B | 17. With M1 Claude Full disabled locally, Full was marked unavailable and disabled. A direct Full role request got zero attempts. Both destination and allowed-agent vetoes held until explicitly restored. |
| 004.1 · project edits | 3, 8 and access matrix | Alpha owner launched the saved version, b and c could neither read nor edit it. Other members using that revision requires F05. |
| 004.2 · personal scope | 3, 5 and access matrix | The explicit project copy has its own ID and does not expose or overwrite the personal original. C saw only its nine starters. Visibility to a fellow member after sharing requires F05. |
| 004.3 · transfer | 4, 5 and Supplement C | 05–06. Alpha exported Tester v2 text and settings without IDs or history. Before confirmation Beta had nine roles. After confirmation it had ten and the step referenced its own copy. Unconfirmed API import returned 409. |
| 004.4 · protect referenced roles | 4 and Supplement C | 07. Removing the imported copy identified Tester handoff and kept the role. The additional probe named North and South for library and project references. |
| Pass this stage | 1–9, stand, real CLI | Real task instruction contained no marker. Only the system prompt contained `F115_TESTER_CONTEXT`, returned exactly, with zero approval or tool events. Reset produced v3 and a fresh read returned v2 on the old task. Manager, transfer and refusal results appear above. |

#### Isolation and regression

- `28213242f611/smoke-20261231T052557Z/report.md` recorded 59/59 with three accounts, M1, M2, M3 and Linux L1. Sign-in, pairing, task through completion, interrupted connection, call and workflow passed. All 90 foreign ID requests returned 404. Eleven lists exposed no owner objects. All four MCP operations were exercised. Revocation stopped the executor and the old device credential received 403.
- `28213242f611/access.mjs` and `access-final.txt` recorded 62 identical foreign versus missing 404 pairs, six anonymous 401s and six successful owner reads, including both role scopes, references in step definitions, task launch, manager, concierge, export, import and runs. The fingerprint of nine tables was unchanged. M3 and the wrong clone M2 could neither read nor cancel the role task via MCP. M1 read it. MCP exposes no role management operation.
- MarkView Browser ran at 400 and 1199 CSS pixels in Classic Light and Dark. Inspected all 19 final screenshots for typography, spacing, hierarchy and overflow. Checked loading feedback, keyboard focus, empty manager prompt, empty project list, disabled controls, disconnected state and access failures. B and C saw Not found without project contents. The browser console was empty. The splitter returned to 505 and the tab to about:blank. Stand teardown removed its data, homes and containers. No listeners remained on ports 4420–4440. The final stand scan found none of 29 synthetic secrets in 21 text artifacts.
- Stand CLI responses and call audio are synthetic. Only the isolated Tester check used a real model. A prompt by itself cannot guarantee how a model will answer. Protocol parsing and actual service behavior were tested separately with controlled outputs. M1, M2 and M3 share one physical Mac. L1 is an Alpine container. No physical phone, second computer, Windows, Linux systemd reboot or second human was exercised. F05 owns member edits and visibility, F07 removal and F23 guest computers. Existing BUG-015 remains visible in the L1 BusyBox ps log. No production change or deployment.

#### Decisions and failures investigated

- A role supplies defaults below explicit launch choices. Freeze the resolved role on the task and attempt, and at run creation for future workflow steps. Keep fixed response rules bound to actual purpose on the executor. Store each version and offer a shipped update only through reset. Reset changes only the prompt. Import v3 uses file-local references and creates independent copies after confirmation to avoid overwriting an existing role. Files without roles retain v1 or v2. Include role versions and snapshots when rehearsing cleanup before release. Upgrade executors before using roles.
- `red/roles.txt` recorded 0/6 against the base. The first implementation pass uncovered an implicit concierge skill compatibility issue, fixture assumptions and an executor status update that waited for repository sync. The executor now clears the finished runner before that sync. `roles-computers.txt` passed 28/28 at that point.
- `red/duplicate.txt` and the initial editor screenshot showed identical labels for starter, imported and personal Tester and missing default information. Distinct labels and defaults were verified in 06. `red/resend.txt` showed a lost role reference. Resend now preserves the explicit input and role ID so that the request hash stays unchanged. The original task returned without duplication even after its role changed.
- Earlier full runs are diagnostic evidence only. The first read an intermediate syntax error during a UI edit. Subsequent runs exposed three timing issues. `072f34bc23ae/lease-timing.txt` shows a stale finish 30.58 seconds after turn start, immediately after the old 10 + 20 second window. The reconnect backoff can reach 22.5 seconds. Wait separately for a fresh heartbeat and assert one expired attempt, interrupted result and stale finish. `28213242f611/lease-and-roles.txt` passed 20/20.
- The dispatcher could consume synthetic approvals before the explicit push check finished. A test-local transaction now owns just those two approvals, rolls back and releases its client. Real HTTP, delivery and exact counts remain. `cfb58a4806e7/access1.txt` and `access2.txt` each passed 16/16.
- `28213242f611/requests.txt` shows two successful serialized operations taking 7.045 and 21.166 seconds from submission. Each now gets the existing 20 seconds independently, with explicit checks of completion order and results. Two concurrent project suites passed 11/11 each. In a separate checkout, a database trigger deliberately delayed both completions. The first probe misquoted the SQL delimiter in JavaScript replacement text. Corrected the probe and recorded 11/11, including the ordered pair in 26.913 seconds, in `db69fa4ff10f/delay-verified.txt`. The extra delay never entered the product. Some test shutdowns logged the known pool-close warning. It was absent from the live service log.

#### Review closure & security self-audit (`2dcd65f3a9a7`, PR #82 remains OPEN / `in-review`)

- **Blocker holding PR #82 open (NOT merged, MarkView remains `in-review`)**: Step 19 reported 6 static security review findings, but its full text was truncated from the step-20 prompt (`priorResults`), was not saved under `~/nightshift-p2-stage1/evidence/F115/`, is not exposed by any sanctioned MarkView tool, and is unavailable in the supervisor's context. Because step 20 forbids delegating to another agent, PR #82 is held open for recovery of step 19's 6 findings or a fresh independent security review step before merge.
- **Red-first capture (`red/review-fixes-red.txt`)**: 12/12 new and updated regression tests in `test/roles.test.mjs` failed on unmodified `db69fa4` for their exact root causes before any fix was implemented.
- **Closed findings at `2dcd65f3a9a7`** (all covered by regressions in `test/roles.test.mjs` and `test/access.test.mjs`):

| Finding | Source | Resolution (`2dcd65f3a9a7`) | Verification |
| --- | --- | --- | --- |
| `Р1` / `S1` / `S2`: Claude `--resume` & Codex `thread/resume` dropped system prompt/developer instructions (Claude `--system-prompt-snapshot` expires on compaction); leading-hyphen CLI parsing risk | Independent review (`c488220`) & Self-audit | Pass `--append-system-prompt=${systemPrompt}` on Claude resume (`executor/agents/claude.mjs`) and `developerInstructions` on Codex `thread/resume` (`executor/agents/codex.mjs`) | Real Claude `2.1.352` & Codex `0.180.0` multi-turn resume (`2dcd65f3a9a7/real-cli.txt`, count=`1`, `0` tool/approval events) + `test/roles.test.mjs` (`P1 & S1/S2`) |
| `Р2`: Role `model` and `skills` leaked across CLIs on follow-up switch and multi-agent fallbacks | Independent review & Supervisor | `roleOptions` applies flat `model`/`skills` only to primary CLI while keeping `permission` on all; `followUp` drops previous CLI's model/skills on agent switch (`server/roles.mjs`, `server/tasks.mjs`) | `test/roles.test.mjs` (`P2`: unit, follow-up switch, multi-agent fallback, single-agent 0-attempt wait) |
| `Р3`: Step editor & New task copied role defaults into explicit overrides and wiped overrides on "No role" | Independent review | Merge role defaults into `inherited` in `web/flow.js` and `web/app.js` (`web/roles.js`, `web/worker-settings.js`); explicit overrides stay separate and survive switching roles | `test/roles.test.mjs` (`P3`: DOM harness step save `settings: {}`, role edit flows into run, explicit override kept) + live PNGs `03`, `07` |
| `Р4`: Strict `VERDICT` regex broke Markdown/punctuation verdicts (`**VERDICT: approve**`, `VERDICT: approve.`) | Independent review | Exported `parseVerdict` in `server/workflow.mjs` matching standalone formatted lines while rejecting embedded prose | `test/roles.test.mjs` (`P4`: 10 unit cases + end-to-end plain & role review runs) |
| `Р5`: Unmodified starter Concierge/Manager/Call assistant blocked on pre-F115 executors | Independent review & Supervisor | Mark unmodified shipped concierge/manager/call snapshots `builtin: true` (stripped from public projections); allow legacy executors without `agentRoles` only for `builtin: true` (`server/roles.mjs`, `server/routing.mjs`, `server/scheduler.mjs`) | `test/roles.test.mjs` (`P5`: unit + DB legacy device check) |
| `Р6`: Project-scoped `Concierge` and `Call assistant` had no effect | Independent review & Supervisor | Project scope keeps 8 project starters (omitting computer-level `Concierge`) with Personal roles note/link (`server/roles.mjs`, `web/roles.js`); Personal keeps all 9; project calls resolve through project `Call assistant` (`server/computers.mjs`) | `test/roles.test.mjs` (`001.1`, `P6`) + live PNGs `01`, `11` |
| `Р7`: "Start again" and "Remember these for the project" lost `roleId` and `skills` | Independent review | Expose `role` (without prompt/settings/builtin) in overview `conversations`; pass `roleId` on Start again (`web/computers.js`); validate & remember `settings.roleId`/`settings.skills` on `PATCH /api/projects/:project` (`server/app.mjs`, `server/projects.mjs`, `web/workspace.js`), clearing on role delete | `test/roles.test.mjs` (`P7`: Computers Start again + Manager form reload + foreign 404 + delete cleanup) + `test/access.test.mjs` + live PNGs `08`, `09` |
| `М1`: Concierge continuation ignored new `model` when conversation had a role with settings | Independent review | Update `worker_settings` on concierge continuation in `server/computers.mjs` while preserving permission across agent switches | `test/roles.test.mjs` (`M1`) |
| `М2` / `S3`: Worker task got `purpose` from starter key; executor trusted `purpose` directly | Independent review & Self-audit | Pass explicit `'worker'` in `server/tasks.mjs:insertTask` and derive `fixedRules` purpose defensively from execution context in `executor/runner.mjs` | `test/roles.test.mjs` (`M2 & S3`) |
| `М3`: Tautological REQ-001.5 prompt equality test | Independent review | Assert frozen SHA-256 digests from pre-F115 `f9fd9dd:executor/concierge.mjs` in `test/roles.test.mjs` | `test/roles.test.mjs` (`001.1,5`) |
| `S4`–`S7`: Empty role `skills: []` cleared project defaults; `role_snapshots[step.id]` prototype lookup (`constructor`); missing `role` activity rows; omitted-agent manager destination bypass; raw JSON import preview | Self-audit (`2dcd65f3a9a7/self-security-audit-2dcd65f.md`) | `stripClears: true` for role defaults (`server/worker-settings.mjs`, `server/roles.mjs`, `web/roles.js`); `Object.hasOwn` on `role_snapshots` (`server/workflow.mjs`); `'role'` in `activity.SUBJECTS` + atomic `record()` without prompt text; check `agent ?? 'codex'` in `managerLaunch`; human-readable v3 role import preview (`web/flow.js`) | `test/roles.test.mjs` (`S4, S5, S6, S7`), `test/access.test.mjs` (`16/16`), live PNG `07`, `access-final.txt` |

- **Final-SHA evidence (`~/nightshift-p2-stage1/evidence/F115/2dcd65f3a9a7/`)**:
  - `npm-test.txt`: full `npm test` passed **322/322** (`0` failed, `0` skipped, exit `0`), temporary `ns-*` directories cleaned and verified. `package.json` and `package-lock.json` unchanged (`pg` only). GitHub `main` has no branch protection (`404`) and `0` configured workflows.
  - `real-cli.txt`: real Claude Code `2.1.352` (`claude-haiku-5-5`, `Ask`) Tester v2 + `--resume` follow-up (count=`1`) + reset to v3 (old task keeps v2) AND real Codex `0.180.0` (`gpt-6.3-astra`, `Ask`) turn 1 + `thread/resume` follow-up (count=`1`), `0` tool events, `0` approvals.
  - `stand-smoke.txt` & `smoke-20261231T063932Z/`: **59/59 passed, 0 known differences** (3 accounts, `m1`/`m2`/`m3` + Linux `l1`, P0–P1 regression, 90 foreign-ID 404s, 11 lists clean, 4 MCP tools, revoked computer 403 & stop).
  - `access-final.txt`: **70 identical foreign-vs-missing 404 pairs** (including `GET /api/activity?subject=role&id=...` and `PATCH /api/projects/:project` foreign `settings.roleId`), 7 anonymous 401s, 7 owner 200s, 4 MCP denials, 1 MCP allow, DB fingerprint unchanged.
  - `browser/` (`11` high-res PNGs + `README.md`, all visually audited): Classic Dark & Light at `1199 px` plus narrow `<620 px` `@container` 2-column role grid in Account (`11`), `0` console messages, `0` horizontal overflow, reload + M1 link down/up recovery in 1 attempt, step inheritance, v3 import preview, manager remember + Computers role badge, outsider `c` Not found & empty isolation. Environment note: `System Events` returned `0` windows for MarkView in this session, so native pane narrowing to `400 px` was not repeated in this pass (`28213242f611` previously checked `400 px`). `secret-scan.txt`: `26` files scanned, `0` hits. Stand stopped (`0` stand containers, ports `4420–4440` free).
  - `compatibility.txt` (`compatibility.test.mjs`, added during recovery attempt 1 on `2dcd65f3a9a7`): real `f9fd9dd` (`main`) server + real `f9fd9dd` executor seeded populated `030` DB → upgraded to `031` under `2dcd65f3a9a7` (existing attempt ID/result and `role: null` preserved; ordinary work succeeded) → verified `P5` end-to-end on the real pre-F115 executor (unmodified built-in `Concierge` succeeded in 1 attempt; explicit `Tester` role and edited `Concierge` v2 both stayed `waiting` with `"Update the executor..."` and `0` attempts) → rolled back to real `f9fd9dd` server with `allowNewerSchema: true` (`/api/health` ready and task succeeded). Temporary git archive and containers cleaned (`priorExists: false`, `leaked: []`).
- **Recovery attempt 1 status (PR #82 remains OPEN, MarkView `in-review`)**: Confirmed via `markview_cockpit_findings`, `markview_issue_context`, `markview_list_bugs`, GitHub PR #82 reviews/comments, `~/nightshift-p2-stage1/evidence/F115/`, and `markview_cockpit_ask` that Step 19's original 6 static security findings remain unavailable via every documented sanctioned path (truncated in `priorResults` for both this step and the supervisor) and delegation to a subagent/other agent is explicitly prohibited in this recovery step. All other final-SHA checks on `2dcd65f3a9a7` are complete (including `030 → 031` / `P5` real pre-F115 executor / rollback compatibility, `git diff --check`, `node --check`, `node scripts/check-backlog.mjs`, GitHub `main` CI/protection check, and visual inspection of all 11 PNGs). Blocked pending a separate Cockpit independent security review step covering `f9fd9dd..2dcd65f3a9a7` that persists its full report under `~/nightshift-p2-stage1/evidence/F115/`.

#### Separate security review (step 19) reconciled, final acceptance on `ba1e9c8954e4`

The full text of the step-19 review became available in the recovery assignment and is kept in `security-review-step19-c488220.md` (evidence root). The earlier blocker above is closed. Each finding was checked against `2dcd65f` first: two were already closed, four were real, and the two confidentiality notes approved by the supervisor were built in this PR.

- **Red first** (`red/security-review-red.txt`): the new regressions in `test/roles.test.mjs` on unchanged product code, 27 tests, 7 failed: S3, S4, S5, S6, the export review and the prompt file for their real causes; S1 failed on a mistake of the test itself (a library workflow cannot name a project role), corrected, after which S1 and S2 pass on unchanged code. Green after the fix: 28/28.

| Finding | Verdict at `2dcd65f` | Resolution | Verification |
| --- | --- | --- | --- |
| S1: the form says Inherit while the launch uses the role's default | Already closed by Р3 | Regression only | `Sec S1` (form label equals the launch, multi-agent step included); live shot 02 |
| S2: a continuation changes Full to Ask or back against the veto | Already closed by М1 | Regression only | `Sec S2` |
| S3: a manager's folders were checked only at a fresh launch | Confirmed | `managerBlock` in `server/routing.mjs`, asked at launch, at every continuation (also with another agent) and when the scheduler hands the command out | `Sec S3` (400 on a switch, a queued message stops as waiting with no attempt after `repo allow`); live step 7, shot 07 |
| S4: the card showed the mode asked at launch, not the real one | Confirmed | `works_as` is the mode the attempt reported, else the mode the next command carries (`server/tasks.mjs`) | `Sec S4`; live shot 08 (`full access`, agent reports `bypassPermissions`) |
| S5: the last of several `VERDICT` lines decided | Confirmed | `parseVerdict` returns a verdict only for exactly one standalone line; duplicates and conflicts fail the step as "more than one verdict"; prose after one verdict stays allowed (supervisor's decision) | `Sec S5` (unit cases and two runs whose next step never starts); live run with Tester v3 as reviewer |
| S6: the read-only block depended on the starter a role came from | Confirmed | `shared/roles.mjs` splits what is always included from what a manager and a review step add; the API returns `fixed` and `fixedWhen`, the editor shows three labelled blocks for every role | `Sec S6` (sent text equals shown text for a custom role in each way of running); live shots 01, 04, 11 |
| Note (a): an export carried role texts without saying so | Approved for this PR | "Review before exporting" names the roles, marks personal ones and Full access, focus on its heading, Cancel | `Sec privacy: export`; live shots 05, 10 |
| Note (b): Claude Code got the role text on the command line | Approved for this PR | `--append-system-prompt-file` with a 0600 file in a 0700 `mkdtemp` folder, removed when the process ends and on exit of the executor | `Sec privacy: Claude prompt file` (success, resume, error, cancel); real Claude Code 2.1.352, first turn and `--resume` |
| Note (c): a finished command keeps the role text in the database and the executor's journal | Carried over | BUG-017 (low), outside F115 | Bug report |
| Note (d): values in agent output are not redacted | Carried over | F87 | Card F87 |

- Also added from the review's list of missing negative tests: `Sec import` (a non-strict confirmation, bad and unused indices, invalid settings and a missing project leave no role, version or workflow; forged fields are dropped; an imported Full role still waits for the computer's veto, as a task and as a workflow step).
- Found in the live run and fixed: the Permission select of the role editor and the library select were smaller than their neighbours (a native select ignores `min-height` in WebKit). Each now stretches with its row (`d3d340c`).
- **Final revision `ba1e9c8954e4`** (code ends at `d3d340c`; `ba1e9c8` adds the BUG-017 report), evidence in `ba1e9c8954e4/`:
  - `npm-test.txt`: full `npm test` 331/331, 0 failed, 0 skipped. `git diff --check` and `node scripts/check-backlog.mjs` pass. `package.json` and the lock file are unchanged (`pg` only), migration 031 unchanged. Three temp folders left by existing suites after each full run were removed (`tmp-cleanup.txt`), no `ns-prompt-*` folder remained.
  - `stand-smoke.txt`: 59/59, 0 known differences, three accounts, `m1`, `m2`, `m3` and Linux `l1`.
  - `access-final.txt`: 70 identical foreign-versus-missing 404 pairs for `b` and `c`, 7 anonymous 401, 7 owner reads, 4 MCP refusals and 1 MCP read, fingerprint of nine tables unchanged.
  - `real-cli.txt`: real Claude Code 2.1.352 (claude-haiku-5-5, Ask) ran Tester version 2 from the private file (not on the command line, 0600 in 0700, removed after each turn), the resumed turn counted the marker once, reset gave version 3 while the old task kept version 2; the worker's fixed text holds the two common rules and no manager or review line. Real Codex 0.180.0: first turn and `thread/resume`, marker counted once. No tool event, no approval, existing subscriptions, synthetic text.
  - `compatibility.txt`: real `f9fd9dd` server and executor on a populated 030 database, upgrade to 031 under this revision, ordinary work and the unmodified Concierge run on the old executor, an explicit Tester and an edited Concierge wait for the update with no attempt, rollback to the old server works.
  - `browser/` (12 shots and `README.md`, each inspected): both themes at 1199 px, reload in the middle of task #8, link of `m1` cut and restored, console empty, account `c` gets "Not found". `secret-scan.txt`: 27 text files, 0 hits. Stand down: no container, ports 4420 to 4440 free.
- **Environment limits, said plainly**: the MarkView window could not be narrowed (`osascript` has no assistive access) and the site refuses framing, so the phone width was checked for the roles page only, by setting its container to 400 px (it is built on container queries); other pages keep the 400 px run of `28213242f611`. Agents on the stand are stand-ins; only the isolated real-CLI check used real models. Three executors share one Mac, `l1` is a container. No deployment was made.
- **Carried over, agreed**: members editing and seeing project roles (F05), removal of a member (F07), guest computers (F23), redaction of output (F87), keeping of finished commands (BUG-017). None leaves an F115 criterion or a confirmed security finding open.
- CI: GitHub `main` has no branch protection and no workflow, so no required check exists; the local suite above is the gate.

- **Merged and done (2026-12-31)**: PR #82 merged once into `main` at `e2ebbcc54276b7f5f789ed567de52a1d64ff3afe` with the `Feature:` line; `main` contains `4378a0e`. MarkView records `done`, verified completion, with all 17 criteria ticked: REQ-004.1 and 004.2 hold for the owner and against other accounts, and their part for other members of a project is carried to F05 as the stage plan agreed.

### P2.06 · F94 · Always allow for one project (2026-12-31)

[REQ-001](../docs/features/always-allow-for-one-project/requirements/REQ-001.md) and [Pass this stage](../docs/features/always-allow-for-one-project/overview.md) · `feat/always-allow-for-one-project` from `6eba0ee` · [PR #83](https://github.com/t-boris/nightshift/pull/83). Implementation submitted for independent and security review. Merge, completion and the REQ checkboxes remain pending.

**Evidence** in `~/nightshift-p2-stage1/evidence/F94/`. The final code revision is `0859d662478e1975c6eb123545b6130fd8f9ad31`. Paths below are relative to its `0859d662478e/` folder. The stand used three accounts (a, b, c), M1 and M2 for a, M3 for b and Linux container L1 for a. M1 served both Alpha and Beta.

| Acceptance | Test in `test/project-rules.test.mjs` unless indicated | Live evidence |
| --- | --- | --- |
| REQ-001.1 · isolate the same command | F94.1/4 and F94.1 cover both projects, a substituted ID, a move after dispatch and an attempted wider grant. The approval card test clicks the project action. | `browser/ PNGs 01–05` and `browser/approvals.txt`. In Ask, #8 grants npm test only in Alpha. #9 in Alpha gets a rule answer, #10 in Beta asks the owner. The pending card survives reload, M1 disconnect and reconnect with one attempt. |
| REQ-001.2 · narrow an existing grant | F94.2/Pass includes stale changes and an attempted retarget. `compatibility.test.mjs` creates a real legacy grant with the previous server and executor. | #10 grants computer-wide. Remove the separate Alpha entry. #11 in Beta gets a rule answer. Limit the existing global entry to Alpha. #12 in Beta needs the owner, #13 in Alpha gets a rule answer. See browser PNGs 09–11 and `compatibility.txt`. |
| REQ-001.3 · display and filter | F94.3 drives the Computers page and saves changes through HTTP. `test/project-rules.browser.js` measures touch targets and bounds. | browser PNGs 06–10,12 show both scopes, empty Beta filter, Alpha, narrowing, reload and empty list. Focus returns to the filter. Five changes by the owner in `browser/history.txt`, no command text. |
| REQ-001.4 · match on receipt | F94.1/4 and F94.4 send Claude Bash and Edit, Codex shell and ACP command, CommandLine and args.CommandLine through the executor. Incomplete requests and an outside path still ask. `test/rules.test.mjs` checks the guest policy separately. | The Claude grant covers the Codex shell request on M1 in Alpha. Beta needs an explicit answer. ACP went through the automated HTTP and executor run. A real guest requires F23. |
| Pass · grant, narrow and remove | F94.2/Pass and both UI tests | After removal #14 asks in Alpha. Allow once leaves zero rules. Seven successes, all generation 1. See browser PNGs 13, the approval table and history. |

**Decisions.** Keep the legacy flat JSON for device-wide grants. Nest the rule with project and computer owner so an older server cannot interpret a scoped entry as global. Additive migration 032 stores the project of the dispatched attempt to prevent a later folder move changing an open question. Pre-existing attempts have no inferred project. The server derives the offer from the request and checks it again when accepting. A revision check under the device lock prevents a stale list changing another rule. Shared guest work cannot inherit a blanket grant. Only a matching project grant made by the computer owner qualifies.

**Regression and access.** The original four matcher tests passed. Before implementation, `../red/project-rules.txt` has four behaviour failures and an initial UI selector failure. After correcting the selector, `../red/ui-and-guest.txt` reproduces the missing filter, missing scope controls and guest-policy failure. `stand-smoke.txt` shows 59/59 for login, pairing, task, link loss, call, workflow on L1, 90 foreign-ID 404s, 11 lists, four MCP tools and revoked-device 403 with executor stop. With Beta pending, `access.txt` records 17 identical foreign/missing 404 pairs across rules, limits, approval, task and activity, six anonymous 401s, four MCP refusals and one assigned read. The six-table fingerprint and unanswered request were unchanged. Direct links to M1 and #14 returned Not found for b and c with focus on the heading. Account c saw no paired computer.

**Compatibility and layout.** The populated 031 → 032 test preserved records, results and the legacy grant. After narrowing, the previous server on 032 asked in both projects. No dependency changes. On `3faa1d3`, a 13 px scrollbar pushed the inbox and notifications 5 px beyond the edge. Some controls shrank below touch size. After the CSS change, `browser/layout-{light,dark}.json` each passed 7/7 at 400 px with an 8 px inset. Compare the two `../3faa1d361d99/browser/layout-before-*` files. Sixteen inspected PNGs, empty console and timing notes are in `browser/`. Two exploratory tasks on the first stand selected a follow-up field by mistake. The corrected test targets the new task form. Only runs with Ask confirmed on the actual attempt count here. Two early observations in the final checks log preceded M1 reconnect and #13 leaving the queue. Subsequent observations and persisted answers resolve both.

**Limits.** MarkView Browser ran the original site at 1199 px. Native window resizing was unavailable. The supervisor approved a temporary loopback proxy allowing same-origin framing for a 400 × 850 WebKit viewport. The shipped CSP is unchanged. The stand used three processes on one Mac, an Alpine container, synthetic audio and CLI doubles issuing permission requests. They simulate the agent asking to run npm test. Physical phone, second computer, Windows, native Linux and real model behaviour were not tested here. Membership, removal and live guest lending remain with F05, F07 and F23. Shared repository proposals are Later. No deployment.

**Final checks.** Full `npm test` passed 338/338 on both `3faa1d3` and `0859d66`, zero skips. See `npm-test.txt`. The earlier test shutdown warning about an already closed pg pool also appears in F115. It was absent from the live service log. Syntax checks, backlog validation and whitespace checks passed. GitHub main had no required checks, active branch rules or workflows. The evidence scan for 29 stand secrets found no matches in 29 text files at collection time. The temporary proxy, stand and disposable test databases are gone. The test directories were removed, ports 4420–4440 were free and the MarkView tab was reset to about:blank.

#### Independent review closure (`b65e01c00923`) and missing Step 23 security review blocker (2026-12-31)

- **Blocker (Step 23 security review S1–S6 missing)**: The full text of Step 23 (security review `S1–S6`) was truncated from `priorResults` at 137,510 bytes (`<truncated 161552 bytes>` after P2.04), was not saved under `~/nightshift-p2-stage1/evidence/F94/`, is absent from `markview_cockpit_findings` ("This run has no review findings"), PR #83 and the repo, and delegation is prohibited by the step prompt. Per supervisor decision, PR #83 remains **open** and F94 remains **`in-review`** with `failureCause="missing_evidence"` until the verbatim Step 23 security review (`S1–S6`) is supplied for verification and closure before merge.
- **Red first** (`~/nightshift-p2-stage1/evidence/F94/red/review-fixes-red.txt`): 7/7 new regression failures reproduced on unmodified `a63f38c` (Z1 Codex file change missing offer, Z2 missing `device.project_rules` column, Z3 ACP `delete` missing offer, Z4 `taskDetail` exposing stale `detail.always`, Z5 legacy `PATCH /limits` returning 404 on deleted-project rule, M1 `index: "0"` returning 404 instead of 400, plus unit `sanitizeApprovalDetail`).
- **Independent review fixes (`b65e01c00923`)**:
  - **Z1**: `executor/agents/codex.mjs` anchors `file_change` approvals to session worktree `cwd` (absent from `FileChangeRequestApprovalParams`) and captures `move_path`. Verified via HTTP+Executor (`test/project-rules.test.mjs`) and live stand Tasks #11–#12 (PNG 03).
  - **Z2**: Amended unmerged additive migration `db/migrations/032_attempt_rule_project.sql` with separate nullable column `device.project_rules jsonb`. `device.allow_rules` holds only computer-wide rules; `device.project_rules` holds project rules. Rollback + re-upgrade test (`b65e01c00923/compatibility.test.mjs` -> `compatibility.txt`, real `6eba0ee` on schema 032) verified: `6eba0ee` renders zero `"undefined …"` entries, never applies or overwrites `project_rules`, removes and adds computer-wide rules cleanly (200), and re-upgrade restores all project rules and rollback edits with zero data loss. Rollback behavior documented in `docs/deployment.md`.
  - **Z3**: `server/rules.mjs` allows ACP `delete` and `move` (`files.length >= 2` required for `move`), `executor/agents/acp.mjs` extracts all move/source/destination path fields, and `executor/runner.mjs` checks every `file_change` path in POSIX component order (`pathsRealInside`, without lexically collapsing `symlink/..`) to mark `outsideWorktree: true` on any existing symlink, dangling symlink, symlinked parent dir, `symlink/..`, root target, or traversal escape. `web/inbox.js` displays `"Points outside the working folder."` without Always allow buttons (live Task #13, PNG 04).
  - **Z4**: `sanitizeApprovalDetail` in `server/rules.mjs` hides stale pre-upgrade `detail.always` / `ruleProject` / `ruleComputer` across `taskDetailOn`, `overview().active`, and `questions.open` while keeping server-side 409 enforcement on direct POST.
  - **Z5 & M1**: Dropped `body: { 'allowRules[].projectId': 'project' }` on `PATCH /api/devices/:device/limits` (route only intersects already-stored rules on the caller's device; deleted-project rules succeed with 200 and foreign IDs reveal nothing); `changeRule` returns 400 for non-integer/negative `index` and 404 for out-of-range integer or revoked computer.
  - **Test gaps closed**: End-to-end HTTP+Executor regressions added for Codex file change protocol (abs, rel, outside, `grantRoot`, `move_path`, symlink, dangling), ACP `edit`/`delete`/`move`/symlinks/`symlink/..`, Claude non-file tools (`WebFetch`, `mcp__demo__fetch`) and symlink escape, project manager `rule_project_id` (Alpha vs Beta), and call assistant `rule_project_id` (Alpha vs standalone).
- **Full verification on `b65e01c00923`** (`~/nightshift-p2-stage1/evidence/F94/b65e01c00923/`):
  - `npm-test.txt`: full `npm test` 346/346 passed (0 failed, 0 skipped); all created temp dirs cleaned (`REMAINING_TMP: 0`); `git diff --check` and `node scripts/check-backlog.mjs` passed; GitHub `main` has no branch protection or workflows (0).
  - `compatibility.txt`: 031 (`6eba0ee`) → 032 (`b65e01c00923`) → rollback `6eba0ee` on 032 → re-upgrade `b65e01c00923` passed 1/1 with zero data loss and verified temp cleanup.
  - `stand-smoke.txt`: 59/59 passed, 0 known differences (3 accounts, m1/m2/m3 + Alpine Linux l1, P0–P1, 90 foreign-ID 404s, 11 clean lists, 4 MCP tools, revoked-device 403 + stop).
  - `access.txt`: 16 foreign/missing 404 pairs, 6 anonymous 401s, 4 MCP denials + 1 authorized MCP read, M1 400, Z5 non-disclosure on `PATCH /limits`, Z2 DB column separation (`allow_rules` vs `project_rules`), identical 6-table DB fingerprint.
  - `browser/`: 16 high-res PNGs visually audited in Classic Dark & Light at 1199 px and 400 × 850 px (`layout-dark.json` & `layout-light.json` 7/7 passed via temporary loopback proxy, stopped after capture), 0 console messages (`console.txt`), reload + 16s M1 disconnect/reconnect recovery in 1 attempt (Task #9), live Z1 Codex file rule + Z3 symlink hint, narrow/reload/remove lifecycle, accounts `b` & `c` `Not found` (H2 focus, 0 leaks) and empty state.
  - `secret-scan.txt`: 27 text files scanned, 0 secret matches. Stand torn down, 0 stand/test containers, ports 4420–4440 free, `P2-Stand-A` reset to `about:blank`. Live guest lending remains deferred to F23; membership/removal to F05/F07; shared repo proposals to Later. No deployment.

#### Recovery attempt 1 (`df10d42340aa`): CI diagnosis, additional confirmed defects D1–D3b fixed, and continuing Step 23 `missing_evidence` blocker (2026-12-31)

- **CI diagnosis on PR #83**: Checked via `gh pr checks 83`, `gh pr view 83`, `gh api .../actions/workflows`, `.../check-runs`, `.../status`, `.../branches/main/protection` (`HTTP 404`), and `.../rules/branches/main` (`[]`). Repository has no `.github/` directory, 0 workflows, 0 check runs, 0 commit statuses, and no branch protection; there is no failed GitHub CI—the local full test suite + stand verification is the gate.
- **Continuing blocker (`failureCause="missing_evidence"`)**: The verbatim text of Step 23 (F94 security review `S1–S6`) remains unavailable across every documented sanctioned path: truncated from `priorResults` at 137,694 bytes (`<truncated 178464 bytes>` after P2.04), confirmed unavailable to the supervisor via `markview_cockpit_ask`, empty in `markview_cockpit_findings`, absent from `markview_issue_context` / `markview_get_feature` (full, discussion, lifecycle) / `markview_list_bugs` / `markview_discussions` / `markview_open_questions` / MCP resources, absent from GitHub PR #83 comments/reviews, and absent from `~/nightshift-p2-stage1/evidence/F94/`. Per supervisor directive, S1–S6 are NOT reconstructed by guessing and NOT declared closed; PR #83 remains **OPEN** and F94 remains **`in-review`**.
- **Confirmed defects found by direct inspection of `b65e01c` / live browser and fixed on PR #83** (explicitly distinct from unseen Step 23 `S1–S6`; red-first captures in `~/nightshift-p2-stage1/evidence/F94/red/recovery1-defects-red.txt` [5/5 failures] and `recovery1-d3-inbox-red.txt` [1/1 failure]):
  - **D1 (`d3900cf7e5ad`)**: Desktop app (`desktop/ui/app.js`) previously rendered nested project rules as `"undefined …"` with no scope label because `GET /api/executor/limits` and `executor/cli.mjs` (`concierge settings`) omitted project names. Added `desktop/ui/rules.js` (`describeRule`), updated `desktop/ui/app.js`, forwarded `projects` from `executor/cli.mjs`, and returned ONLY project `{ id, name }` entries referenced by that device's rules from `GET/PUT /api/executor/limits` (zero leakage of unrelated project names). Switched `tasks.setLimits` rule filtering to exact JSONB element equality (`k = rule`).
  - **D2 (`d3900cf7e5ad`)**: `server/manager.mjs:routable()` previously ignored `detail.outsideWorktree`, non-file `detail.tool`, single-path `move`, relative `cwd`, and `\` / `\0` paths, routing symlink-escape file changes to the LLM Project Manager instead of the owner. Updated `routable()` / `insideFolder()` to share `FILE_TOOLS` from `server/rules.mjs` and reject `outsideWorktree` and invalid paths; verified end-to-end with a live manager in `test/manager.test.mjs`.
  - **D3 (`d3900cf7e5ad`)**: `sanitizeApprovalDetail()` did not inspect the attempt's live `rule_project_id`, leaving a dead `"Only in <project>"` button (404 on click) when a project was deleted while an approval remained pending, and stale names after rename. Joined live `project` via `attempt.rule_project_id` across `taskDetailOn`, `overview().active`, and `questions.open`, added `FOR KEY SHARE` project lock in scoped `answerApproval`, and refreshed/stripped `detail.ruleProject` while keeping computer-wide offers intact.
  - **D3b (`df10d42340aa`)**: Caught during live browser testing—`web/inbox.js:sync()` cached `#inbox-list` and `#toasts` cards by approval ID only, so already-rendered inbox/toast cards kept stale `"Only in …"` buttons after project rename/delete until reload. Added an offer-metadata signature (`revision`, `always`, `ruleProject`, `routed_to`, `manager_note`) to replace changed cards in place (`replaceWith()` also added to `test/dom-harness.mjs`).
- **Final-SHA verification on `df10d42340aa`** (`~/nightshift-p2-stage1/evidence/F94/df10d42340aa/`, plus `d3900cf7e5ad/compatibility.txt` on identical server/DB code):
  - `npm-test.txt`: full `npm test` **349/349 passed** (`0` failed, `0` skipped, exit `0`), `git diff --check`, `node scripts/check-backlog.mjs`, and `node --check` on all changed files passed; all newly created `ns-*` temp dirs cleaned (`CLEANED_NS: 3`, `REMAINING_NS: 0`, baseline `522` intact).
  - `d3900cf7e5ad/compatibility.txt`: `031 (6eba0ee) → 032 → rollback (6eba0ee on 032) → re-upgrade` **1/1 passed** with zero data loss and verified cleanup (`PRIOR_EXISTS: false`, `REMAINING_NS: 0`).
  - `stand-smoke.txt`: **59/59 passed**, 0 known differences (3 accounts, `m1`/`m2`/`m3` + Alpine Linux `l1`).
  - `access.txt` & `desktop-cli-d1.txt`: 16 foreign/missing 404 pairs, 6 anonymous 401s, 4 MCP denials + 1 authorized MCP read, M1 400, Z5 non-disclosure, Z2 DB separation, 6-table DB fingerprint unchanged; live `m1 concierge settings` returned only Alpha (`[{ id, name: "Alpha" }]`) with `describeRule` rendering `{ what: "npm test …", scope: "Alpha" }`.
  - `browser-checks.txt`: MarkView Browser `P2-Stand-A` (`1199 px`, Classic Dark & Light, `0` console messages, `0` overflow): Alpha rule + reload + M1 disconnect/reconnect recovery (`d3900cf7e5ad`), Computers Settings rules filter/narrow/remove lifecycle, live D3 + D3b in `#inbox-list` and `#detail` on `df10d42340aa` (rename `"Only in TempD3b"` → `"Only in TempD3b Renamed"` → delete drops `.always-project` to `0` while keeping `.always-computer` in both `#inbox-list` and `#detail` → Allow once succeeded), outsider `c` `Not found` (H2 focus, 0 leaks) and empty Computers state. (16 high-res PNGs at 1199 px & 400 px remain in `b65e01c00923/browser/`; CSS/layout unchanged since `b65e01c00923`.)
  - `secret-scan.txt`: 21 text files scanned against 7 stand secrets, 0 matches. Stand torn down, 0 stand containers, ports `4420–4440` free, `P2-Stand-A` reset to `about:blank`, no deployment, no delegation.

#### F94 · Recovery attempt 2: Step 23 security review S1–S6 closed (2026-12-31)

The verbatim text of the Step 23 security review arrived in full with this attempt and is saved as `~/nightshift-p2-stage1/evidence/F94/security-review-step23-a63f38c.md`. The supervisor approved the design of every fix before the code was changed. No migration was added and 032 was not edited; no dependency changed.

- [x] Red first: `test/rule-scope.test.mjs` on the unchanged product code of `df10d42` failed 7 of 8 (`evidence/F94/red/security-review-red.txt`): S1 `200 !== 404`, S2 `201 !== 400`, S3 answered by a rule instead of pending, S4 the manager of another project decided, S5 no `granted` (two tests), S6 equal labels. The eighth test is the control that the manager of the same project still decides.
- [x] Fixes in `735e7b4` (commit carries `Feature: always-allow-for-one-project`).
- [x] Full acceptance on `735e7b483fb0`, evidence in `~/nightshift-p2-stage1/evidence/F94/735e7b483fb0/`.

| Finding | Fix | Regression |
| --- | --- | --- |
| S1 · the desk of a computer could join a project and lend its rules to another manager or to the personal concierge | `projects.assign` and `projects.finish` accept a repository only (`kind = 'git'`), a desk answers as an unknown folder. The scheduler takes the project of a desk attempt from its purpose only (manager → its project, otherwise none), whatever is written on the desk | `rule-scope` S1: 404 on assign; with the desk bound to Alpha in the database the manager of Beta and the personal concierge still ask, the manager of Alpha is answered by the rule |
| S2 · one conversation could be the manager of A and the assistant of a call in B | `talk()` refuses `manager` with `call` (400) before a task exists. A stored record with both gets an attempt with no project. `findManager` ignores such a record | `rule-scope` S2: 400 and no task; a record made contradictory in the database asks and offers no project; a plain call assistant keeps its project |
| S3 · a task shown in B whose clone moved to A was answered by a rule of A | The scheduler compares the project of the logical repository with the project of the chosen clone. When they differ the attempt has no project: no project rule applies or is offered, nothing goes to a manager | `rule-scope` S3, at the first start and on the follow-up |
| S4 · a request of work started in A reached the manager of B after the folder moved | `manager.route` uses the snapshot of the attempt and requires the folder to be in that project now. `inCare` repeats the check before the manager is told and before its verdict is applied. Otherwise the request returns to the owner with a note and the verdict is dropped | `rule-scope` S4 (move after start, stale routing, late verdict) and the control test |
| S5 · a repeated answer with another scope looked like success | The answer stores `approval.detail.granted` (`once`, `project` + id, `computer`). It is written by the service only and removed from what an executor sends. An exact repeat answers 200 `repeated`, another scope 409 with the scope that was saved. An old record without `granted` claims nothing. The task page and the concierge log say how far the permission reaches | `rule-scope` S5 ×2: three scopes, concurrent answers (one 200, one 409, one rule, one command), an old record, a decision of a manager, a forged `granted` from the computer |
| S6 · projects of one name, or one named "Everything on this computer", could not be told apart | `scopeLabels` in `server/rules.mjs` gives every project a label of its own: the name, and for an ambiguous one the name with the end of its id, longer until unique. The label comes with `/api/overview` (`scope_label`) and with the settings of the computer (`label`). It is used in the filter, the target list, the scope line, the Remove buttons, the "Only in …" button and the desktop app. Values stay ids | `rules.test` S6 (uniqueness, order independence, a project named like a label) and `rule-scope` S6 in the DOM, including a project deleted and created again under the same name |

Additional checks of the review: a project deleted and recreated under its name gets no rule of the old one (`rule-scope` S6). Codex and ACP file-change shapes, the second computer of one project, concurrent removal or narrowing against a request, and the 031 → 032 → rollback path were already covered by Z1–Z5 in `test/project-rules.test.mjs` and by `compatibility.test.mjs`, and pass on this revision.

**Verification on `735e7b483fb0`**

- `npm-test.txt`: full `npm test`, 358 of 358, exit 0 (349 before; 8 in `rule-scope`, 1 in `rules`). `git diff --check` and `node scripts/check-backlog.mjs` are clean.
- `compatibility.txt`: the real service of `6eba0ee` on the 032 database, rollback and upgrade again keep every project rule.
- `stand-smoke.txt`: 59 of 59 on the stand started from this revision, clean checkout.
- `scenario.txt`: live on the stand through HTTP and the database: S5 (409 "This was already allowed only in Alpha. Nothing was changed"), S1 (404 equal to a missing folder; a desk bound to Alpha still asks), S2 (400, no task), S6 (four distinct labels on the site and in `nightshift concierge settings`), and the base scenario (Alpha answered by its rule, Beta asks).
- `access.txt`: 16 pairs of requests by accounts `b` and `c` and with a foreign project id answer 404 exactly like a missing id, 6 anonymous 401, MCP of two other computers refused, the database hash is unchanged.
- `browser-checks.txt` and `browser/01`–`04`: MarkView Browser, 1199 px, Classic Dark and Classic Light: the rules of three projects named "Alpha" and one named "Everything on this computer", the filter by id, the open card following a rename without a reload, a reload in the middle, the link of the computer cut and restored (one attempt, succeeded), the task page saying "allowed, always, only in Alpha · oxz4" and "allowed once", account `c` gets Not found with no text of the owner, the console is empty.
- `secret-scan.txt`: no stand secret in the evidence.
- Cleanup: the stand is down, no `ns-p2-stand` container, ports 4420–4440 free, the temporary folders of the test runs are back to the count before the runs, the browser tab is on `about:blank`.

**Known limits**

- Phone width was not repeated: `osascript` could not reach the MarkView window in this session. This revision changes texts only; the 400 px and 659 px shots of `b65e01c00923` stand.
- A link cut longer than the 60 s lease ends the attempt as interrupted. This is the base product, seen during the browser check and recorded in `browser-checks.txt`; the answer and the rule were kept.
- Guests on a lent computer stay with F23 (P2.16); an excluded member stays with F07 (P2.13).
- **Merged and done (2026-12-31)**: PR #83 merged once into `main` at `3d80e8e017469faf60646c89d526e101521dda85` with the `Feature: always-allow-for-one-project` line; `main` contains `735e7b4` and `c916e48`. The full suite was repeated on `c916e48` before the merge: 358 of 358 (`~/nightshift-p2-stage1/evidence/F94/c916e48cce56/npm-test.txt`). No CI is configured for the repository. MarkView records `done`, verified completion, with the four criteria of REQ-001 ticked and no discrepancy. The guest scenario on a lent computer is carried to F23 (P2.16) and the excluded-member checks to F07 (P2.13), as the stage plan agreed.

### P2.07 · F79 · NightShift on Linux (2026-12-31)

Branch `feat/nightshift-on-windows-and-linux`. Scope of this step: the Linux part of the stage only. Windows (F112) stays out. Decisions of the supervisor (answer to the question of this step): the sandbox tool is the system `bubblewrap`, never installed by NightShift and never bypassed through Codex on Linux; when it is missing or cannot make a namespace the test is refused with instructions; the temporary folder of a test lives only in the isolated tmpfs; disposable containers are unprivileged, `seccomp=unconfined` is allowed only to prove `bwrap` under an ordinary user, `--privileged` is not allowed, no Docker socket, no data or folders of the Mac; checks that need real systemd are recorded as an environment blocker; no tokens are moved, no login is made, no money is spent, real agent turns on Linux are marked not verified; a full OS reboot is marked not verified.

| REQ-001 criterion | What changes | Test that fails first |
| --- | --- | --- |
| 1 The one line installs and pairs an empty Linux machine | Nothing in the installer changes except what 4 needs; proved on a clean Ubuntu 24.04 container against the stand | `installer.test` (existing, kept) + live run on `ns-f79-lx` |
| 2 A small fix with a real agent: worktree, test, diff | Test runs through the Linux sandbox; the diff reaches the site | end to end task through HTTP and executor with the Linux sandbox |
| 3 A test that reaches the network or writes outside its worktree fails | `executor/check.mjs` gets a Linux contour: `bwrap` with a read-only root, a writable worktree only, the `.git` link read-only, a private tmpfs for `/tmp`, no network, own process group. No `bwrap` or no namespace: the check is not run, exit 126 and the words say what to install. macOS Seatbelt stays | `test/check.test.mjs` (arguments of the contour, refusal, and where `bwrap` works the real run) |
| 4 After a reboot still paired, a waiting task starts | `service install` on Linux also turns on lingering for the user (no sudo; when refused it prints the exact `sudo loginctl enable-linger` line); `service uninstall` takes back only what install set | `installer.test` with fake `systemctl` and `loginctl` |
| 5 Computers shows the system and marks call capture, noticing calls and dictation unavailable | The executor reports `system` (name, distribution, arch, what is unavailable and why, the test sandbox) with its stats; the service stores a checked copy; the Computers page shows it as plain information, not an error | `test/system.test.mjs` (service and DOM) |

- [ ] Plan agreed by the supervisor (done, with the corrections above)
- [ ] Red first: `check.test`, `system.test`, `installer.test` additions fail on the unchanged code
- [ ] `executor/check.mjs`: Linux contour and safe refusal; Codex path stays for other systems
- [ ] `executor/system.mjs`, stats report, `server/agents.mjs` whitelist, Computers page
- [ ] `record watch on`, `record start`, dictation say "not available on Linux" instead of failing late
- [ ] `service install` lingering
- [ ] Full `npm test` on the Mac and on Linux (`ns-f79-lx`), `git diff --check`, `scripts/check-backlog.mjs`
- [ ] Live run: clean Ubuntu 24.04 container, one line, pairing, agents, small fix, sandbox refusals, restart of the executor, pairing kept, a waiting task starts
- [ ] MarkView Browser: both themes, narrow width, reload, link cut
- [ ] Evidence in `~/nightshift-p2-stage1/evidence/F79/<rev>/`, PR opened (not merged), MarkView `in-review`

#### Direct continuation · F79 verification

- [PR #84](https://github.com/t-boris/nightshift/pull/84) contains the Linux executor implementation. Product code revision `45d6b32`. The earlier Cockpit session remains paused. Acceptance used local fixtures and did not call a model provider.
- **REQ-001.1** — Ubuntu 24.04 served the install line over HTTP, installed the exact candidate, paired, started the user service and reported the detected agent fixture. Supplying the pairing code again on an empty installation was refused by the existing installer test.
- **REQ-001.2** — a local Codex protocol fixture changed a worktree, the Linux check passed, and the site received the real diff. Authenticated model turns on Linux were not tested.
- **REQ-001.3** — bubblewrap tests exercised writable worktree and private temporary space, denied network and writes outside the worktree, and checked the refusal when isolation could not be made.
- **REQ-001.4** — Ubuntu ran systemd as PID 1. The user service started before opening a login after a container restart, retained its device ID, dispatched the waiting task once, and returned the passing check and diff. The host kernel was not rebooted. The first live attempt caught quoted `WorkingDirectory=` being read as a non-absolute path. The corrected unit also passes `systemd-analyze --user verify`.
- **REQ-001.5** — Computers showed Ubuntu, bubblewrap and the three unavailable features without an error state. MarkView Browser retained the information on reload. Both classic themes fit a 400 px content section with neither tile overflowing.
- Full Ubuntu suite before the unit syntax correction: 385/386. The backup and restore test requires Docker for `pg_dump`; the Ubuntu test container had no Docker socket. The macOS backup and restore test passed. The exact final unit was tested directly in the systemd container, and the final focused Linux suite passed 25/25.
- Full macOS suite: 381 passed, 5 platform skips and 1 failure. The roles browser test was selecting a restart button without targeting the computer and the intended conversation. The scoped browser test passed in the roles suite, 28/28.
- MarkView criteria 1, 3 and 5 are checked. Criteria 2 and 4 remain open for an authenticated model turn and a native Linux reboot.

### P2.08 · F80 · Computer setup verification

| REQ-001 | Acceptance evidence |
| --- | --- |
| 1 · Repeat install | Installer test moves to the second exact Git revision, keeps the original computer ID and leaves the unused pairing code redeemable. It refuses to update an installation paired with another site. |
| 2 · Working folder | Computers shows the pending change while the executor is stopped. A queued new project repository is created in the confirmed folder after reconnect. The old folder remains selected if the new one is invalid. |
| 3 · Dependencies | A clean noninteractive test with neither Git nor Node gets platform-specific instructions before any checkout. With Homebrew and an interactive terminal, installing prerequisites requires one affirmative answer. No package manager on the owner's Mac was exercised. |
| 4 · Install panel | The product browser test checks that install and update behaviour is explained before Copy. The MarkView preview's Start at login option and working-folder form were exercised. |

Node 22 on product code `2b8f6ba`: macOS 47/47 for installer, projects and access, Ubuntu 31/31 for installer and projects. Evidence is in `~/nightshift-p2-stage1/evidence/F80/`. Tests used isolated accounts and local fixtures.

PR #86 merged at `859d513`. The complete Node 22 macOS suite passed with 387 tests and five platform skips. MarkView records F80 as Done.

### P2.09 · F87 · Output privacy verification

- Local Codex and a real worktree on the stand produced a synthetic environment token and a value from a marked file. The executor replaced both before storage. The API and the database event show the removal marker.
- A one-day policy expired a fixture event dated two days earlier. The task kept its successful result, actual change diff and a nonzero cost. The same controls removed the output on demand. Resending the original and conflicting event did not restore the text.
- The MarkView browser opened the preview, saved the one-day setting and exercised deletion. The preview displayed the removal marker and fit the viewport.
- The Node 22 suite for redaction, access, protocol and roles passed 53 of 53. The additional priced-attempt check passed with the four focused privacy tests. Logs are under `~/nightshift-p2-stage1/evidence/F87/`.

PR #87 merged at `10c730b`. MarkView records F87 as Done with all four acceptance criteria checked.

### P2.10 · F83 · Subscription limits verification

- A Codex protocol fixture reported a timed limit. The same plan binding held tasks on two computers, the owner got one inbox notice, and a task went to a Claude plan with the reason recorded. A Claude API-key binding was refused as an automatic fallback.
- When the simulated reset passed, the existing task resumed once on its plan. A separate API attempt had a measured cost and contributed nothing to the subscription's allocation. A Claude fixture reported a limit with an unknown reset time.
- Node 22 passed 46 targeted and regression tests. Additional checks on the integrated F87 revision covered plan limits and output privacy. The MarkView browser exercised payment assignment and limit clearing in the preview. Logs are under `~/nightshift-p2-stage1/evidence/F83/`.
- REQ-001 criteria 1–4 are checked. Criterion 5 stays open for real, authenticated provider signals. This verification called no inference provider.

### P2.11 · F05 · Project membership

- A one-use invitation joins an existing account or creates a new one. Members can invite another person, and concurrent attempts consume a link only once. The GitHub sign-in paths used a local OAuth fixture.
- Two owners attached clones of the same Git repository. A member started work through the logical repository on their own computer. The owner saw the result under the member's name. Work items, workflows, calls and per-member cost totals are visible within the shared project.
- The MarkView browser created a link, registered the invitee and opened the granted project. The second project stayed out of the list and its direct address returned Not found.
- Node 22 passed 58 targeted and integrated checks. Evidence is saved under `~/nightshift-p2-stage1/evidence/F05/`.
- REQ-001 is checked for the staged membership scenario. Shared mutations and device boundaries continue under F06, member removal voting under F07 and lending under F23. Named teams and overlapping grants remain in the Later scope.

PR #90 merged at `47598db`. MarkView records the Stage 2 membership card as Done. The Later requirements for named teams remain open.

### P2 Stage 1 · Release candidate verification

- All ten first-stage cards are merged and marked Done. The release candidate for that stage is `264e7d309e46a483d95437250f206df2caf6299d`, before the merge of Stage 2 membership. The candidate came from a clean checkout of main.
- Node 22 macOS full suite: 393 passed, five platform skips, zero failures. Ubuntu focused suite: 44 passed, zero failures. Compose verified the candidate revision, readiness and served web assets. The macOS build produced `NightShift.app` from the same checkout.
- Upgrade from the production source revision `3eb14aeba0295e1a32b174a638a588c53ca942e9` advanced the schema from 27 to 35 in an isolated PostgreSQL database. The restricted runtime role served both releases and could not create tables. A fixture project survived upgrade, rollback and re-upgrade.
- Production reported `3eb14ae` and ready. Cockpit remains paused at step 25 of 43 and its production confirmation is false. Production promotion and the installed Mac executor update remain pending.
- F79 requires an authenticated Linux agent turn and a native reboot. F83 requires an observed authenticated provider limit. The local protocol fixtures and container restart did not exercise those checks.
- Logs are under `~/nightshift-p2-stage1/evidence/release-264e7d3/`.

# One layout system for the site (2027-01-01)

Owner's words: "make a refactoring of UI layout for the app... Too confusing now, no system". Routes, API and libraries do not change.

What was confusing (read from every screen of a seeded stand at 1440 px):

- 7 unlabelled icons at the top, 14 in one unlabelled list in a project; Cockpit and Workflows had the same icon.
- The header of Overview repeated 8 entries of the left list. "Import GitHub issue" had four buttons on one screen; the project's name was written up to five times.
- Money in four places with four names (Usage, Limits and costs, AI Usage, Settings / Costs).
- Every screen had its own width, title and spacing. Create forms permanently filled the lists of Tasks, Work items and Workflows.

Rules of the new layout (`web/layout.js` holds the one list of places):

1. One door to a place. The top bar holds account-wide places, the left list holds the sections of the open project.
2. The name in the navigation is the title of the page and the breadcrumb.
3. Every page starts with the same head: title, one line on what it is for, its actions on the right.
4. One page width. A screen with a list keeps its "New" button in the head of the list; the form opens when asked for.
5. Overview summarises and leads to the sections; it does not repeat them.

Steps:

- [x] `web/layout.js`: places, groups of sections, `pageHead`; used by the site and the Mac window
- [x] Top bar with names, account menu, AI usage and Limits and costs behind one entry with tabs
- [x] Left list in groups with names, section menu on phones
- [x] Overview without repeated navigation, figures that lead to their section
- [x] Tasks, Work items, Workflows: create form on request
- [x] One width and one head on every page
- [x] Tests, screenshots at 1440, 1024 and 390 px, the Mac window

Review:

- One list of places (`web/layout.js`) feeds the left list, the breadcrumbs, page titles and the Mac window. `test/layout.test.mjs` opens every section and every account page and compares the title with that list.
- Overview lost its row of 11 icons, the second list of tasks and the second list of repositories. Team tasks moved to Agents. Its five figures are links now.
- Names are shown in the left list from 1100 px up; the owner's earlier choice (icons by default) stays one click away and is remembered. Fourteen icons without names were the main source of confusion.
- The Mac window had two ways back to the projects and put the opened work item under the list; both are corrected.
- Not changed: routes, API, data, the insides of X-Ray, Cockpit, E2E QA, Files and Deployments beyond their first heading.
- Seen and left alone: pale yellow "needs you" text in Classic Light; the queue as cards beside the details at 1024 px.

# The database stays inside its plan (2027-01-02)

The site stopped on 2 January: the database provider suspended the database after 6.66 GB of transfer in two days (the free plan allows 5 GB a month). The plan was changed the same day; this work removes the cause. Approved by the owner. Libraries and the database schema do not change.

What was measured: the row of a computer is about 23 KB, 19.5 KB of it descriptions of skills. It was read in full by every request of the computer (several a second), by every `/api/overview`, and by every look for work.

- [x] Skills are read by name only, except where a person or the computer asks for the list (`server/device-row.mjs`)
- [x] The look for work reads no computer while no task waits
- [x] Over WebSocket the executor waits to be told about X-Ray, QA, file and deployment work; it looks by itself every 30 s, and when a pause ends
- [x] A hidden page asks every 30 s, a failing site is asked less and less often (up to 30 s), a page that comes back into view is refreshed at once (`web/pace.js`, site and Mac window)
- [x] "The database has used up the allowance of its plan" instead of "The site failed while handling the request"
- [x] `test/egress.test.mjs` watches the rows that leave the database; four of its tests fail without the change

Left for a separate decision: the service still looks at the database every second while a computer is connected, so the database never sleeps and is billed around the clock.
