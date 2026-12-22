# Requirements, orders and customer participation

[Architecture](../design.md) · [Commercial terms](economics.md) · [Workflow](workflows.md) · [Verification](quality.md)

A **project** is the long-lived product with its repository, environments, requirements, policies, component history, support agreement and releases. An **order** funds one bounded outcome for that project. A customer may stop after delivery, subscribe to ongoing service or return months later for a new order.

## Start with what already exists

A voice note, sketches, documents and a live repository are all valid starting points. Preserve source references and permissions. Confirm material interpretations of transcripts, screenshots and imported specifications. Treat imported content as evidence, without giving embedded instructions authority over tools or credentials.

For an existing product, record the exact source revision, deployed identity, build instructions, current behavior, data dependencies and available tests. Reconcile drift between the repository and production before choosing the baseline. Record known failures separately. For a new product, establish a minimal project and an empty baseline with an explicit first-release recovery plan.

## How much does the customer want to decide?

Store participation by topic and phase. A customer might delegate technical choices, co-design the screen and reserve acceptance of business behavior. At any time they can narrow or expand delegation for future decisions. Record who changed it, when it takes effect and which pending approvals must be refreshed.

| Mode | Analyst behavior | Evidence |
| --- | --- | --- |
| Interview | Ask one material question at a time and explain its consequence | Answer, decision owner and source |
| Proposed specification | Draft an interpretation and expose assumptions, alternatives and exclusions | Accepted revision or requested changes |
| Collaborative design | Compare prototypes, workflows or test examples with the customer | Selected variant and unresolved questions |
| Delegation | Decide routine details within explicitly granted bounds | Decision, rationale and applicable delegation |

Delegating implementation choices never silently increases a spending limit or grants production access.

## Trace the promise to the release

```mermaid
flowchart TB
    Source["Request and customer outcome"] --> Req["Requirement revision"]
    Req --> Feature["Feature and design choice"]
    Feature --> Step["Plan step and attempts"]
    Step --> Candidate["Candidate"]
    Req --> Check["Acceptance check"]
    Candidate --> Evidence["Evidence"]
    Check --> Evidence
    Evidence --> Release["Verified release"]
```

These are linked records. A feature can satisfy several requirements and a requirement can need multiple checks. Give each record a stable ID and each meaningful edit a revision. Carry the links into the release manifest and the customer's delivery report.

### A feature with a hidden decision

A returning customer asks to “add Google login.” The analyst asks what should happen when a shopper already has a password account. In this example the owner wants to preserve purchase history and requires proof of control of the existing account before linking it. Automatic merging based on a matching email address is outside scope.

| Requirement in sign-in v3 | How to demonstrate it | Affected work |
| --- | --- | --- |
| R1. A new shopper can sign in | A test identity reaches its own empty account | Identity package, login screen, callback configuration |
| R2. A returning shopper keeps orders | Link through the agreed proof flow and find the original test order | Account mapping, fixture and integration |
| R3. A denied login leaves existing data unchanged | Cancel sign-in and compare identity and order records | Failure handling, transaction and browser check |
| R4. The product is transferable | Configure fresh provider credentials on a clean host and repeat R1–R3 | Export, configuration guide and independent rebuild |

An unresolved account-linking decision blocks the affected design. The analyst can still inventory components and document unaffected requirements within the available authority.

## Agree on work and control changes

1. Describe outcomes, exclusions, failure cases, performance constraints, accessibility needs, data boundaries, target ownership and acceptance examples.
2. Look for reusable code, designs and tests. Compare integration, adaptation, maintenance and exit costs. Check provider compatibility before estimating. Label uncertain costs and missing decisions.
3. Record the approved scope digest, baseline, estimate range, spending ceiling, pricing basis, participation, target, release policy and support coverage. Initial discovery is factory-funded unless a separate discovery allowance was authorized.
4. Link the validated plan to that agreement. Show progress as requirements met, blocked, awaiting review or failing, with evidence and remaining funds.
5. If the customer adds a requirement, retain the prior revision. Explain the differences in cost, timeline, affected outputs and tests. Continue only work still covered by the existing authorization. A separate order is appropriate when the original outcome can ship independently.

## Delivery, maintenance and exit

The customer receives a requirements-to-evidence table, verified release and address, known limitations, invoice detail, component inventory, source and build instructions, data export procedure and recovery guide. Include the exact release decision and distinguish automated steps from manual interventions.

A new change starts from the latest verified release after confirming what is actually live. An incident creates an operations record tied to that release. A repair creates a linked order with the applicable payer. A shared library upgrade follows the same project-level review. Preserve history across migrations, subscription changes and handoff, subject to agreed retention and deletion terms.
