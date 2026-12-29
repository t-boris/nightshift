# Delivery, hosting and recovery by project

[Architecture](../design.md) · [Acceptance](quality.md) · [Workflow](workflows.md) · [Economics](economics.md)

This chapter covers the software a project delivers. For the NightShift website and coordination service, see [Shared website and self-hosting](engine.md#two-free-ways-to-use-nightshift).

Define what completion means for each work item. Research may end with a decision. Development may end with an accepted change, a pull request, a signed build or a verified release. Hosting, customer billing, support and independent handoff are project choices. A software factory operating as a team may offer them under its own agreements.

## Choose the target separately from the build machine

The project identifies the account owner, operator, payer, data boundaries, environment, allowed actions, expected baseline, evidence and recovery obligations for each target. A customer cloud account may grant limited deployment rights. A team can also operate cloud or physical infrastructure. For each external service record dependencies, costs, backup and migration arrangements. Usage limits on AI cannot cap a hosting invoice.

A connected computer can run a qualified local deployment adapter under a dedicated grant. An external CI system may perform an authorized deployment in its own environment. The online NightShift service records decisions and coordinates these operations. It does not log into the project's provider. Keep the running product independent of a developer's laptop and the availability of the coordination service.

## Bind approval to the actual candidate

1. Compare the intended change with the observed target, current data version, configuration, dependency locks and base revisions. Resolve drift before writing.
2. Prepare a manifest of source revisions, immutable build identity, component versions, configuration and secret references, target, required checks, migration, rollback constraints and evidence. Use the same verified build throughout promotion.
3. Evaluate project policy for this change, risk and environment. Some changes can use an approved automation rule. Others need a named operator, a client decision or both. Store the exact decision, manifest, actor or rule, evidence snapshot and validity period.
4. Recheck authority, baseline, target and evidence immediately before activation. Serialize competing operations per target. Changing the artifact, effective configuration, scope or environment requires reevaluation.
5. Verify identity and required behavior through the intended user path. HTTP success with an old page still fails. Check health and relevant user journeys within the specified observation window. Record what was observed independently from what was requested.

## A provider accepted the change but its reply was lost

The service records an operation key and expected state. The local adapter requests activation of release R2. The connection drops. A replacement may inspect the original request and destination through an eligible adapter. If R2 is active, verify it and record the original operation once. If R1 is still visible but activation could finish later, freeze conflicting changes and escalate. A new lease cannot establish the provider's state.

An adapter should declare which functions it can demonstrate, such as inspect, estimate, configure, stage, snapshot, restore, activate, observe, export and retire. Qualify each version on disposable infrastructure, including retries, stale authority, partial activation, recovery and residual charges. A missing capability needs an authorized alternative or a clear blocker.

## Recover without losing later work

For data changes, document the consistency point, schema compatibility, verification of backups, latest safe rollback and treatment of later writes. Stop expansion on failure. Use a compatible known version when safe, withdraw a failed first release, or follow a rehearsed forward repair or reconciled restore. Avoid overwriting newer records with an old snapshot. Recheck the restored service and affected data. Successful recovery leaves the failed change open.

Record incidents with release identity, impact, timeline, observations, authority used, mitigation, follow-up checks and further work. Include an out-of-band procedure for a coordination outage. Import its record when the platform returns. Feed confirmed regressions back to the related feature, workflow and library version under their respective access rules.

## Support, export and transfer

Where contracted, monitor availability, errors, response times, certificates, capacity, backups and provider expense. Set response expectations and notification policy per project. For physical hosting, evaluate separate production capacity, network and power failure and restoration on other hardware before promising a service level.

For handoff include source, locked dependencies, configuration schema, build and runtime instructions, permitted data export, component terms, external dependencies and recovery guide. Provision fresh access at the destination. Verify a clean build, relevant data and user journeys without NightShift. Reconcile final writes, switch traffic and retain a reversal window. Retire old resources only with distinct authorization. When independent handoff is required, a failed export keeps the engagement incomplete even if the live service is healthy.
