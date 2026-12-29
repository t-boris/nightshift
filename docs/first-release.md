# The first NightShift release

[Product guide](product.md) · [Requirements](requirements.md) · [Worked example](example.md) · [Acceptance exercise](architecture/validation.md#first-release-acceptance)

**Decision D07.** The [MarkView backlog](backlog.md) defines two earlier milestones. First, the [local MVP](backlog.md#mvp-acceptance) runs one task with a real agent. Next, the [personal platform](backlog.md#development-acceptance) lets one person develop NightShift using NightShift with several agents, locally or on Vercel. This page describes the subsequent full release exercise in F78. Follow a feature from idea to verified release, explain its behavior, inspect the tests and find out what the work cost.

## Choose a free service

Run the feature exercise on [both free options](architecture/engine.md#two-free-ways-to-use-nightshift).

1. **Shared NightShift website.** Register from a browser without supplying payment details or setting up a server. Create a project and connect a computer or use an eligible team offer.
2. **Self-hosting.** Run the open-source service at an independent address. Create the project and enroll a computer without contacting the shared website or registering there.

On each site, verify that the workflow advances to the first local step while agent computers are off and resumes when capacity returns. Keep [operating expenses](architecture/economics.md#the-cost-of-running-nightshift) separate from AI usage. See [NS-24C and NS-24D](requirements.md#quality-economics-and-feedback) and [V45 and V46](architecture/validation.md#cross-cutting-acceptance-exercises).

### Project migration

The first release excludes moving a NightShift project between the shared website and a self-hosted installation in either direction. Each exercise starts with its own project. A team can still [connect an existing Git repository](architecture/orders.md#connect-an-existing-project), [resume a task on another computer](architecture/workflows.md#stop-cancel-and-restore) or [restore the same installation from backup](architecture/storage.md#test-restoration-by-data-class).

## One feature through the whole cycle

The proposed demonstration uses [Retail feature F17](example.md). A store manager can read one store's sales. The owner can compare all stores. A manager who requests another store's report directly must receive no sales data. This last case tests whether the implementation enforces the decision beyond the screen.

| Stage | What the team does | Evidence that carries forward | Related requirements |
| --- | --- | --- | --- |
| Discovery | Resolve two conflicting accounts of who can compare stores. Defer the regional role. | The approved rule, source and open question from D8 | NS-09A, NS-04B |
| Requirements and design | Trace the screen to the API, identify the missing proof of server enforcement and agree on Preview P3. | The affected components, decision, accepted version and three observable criteria | NS-12A, NS-13A, NS-13B |
| Planning | Start the workflow from a phone. Set limits, identify who can act and have a local agent estimate risk and cost. | Plan P1, budget, required checks and grants | NS-14A, NS-15A, NS-15C, NS-23B |
| Implementation | Have an authorized computer create task branches, change the code and publish checkpoints. | Starting revisions, responsible people, attempts and recoverable commits | NS-17A, NS-17D, NS-18D, NS-18E |
| Test and repair | Reproduce the cross-store failure. Ask Maya to review the proposed fix. Apply P2 and rerun the role tests. | Failed evidence, decision, revised forecast, regression test and passing results | NS-15B, NS-16A, NS-20A, NS-20B |
| Review and release | Review the final revisions, merge under project policy, verify the combined build and authorize delivery to the chosen target. | Review, merged revisions, build identity, release authority and observed behavior at the destination | NS-17E, NS-17F, NS-17G, NS-21B |
| Follow-up | Explain a manager's denied request from the delivered version. Estimate regional access separately. | A trace back to D8 and a cost breakdown for the original feature | NS-22A, NS-30A, NS-30B |

## What every stage must preserve

- **Who did the work.** Record the initiator, project, machine owner and AI account separately, even when one person fills every role. A team member without a subscription can use an eligible offer. Owners can revoke it. Equal access, priority and rotation govern the [shared queue](architecture/routing.md#default-team-queue). See [NS-18A, NS-18B, NS-19A and NS-19B](requirements.md#running-and-sharing-work).
- **Where work runs.** The running service records answers and applies workflow rules even when all agent computers are off. AI and project operations wait for an eligible local app. The developer can inspect the blocker and [saved history](architecture/storage.md#online-workflow-history). The queued step starts automatically when eligible and due. See [NS-05A, NS-08C and NS-08D](requirements.md#execution-boundary-and-data).
- **What it cost.** Record each action from Discovery onward. Separate waiting, execution and human effort. Retain failures, retries and supervision. Show requests, reported tokens, model, API equivalent, estimated AI expense and missing readings. [Full project cost](architecture/economics.md) includes attributable labor and infrastructure. Count each expense once. See [NS-22A, NS-22B, NS-23A and NS-24A](requirements.md#quality-economics-and-feedback).

## Discuss work inside NightShift

The first release should let teammates discuss a feature in NightShift, follow its history and use local AI to turn a question into a test. Use the [F17 thread](example.md#the-team-discusses-a-direct-link) for the demonstration. With all executors offline, send the two messages and find them from another device. Reconnect a computer, inspect the suggestion and confirm AC3. Follow the failed test back to the original exchange.

Check that the private conversation stays private, a correction is traceable and the same analysis appears only once in the cost total. Verify [NS-10A, NS-10G and NS-10H](requirements.md#from-discovery-to-an-agreed-change) with [V49 and V50](architecture/validation.md#cross-cutting-acceptance-exercises). Use [V48](architecture/validation.md#cross-cutting-acceptance-exercises) to check that a pending invitation gives no team access.

## Use a client conversation

The first release includes [recording uploads, supported external calls and built-in audio and video meetings with screen sharing](architecture/collaboration.md#three-ways-to-bring-a-conversation-into-nightshift). Both live paths support real-time transcription and AI assistance through eligible connected computers. An uploaded interview can be analyzed afterward.

Use the same disputed store rule in all three cases. During a live call, the developer should see the conflict in time to ask the client for clarification. From an upload, the developer should be able to open both transcript passages and record a follow-up question. Each result identifies its sources, audience and cost.

For every path, [delete the original recording immediately after successful transcription](architecture/storage.md#delete-meeting-recordings-after-transcription). Check that an authorized reviewer can still find the disputed statement and the decision in the transcript. If transcription remains unfinished, enforce the [project's time limit](architecture/storage.md#when-transcription-is-unfinished) even while all computers are offline. Verify [NS-10A, NS-10B, NS-10C, NS-10D, NS-10E and NS-10F](requirements.md#from-discovery-to-an-agreed-change) with [V04, V37, V38, V39 and V40](architecture/validation.md#cross-cutting-acceptance-exercises).

## Run on a workstation or a server

The first release includes [Desktop and Headless](architecture/workers.md#desktop-and-headless-operation) on macOS, Windows and Linux. A developer should be able to connect a workstation through its tray or menu bar, or manage a dedicated machine from the website without opening a graphical session on the host.

Verify all six combinations with the same small review task. A machine owner controls the offer in both modes. A teammate can start eligible work from a phone and inspect the result, time and cost. Record which agents and tools were actually tested for each combination. See [NS-06D](requirements.md#execution-boundary-and-data) and [exercise V36](architecture/validation.md#cross-cutting-acceptance-exercises).

Verify [one NightShift server per computer](architecture/workers.md#one-nightshift-server-per-computer) across both app modes. Connect two computers to the same server. Try to pair one of them with a second site while its own server is offline. Confirm that it remains assigned to its original server. See [NS-06E](requirements.md#execution-boundary-and-data) and [V47](architecture/validation.md#cross-cutting-acceptance-exercises).

## Connect an agent independently

The first version includes a [common adapter interface](architecture/agent-adapters.md#create-and-connect-an-adapter). A developer can write, test and enable an adapter for a locally installed agent without changing NightShift itself. Demonstrate this by adding an internal reviewer to an existing workflow. The browser should show which steps can use it and where its controls or measurements fall short. See [NS-06C](requirements.md#execution-boundary-and-data) and [exercise V35](architecture/validation.md#cross-cutting-acceptance-exercises).

Codex and Claude Code are candidates for the first bundled adapters. The specific tools and versions remain open under D12.

## What can vary

The demonstration can use a disposable test environment with synthetic sales data. Each project defines its own [delivery criteria](architecture/hosting.md). F17, the two repositories and this target are proposed test choices. They do not require every project to deploy to production or purchase hosting.

The requirement IDs identify the behaviors used here. The [catalog](requirements.md) covers the broader product. D12 and D18 in the [decision register](decisions.md) track specific OS versions, bundled integrations and how far each capability goes in the first version. Personal and team libraries can support reuse independently of deferred library sales.
