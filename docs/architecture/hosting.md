# Hosting adapters and production operations

[Architecture](../design.md) · [Release policy](quality.md) · [Engine](engine.md) · [Worker topology](workers.md)

Every order has a delivery target. A target describes who controls the account, who pays, where customer data may live, what needs to run and how to prove delivery. A customer can use our development service and still own the production account.

## Choose ownership and services independently

| Hosting arrangement | Control and cost | Exit plan |
| --- | --- | --- |
| Customer cloud account | Delegated, scoped access. Customer receives provider charges directly. | Hand back administration, rotate credentials and revoke our delegation. |
| Factory cloud account | We operate segregated resources and itemize the agreed hosting service. | Recreate or transfer resources under customer control, migrate data and verify cutover. |
| Factory physical servers | We allocate isolated production capacity and operate storage, networking, monitoring, backups and recovery. | Deploy on replacement infrastructure and verify restored state before retiring our instance. |

Choose technical adapters separately from ownership. A static site may need a hosting adapter, DNS and certificates. A web application may also require a database, identity configuration, background tasks and object storage. Model these bindings as a dependency graph with one owner, billing source, data location and recovery plan per resource.

Candidate families include static hosting such as Cloudflare Pages, frontend platforms such as Vercel, container services such as Google Cloud Run, managed databases such as Supabase, cloud infrastructure such as AWS, virtual servers, Docker hosts and Kubernetes. These are possible integration targets. The actual capability matrix must come from qualification of each adapter.

Before agreement compare initial setup, expected recurring cost, traffic and storage assumptions, data movement, monitoring, backup retention, availability requirements, transfer constraints and operating effort. Expose price uncertainty and spending alerts. A token budget cannot cap a cloud provider's invoice.

## Adapter interface

The Engine talks to capability-specific operations. An adapter declares which it implements, how to inspect results and what compensation is available. A missing feature may be supplied by another qualified adapter or an explicitly planned operator step. Block a target if a required capability has no viable implementation.

| Operation | Inputs and durable result |
| --- | --- |
| `describe / inspect` | Adapter build, ownership scope, supported resources, observed state, drift and limitations |
| `plan / estimate` | Desired state and observed baseline → proposed changes, cost assumptions, destructive effects, permissions and rollback limits |
| `provision / configure` | Approved resource changes → provider resource IDs, versioned configuration and secret references |
| `stage / verify` | Immutable artifact and test configuration → isolated address, observed digest, checks and evidence |
| `snapshot / restore` | State scope and consistency point → verified backup, restore location and recovery evidence |
| `activate / status` | Authorized manifest, expected previous state, target and operation key → provider handle, observed state and timestamps |
| `observe / recover` | Live probes and declared recovery plan → health observations, rollback or forward repair and verification |
| `export / migrate` | Portable manifest, data scope and target → transfer package, comparison evidence and traffic change |
| `retire` | Explicit authorization and retention confirmation → resource deletion receipts and final billing inventory |

### A deployment with an unknown outcome

```mermaid
sequenceDiagram
    participant E as Engine
    participant A as Hosting adapter
    participant H as Hosting provider
    participant V as External verifier
    E->>E: Persist authorized operation and expected baseline
    E->>A: Activate release r2 with stable key
    A->>H: Submit provider request
    H--xA: Response lost
    E->>A: Reconcile original operation
    A->>H: Inspect operation and active revision
    H-->>A: Observed release r2
    A-->>E: Operation reconciled
    E->>V: Check real destination and agreed behavior
    V-->>E: Evidence or recovery trigger
```

Store an operation ID, target, desired and prior manifest digests, policy decision, idempotency key, provider references and last observation before relying on a result. Serialize mutations per target. If the provider cannot correlate a request or show definitive state, stop automatic retries and open an operator case. Do not activate another version while an earlier change may still complete.

## Plan for data before deployment

1. Inspect the actual target, domain, certificate, network access and current data version. Compare with the expected release. Resolve drift before writing.
2. Stage the same artifact intended for production. Validate configuration and account ownership. Keep credentials scoped to the environment. Test external integrations with safe identities and isolated fixtures.
3. For stateful changes, choose a compatible schema transition, define a consistency point and verify a restore rehearsal. Record the latest safe reversal point and what happens to writes accepted after it.
4. Apply the [release policy](quality.md). Activate only the approved change set. Verify release identity, behavior and health from the intended user path. Allow for a bounded propagation window and record intermediate observations.
5. If live verification fails, halt expansion and assess actual state. Roll back to a compatible prior version when safe. For a first release, withdraw the failed target or restore the agreed placeholder. If data changed incompatibly, isolate writes and use the rehearsed forward repair or reconciled restore procedure. Never blindly restore a stale database over later customer activity.
6. Recheck the recovered service. Preserve evidence and keep the failed order open. A corrected candidate requires fresh authorization under the applicable policy.

## Day-to-day service

Keep a production inventory linked to each verified release. Monitor availability, relevant user journeys, latency, errors, resource capacity, certificate expiry, backup freshness and provider spend. Define thresholds, notification destinations, escalation authority, service windows and response expectations per agreement.

An incident contains detection time, affected release and user impact, observations, mitigation, authority used, data reconciliation, verification and follow-up work. Recovery must remain possible when the development cluster is offline. Test the out-of-band procedure and import its intervention record when the Engine returns. Feed confirmed regressions into model, component and workflow evaluations.

For our physical hosting, reserve capacity apart from build jobs, separate tenant networks and credentials, test external connectivity and power loss, keep independent backups and rehearse restoration to another host. Offer only service levels supported by the measured recovery results.

## Add or replace an adapter

The factory can treat a new adapter as its own development order. Define the capability contract and fixtures first. Use a disposable target to test provision, re-entry after timeout, failure before and after activation, drift, stale credentials, rollback, backup restoration, export and teardown. Verify that cancellation does not leave unexplained resources or continuing charges. Record the exact tested adapter version.

For a migration, generate a portable export with source, pinned dependencies, build and runtime instructions, configuration schema, data export, resource descriptions, external service dependencies and operational procedures. Issue fresh credentials at the destination. Verify on a clean host with the factory disconnected. Compare relevant records and user journeys, reconcile final writes, switch traffic, observe and preserve a reversal window. Retire old resources only under separate authority after acceptance and retention checks.
