# Lessons

## Explain the technology of every part before writing code

The owner asked how the platform would be built, and later still did not know what the local application on the Mac was written in: a table row saying "a separate Node process" did not answer it.

Rule: before implementation, list each component with its technology. For anything the owner will run, say in plain words what it is (command-line program, window, menu bar app), what it is written in and what was deliberately not used.

## Show what a phase leaves out before building it

The owner asked for "all of P0" and expected a configurable menu bar app, accounts, a profile, several agents and a resources view. The backlog puts most of that in P1 and P2, and the plan listed exclusions in one line after work had started.

Rule: before implementing a phase, describe what the owner will see and do, and what they will not get yet. Confirm that this matches their picture.

## Keep MarkView issue status current

The owner had to ask for the P0 cards to be closed: all eleven still showed `backlog` after the work was built and verified.

Rule: attach the session and move a card to `in-progress` when work on it starts, and request `done` as soon as it is verified. MarkView records `done` only for implementation that is on the default branch, so say at delivery time that a commit is needed to close the cards. Report what MarkView accepted and what it refused.

## Name the feature in the commit and the pull request

MarkView refused `done` after the merge because nothing tied the work to the cards. It finds delivered work by a line `Feature: <slug>` in the commit message or the pull request description.

- Read `markview_guide` topic `process` before the first commit of a feature, not after a refusal.
- Put one `Feature: <slug>` line per card in every commit message and pull request description.
- Branch names follow `feat/<feature-slug>`.
- Data read from outside (prices, model lists, limits) goes stale. Ship it with a visible way to refresh it, showing what would change before it is applied.

## A working page is not a finished interface

The Cockpit passed every functional check and the owner could not bear to use it: a plain unstyled document. The owner wants it to look and feel like MarkView, a development environment.

- For anything the owner will look at, design is part of done. Use MarkView as the reference: dense type, theme palettes, panes, tabs, status bar, backdrops.
- Look at screenshots of every view before reporting a user interface as ready.

## Show who is working, not only what was submitted

The owner found the site "very unclear": tasks and notifications existed, but nothing showed which computers were running which agents, and there was no way to talk to them.

- Start a screen from the things the owner thinks about (computers, the agents on them), not from the records the system keeps.
- Whatever can be watched should also be answerable in the same place.

## A test that names every option hides the defaults

The concierge tests always passed the agent. The first run with real agents showed that a follow-up without one switched the conversation to Codex and lost its memory.

- Test a follow-up with as few fields as the interface may send.
- Run new agent behaviour once with the real agents before release.

## A stand-in agent cannot prove that a setting reached the real one

The permission mode never reached Claude Code: a function named `permission` shadowed the parameter, and every test
passed. Only a run with the real agent showed it.

- A setting passed to an external program gets a test that reads what the program was started with.
- Ask for the mode and models when a new way of running an agent is designed, not after the owner asks.

## An operations view is a control surface, not a form

The Computers view was built as a list with text buttons ("Start concierge", "Write to concierge") and the owner could
not tell what it did. For anything the owner watches and steers: show everything at once (computers, their agents,
numbers), use icons with titles, and draw a mockup for the owner before building.

## A wrapper must not share the name of the thing it wraps

The wrapper around the microphone button was called `mic`, the button itself `ib mic`. One stylesheet rule hit both, and
the icons in every message field sat crooked. The test passed because it only checked that recording worked.

- Give a wrapper its own name (`voice`), never the name of its child.
- For a new icon button, measure in a real browser that the icon sits at the same offset in its square as every other one.

## A role that looks after the whole machine is not sandboxed to a folder

The concierge ran in Auto, which keeps Codex inside its working folder, so it asked about `ps` and `du` all day and the
card said "ask" although it worked in Auto. The owner had already switched full access on at the computer itself.

- Choose the default of a role from what it is for: a concierge looks after the computer, so it gets full access where
  the owner allowed it there, and asks everywhere else.
- A card shows what the agent really does, never a fallback word that may be wrong.
- "Start again" asks for what the launch asked for, not for what the list happened to show.

## "Open it" means the whole screen

The agent's terminal opened in a narrow drawer beside the cards, and the owner said "open it on the whole screen
already". What the owner opens to read or talk to takes the whole screen, with an icon and Escape to go back. Speaking
from a card must not move the owner away from the overview.

## Deleting is the owner's call, and it hides rather than erases

Stopped agents piled up on the list. The owner did not want them removed automatically, only a way to delete one or all
of the stopped ones. Log and costs stay (they are the valuable part), so deleting takes the conversation off the list.

## Every icon is clicked once in a real browser before a screen is called done

The delete icon on an agent card called `api()` inside a function that never took `api` from the page helpers: it threw
"Can't find variable: api" and the owner found it first. The earlier check pressed the computer's delete-all icon, which
lives in a function that does have `api`, and the per-card icon was only looked at. Rules: a new icon gets a real click
and a look at the result (the list changed, no error) for each place it is drawn, cards and toolbars alike; in the web
modules call helpers as `ui.api(...)`, never through a per-function destructuring that can be forgotten.

## A guarantee that protects the owner is enforced where the request is read, not by a field one agent fills

The first version of project managers kept network requests and new roots away from the manager by looking at
`detail.network` and `detail.grantRoot`. Only Codex sets those: Claude Code and ACP agents always send null, so a
`curl … | sh` of the default agent would have been put to the manager. A review by someone who had not written it found
it. Rules: when a rule says "never X", test it with the exact request shapes every adapter produces, not with values
made up for the test; read the command itself; and do the cross-computer work of a feature (telling the manager,
applying its decision) outside the ingest transaction, in an order of locks that ingest also uses.

## A stage is finished when it has run with the real agents, not with the fake ones

Stage 4 was released, tests green, and the plan still said "not checked with real agents". The owner asked to finish the
stage before testing. Running it took one script and about a minute of real Claude Code, and it showed what the fakes
cannot: Claude Code allows read-only commands itself, asks a question before a download, and a manager reads a file in
its folder to answer. Rule: when a feature depends on how an agent behaves, run it once with the real agent before
calling it done and before handing it to the owner; a fake proves the plumbing only.

## Page code that builds lists is run in a real browser with an empty list, a full list and a changed one

The project page passed `node --check` and still failed three times in the browser: `spare.length && el(...)` left the
number 0 where a node belonged, the native `replaceChildren(a, list.map(...))` writes an array as the text
"[object HTMLOptionElement]" (only the page's own `el(...)` flattens arrays), and `replaceChildren(false)` printed the
word "false". The first one was caught only because the stand's console errors were read. Rules: write
`cond ? el(...) : null` and spread arrays (`...list.map(...)`) when calling DOM methods directly; the screenshot stand
reports `console.error` as well as uncaught exceptions; every section is opened once with nothing in it and once with
something in it before it is called done. A stand that has a real agent installed will start the real agent: choose
the agent explicitly in scripts.

## Plan a wave from the people and computers that will really use it

The first refresh of P2 was planned "for one person first, teams last, Windows and Linux after the wave". The owner
then described the real case: three people, each with several computers (Macs, Windows, Linux, a Windows server), and
GitHub for everything. Half of the order turned over.

- Before ordering a backlog, ask who will use the product next, on which computers and with which tools, and walk
  through their first week as one of them.
- A platform the users already own is a requirement, not a later extension.
- When the team already uses a tool for something (GitHub for issues, reviews, checks), build on it and read its
  state; do not rebuild it beside it.

## Name things the way the owner says them, and show a place once

The owner's remark on the project workspace: the left list repeated the top bar (Tasks, Discovery, Costs), Discovery
looked the same inside and outside a project, "space" was a strange word for what is one call, and words were used
where icons would do.

- When a screen can be reached from two places (top bar and project list), decide which one owns it; the other hides
  its button or opens the same thing in context. Never ship two doors to one room.
- A thing inside a project and the same kind of thing outside it answer different questions (what happened in this
  project / what is not in a project yet). Give them different pages.
- Use the owner's word for a thing (call, meeting, note), not the data model's word (space). Keep the table name; change
  the label.
- A repeated action or section is an icon with a name on hover and focus; words are for the open list.

## A form field is filled with the format its input wants, and a state class carries a prefix

The browser pass found two quiet bugs that no unit test touched. The edit form filled `<input type="time">` with the
display text ("03:00 PM"), the browser dropped it as invalid, and saving then cleared the call's start time. And the
calendar state classes `.note` and `.planned` met older global rules of the same name and painted calendar dots with
the wrong box. Rules: a field gets the machine format (`HH:MM`, `YYYY-MM-DD`), never the display string; a form with
two linked fields refuses a half-filled pair instead of clearing both; state classes in a new widget are prefixed
(`is-planned`), and the pass opens the edit form, saves it and checks the record did not change by accident.

## A test that fails now and then is a bug report: find the cause, do not rerun it

During the Calls stage the full suite failed twice in a row on different tests (`projects`, `voice`, then four in
`manager`), and each passed when run alone. Calling that "load" would have been wrong, and the owner said so: it has to be
fixed either way. The causes were real, and all were in the product:

- Twenty "deadlock detected" errors in the Postgres log of the test database, all on `UPDATE device SET next_command_seq`.
  Cancelling a task, messaging it and answering a request locked the task or the request first and wrote a command for the
  computer last; an ingest and the managers' tick lock the computer first. Two crossing transactions wait for each other.
  The owner would have seen a 503 on a click.
- A voice run that failed on a piece of a session that was given up threw away the nudge that arrived during it, and that
  nudge was the one that told the computer to erase the sound.
- A repository sync read its list before its awaits, so a repository removed meanwhile was posted again and stayed.

Rules: when a test fails once and passes alone, find out why before anything else: run it several times under CPU load
(`sh -c 'while :; do :; done'` in a few processes), turn on the service log (`NIGHTSHIFT_TEST_LOG=1`) and read the Postgres
log (`docker logs ns-web-db | grep -A12 "deadlock detected"` names the statements). Keep one lock order for every writer
(computer, then task or repository, then request) and say it where the lock is taken (`appendCommand`). Prove an order fix
with a deterministic test (hold the first lock, start the writer, probe the later rows with `FOR UPDATE NOWAIT`), not with
a stress run alone. A loop that repeats "when something came meanwhile" must keep repeating after an error.

## "Passed ten times under load" is not "fixed": reproduce the failure first, then show the fix removes it

The voice test failed in a full run after I had written a fix for it and run it ten times under load without a failure. The
fix covered a real but different gap (a failed run lost the repeat). The actual cause was one level up: the service sent no
message when the list of pending sessions became empty, so a computer that had already taken the sound never learned to
erase it. The test passed or failed by whether the computer happened to ask just before or just after the delete.

Rules: a flaky test is explained only when I can make it fail on purpose, deterministically, in a test of its own that fails
on the old code and passes on the new (here: a scripted device holds the socket, the only session is discarded, a `voice`
frame is expected). Until then the card stays open and the claim is "suspected". Read both ends of a message exchange: when
the receiver "does not do X", check that the sender ever tells it to. A change notice that is skipped when the new state is
empty is a bug of the same kind in every channel; ask "what is sent when the last item goes?".

## A change notice that is sent when the service sees a change is not enough: the receiver must also look by itself

The voice test failed again after the "empty list" fix (BUG-009), only in a full run, and only when the machine was busy.
A debug line on both ends showed the real order: the service looks at its sessions every 100 ms and nudges only for a
change it saw. A session opened and discarded between two looks is never seen, but the computer, nudged late for an
unrelated change, looked in between and created the folder for it. Nobody ever told it to forget that folder. A restart
or a reconnect had the same hole: the computer does not look when it connects.

Rules: a notice from the sender is an optimisation, never the only way a receiver learns a state. The receiver keeps its
own duty: look once after every connection, and keep looking while it holds anything that someone else may withdraw.
To catch a timing bug, add a debug line at both ends and keep the run that fails: the cause was visible in one failing
log and invisible in thirty passing ones. Do not narrow the run with a name filter: the other tests are part of the
condition (the same file with only four tests never failed). Number of passes proves little; a drop from 3 of 12 to 0 of
30 on the same load, together with a log that shows the mechanism, does.

## A page of settings starts nothing, and a vague remark is read from the page itself (2026-12-30)

The owner said that the settings of a project must be settings: nothing there may start a task, and "running now" and
"task" must go. Neither label was on the Settings page. What was there: a Start menu with "New task" in the header, and on
the Computers page a "New task" button and a count of working agents. I found them only by opening both pages in the
headless browser and reading what a person sees.

Rules: a page that configures (Settings, Computers of a project) holds no launcher of work and no live state of agents;
work starts from the pages that work, and live state lives in Agents and Tasks. When a remark names labels that are not in
the code, open the page the owner most likely means and look at it before changing anything, then say in the report which
page was read and how. Check every page of a section, not only the one just edited: the same launcher was repeated in the
shared header.

## A reported error that does not reproduce (2026-12-30)

The owner saw "Service unreachable. Showing the last saved view" inside Calls of a project and it went away after a page
reload. The server answered fine and logged no failed request. The message is shown for every error that has no HTTP
status, so a script error and a lost connection look the same. Order of work for such a report: server logs with status
filters first (`vercel logs --status-code 5xx --since 2h`), then the same release in a separate git worktree with data of
the same shape as the owner's (read-only SQL on the real database), then say plainly that it did not reproduce. The
message should say what failed; that change needs the owner's approval, so it is proposed and not made.

## One control for editing, and every object has its whole life (2026-12-30)

The owner found an "Edit <step>" button for every step and, at the same time, no way to delete a workflow, unpublish it
or delete a call. A button repeated for every item hides what is missing from the object itself.

Rules: an object that is edited has one Edit control on the object, and the parts are edited by pointing at them in that
mode. Before a screen with an object is finished, list its life (create, change, publish, take out of use, delete, export,
import) and check that each step has a control and a rule for what happens to what depends on it (runs, work items, files
on a computer). Deleting is two presses and is refused while the object is in use.

## A background process outlives its owner unless it is told to end with it

- Pattern: a helper program started by the daemon (the microphone watcher) and a timer started inside a class kept the test process alive,
  and an orphaned helper stayed running after the daemon was killed.
- Rules: a helper ends when its parent changes (`getppid`), timers of a helper are `unref`ed, a periodic task is not restarted once the daemon
  is stopping, and a test that hangs is looked at with `ps` before the code is blamed. Never run two test processes at once: they share
  database names and one deletes the other's database.
- Also: on macOS `sed -i` takes the next argument as a suffix. Use python or `sed -i ''` for edits.

## A test that runs a command in this process must not block the process

- Pattern: an installer test called `spawnSync` for the launcher while the service under test ran in the same Node process. The service
  could not answer the command, so the command saw "no site" and the test failed for a reason that looked like a product bug.
- Rule: in a test where the service lives in the process, every child process is started with `spawn` and awaited, never with `spawnSync`.
- Also: a test that pins an exact response (`deepEqual` of `/api/version`) has to be updated in the same change that adds a field to it.
  When one failed test leaves a server open, `node --test` does not exit: look for the first `not ok`, not for the hang.


## A plan written in the morning is stale by the evening when stages ship the same day

The first refresh of P2 called the installer, live transcripts and project workflows future work; all three were
released within hours, and the site's top level changed under the texts. It also wrote "nobody launches on another
person's computer", my own assumption, where the owner wanted the opposite.

- Before refreshing a backlog, read the releases since it was written (`tasks/todo.md`, `git log`) and check every
  card's first stage against the code, with file references.
- A restriction that shapes the whole product (who may use whose resources) is the owner's decision: ask it, do not
  write it into cards as a fact.
- Name screens as they are in the current design, and check the names against `web/` before writing them.


## A signal that only reaches the site is no signal for the person at the computer

- Pattern: the call watcher noticed a Google Meet call and asked the owner on the site and by push. The owner sat at the
  Mac, saw nothing, and wrote "it does not detect at all". The code worked; the owner was never told where they were.
- Rule: when a thing happens on the owner's computer and needs their answer, tell them there first (menu, note on the
  screen), and let them answer there. The site and the push are additional places, not the only ones.
- Also: ask for the evidence before the cause. The log, the production row and the process list showed in a minute that
  detection worked and two helpers leaked; guessing at the detector would have fixed nothing.

## Name the failed part; one sentence for every failure hides the cause

- Pattern: "Service unreachable" was shown for a lost network, a timeout, a slow database and even a mistake of the page.
- Rule: a message about a failure names the part (site, database, time limit, schema, page). Keep the vocabulary of causes
  small and the same in the service, the executor and the page, and never put a host, a query or a driver message in it.
- A new web module must be added to the map of served files (`COCKPIT` in `server/app.mjs`): an imported but unserved
  module leaves the whole page blank. `test/outage.test.mjs` fetches every module that `web/app.js` imports.

## Open pages in the MarkView browser, not in Chrome

- Pattern: I opened GitHub, Google Cloud and a local preview in Chrome; the owner asked why (2026-12-30).
- Rule: every web page (the app under development, a provider's settings, a preview) is opened with the
  `markview-browser` tools. Chrome only when the owner asks for it.

## A provider already knows the name and the address

- Pattern: the invitation form put name, email and password above "Create with Google", as if all were needed.
- Rule: ask only for what the chosen way in needs. The invitation stands above both ways; the provider buttons come
  next and need nothing else; name, email and password belong only to the password way.

## A screenshot in the MarkView browser is taken in the owner's window, and the window is put back (2026-12-30)

- Pattern: the acceptance stand needed PNG at phone width. I walked the whole accessibility tree of the MarkView window
  (`entire contents`) to find a browser tab; with a page open that took minutes and stalled the app. The window is shared
  by every open project, and while MarkView was not the front app it had no window to address at all. The owner wrote
  "check in this window".
- Rules: bring the nightshift window to the front (`markview_focus_window`), select the project tab and the browser tab
  with a targeted walk that skips web content (`~/nightshift-p2-stage1/stand/tab.applescript`), check
  `visibilityState === 'visible'`, then take the shot. Save the window's position and size before narrowing it and
  restore them while MarkView is still in front; verify the restored numbers. The window does not go below 900 px
  (page 659 px): say the reached width, never "phone".

## The window helper acts on the front window: put nightshift in front before saving or narrowing it (2026-12-30)

- Pattern: in F86 `window.sh save` and `narrow 900` acted on "window 1" of MarkView, which was another project's
  window at that moment. That window was narrowed and its geometry saved in place of the nightshift one. Each `narrow`
  also leaves a 15-minute restore timer behind.
- Rules: before `save`, read the name of window 1 and go on only if it is "nightshift — MarkView". After the pass,
  restore, compare the sizes of every MarkView window with the ones noted at the start, and stop the restore timers of
  your own `narrow` calls.

## A function that callers use inside their transaction must not open its own (2026-12-30)

- Pattern: F86 made `projects.create` atomic by wrapping it in `transaction(pool, …)`. `discovery.startProject` called
  it with the client of its own transaction, so a pool-level transaction ran inside a client and the request answered 503.
- Rule: split such a function into `insertX(db, …)` (does the work on the client it is given) and `x(pool, …)`
  (opens the transaction and calls `insertX`), as `insertTask`/`submitTask` already do. Callers inside a transaction
  use `insertX`. Before wrapping a function in a transaction, grep for its callers.

## Check that a start which is refused also ends (2026-12-30)

- Pattern: F86 made the service refuse to start with a route that declares no access. The test saw the refusal, but the
  channel had already started its timers, so the test process never ended and the suite would hang instead of failing.
  Found only by adding such a route by hand during the acceptance.
- Rule: a check that refuses to start must run before anything that keeps the process alive (timers, sockets, servers),
  and its test must assert that the process ends by itself, not only that the error was raised.

## Strip undeclared fields at the router boundary and guard upserts with owner checks (2026-12-30)

- Pattern: the F86 independent review and security review caught two structural holes that a self-referential route
  walker could not detect: `PATCH /api/items/:item` read an undeclared `body.removeCriterion`, and `PUT /api/push`
  was marked `own` while its `ON CONFLICT (endpoint) DO UPDATE SET account_id = EXCLUDED.account_id` could reassign
  another account's push subscription. Also, async body reading after `requireDevice` opened a revocation race window.
- Rules: pass only explicitly declared `body`/`fields` and `query`/`queryFields` from the router to handlers (stripping
  undeclared keys) and refuse ID-like names in plain fields; every `ON CONFLICT (...) DO UPDATE` on a shared key must
  include a `WHERE table.account_id = EXCLUDED.account_id` ownership predicate; serialize device-revocation checks with
  `FOR SHARE`/`FOR UPDATE` row locks inside the protected transaction; and require an explicit actor on mutating helpers
  like `cancelTask` so automatic background paths never default to attributing work to a person.

## Test independent navigation in two browsing contexts and measure phone layouts (2026-12-30)

- Open two different projects before reloading either one. Then open the same project in both, enter different drafts and filters, and traverse browser history in only one tab. A shared last-project key fails the first check. A shared per-project draft fails the second.
- A wide window can hide split digits and clipped project names. The MarkView right panel splitter allowed a 400 px browser viewport on this Mac. Record the original panel state and restore it after the run. Compare document scroll width against client width, allowing for the vertical scrollbar. Check actual text line boxes for numeric values in both themes.

## Multi-query detail reads need a repeatable-read snapshot, and SPA routes need authoritative parents and non-blanking transitions (2026-12-30)

- Pattern: `GET /api/tasks/:task` ran separate `pool.query` calls at PostgreSQL `READ COMMITTED`, so a concurrent executor completion committed between the `task` query and the `attempt` query produced a torn response (`status: "running"` with `attempt.result` already populated, `BUG-016`). In F33 review, resolving parent projects from active `overview.repositories` broke historical links after a repository was withdrawn, blanking `#stage` to `"Opening…"` on every click dropped focus and scroll position, and visually inspecting high-resolution PNGs caught a stretched double-boxed `#waiting-page`, a WebKit focus ring on static `[tabindex="-1"]` headings, and a collapsed mobile `<hr>` specificity bug.
- Rules: multi-query detail readers that must present a consistent state use one `REPEATABLE READ READ ONLY` transaction snapshot (`readSnapshot`) on a single client; detail responses carry their authoritative `project_id` directly so removed repos and revoked computers never turn valid links into 404; in-app route transitions keep `#stage` visible and preserve focus/scroll instead of blanking the screen; and always visually inspect full-resolution PNG screenshots in both themes and both widths before merging (and when switching tabs in MarkView with multiple windows, target the GUI process PID and use `Window -> nightshift — MarkView` + the `Go Down` tab menu).

## Preserve Git identity, local execution authority and the exact revision separately (F89)

- A Git address groups clones within one project and account. Keep the clone ID for local permission, worktree and delivery history. During migration, group only proven origins. Treat unrelated folders that happen to share a name as separate repositories.
- Serialize a waiting-task move and dispatch on the task row. After the lock is acquired, reread the current clone and its computer before changing the assignment. Test concurrent acceptance with the original link returning, then count both attempts and agent turns.
- Require the exact commit when a workflow step depends on a change. A matching Git address and machine labels alone do not prove the commit is available. Exercise the waiting state and the successful execution after the appropriate clone reports the commit.
- When an authorship test supplies a synthetic branch head, isolate it from the executor's scheduled branch reports and queue dispatch. A passing request must prove who queued the change without racing real execution. When an async action removes the focused button, keep focus on an element with a stable identity across subsequent polling.

## Guard PostgreSQL BEFORE INSERT triggers on upserts, compute whole-pool scheduling state, and filter queues before LIMIT (2026-12-31)

- Pattern: `INSERT ... ON CONFLICT (id) DO UPDATE` fires `BEFORE INSERT` triggers before conflict detection with default `NULL` columns, which created stray `project_repository` rows with `project_id = NULL` on every periodic repository sync (`Н5`). In the scheduler, applying `LIMIT 50` before filtering unreachable `'any'` tasks allowed 50 tasks with an unavailable label to starve every runnable task behind them (`З5`), while writing per-computer agent refusals onto `'any'` tasks hid paused eligible computers (`З4`). In the UI, `Settings › Computers` filtered `summary.repositories` instead of `summary.projectRepositories`, showing every computer's clones on every card.
- Rules: guard `BEFORE INSERT` triggers that allocate parent rows with `IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM table WHERE id = NEW.id) THEN RETURN NEW; END IF;` and let `BEFORE UPDATE` handle real changes; move logical foreign links by logical parent (not only the last-updated child row); pre-filter pool-routed (`'any'`) tasks in SQL before `LIMIT` and compute whole-pool waiting reasons across all eligible clones for both list and detail endpoints; never overwrite a known `git_address` with `NULL` on unreadable origin; and whenever a UI list moves to a grouped projection (`projectRepositories`), audit every caller (`Settings › Computers`, project cards, left nav, link selectors) so counts and per-computer filters stay consistent.

### F82 · Record what the provider actually started

- Save requested settings with the task or published run and store launch settings from the adapter's start notification, keeping per-field provenance (`agent` vs `requested` vs `default`) explicit. Claude Code resolved `haiku` to `claude-haiku-5-5` and Codex reported `gpt-6-luna` plus `approvalPolicy`/`sandbox` from `thread/start`. Keep those observations distinct from editor inputs and CLI stand-ins.
- Keep agent-specific settings (`model`, `skills`) keyed by agent (`agents: { [id]: { ... } }`) in shared project defaults and multi-agent workflow steps so one CLI's values never leak onto another CLI. On follow-up agent switches, preserve explicit task `permission` (never silently escalate) and reset agent-specific fields to the new agent's defaults.
- Check advertised capabilities before dispatch, bypass skill caches (`fresh: true`) before blocking a launch, and force capability re-reporting (`always: true, fresh: true`) before emitting `launch_blocked` so a stale server never re-dispatches a blocked attempt in a loop. Include `iteration` in workflow step `requestKey` whenever a step can run across repair loops.
- Export new workflow schema versions (`version: 2`) only when the new feature's fields are actually present, and render an explicit vertical pre-import disclosure card (without inheriting horizontal flex utility classes like `.note`) before importing files that request `Full access`.
- Wrap each acceptance run in its own temporary directory and verify cleanup after execution (`fs.rmSync`), using a distinct shell variable for its exit code so zsh's read-only `status` cannot interrupt cleanup.

### F115 · Keep the role, the operation and the computer policy separate

- Resolve role content once for a task or run. A follow-up can reuse a thread only when the role revision and purpose still match. Check the actual first input and the resumed input independently. Keep the response grammar in executor code and verify it with an empty editable prompt.
- Keep original request fields for idempotent replay. Rebuilding a request from today's role defaults or even the resolved settings from yesterday changes its hash. Test the Resend button after a reset.
- Test imports into a populated project. Both copies of Tester can be version 1, and the personal library may contain a third. Show the scope, distinguish copies and expose inherited defaults when reopening the editor.
- Run the full suite on a stable checkout. A browser worker can load a half-written module during an edit. For reconnect tests, distinguish waiting for the next heartbeat from waiting for the late report. For sequential repository requests, test each deadline and the order. Isolate test-only push approvals from the live dispatcher with a transaction so the assertions observe the real delivery.
- Empirical CLI resume behavior beats assumptions (2026-12-31): Claude Code's `--system-prompt-snapshot` preserves `--append-system-prompt` across `--resume` only until conversation compaction. Re-passing `--append-system-prompt=${systemPrompt}` on Claude resume (using `=` to avoid leading-hyphen option parsing ambiguity) and `developerInstructions` on Codex `thread/resume` verified count=`1` (no duplication) on real Claude Code `2.1.352` and Codex `0.180.0` while guaranteeing role prompts and immutable `fixedRules` survive compaction.
- Inherit, never copy, role defaults in reusable forms: merging a selected role's defaults into the form's `inherited` layer (instead of writing them into explicit `settings` controls) keeps explicit step/task overrides separate, preserves them when switching to "No role", and lets future edits to a role's defaults flow into saved workflow steps. Always strip empty/null clears (`stripClears: true`) on default-layer settings like roles so saving a role with blank skills never wipes project defaults.
- Persist every independent review and security review report to disk under `~/nightshift-p2-stage1/evidence/<card>/` in addition to returning it in `complete_step`, because accumulated `priorResults` can be truncated past 131 KB in later steps.
- Check a policy at every point where its subject can change, not only where it is first set (2026-12-31, F115 security review S3–S5): a manager's project folders were checked at launch but not when the conversation continued with another agent or when a queued command was handed out. Ask the same question again at continuation and at dispatch, from one shared function. A parser that decides something (a review verdict) accepts exactly one answer: several answers decide nothing.
- Show what really runs, not what was asked (S4, S6): a card's mode comes from the attempt's reported launch, then from the settings the next command will carry. Read-only rules are shown by the way a role runs, never by which starter it came from, so a custom role shows the same blocks the executor appends.
- Text an owner wrote is not passed on a command line: any local process listing shows it. Write it to a 0600 file in a 0700 folder made with `mkdtemp`, pass the path, remove the folder when the child ends and on `process.exit`, and prove the removal on success, resume, error and cancel. Verify the CLI flag with the real CLI before relying on it.
- A native `select` ignores `min-height` and padding in WebKit (the MarkView browser), but it stretches with a grid row or a flex line. Size the row, not the control, and measure the rendered heights of neighbours in the live browser: the DOM harness has no layout.
- When Accessibility is not granted to `osascript`, the MarkView window cannot be narrowed and the site refuses framing (`frame-ancestors 'none'`). Pages built on container queries can still be checked at 400 px by constraining their container. Record the method and that `@media` phone rules were not re-run, instead of writing that the phone width was checked.

### F94 · Keep the scope of an approval stable

- Capture the project when dispatch chooses the workspace. A folder may move between the question and the owner's answer. Check the same snapshot at both points and derive the grant from the stored request.
- A narrower rule must be unrecognizable as a global rule to an older service. Test rollback with a real old grant after narrowing it, and verify which actor answered in both projects.
- In WebKit, a vertical scrollbar can make the content area narrower than 100vw. Measure panel edges against clientWidth, and check target sizes with the inbox open over settings in both themes.
- Scope automation to the form being submitted. A page can have distinct permission fields for a follow-up and a new task. Check the recorded launch and answered_by before counting a success as evidence of a permission decision.
- Keep new schema-dependent grants in a separate nullable column (`device.project_rules`) rather than mixing new object shapes into a legacy JSON array (`device.allow_rules`), so a rolled-back release renders clean entries, never fails validation on edits, and preserves all new-feature data across rollback and re-upgrade.
- Never call `path.resolve` on a candidate path before inspecting symlinks on disk: lexical resolution collapses `symlink/..` before walking the symlink target. Walk paths component by component with `lstatSync`/`readlinkSync` in POSIX order so existing symlinks, dangling symlinks, parent directory symlinks, and `symlink/..` escapes are all caught.
- When `web/inbox.js` `sync()` caches rendered approval cards by ID alone, already-rendered `#inbox-list` and `#toasts` cards never drop stale `"Only in …"` buttons after a project rename or deletion until reload; track a metadata signature (`revision`, `always`, `ruleProject`, `routed_to`, `manager_note`) and replace changed cards in place.
- Keep desktop app rule lists (`desktop/ui/app.js` via `GET /api/executor/limits`) updated alongside `web/computers.js` when rule shapes change, and query only project names referenced by that device's rules so unrelated project names are never exposed to a computer.
- One attempt has one project, decided once (2026-12-31, F94 security review S1–S4). Every place that asks "whose rule or whose manager is this" reads the snapshot on the attempt, and a second reading of the present state may only take authority away. When two sources disagree (the task's project and its clone, a manager and a call, a desk with a project) the attempt has no project and the owner decides.
- A success that repeats an earlier answer must compare everything that was asked, not only the decision (S5). Store what was really granted next to the decision, written by the service only, and answer a different request with 409 that names the saved one. Records older than the field claim nothing.
- A name is not an identity in a list a person chooses from (S6). Build the labels in one place on the service, make them unique against each other and against the fixed entries of the same list, and test a project named exactly like another one's label.
- On the stand, a link cut for a browser check must stay well under the 60 s lease: wait for "offline" and restore at once. A longer cut ends the attempt and looks like a defect of the card.

### P2 Stage 1 · Qualification without provider quota

- A local protocol fixture proves how NightShift handles a limit and a timed retry. Count a provider limit only when it was observed on the authenticated agent. Restarting a container with systemd proves process startup and pairing recovery in that environment. Keep the native reboot check open.
- Rehearse the exact database upgrade and rollback with the old production revision and the new candidate against disposable records. Check readiness, applied migrations and runtime grants in both directions before considering production.

### Wave 1 · Candidate build

- A compile check is not a build of the app (BUG-018). `cargo check` and 121 tests passed through three steps while `tauri build` failed at once: the app's asset folder held a generated `node_modules`, which Tauri refuses. For a change under `desktop/`, run `npm run build` in `desktop` from a clean checkout before calling it done.
- A build step that generates files must also remove what an earlier revision generated. A checkout that built once keeps the old file, and a clean checkout does not show it, so check both a clean and a used checkout.
- Whatever only the build tool checks (folder names, import paths of generated files) gets a fast test of its own, so the failure shows in the shards and not only in the macOS job.
- A service that answers `ready` with the right revision is not a site that loads (BUG-019). The Docker image lacked nine files the page imports, `/api/health` and `/api/version` were fine, and the page stayed on "Opening…". Open the stand's page in a browser and see the first screen before calling a stand usable. A release check follows everything the page loads: subfolders, parent folders, icons and the manifest, not only `./name.js` imports.
- Run the whole suite in a pristine checkout before a candidate leaves a step (BUG-020, BUG-021). Three steps ran only the tests of the files they touched and passed. The full run found a lint that fails on a Wave 1 file and a test that needs a generated folder. The second one passed locally only because an earlier test file in the same process had made the folder; CI runs the files in four shards, so the file order of a laptop run proves nothing. Repeat the run of the shard that holds a new test, in a fresh checkout that has only had `npm ci`.
- A test helper that is kinder than the platform hides the bug it exists to catch. The DOM harness skipped null and undefined in append and replaceChildren, a browser draws them as text, and the GitHub import card showed "null" on the site with every test green. A lint that reads call sites cannot see a value that is null only at run time; assert on the rendered text as well.
- Code that generates a folder other processes read must never remove it. `rm -rf` then copy is a race for every second process; write only what changed, by rename, and remove only what is no longer wanted.

### Running costs

- What is asked every second is part of the design, not a detail. One wide JSON column in the row that every request of a computer reads was most of the database traffic and took the site down through the provider's monthly allowance. Name the columns of a query that runs on a timer, and test what leaves the database (`test/egress.test.mjs`).
- Before a release, look at the allowance that is left with the database provider. Health checks are green until the moment the provider stops the database.
