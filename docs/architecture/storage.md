# What survives a disconnect

[Architecture](../design.md) · [Service protocol](engine.md) · [Project Git](orders.md) · [Decisions](../decisions.md)

A phone may show an online usage total, a published mockup and a live file from a computer on the same page. Identify the origin, revision, last update and availability of each. For any user, availability is limited by both access rights and the availability of the relevant store.

While the [shared or self-hosted service](engine.md#two-free-ways-to-use-nightshift) is reachable, people can inspect the full workflow history, answer questions, make decisions, analyze online data and start workflows even when all eligible executors are off. The service performs available business logic. A step requiring a model, a repository read, a build, a test or an integration waits for a suitable computer. A teammate's permitted machine can pick up the step even while the initiator's devices remain off.

The operator of each site is responsible for its online records and backups. The first release excludes [project migration](../first-release.md#project-migration). If Maya creates a separate project on her team's server and links the same repository, an authorized computer can read committed decisions and checkpoints. The original site's workflow runs, discussions, pending jobs, permissions and detailed cost ledger stay there. An expense summary committed to Git remains a document. Reading it creates no usage events.

## Different kinds of state

| Record | Home and access path | If no eligible computer is online |
| --- | --- | --- |
| Code, engineering documents, decisions in project history, templates, settings, tests and published checkpoints | Git, read and written through a local app | No fresh repository reads or edits. A previously published artifact can be viewed separately. |
| Unsaved work, unpushed changes, active process and tool credentials | Specific computer and workspace | Unavailable elsewhere. Report the last confirmed checkpoint. |
| Usage events, timings, cost data and aggregates | Online statistics database with its own backups | Reports remain available, with a freshness and completeness indicator. |
| Live terminal output, partial transcript fragments, presence and delivery buffers | Short-lived service cache for authorized participants | These fragments may expire. Workflow events and decisions survive cache expiry. |
| Original meeting audio and video, including uploaded copies | Temporary storage until [successful transcription](#delete-meeting-recordings-after-transcription) or the [project deadline](#when-transcription-is-unfinished), whichever comes first. | The deadline still applies while transcription waits for a computer. |
| Conversation log, message revisions, confirmed transcript passages, attachments, assistant findings, meeting results and published previews | Durable online records in platform storage, customer-controlled storage or a project or team combination | People can communicate and search saved history while the relevant stores are reachable. AI analysis waits for an eligible computer. |
| Run progress and waiting steps | Service-managed queue with run, step, revision, input references, waiting reason and enqueue time | Accept launches and preserve progress across browser closure. Recheck eligibility before automatic dispatch. |
| Complete workflow history, every plan version, questions, answers and decisions | Durable online service records scoped to the project or Discovery | Inspect active and completed runs, compare revisions, answer questions and track decisions awaiting Git. |

## Conversation history

Keep the [conversation log](collaboration.md#what-the-conversation-log-records) separate from live delivery buffers. Preserve accepted messages across browser closure, service restart and cache loss. A failed save leaves the sender with a visible unconfirmed message. Reconcile by message identity before resending. A conversation may continue without any active assistant.

Each assistant records the last source revision reviewed, gaps, pending reviews and the references supporting each finding. A participant returning from a phone can distinguish **Saved**, **Waiting for AI** and **Reviewed**. These are separate from human approval. Replaying a delivery must not trigger another analysis of the same revision for the same purpose.

Apply channel retention and current read permissions to history, search indexes, previews, assistant context and derived results. When a source expires or access is withdrawn, remove inaccessible text from those views. Retain independently authorized decisions, cost records and an indication of missing evidence. A restore must reapply deletions and access changes before serving results. Keep message bodies out of general diagnostic logs.

## Delete meeting recordings after transcription

NightShift deletes the original audio and video **immediately after successful transcription** for uploads, external calls and built-in meetings. The rule applies to every copy NightShift manages, including copies in a project's own storage. An uploaded file on the user's device and recordings held independently by an external call provider remain under their owners' control.

| Event | Required behavior |
| --- | --- |
| A live fragment arrives or a transcription attempt stops early | Mark progress against the captured input. A partial transcript cannot trigger deletion for success. Queue only the unfinished, authorized work. |
| The final transcript is saved | Confirm that capture has ended, all captured intervals have been processed and the final time-aligned text is durably readable. Mark any intervals that were never captured. Immediately close access to the recording and delete managed media, extracted audio tracks and temporary copies. |
| A copy is unreachable or deletion fails | Show deletion as pending, keep access closed and retry cleanup when possible. Track each location until removal is confirmed. A repeated completion event cannot trigger another transcription or charge. |
| A user opens a requirement later | Open the permitted transcript passage by revision, speaker and timestamp. Preserve decisions, corrections, usage and source references under their own access rules. Playback and retranscription from the deleted recording are unavailable. |

Summary generation, speaker corrections, client approval and project settings cannot extend recording retention after transcription. Keep temporary media out of durable backups, logs and published attachments. Preserve deletion status across restarts and restores. Mark a recording deleted only after all managed copies have been accounted for.

## When transcription is unfinished

Each project sets a maximum time to keep audio and video while transcription is queued, running, interrupted or unsuccessful. The meeting page shows the applicable deadline and the reason for any delay. The deadline limits how long NightShift may keep the recording. Successful transcription always triggers immediate deletion, even if days remain.

**Proposed settings.** Start with seven days and warn the responsible person before expiry while work is incomplete. Count from the end of capture or completion of the upload. For a private Discovery without a project, show the proposed default before capture or upload. Carry the original deadline forward when linking the meeting to a project with a longer limit.

1. **Before expiry.** Keep the deadline with the recording. Queue time, retries, a transfer to another computer and a service restart do not reset it. Recheck access, consent, time remaining and source availability before resuming.
2. **At expiry.** Close access, cancel queued reads, stop further processing of the recording and initiate deletion of all managed copies. The service enforces expiry even with every executor offline. After a service outage, check elapsed deadlines before allowing access or resuming queued reads. Track unreachable copies as pending cleanup. On reconnect, remove them before any attempt to reuse the source.
3. **After expiry.** Mark unfinished transcription as expired. Keep permitted partial text visibly incomplete, with missing intervals, confirmed decisions and usage already incurred. A late completion event cannot reopen the recording or restart the job.

For example, Retail sets a 48-hour limit and Atlas sets seven days. Both finish uploading at noon UTC on Monday. If no computer connects, Retail's copy expires at noon on Wednesday. If Atlas finishes transcription at 13:00 UTC on Wednesday, its copy is deleted then. Retail's expired job stays closed.

## Online workflow history

The service preserves the complete sequence of workflow activity. An authorized person can open an earlier plan, inspect its steps and attempts, read the questions and answers in context, and see who changed the plan, when and why. Preserve failed, cancelled and superseded work alongside the current state. Link each decision to its question, actor, plan revision, affected steps and any later correction. Keep the history accessible after a run ends and after Git synchronization.

Git holds code, engineering documentation and reusable workflow definitions. The service stores the actual run plans and decision text, with revision references to the files they concern. It keeps no general copy of the repository or its documentation. With all computers off, a person can read the recorded reason for an API change. Opening the current API specification from Git still requires a connected computer.

Apply the original audience and current access rights when displaying history. A reference to a private meeting, attachment or local file does not expand access to that source. Meeting transcripts, raw agent transcripts and published materials follow their own storage policies.

## From a phone answer to Git

1. **Record online.** Check the person's rights and the question and plan versions. Save the answer and any resulting decision before acknowledging it. A repeat submission has one effect. A conflicting answer remains visible for resolution. The service may advance steps that depend only on the recorded decision.
2. **Await Git.** For an accepted engineering decision, queue the approved decision text and its reference for the Project Repository. Show that the online decision is saved and the Git update is pending. Other questions, private exchanges and rejected alternatives stay in their original history. AI work and Git operations wait for an eligible computer.
3. **Synchronize automatically.** When an authorized computer connects, the service dispatches the pending update. The local app checks current permissions, the decision revision and the repository base. It writes through the project's normal branch and review process. The service never receives Git credentials or performs the write itself.
4. **Confirm the revision.** Link the decision to the verified remote repository, branch and commit. Show any remaining review or merge requirement separately. If the acknowledgment is lost, look for the same decision and revision in Git before retrying. A published decision remains in the online history.

If the branch changed incompatibly, show both versions and hold only the affected work for resolution. If authority expired, keep the decision visible with the reason synchronization is blocked. Neither case loses the answer or marks the Git write complete.

## A possible durable service model

One implementation could store each workflow revision, decision and pending delivery together in a transaction. Rebuild the current view from the history and resume queued operations by stable ID after restart. Keep queue state, policy versions, expense holds and deduplication records recoverable. A live channel such as WebSocket or a polling queue could both deliver commands. Choose after testing disconnected clients, output replay, throughput, ordering and resumption.

Before a repository exists, retain the workflow history under the private [Discovery](collaboration.md#discovery-before-git) identity. One option is to keep its source materials in an authorized workspace with a topic map and source links. On conversion, a connected computer writes the selected engineering decisions to Git and confirms the revision. Link historical consumption to the project exactly once. Keep private materials in their original audience unless separately shared.

## Failure and recovery examples

| What happened | What the developer can rely on |
| --- | --- |
| The browser closed | The app owns its running process. Reattach using the last event position. |
| The laptop is off but another host qualifies | Recheck delegation, create an isolated clone and retrieve the published revisions. No access to missing local edits. |
| All executors are offline but the service is reachable | Read workflow history, record decisions and inspect published materials. Show pending Git updates and local steps alongside online progress. |
| The service is unreachable | Show the last confirmed state where available. Reconcile unacknowledged commands by ID on reconnect. A request without confirmation cannot establish that work started. |
| The host has lost contact | Stop issuing new external actions without authority. Keep local receipts and identify outstanding effects. |
| An old worker returns | Reconcile calls and possible side effects. Reject attempts to advance the run with expired authority. |
| Two users changed the same object | Compare versions, show the competing edits and resolve before resuming affected work. |
| The online service restarts | Under the proposed protocol, recover queue and outbox, reconcile grants, operation handles and unresolved holds, then enable safe dispatch. |

For a retry involving a pull request, Jira change or deployment, inspect the external system through an authorized adapter using the saved operation key. If the result cannot be identified with confidence, stop automatic replay. New authority alone cannot undo an old side effect.

## Test restoration by data class

1. Reconnect the central repository on a new machine. Rebuild project history, repository relationships, templates and published checkpoints. Report any unpushed work as unavailable.
2. Restore the statistics database from its own backup. Reconcile event counts, missing windows, outstanding holds and aggregate totals. A summary archived in Git may restore a trend without restoring individual requests.
3. Restore authorized messages, transcripts and published materials according to the selected store. Verify that deleted meeting recordings stay absent and pending deletions resume. Test expired links, revoked audiences and unavailable attachments. A reference must not restore a revoked right.
4. Restore the online workflow history and queue in isolation with external writes disabled. Compare plan versions, questions, answers, decisions and Git confirmations with the recorded sequence. Reconcile incomplete attempts, lost acknowledgments and pending writes against current permissions and observed targets before resuming. Git alone cannot reconstruct this history.

Record recovery time and missing data by class. Remaining retention periods, backup owners, acceptable data loss and recovery targets are open under [D11](../decisions.md#engineering-decisions). A recovery drill should distinguish intentionally deleted recordings from unexpected data loss.
