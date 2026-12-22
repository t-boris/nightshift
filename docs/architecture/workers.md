# A central server and distributed workers

[Architecture](../design.md) · [Engine](engine.md) · [Agent adapters](agent-adapters.md) · [Operations](hosting.md)

The first factory can run on a home network. The central server coordinates ordinary computers running a NightShift Worker. A worker is a supervisor for existing programs, build tools and test environments. A single installation can start on one computer and add specialized machines without changing the order format.

```mermaid
flowchart TB
    subgraph Control["Factory network"]
        Server["Engine and workspace"]
        DB[("State and queue")]
        Blob[("Artifacts and backups")]
        Server --> DB
        Server --> Blob
    end
    Mac["Mac worker, platform builds"] -->|Outbound session| Server
    GPU["Linux worker, local inference"] -->|Outbound session| Server
    CI["Build and browser worker"] -->|Outbound session| Server
    Burst["Optional remote worker"] -->|Outbound session| Server
    Server --> Release["Restricted deployment executor"]
    Release --> Hosts["Separate customer production environments"]
```

## Install in layers

1. **Control services.** A proposed Docker Compose package runs the Engine, database, artifact service and background jobs. Keep durable volumes, credentials and backups outside disposable containers. Expose a protected customer entry point separately from worker enrollment and operator access.
2. **Worker service.** Run a native service on the host when it needs local agent installations, device simulators or GPU resources. Containerize compatible build/test tasks. Qualify OS and architecture combinations individually, including macOS, Linux and Windows where needed.
3. **Local inference.** Register each approved inference endpoint with the exact loaded model, available memory, queue depth, concurrency and accounting capabilities. The worker running the agent and the device serving its model can be different machines. Reserve both.
4. **Production resources.** Use separate identities, networking and capacity for hosted applications. Keep products serving if the factory is offline. A customer deployment must never depend on a developer machine staying online.

## Enroll, use and remove a computer

An operator creates a short-lived single-use enrollment grant scoped to a pool. The worker connects outbound, exchanges the grant for a revocable machine identity and submits an inventory. The server verifies capabilities with small controlled jobs. Enrollment does not grant access to every project.

| Worker descriptor | Example of how the scheduler uses it |
| --- | --- |
| Device ID, pool, OS, CPU architecture, memory, free storage, GPU and VRAM | Place a platform build or select an eligible model host |
| Runtime versions, permitted account references and model mappings | Exclude an untested adapter or exhausted shared account |
| Isolation capability, approved networks, region and data classes | Keep private repositories within permitted locations |
| Build tools, browser, device and test features | Request an independent end-to-end check |
| Available slots, load, heartbeat and maintenance state | Avoid queueing on a draining or offline machine |

Server-side policy determines trusted capabilities. Self-reported availability is a scheduling hint. Keep account quotas separate from machine slots since multiple hosts might share one subscription.

The worker requests a lease, receives scoped references, renews while active and sends checkpoints. If a lease cannot be renewed, stop new external actions and retain outstanding receipts for reconciliation. To remove a host, mark it draining, settle or transfer eligible work, revoke identity, clear temporary data and verify there are no live leases.

## Workspace and data boundaries

- Use a separate checkout and disposable execution environment for each attempt. Pin the baseline and dependency inputs. Return a patch or artifact, manifest, tool results, log references and usage. Persist outputs before clearing the workspace.
- Treat customer code and dependencies as untrusted. Select a sandbox or dedicated machine appropriate to the threat model. A source checkout by itself provides no process isolation. Deny access to host credentials, unrelated projects, control services and deployment secrets.
- Allow only the destinations needed by that step. Enforce data restrictions across model calls, diagnostic uploads, telemetry and tools. Scope repository credentials to needed paths and operations where supported. Keep raw customer data out of general caches.
- Use separate deployment credentials only during approved operations. The build worker cannot promote an artifact by writing instructions into its output.
- Clean transient files, account session state and temporary secrets after use. Quarantine a worker if cleanup or isolation checks fail. Record revocation and investigate affected jobs before returning it to service.

## What to test on the home cluster

Disconnect a worker during generation, restart the central service during upload and exhaust a subscription visible to two machines. Verify no duplicate accepted result, no unaccounted model use and no lost order. Simulate scarce GPU memory and confirm that parallel tasks cannot reserve the same capacity twice.

Cut the factory's network link while a separate production test site is serving. Check site availability from outside, then restore connectivity and reconcile pending events. Before accepting actual hosting commitments, measure power, connectivity, backup restoration, physical separation and recovery capacity for the chosen environment.
