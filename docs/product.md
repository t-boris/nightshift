# NightShift from a developer's point of view

[Overview](../README.md) · [Worked example](example.md) · [Requirements](requirements.md) · [Architecture](design.md)

NightShift brings the work of building and maintaining software into a browser. One developer can be the analyst in a morning meeting, the designer comparing two screens, the operator directing eleven concurrent tasks and the person who fixes a difficult line of code. A team can divide those responsibilities differently on each project.

This guide describes the intended experience. The [first release](first-release.md) focuses on completing one feature from the original idea to a verified release. Later versions can deepen each activity. Names of screens are working names. The examples use fictitious people, projects and amounts.

## Choose where to start

The first release aims to give you [two free ways to start](architecture/engine.md#two-free-ways-to-use-nightshift).

- **Shared website.** Anyone can register. From a phone, Jo creates a project, records a requirement and starts a workflow without setting up a server. The first AI step waits until Jo connects a computer or an eligible teammate offers capacity.
- **Self-hosting.** Maya's team runs the open-source website and service at its own address. Everyone signs in there. The team keeps the service online overnight so Maya can use it from her phone with her laptop closed. The team needs no account on the shared website.

You can connect several computers to the same site. [Each computer pairs with one NightShift server](architecture/workers.md#one-nightshift-server-per-computer). You can offer that computer to several teams on the site and decide how much each team can use.

The project can track [the cost of operating the service](architecture/economics.md#the-cost-of-running-nightshift), AI subscriptions and hosting for the software it delivers separately.

Choose the site where the team wants to keep its history. The first release leaves [project migration](first-release.md#project-migration) out of scope. Linking the same Git repository on another site gives the new project access to authorized repository content. Past workflow runs, conversations and detailed costs stay on the original site.

## Start the day with the decisions only you can make

At 7:10 Maya opens **Since my last visit** on her phone. A test run finished, a colleague changed a requirement and an API task stopped overnight. The first card asks whether a regional manager may see another store's sales. It links to the client's words, the proposed rule, a counterexample, the work waiting for a decision, and what the team has spent. One tap opens the specific step in Cockpit. Maya can answer, ask for more evidence, change the plan or pause it.

All team computers are off. Maya compares two saved versions of the plan, reads the earlier answers and confirms that a manager may see only their own store. Her phone shows **Saved online · Awaiting Git**. The [full workflow history](architecture/storage.md#online-workflow-history) is available immediately. When an authorized computer connects, its local app syncs the accepted decision to the Project Repository. Maya can then follow the decision to the verified commit.

The dashboard also shows active agents, queue length, machines offered by colleagues, exhausted limits, completed work and costs by project. A machine owner can see occupancy without seeing a private conversation. A developer can inspect a permitted run without seeing a teammate's personal subscription invoice.

A portfolio may contain 500 projects. Search by repository, technology, client, team, name or tag. Save a selection or pin favorites. Filter by last visit, recent activity, archive status or items needing attention. Overnight work changes **recent activity**. Maya's **recently opened** list still reflects the projects she visited herself.

## Choose a project or choose an activity

Open one project, then pick an activity. Or open an activity first and select one, several or all eligible projects. A search for how different products handle access can start in Explore across the portfolio. Drilling into one implementation and returning restores the original selection. A bulk action shows which projects can proceed, which were excluded, and why. Each has its own budget.

| Activity | What stays in view |
| --- | --- |
| Discover | Interview, topic map, unresolved questions, competing answers and research costs |
| Define | Work items, requirements, sources, decisions, dependencies and acceptance criteria |
| Explore | X-Ray, code, documents, diagrams, evidence and unanswered questions |
| Design | Interactive prototype, proposed change, approved version and running interface |
| Develop | Concurrent runs, step graph, live sessions, changes, decisions and limits |
| Test | Scenarios, environments, roles, live execution, failures and retests |
| Deliver | Build checks, release candidate, approvals, target and observed outcome |
| Collaborate | Channels, meetings, client materials, feedback and pending approvals |
| Analyze | Usage, time, cost, quality, contribution and improvement proposals |

Suppose eight tasks belong to one project and three to another. Each row shows the goal, current stage, agent, machine, waiting time and reason for a stop. Opening the same project twice preserves independent panels, filters, drafts and discussions. Reviewing a mockup in one tab leaves the sessions in another running.

## Begin with a conversation

Maya can start a Discovery without a client, title, repository or decision to build. An assistant on a connected computer asks one question at a time. The topic map records the current thread, confirmed choices, open questions, deferred topics, rejected options and areas still unexplored. Maya can spend a week on economics, switch machines and assistants, and return to the unfinished design conversation. The assistant points to the particular questions that remain unanswered.

An idea study examines the audience and alternatives. A client interview produces scenarios and possible features. Technical research tests feasibility and looks for existing solutions. Business research estimates effort and uncertainty. Run these independently or combine them in a workflow. Preserve the history and costs if the result becomes a proposal, joins an existing project, starts a new one or returns to the archive.

On a call the store owner says, “Each manager should only see their own store.” A colleague remembers a different answer. Both statements stay attached to their sources until an authorized person settles the scope. The assistant's interpretation remains a suggestion.

## Talk to teammates inside NightShift

When Lee asks whether hiding another store in the report selector is enough, Jo replies in the F17 thread, “What happens if I open a saved link to the other store's report?” Both messages are saved even with every agent computer off. The team keeps talking. A participant can catch up from a phone, search by feature, reply to Lee or start a call in the same discussion.

When a permitted computer connects, the team assistant compares the thread with the approved role rule. It suggests a direct API test. Maya confirms it as AC3. Weeks later, anyone with the right access can follow the test to [the messages, decision and cost of the analysis](example.md#the-team-discusses-a-direct-link).

[Team channels, project channels, direct messages and discussions on individual items](architecture/collaboration.md#team-communication-inside-nightshift) each have an audience and a searchable history. Participants see which parts AI has reviewed. It can collect action items quietly, respond to a mention or flag a contradiction during the exchange. A private discussion stays within its audience even when the participants work on the same project.

## Bring the client into the right part of the conversation

Maya can [upload a recording, use an external call or host a NightShift meeting](architecture/collaboration.md#three-ways-to-bring-a-conversation-into-nightshift). She can review an earlier interview by jumping from a proposed requirement to the exact passage. During a supported external call or a built-in audio or video meeting, live analysis can surface a question while the client is still there to answer it.

A project discussion, a private message and a meeting have different audiences. In a channel, an assistant can quietly extract decisions, respond to a mention or actively flag contradictions. During a meeting, one assistant follows the conversation, a second checks the architecture and a third drafts two screens. Participants can see the shared transcript and ask their own assistants private questions.

Maya shares one panel. The client sees a store list and comments on a row. Maya sees a private warning that an API check is missing. She chooses which answer to bring into the meeting. Afterward the portal contains the agreed summary, open questions, actions and selected materials. A client can also receive a single expiring link. Approval always identifies the exact version shown, even when the link follows the latest version. [Meeting and client controls](architecture/collaboration.md)

If every eligible computer goes offline, Maya can continue the browser meeting and save a decision by hand. The meeting shows how far the transcript and assistants got and [when the project will delete the unfinished recording](architecture/storage.md#when-transcription-is-unfinished). Maya can bring a computer online before that deadline. If the recording expires first, she sees which passages remain untranscribed and can still open her decision.

As soon as the final transcript is saved successfully, NightShift [deletes the meeting audio and video](architecture/storage.md#delete-meeting-recordings-after-transcription). Maya can still follow a requirement to the speaker's words at minute 12. She can correct the text and see which revision informed the decision. Playing back the deleted recording is impossible. If she uploaded a file, her original file stays on her device.

## Make the project fit the work

A developer may belong to several teams. One project can have individual contributors and multiple teams. A personal project needs no team. People start as peers in the democratic template and may choose different rights for finance, publication, operation or acceptance. A team policy cannot volunteer another person's machine.

Each team can choose [how new members join](architecture/orders.md#admitting-a-team-member). The default requires unanimous approval. Lee invites Sam, who accepts. Lee and Jo approve. Until Maya approves too, Sam has no access through the team. Once admitted, Sam shares the same remaining capacity as everyone else and can work on projects that grant the necessary rights.

For the retail project, the team chooses an epic, features, user stories and tasks. A different project might have only features, bugs and research, or custom types. The outcome “compare branches without merging spreadsheets” can live on the epic. The requirement, prototype, architecture, checks, run history and subsequent defects meet on the feature card.

One central Git repository holds the engineering documentation and connects the API, web and mobile repositories. A decision can apply to all three. A developer can import a particular Jira issue without moving an entire backlog. [Project structure and integrations](architecture/orders.md)

## Understand what already exists

When Maya [connects an existing application](architecture/orders.md#connect-an-existing-project), she can compare the current version, a period she selects and all available history. Each option shows the expected time, model usage and cost before she chooses. She starts with the current version. Later she asks why the store rule changed. NightShift shows what it could learn from older revisions and how much extra work that would take. Maya can narrow the search to the reporting API and one Jira epic.

Maya asks where the report checks store access. X-Ray follows a screen to an API call and from the endpoint to the authorization component. Each edge can be inspected in code, a contract or build evidence. Where the evidence ends, the map shows an open question. A directory tree is available as a separate view.

There are three ways to see the interface. A prototype lets the client try navigation before implementation. A Feature Preview defines the proposed change and, when approved, the relevant acceptance criteria. UI Studio runs the real application with controlled data. Maya compares old, approved and implemented screens at the same width, including empty, loading, error and denied states. [Explore and design](architecture/exploration.md)

## Send a task to the right computer

The first version targets macOS, Windows and Linux. On each system the local app can run [with a desktop menu or in headless mode](architecture/workers.md#desktop-and-headless-operation). Maya can leave a dedicated server running without a graphical session, close her laptop and use her phone to assign tests, check progress and change the resources she offers the team.

A developer working alone can pin compilation to a workstation and run tests on a laptop, or let NightShift choose within limits. An agent can use a remote model when permitted. A project can require all inference to stay on local hardware.

Lee's team uses an internal review agent. Lee can [write an adapter](architecture/agent-adapters.md#create-and-connect-an-adapter), test it on a sample change and enable it on one computer. If Lee offers that capability to the team, Maya can select it for reviews from her phone. The agent reports a token total for each session. Maya sees why it can review a change but cannot take a task that requires exact per-request accounting.

A colleague can offer a particular agent, model, time window and fraction of an eligible quota. Another can offer builds only. The browser shows which combinations qualify and how long each might take. A person without a subscription can initiate authorized work without receiving anyone else's credentials. An unavailable or prohibited combination stays unavailable. [Machines and delegation](architecture/workers.md)

Maya and Lee already work together on the same GitHub repositories. From her phone, Maya chooses [what the app may do on her behalf](architecture/workers.md#delegation-by-project-workflow-and-action) for each project, workflow and action. For Retail, she allows branch creation and checkpoint pushes. She approves opening pull requests once when she starts the feature workflow. That workflow cannot merge or publish a release. In the release workflow, she wants to see the exact build before approving publication.

When Maya sends a coding task to Lee's workstation, the local app downloads a fresh copy of the selected branch from GitHub. Lee can keep editing a different branch in a personal checkout. Once the app confirms that Maya's changes are on the task branch, it [removes the temporary workspace](architecture/workers.md#workspace-cleanup) and verifies that cleanup succeeded.

Lee assigns 30% of a workstation's capacity to the team. Maya, Lee and Jo share that single allowance. Each can submit eligible work on equal terms. Lee cannot reserve part of the team's share for Jo or exclude Maya.

Lee also enables [idle capacity sharing](architecture/routing.md#lending-idle-machine-capacity). Overnight the team can use the unused part of Lee's remaining 70%. When Lee starts a local build in the morning, the workstation automatically takes back the capacity the build needs. The original 30% stays available to the team. The dashboard shows the regular share, temporary use and any work waiting to resume.

Lee can [split a subscription across teams](architecture/routing.md#one-subscription-across-several-teams), keeping 50% for personal work and giving Retail 25%, Atlas 15% and Studio 10%. Lee allows Retail and Atlas to use each other's surplus. Studio keeps its own share. The teams share capacity without seeing each other's work.

Atlas has 40 uncommitted units left. Its queue, scheduled jobs and usual activity suggest it will need 20 before reset. Lee protects another 10 for unexpected Atlas work. That leaves [10 units available to Retail](architecture/routing.md#forecasting-a-teams-surplus). A new Atlas job can reduce that offer before Retail uses it.

For a different subscription Lee enables [sharing before reset](architecture/routing.md#sharing-unused-quota-before-reset) for the final two hours and keeps 10% of the full allowance. If 40% remains and nothing else is reserved, the selected team can use up to 30% of the full allowance on queued work. The temporary offer expires at reset.

By default, [the queue](architecture/routing.md#default-team-queue) gives urgent tasks precedence and rotates among team members at the same priority. Maya submits 100 routine tasks. While her first task is running, Jo adds one at the same priority. Jo gets the next compatible slot. An urgent fix can go first, and Jo keeps the next routine turn.

The queue shows [who set a task's priority](architecture/routing.md#who-sets-task-priority). A workflow rule can flag an outage as urgent. A local agent can spot a deadline at risk because five tasks depend on one fix. By default, it can raise the fix's priority within the limits set by the workflow. The team can also [ask for recommendations only or turn off AI prioritization](architecture/workflows.md#ai-and-task-priority). If Maya learns the deadline has moved and manually lowers the priority, her choice holds even if the agent's assessment arrives later.

At night all eligible computers are off. Maya opens yesterday's report on her phone, filters by model and starts a workflow to investigate the cost of retries. The service compares two periods using stored measurements. Maya sees the numbers immediately. The next step, “Explain the increase with AI,” shows **Queued · Waiting for an eligible agent**. Maya closes the browser.

In the morning a teammate's authorized computer connects while Maya's laptop is still off. The service rechecks the assignment and dispatches the waiting step automatically when its turn comes. Maya returns to the same run, with queue time and model usage shown separately. [How queued steps resume](architecture/engine.md#starting-a-run-without-a-computer)

Maya starts an investigation from a local terminal, closes its window and continues the managed conversation from her phone. She turns the result into a bug. An external editor can also change files directly. Those edits appear in the project, but the history and token use of an unrelated process may be unknown. [Sessions and MCP](architecture/agent-adapters.md)

## Let the process change without losing control

A feature may stay **In development** through planning, two implementation runs and a repair. Its lifecycle describes the permitted transitions. An execution workflow describes what people and tools do. The local planning agent adapts reusable blocks to the specific problem. The service checks the proposed plan against permissions, budgets, dependencies and required evidence.

In Cockpit the API, web and QA branches start together once they agree on a contract. A Supervisor watching the API branch spots a browser-only restriction. It can advise, request a correction, block a controlled operation or ask Maya. It has a purpose, limited context and a separate cost. A reminder, a validation result and a technically enforced restriction have different effects.

The local agent [reassesses complexity and risk](architecture/workflows.md#assessing-complexity-and-risk) when the API test exposes another store's sales. Maya knows the service already has a reusable access check. She lowers the estimated difficulty of the repair. The risk of exposing sales data remains high, so the workflow still requires an independent review. Cockpit shows the original estimate, Maya's correction and the updated cost and schedule.

Maya asks to see both screens before further API changes. The plan shows what can continue, what must wait and which estimates have changed. If a machine disappears, the next executor may resume from the last published checkpoint under the configured recovery policy. Unpublished edits on the missing disk remain unavailable. [Workflows and supervision](architecture/workflows.md)

The local app [automatically saves changes](architecture/workflows.md#automatic-checkpoints) to the task branch on GitHub after each meaningful stage, before a handoff and before an orderly stop. For long tasks, Maya can set an interval to save progress during a stage. Cockpit shows the last confirmed save and any changes still waiting to reach GitHub.

Maya cancels a task after two commits. The app saves the remaining changes to the same branch and verifies the result before removing the temporary copy from Lee's computer. A week later Maya chooses **Restore** and continues from the saved commit on her own desktop. Only [Cancel and discard changes](architecture/workflows.md#stop-cancel-and-restore) requests removal of the task's work.

## Prove the result and keep its history

A manager sees only one store. The test also requests a different store through the API. A correct-looking screen can still fail that second check. QA records the role, data, attempted steps, actual response and affected criterion. A confirmed defect gets a reproducible case, a fix and a retest. The case can become a permanent regression check.

Maya can leave a documentation fix running overnight. Her [workflow](architecture/workflows.md#review-before-merge) lets the implementing agent handle a typo without a separate AI review. A refactoring may need another agent. A one-line change to store access may need a different model because a mistake could expose sales figures. The team can set these rules by complexity, risk and cost.

In [Automatic mode](architecture/workflows.md#who-decides-to-merge), the project default, a local agent decides whether to merge. If the agent approves, the local app has merge rights and all required checks and reviews pass, Maya can wake up to a merged change. Cockpit shows which review rule applied, what the reviewer found and how much the review cost.

The team can set **Conditional** for bug fixes that must meet a specific list of conditions and **Manual** for changes to public contracts that need a person's approval. All three modes use [squash merge](architecture/workflows.md#how-git-records-the-result) by default. The main branch gets one commit describing the result. Maya can still inspect every checkpoint on the working branch.

Delivery depends on the project. One team hands off a reviewed pull request. Another deploys and checks the observed release at its destination. A software factory may contract for hosting, support and an independent export. A rollback restores the old service while the proposed change stays open. [Quality](architecture/quality.md) · [Delivery](architecture/hosting.md)

## Find out what one accepted feature cost

The project header shows model requests, tokens, API-equivalent value and estimated actual AI expense. Maya can expand a number by activity, feature, attempt, agent or model. She can also start from a computer and a time interval to find the work, its result and who supplied the resource. A failed attempt and an observing agent both appear.

The estimate before launch, the amount reserved, the cost measured so far and the updated forecast answer different questions. A subscription shared by two computers enters expenses once. Human attention, infrastructure and other costs enter the full project calculation separately. A project may have its own customer price. [Reproduce the figures](architecture/pricing.md)

Lee also uses a USD 100 subscription outside NightShift. Provider statistics initially link USD 80 to NightShift. Retail and Atlas each made 100 requests, but Retail used a more expensive model for half of them. Their [API-equivalent values](architecture/economics.md#project-shares-by-api-equivalent) are USD 30 and USD 20. Retail therefore accounts for 60% of the USD 80, or USD 48. Atlas accounts for the other USD 32.

Lee estimates that outside work accounts for USD 15. The remaining USD 5 stays unallocated until more evidence arrives. Once the provider confirms exactly 10% outside use, NightShift automatically recalculates the split and notifies Lee. Lee can compare the original estimate with the updated figures. Maya sees Retail's revised USD 54 expense without seeing Lee's private activity. [Follow the invoice through each update](architecture/economics.md#one-subscription-as-evidence-arrives).

## Decide which improvements can run automatically

Maya sets priorities and acceptable trade-offs for cost, time and quality at the project level and adjusts them for individual workflows. In an [illustrative comparison](architecture/improvement.md#one-change-two-decisions), a change cuts the cost of an accepted result from USD 50 to USD 40. Median delivery time rises from 30 to 33 minutes. The observed regression rate stays the same. Overnight maintenance can afford the extra three minutes. Urgent repairs need to get faster, so Maya sees why the same change misses that goal.

For a recurring type of repair, Maya wants to know whether adding a Supervisor saves more rework than it costs. The service groups comparable runs. A local analyst examines failures, compares a Supervisor with a simpler contract check and shows the cost and results of each approach.

NightShift [chooses how to test the change](architecture/improvement.md#choose-how-to-test-an-improvement) based on risk, experiment cost and expected savings. Maya can see why a replay of past tasks is sufficient in one case and why another needs a small live trial. In the [worked estimate](architecture/improvement.md#is-the-experiment-worth-running), a USD 180 experiment could leave USD 300 in savings over 90 days. With too few future tasks, the same experiment would cost more than it could save.

Maya can [combine three budget limits](architecture/improvement.md#budget-for-workflow-improvements) for Retail. She sets a monthly amount, a share of development spending and a share of the savings expected from each experiment. If the savings forecast falls after the replay, she sees why the trial paused, how much the replay cost and how much more the trial would need.

Maya can accept the contract check for this version of Quick Fix. She can also consider a separate rule allowing similar changes in the future. [Project settings and the permissions template](architecture/improvement.md#who-can-authorize-automatic-changes) determine who can authorize that rule. In Retail, for example, Maya sees “1 of 2 approvals” until another eligible participant agrees. She can then follow a limited trial, compare costs and defects, and see why NightShift kept or reversed the change.

## Reuse the knowledge behind the code

When a second project appears, NightShift offers to enable Sharing. A personal library can sit alongside several team libraries. With permission, a local agent looks for recurring solutions and suggests candidates. Maya selects a store-access principle, a diagram and regression tests. The client transcript, store names and sales data stay behind.

For an [Exclusive project](architecture/reuse.md#one-way-sharing-for-exclusive-projects), sharing works in one direction. Maya can bring in a rule and its tests from the team library, adapt them and receive later fixes. Her changes, findings and test results stay inside the project, even if she owns the library.

If Maya [switches Retail to Exclusive](architecture/reuse.md#switching-an-existing-project-to-exclusive) after publishing two versions of a rule, both versions remain available under the same terms. A new team can still adopt either one. A third version waiting in the publication queue stays private.

A Python team can reuse the access contract and regression tests from a Node.js solution while implementing the code in its own stack. NightShift compares the cost of adapting and testing the materials with the cost of starting from scratch. The team can trace each imported part to its source and check later fixes against the version it uses. [Shared packages](architecture/reuse.md#one-result-several-contributors)

**The useful test a month later** is whether Maya can explain, from the running product, who requested a restriction, why it was chosen, what implements it, what verifies it, what it cost and what can safely be used again. [Walk through the records](example.md).
