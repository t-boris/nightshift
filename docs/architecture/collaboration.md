# Team communication, discovery and client decisions

[Architecture](../design.md) · [Work items](orders.md) · [Design and Preview](exploration.md) · [Storage](storage.md)

Teams use NightShift for daily conversations, from a quick question between colleagues to a call about a release. NightShift keeps a searchable history and uses local AI to identify decisions, contradictions and unfinished work. A feature can point to the message that changed it while the rest of the discussion stays within its original audience.

## Team communication inside NightShift

Participants can read, write, reply, mention a colleague or assistant, attach material and follow a thread from the browser on a phone or computer. They can start a [built-in call](#three-ways-to-bring-a-conversation-into-nightshift) from the discussion and return to the same thread with its transcript and outcomes. A team can complete this exchange entirely inside NightShift.

| Where the exchange happens | What a participant can do | Who can see the history |
| --- | --- | --- |
| Team channel | Coordinate a handoff, ask for help or discuss a shared workflow | Members with access to that channel |
| Project channel | Discuss requirements, dependencies, release risks or a build | Authorized project participants in the channel |
| Feature, requirement, task, bug or workflow step | Reply in context and link the exact revision, test result or pending question | People allowed to read both the discussion and its context |
| Direct message | Ask a colleague for a private review or consult a personal assistant | Only the permitted participants and authorized assistants |

Show unread replies, mentions and unresolved questions. Search the retained history by text, participant, date, channel or work item. Check access before returning a title, preview, notification, attachment or match. A mention, team membership or link to a feature alone cannot expand the audience. The same rule applies to generated summaries and answers.

In [Since my last visit](../product.md#start-the-day-with-the-decisions-only-you-can-make), show which decisions changed, which questions need this person's answer and which commitments are still open. Each entry leads to the exact message or transcript passage. If AI is behind, show new messages beyond the last reviewed point so the reader can see what the summary missed.

### What the conversation log records

Save each accepted message and reply with a stable identity, author, timestamp, conversation, parent message, revision and any linked work or attachments. Identify human, assistant and system entries separately. Include edits, withdrawal, meeting references, permitted transcript passages, proposed actions and their disposition. Keep the original order across devices. A repeated delivery must not create a second entry.

Show what changed when someone corrects a statement. Link each finding to the exact source revision. If that revision changes, flag any affected suggestion for review. Preserve the history of confirmed decisions and record later corrections explicitly. The [storage policy](storage.md#conversation-history) controls which versions remain readable. A withdrawn or expired source cannot reappear through a search result or assistant reply.

For calls, obtain consent and preserve the authorized transcript, speaker corrections and decisions. The conversation log contains no second copy of the audio or video. [Delete the recording immediately after successful transcription](storage.md#delete-meeting-recordings-after-transcription).

## Discovery before Git

Start a private investigation from an idea, voice note, document, existing application or client discussion. Assign a stable identity and cost scope even if there is no title, team or repository. The interview agent runs on an eligible connected computer. It asks one consequential question at a time, explains why it matters and lets the person switch topics.

Record a topic's status, source fragments, proposed answers, dissent, confirmed decision, responsible person and remaining gaps. Example states include unexplored, current, answered, deferred, rejected and reopened. A summary must distinguish an AI interpretation from a human confirmation. When a new answer conflicts with an earlier one, show both and reopen the affected topic. An estimate of completeness should identify specific missing evidence.

Save enough authorized context to resume with another agent, device or model. Combine product and market research, requirements, technical feasibility and financial investigation as independent or parallel workflows. Preserve reports, versions and costs. Options include a proposal, a new project, a connection to an existing project, pause, archive or resume. Promote only the selected evidence and decisions.

## Channels and assistants

Show participants what is logged, who can read the conversation, how long it is kept, which AI mode applies and how far analysis has progressed. The team can configure each channel. **Passive analysis is the proposed default for shared work discussions.** A private exchange has its own audience and processing permissions.

| Mode | When the local agent works | What the participants see |
| --- | --- | --- |
| Passive | Automatically review authorized new messages and transcript passages in context. | A running summary, candidate decisions, action items and unanswered questions, without interrupting the exchange. |
| On demand | Analyze the permitted context when someone asks, for example with `@agent`. | An attributed answer with links to the relevant passages. Show which messages were included. |
| Active | Review new material automatically and speak up when a discrepancy or blocker needs attention. | A question or warning in the permitted conversation with the conflicting statements and affected work. |

### From a message to a decision

1. **Save the exchange.** The online service records the conversation before acknowledging delivery. With all agent computers off, people can still communicate, inspect history and make decisions. Show the latest saved message separately from the last revision reviewed by AI.
2. **Queue permitted analysis.** Group related messages into a bounded review. Before dispatch, verify the conversation's AI mode, current audience, permitted executor, data destination and [budget](pricing.md#budget-during-execution). A computer offered to a team has no automatic permission to process a private message. If no eligible computer is available, show the waiting reason and resume automatically when possible. Waiting consumes no model requests or tokens.
3. **Identify what changed.** A local agent compares the discussion with accessible requirements, prior decisions and open work. It can extract a commitment, responsible person or due date when stated, identify disagreement, suggest a follow-up task or point out a missing test. Leave unknown details open. Link each finding to the messages or transcript passages that support it.
4. **Review the result.** An authorized person can confirm, edit, reject or defer a proposal. Preserve who decided, when, why and which source revisions they saw. Link the approved result to a requirement, task, bug, test or workflow step. An assistant's interpretation and a casual message grant no authority to merge, deploy, spend or change permissions.
5. **Follow the result back.** From a delivered feature, open the test, decision and original discussion, subject to access. From the thread, see what changed and what remains unresolved. Only approved engineering content follows the [Git synchronization path](storage.md#from-a-phone-answer-to-git). Keep the conversation in its original location.

On reconnect, resume from the last confirmed review. Recheck edits, expired material and revoked access before submitting context and before delivering a result. Mark gaps rather than reconstructing missing statements. Late analysis must respect decisions people already made while waiting.

Track analysis by conversation, source range, assistant, model, executor, beneficiary and related item. Show requests, tokens, elapsed and waiting time, API equivalent and estimated actual expense. If no project exists, use the authorized personal, team or Discovery scope. A link to a second task adds no cost. A new analysis has its own usage. See the [F17 conversation and cost example](../example.md#the-team-discusses-a-direct-link).

### Assistants working together

A personal assistant can offer a private suggestion during a shared call. A team assistant can inspect an approved contract. A meeting assistant can summarize the shared discussion. These agents may ask one another to perform a bounded task. Each handoff preserves or narrows the source permissions, audience, remaining budget and tool scope. The sender can publish a permitted answer separately. Assistant output is visibly attributed.

## Three ways to bring a conversation into NightShift

The [first release](../first-release.md#use-a-client-conversation) covers all three paths. A meeting can belong to a team thread, a private Discovery, a project or a particular feature. Choose the audience, permitted analysis and storage policy for that conversation. Publishing a decision to a feature preserves the original limits on who may open its source.

| Source | What the developer does | What NightShift shows |
| --- | --- | --- |
| Uploaded recording | Select an existing audio or video file, confirm permission to process it and choose the destination. | Transcription progress, original timestamps and proposed decisions linked to transcript passages. This is retrospective analysis. |
| External call | Enable meeting mode in the local app for a supported call. Check which audio sources are available before starting capture. | The available microphone and remote audio, missing channels, live transcript and assistant responses while the call continues in its original application. |
| Built-in meeting | Invite participants to a browser call with audio, video and screen sharing. Select a screen, application or panel to present. | The shared conversation and presented revision, with private assistant responses visible only to their intended audience. |

Google Meet, WhatsApp and Telegram are candidates for external calls. Test each application, OS, device and audio path separately, including phone calls. If only the local microphone is available, tell the operator that other speakers will be missing. When capture is unavailable, offer to import an authorized recording later. Detecting a call may prompt the operator to enable meeting mode. It cannot start capture.

For live capture, explain recording, transcription, AI analysis, automatic deletion of the recording and who can see the results. Obtain participant consent before capture. Keep a visible indicator while recording. Stop capture when required consent is withdrawn and mark the end of the covered interval. Recheck permission to process existing material. A file import also requires permission to use the recording and to share its contents with the selected assistants.

## A meeting in progress

```mermaid
flowchart TB
    M["Built-in meeting audio"] --> A["Local transcription with speaker and time"]
    C["Available external call audio"] --> A
    F["Authorized recording upload"] --> A
    A --> S["Authorized online transcript events"]
    S --> V["Shared meeting view"]
    S --> P["Local requirements assistant"]
    S --> Q["Local prototype assistant"]
    P --> R["Private suggestion or approved shared result"]
    Q --> R
```

When participants run their own apps, each can contribute timestamped speech from their microphone. With one recorder, separate the local microphone from available remote audio. For mixed speech, identify speakers where possible. Let a person correct uncertain identity, overlap, duplicate fragments and timing. Preserve the revision used by each decision. The service synchronizes authorized fragments and distributes them to browsers and permitted local agents.

During either kind of live call, the requirements assistant can flag a contradiction while the client is still present. In [Discovery D8](../example.md#before-a-project-exists), the owner limits managers to one store. A colleague then proposes regional comparisons. Maya sees a private suggestion to ask whether regional access requires another role. She can bring that question to the meeting while a second assistant drafts a screen. Mark the client's answer, AI proposal and human confirmation separately.

The presenter chooses a screen, application or single panel. Participants can follow, comment on a selected element and co-edit if authorized. A shared view must exclude private hints, unrelated tabs, financial details and direct messages. A presenter can bring an updated mockup into the call after reviewing it.

## When live analysis falls behind

Show the latest captured time, the last transcribed passage and the point each assistant has reviewed. A browser call can continue while analysis waits. The service can display existing material and accept notes and decisions. Transcription and AI require an eligible connected computer with access to the relevant input.

| What happened | What the participants see |
| --- | --- |
| Transcription is current but an assistant is busy | The transcript keeps updating. Show the assistant's delay and the last passage it considered. |
| No eligible computer is available | Queue authorized work and show the waiting reason and [recording deadline](storage.md#when-transcription-is-unfinished). No model call or token use occurs while waiting. |
| Part of the conversation was never captured or the source expired | Mark a gap with the affected time range. Offer a permitted replacement recording or a manual note. Do not infer missing speech. |
| Capacity returns after the call | Recheck access, consent, source availability, expiry and budget. Resume eligible work from the last confirmed passage. An expired recording stays unavailable. Label later analysis and preserve decisions already made. |

For example, at minute 12 the transcript may cover only the first ten minutes. Show the two-minute delay. If a temporary recording covers minutes 10–12, the local app can process them later while authorized. If that interval was lost, keep the gap visible in the summary. An assistant that falls behind after transcription can use the saved text.

Attribute transcription, each assistant, follow-up analysis and retries to the meeting and its Discovery or project. Show available audio duration, processing time, waiting time, model usage and [both AI cost measures](pricing.md#what-one-number-means). Reconnecting a viewer or linking the same conversation to a feature adds no AI charge. An explicit second analysis records its own usage.

## After the meeting

NightShift [deletes the original audio and video immediately after successful transcription](storage.md#delete-meeting-recordings-after-transcription). This applies to all three meeting paths, even when a summary is still pending. The meeting page shows transcription and deletion status separately.

Keep the authorized transcript, summary, decisions, actions, unanswered questions, permitted attachments and exact versions shown according to the selected storage policy. A requirement opens the corresponding transcript revision at the cited timestamp. If access to the text later changes, preserve the decision's authorized wording and explain unavailable evidence without revealing private discussion.

| Access path | Controls |
| --- | --- |
| Material link | Specific selection, expiry, sign-in requirement, fixed or latest revision, view, comment, download and approval rights |
| Client Portal | Selected features, discussions, revisions, change requests, QA outcomes, acceptance and history in a browser without the tray app |

For the report, the client asks to select a store before seeing employees. A local agent updates the mockup. The presenter shares Preview P3 and records who accepted which behavior. If P4 changes navigation, show a diff and request any affected approvals again. A link that follows the latest version never moves an approval from P3 to P4.

A client can decide visual behavior while the team retains architecture or release authority. Store participation by topic and phase. Changes to delegation affect future decisions and trigger review of any affected pending choices. An approval on a mockup grants no new access to source, funds or a production environment.
