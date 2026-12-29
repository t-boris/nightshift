# Connected computers and delegated work

[Architecture](../design.md) · [Agents and sessions](agent-adapters.md) · [Scheduling](routing.md) · [State and recovery](storage.md)

A computer belongs to a person. Connecting it makes it available to that person within the configured scope. Offering capacity to a project or team is a separate, revocable decision. A resource offer, project membership and permission to publish materials are independent.

An owner makes a team offer to the whole team. Its scope and limits apply equally to all current members, including people who contribute no machines or subscriptions. The offer has no individual allowlist, exclusions, personal quotas or preferred users. Membership and project rights are checked separately when assigning work. An offer does not grant access to private projects or credentials.

## One NightShift server per computer

Each computer running agents pairs with one NightShift service, either the shared website or one self-hosted installation. This rule applies to the whole computer across Desktop and Headless modes. The local app keeps one pairing and provides no switch between saved servers.

Maya connects a laptop and a workstation to her team's server. The workstation can serve both Retail and Atlas on that server, each within its own limits. Even if both queues are empty and Maya enables [idle sharing](routing.md#lending-idle-machine-capacity), the shared website cannot assign work to that workstation. Maya can still open either website in her browser.

Show the paired service address in the local app. If a second site requests enrollment, decline the request and leave the existing pairing, offers and active tasks intact. A lost connection, pause, restart or change of mode preserves the pairing. Reconnect to the same service and reconcile outstanding work before accepting new assignments.

## Desktop and headless operation

The [first release](../first-release.md#run-on-a-workstation-or-a-server) targets macOS, Windows and Linux. Each operating system needs both modes. A person owns the installation in either mode and decides what the machine can do for each project or team.

| Mode | How the owner connects and manages the machine | What must be available |
| --- | --- | --- |
| Desktop | Link the installation from the menu bar or system tray. Use the menu or website to select projects, configure tools, inspect usage and manage offers. | A local menu for status, managed terminals, meeting controls and pausing or withdrawing capacity. Closing the menu leaves active work alone. |
| Headless | Start the local app without a graphical session. Complete enrollment in a browser on another device. Manage projects, tasks, agents and resource limits from the website. | A way to enroll, check status and disconnect without a local display. Eligible work continues after the setup terminal and browser close. |

### Connect a server from a phone

The following enrollment flow is a proposal. Lee starts the app on a dedicated server and selects the [shared website or the team's own service address](engine.md#two-free-ways-to-use-nightshift). The terminal displays the address and a short-lived pairing request. Lee opens that site on a phone, checks the site and machine identities and confirms the request. The server appears in Lee's personal list on that site. No team capacity has been offered yet.

Lee gives Retail one review slot, a designated workspace and a locally hosted model. Maya starts a review from her phone with her laptop off. Lee's server runs the adapter and model. The service tracks the queue, decisions and usage. A second review waits for the slot. Lee can inspect the load and pause new work without seeing Maya's private conversation.

If Lee tightens a limit while the server is offline, the service immediately applies the restriction to new assignments and shows the local change as pending. On reconnect, the app reconciles previous attempts and confirms current limits before accepting work. A remote request to increase capacity beyond a local limit leaves that limit in force. See [withdrawal and failure](#withdrawal-and-failure).

### Check the actual execution environment

Report the operating system, version, mode and capabilities available to the running app. Test [agent adapters](agent-adapters.md#prove-capabilities-before-selection), tools, devices and isolation in that environment. A desktop test alone cannot establish unattended operation. If a tool needs an interactive sign-in or graphical session, explain the missing condition and keep that step off the headless machine until the requirement is met. Other eligible steps can continue.

## What the owner controls

Both modes enforce the same project rights, local limits, delegation rules, isolation requirements, usage accounting and cleanup obligations.

1. Link the installation to an account with a short-lived enrollment request. Issue a revocable machine identity. Keep provider sign-in material on the authorized machine.
2. Discover installed runtimes, build tools and devices. Let the owner add and test [custom agent adapters](agent-adapters.md#create-and-connect-an-adapter) and approve each capability. Report version, verified limits, isolation level, load, free space and last contact. The service can request a qualification run on a disposable project.
3. Define local limits and offers. Display the capacity available to each team or project after applying stricter project, machine, account and adapter constraints.
4. Allow a pause for new work, a controlled drain or immediate withdrawal. Record pending stops and residual work. Disconnecting the agent's terminal window has none of these effects.

| Control | Example offer |
| --- | --- |
| Team and purpose | The Retail team can implement and test on approved projects. Another team can build only. |
| Machine resources | A designated root, 40 GB of workspace, four CPU cores, 8 GB RAM and no GPU |
| [Idle capacity sharing](routing.md#lending-idle-machine-capacity) | The owner can opt in per machine to lend spare capacity to the team and reclaim it automatically when needed. |
| Time and concurrency | Two agents, one build, one test environment, weekdays 18:00–23:00 in the owner's time zone |
| AI and network | One approved runtime, named model variants, allowed endpoints and a project allocation from one account pool |
| [Team allocations](routing.md#one-subscription-across-several-teams) | Keep a personal share, set a percentage and protected reserve per team, and choose which teams may use each other's forecast surplus. |
| [Unused subscription quota](routing.md#sharing-unused-quota-before-reset) | Enable sharing for one subscription, choose the team, set the time before reset and protect a personal reserve. |
| Data boundary | Synthetic fixtures, one repository set, no production secrets and no unrestricted network access |
| Recovery | Checkpoint before ordinary preemption, no automatic transfer to a different machine |

A second machine can have a different operating system and toolchain while drawing on the same subscription. A separately hosted local model also needs a reservation for its inference device. A permitted task may be pinned to a specific machine. Explain the reason for waiting if that machine becomes unavailable.

## Three people with two subscriptions

| Participant | What they authorize | What remains private |
| --- | --- | --- |
| Maya, initiator | Work on Retail using her project rights and a grant for branches and pull requests | Other repositories, personal messages and unrelated issues |
| Lee, owner of computer L | One isolated coding slot and some capacity on an eligible AI account | Personal home folder, credentials, unrelated workspaces and reserved capacity |
| Jo, owner of computer J | Independent review and test runs under a separate eligible account | Other projects, personal quota and administrative controls |

Maya, Lee and Jo work on the same team and already have access to the project's GitHub repositories. Maya may have no AI subscription and no active computer. She still needs a way to authorize each external operation. Lee's consent to run an agent cannot authorize Git activity in Maya's name. Permission to run a model on another person's behalf must also be supported by the specific provider, account and invocation mode. Unverified combinations stay disabled. Possible alternatives include approved local inference, eligible team access or a pending request for a different resource.

## Delegation by project, workflow and action

The initiator can decide what a local app may do on their behalf for each action in each project and workflow. A project defines the permitted scope. Within that scope, a person can save a rule for an action across the project or choose a different rule for a particular workflow. A workflow inherits the project setting for actions it leaves unspecified. A nested workflow cannot expand its parent's authority.

The following example shows Maya's settings for Retail. **Allow** uses prior authorization, **Ask at launch** covers the listed operations for one run, **Ask each time** pauses for the specific operation, and **Forbid** excludes it from the delegation. The values are examples. A different project has its own settings.

| Action | Project setting | Implement a feature | Publish a release |
| --- | --- | --- | --- |
| Read the selected repository | Allow | Allow | Allow |
| Create a task branch | Allow | Allow | Forbid |
| Push to the task branch | Allow | Allow | Forbid |
| Open a pull request | Ask at launch | Ask at launch | Forbid |
| Merge a pull request | Ask each time | Forbid | Forbid |
| Publish a release | Ask each time | Forbid | Ask each time |

Maya starts the feature workflow on her phone while her own laptop is off. She sees the two repositories and approves opening pull requests for this run. Lee's authorized computer can create the task branches and push checkpoints without interrupting her again. The feature workflow stops at the pull requests. Publishing the resulting build requires a separate decision in the release workflow.

**Effective permission.** Apply the initiator's choice within project restrictions, workflow rules, the machine offer, the person's actual external rights and the adapter's capabilities. A prohibition or mandatory approval still applies even if another setting says Allow. The [merge decision mode](workflows.md#who-decides-to-merge) decides who judges readiness. A decision to merge still requires permission to execute it. A shared machine provides no substitute identity.

**What the phone shows.** Before launch, list the actions already authorized, those requiring a decision and any blocked operations with their reasons. For an approval, identify the project, workflow, task, action, executor and target, including the relevant revision or release artifact. Show the duration and scope of the grant. A person can decline or revoke it. Record the effective rule, answer, actor and outcome in the [workflow history](storage.md#online-workflow-history).

**When circumstances change.** A saved rule describes intent. Each local operation still needs valid, scoped authority. Recheck it after a queue delay, task transfer or change of plan, revision or target. An approval for one release cannot authorize a different build. When a required grant is missing, report which operation is blocked and let independent work continue. If every eligible computer is off, record the answer and queue the local operation.

## A delegated run

1. The service records the initiator, beneficiary, operator if different, project, task, required data, proposed computer, AI route and budget. For work on a teammate's computer, confirm that both people belong to the team working on the project and already have access to each required GitHub repository. Check the machine offer and applicable project restrictions. Sharing subscription quota across teams never grants repository access.
2. Resolve the [delegation settings](#delegation-by-project-workflow-and-action) before checkout. Establish a limited grant for the initiator's external identity. Bind it to the named worker, attempt, project, workflow, repositories, operations and expiration. A valid previously authorized mechanism may work while the initiator's computer is offline. If none is available, ask for authorization or wait.
3. The local app verifies the command and grants again. It creates a fresh, isolated workspace for the task and clones the required repositories directly from GitHub. For new work, resolve the current revision of the selected branch at checkout and record its commit ID. For recovery or review of a specific version, check out the exact published checkpoint or candidate. Leave the owner's checkout, branch and uncommitted edits untouched.
4. The agent uses an authorized AI route controlled by the resource owner. Keep secrets out of prompts, logs, repository files, command payloads and the browser. Return allowed events, evidence references and usage. A grant for creating a branch or pull request grants no merge rights.
5. Local adapters perform GitHub and Jira actions under the initiator's delegated authority. Record the initiating person and the actual credential principal separately if an integration acts as an app. Publish authorized changes to the task branch and confirm the remote commit IDs. For review or test work, confirm delivery of the required report or evidence. Finish with [workspace cleanup](#workspace-cleanup).

Automated schedules also identify a responsible principal, a purpose and a beneficiary. If an operator takes over a run, record who changed the plan. Recheck rights before the next action.

## What isolation must cover

A separate path makes cleanup easier. Running untrusted build scripts also requires enforceable process, filesystem, secret, device and network boundaries. Keep the owner's agent credentials behind the approved adapter. Limit access to other checkouts, shared caches, environment variables, sockets, other people's sessions and host configuration. Isolate ports, databases and test accounts for concurrent tasks. If these controls cannot be demonstrated for a tool, exclude it from delegated work.

Even when both teammates can read the code, private conversations, credentials and unrelated projects remain separate. Apply any project restrictions on machines and data classes. Sensitive work may require a dedicated host or the initiator's own computer.

## Workspace cleanup

The temporary clone belongs to the delegated task. Keep it available while its steps are using it. Closing a browser or terminal leaves the task running. After completion, cancellation, failure or handoff, the local app is responsible for cleanup.

1. Stop the task's processes and reconcile outstanding writes. Apply the [checkpoint and cancellation rules](workflows.md#stop-cancel-and-restore). Ordinary cancellation preserves the remote task branch. Verify that required results are available at their authorized destination before deleting the only local copy. A lost push acknowledgment calls for checking the remote branch. Never use expired or revoked authority for a final push.
2. Release temporary grants and remove the task's clone, Git metadata, build outputs, temporary files, private caches, local logs, test data and disposable environments. Limit removal to resources created for this task. Preserve the owner's files, installed agents, unrelated sessions and the team's published work.
3. Verify removal and report the cleanup outcome separately from the task result. Keep permitted usage records and references to published results in the project history. The next delegated task starts in a new workspace.

If the computer goes offline, show cleanup as pending and retry on reconnect. If an unpublished result needs recovery, isolate the workspace and flag the unresolved result. Once resolved, complete cleanup and verify it before reuse. A failed cleanup must remain visible.

## Withdrawal and failure

| Event | Required behavior |
| --- | --- |
| Owner needs borrowed capacity or switches off idle sharing | Stop new assignments to the recalled slots, release them safely and preserve the regular team offer. |
| Owner withdraws an offer | Stop new assignments, invalidate outstanding authority for further actions, request stop and report acknowledged, running or unknown. A revoked grant cannot be used for a final push. |
| Link lost | The local app stops new privileged actions when authority cannot be confirmed. Limit ongoing work to its authorized bounds. Retain unsettled receipts. |
| Guest removed from project | Recheck local and online access, terminate affected grants and mark outstanding external effects for reconciliation. |
| Cleanup fails | Quarantine the workspace or machine for shared work. Show what could remain and require verified cleanup before reuse. |
| Old worker reconnects | Accept verifiable usage. Only a current attempt may advance the plan. Reconcile possible external writes before reassignment. |

Revocation cannot undo an already completed write or guarantee immediate termination on a disconnected host. The ability of each integration to issue and revoke a limited grant while the initiator's machine is off remains an [engineering question](../decisions.md#engineering-decisions).
