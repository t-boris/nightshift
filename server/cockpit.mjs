// Copilot Cockpit on NightShift Workflows (Wave 1 REQ-002):
// Editable sequential plans, ready-task selection, Launch Preview (account, Mac, agent, budget, concurrency = 1),
// nested versioned workflow runs (write-code -> code-review -> test with bounded repair 1..5),
// durable feature workspaces with single-writer lease isolation, pause/resume/stop and selective failure retry.
// Adapted from MarkView CockpitExecution*.swift and CockpitDeliveryProbe.swift @ 1f99a29956f132d3f1acf76708c2b69495e5ac4f.
import { canonical, newId, sha256 } from '../shared/protocol.mjs'
import { projectMembership } from './access.mjs'
import { person, record, system } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { validate } from './graph.mjs'
import { projectForMember } from './project-members.mjs'
import { cancelTask, FINISHED, insertTask } from './tasks.mjs'
import * as workflows from './workflow.mjs'

const STEP_KEY = /^[a-z][a-z0-9-]{0,40}$/
const SLUG = s => String(s ?? 'feature').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'feature'

function text (value, name, max) {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `${name} is required`)
  if (value.length > max) throw new HttpError(400, `${name} is too long`)
  return value.trim()
}

function optionalText (value, max) {
  if (value === undefined || value === null || value === '') return ''
  return String(value).trim().slice(0, max)
}

function budgetNumber (value) {
  if (value === undefined || value === null || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0 || n > 100000) throw new HttpError(400, 'Budget limit must be a positive number')
  return Number(n.toFixed(4))
}

function worstCaseIterations (definition) {
  const steps = Array.isArray(definition?.steps) ? definition.steps : []
  let maxRepairs = 0
  for (const s of steps) {
    if (s?.retry && Number.isInteger(s.retry.max)) maxRepairs += s.retry.max
  }
  return 1 + maxRepairs
}

/** Validate and normalize sequential Cockpit plan steps. Rejects cycles, unknown prerequisites, and out-of-range repairs. */
async function validatePlanSteps (db, accountId, projectId, rawSteps) {
  if (!Array.isArray(rawSteps) || !rawSteps.length || rawSteps.length > 30) {
    throw new HttpError(400, 'A Cockpit plan needs between 1 and 30 ordered steps.')
  }
  const seenKeys = new Set()
  const normalized = []
  for (let i = 0; i < rawSteps.length; i++) {
    const raw = rawSteps[i] ?? {}
    const key = String(raw.key ?? `step-${i + 1}`).trim().toLowerCase()
    if (!STEP_KEY.test(key)) throw new HttpError(400, `Step key "${key}" must use lowercase letters, digits and dashes.`)
    if (seenKeys.has(key)) throw new HttpError(400, `Duplicate step key "${key}".`)
    seenKeys.add(key)

    const workItemId = String(raw.workItemId ?? '').trim()
    if (!workItemId) throw new HttpError(400, `Step "${key}" must select a work item.`)
    const { rows: [item] } = await db.query(
      `SELECT w.id, w.number, w.title, w.state, w.kind, w.repository_id, w.project_repository_id,
              CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END AS project_id
       FROM work_item w JOIN repository r ON r.id = w.repository_id
       LEFT JOIN project_repository p ON p.id = w.project_repository_id
       WHERE w.id = $1`, [workItemId])
    if (!item || item.project_id !== projectId) {
      throw new HttpError(404, `Work item for step "${key}" was not found in this project.`)
    }

    const stepType = raw.stepType === 'workflow' ? 'workflow' : 'task'
    let workflowId = null
    let workflowVersionId = null
    let workflowVersionNumber = null
    let workflowName = null
    let innerGraph = null

    if (stepType === 'workflow') {
      workflowId = String(raw.workflowId ?? '').trim()
      if (!workflowId) throw new HttpError(400, `Workflow step "${key}" must select a published workflow.`)
      const { rows: [wf] } = await db.query(
        `SELECT w.id, w.name, w.project_id, w.account_id, w.unpublished_at
         FROM workflow w WHERE w.id = $1 AND w.removed_at IS NULL
           AND (w.account_id = $2 OR ${projectMembership('w.project_id', '$2')})`,
        [workflowId, accountId])
      if (!wf) throw new HttpError(404, `Unknown workflow for step "${key}".`)
      if (wf.project_id && wf.project_id !== projectId) {
        throw new HttpError(409, `Workflow "${wf.name}" belongs to another project.`)
      }
      if (wf.unpublished_at) throw new HttpError(409, `Workflow "${wf.name}" is unpublished. Publish it first.`)
      const { rows: [ver] } = await db.query(
        `SELECT id, number, definition FROM workflow_version WHERE workflow_id = $1 ORDER BY number DESC LIMIT 1`,
        [workflowId])
      if (!ver) throw new HttpError(409, `Workflow "${wf.name}" has no published version yet. Publish it first.`)
      const problems = validate(ver.definition, () => true)
      if (problems.length) throw new HttpError(409, `Workflow "${wf.name}" is invalid: ${problems.map(p => p.message).join('; ')}`)
      workflowVersionId = ver.id
      workflowVersionNumber = Number(ver.number)
      workflowName = wf.name
      innerGraph = ver.definition
    }

    let maxRepairs = null
    if (raw.maxRepairs !== undefined && raw.maxRepairs !== null && raw.maxRepairs !== '') {
      const n = Number(raw.maxRepairs)
      if (!Number.isInteger(n) || n < 1 || n > 5) {
        throw new HttpError(400, `Step "${key}": repair limit must be an integer from 1 to 5.`)
      }
      maxRepairs = n
    }

    const rawPrereqs = Array.isArray(raw.prerequisites) ? raw.prerequisites
      : Array.isArray(raw.prerequisiteKeys) ? raw.prerequisiteKeys : []
    const prerequisites = [...new Set(rawPrereqs
      .map(p => String(p ?? '').trim().toLowerCase()).filter(Boolean))]
    for (const prereq of prerequisites) {
      if (prereq === key) throw new HttpError(400, `Step "${key}" cannot depend on itself.`)
      if (!seenKeys.has(prereq)) {
        throw new HttpError(400, `Step "${key}" waits on prerequisite "${prereq}", which must appear earlier in the sequential plan.`)
      }
    }

    normalized.push({
      key,
      ordinal: i + 1,
      title: optionalText(raw.title, 140) || `${item.kind} #${item.number}: ${item.title}`.slice(0, 140),
      workItemId: item.id,
      itemNumber: Number(item.number),
      itemTitle: item.title,
      itemState: item.state,
      projectRepositoryId: item.project_repository_id,
      repositoryId: item.repository_id,
      stepType,
      workflowId,
      workflowVersionId,
      workflowVersionNumber,
      workflowName,
      innerGraph,
      worstCaseIterations: innerGraph ? worstCaseIterations(innerGraph) : 1,
      instruction: optionalText(raw.instruction, 10000),
      testCommand: optionalText(raw.testCommand, 2000),
      agent: optionalText(raw.agent, 40) || null,
      exitCriteria: optionalText(raw.exitCriteria, 1000),
      maxRepairs,
      budgetUsd: budgetNumber(raw.budgetUsd),
      prerequisites
    })
  }
  return normalized
}

/** Save or update a sequential Cockpit plan for a project (increments revision on edit). */
export async function savePlan (pool, accountId, projectId, planId, input = {}) {
  const name = text(input.name, 'Plan name', 120)
  const description = optionalText(input.description, 2000)
  const budgetUsd = budgetNumber(input.budgetUsd)
  return transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    const steps = await validatePlanSteps(db, accountId, projectId, input.steps)
    if (planId) {
      const { rows: [existing] } = await db.query(
        'SELECT * FROM cockpit_plan WHERE id = $1 AND project_id = $2 FOR UPDATE', [planId, projectId])
      if (!existing) throw new HttpError(404, 'Unknown Cockpit plan')
      if (existing.account_id !== accountId) throw new HttpError(404, 'Unknown Cockpit plan')
      const nextRevision = Number(existing.revision) + 1
      await db.query(
        `UPDATE cockpit_plan SET name = $2, description = $3, revision = $4, steps = $5, budget_usd = $6, updated_at = now()
         WHERE id = $1`,
        [planId, name, description, nextRevision, JSON.stringify(steps), budgetUsd])
      await record(db, {
        owner: accountId, by: person(accountId), subject: 'project', id: projectId,
        action: 'update_cockpit_plan', detail: { planId, revision: nextRevision, steps: steps.length }
      })
      return { id: planId, revision: nextRevision, steps }
    }
    const id = newId('cpln')
    await db.query(
      `INSERT INTO cockpit_plan (id, project_id, account_id, name, description, revision, steps, budget_usd)
       VALUES ($1,$2,$3,$4,$5,1,$6,$7)`,
      [id, projectId, accountId, name, description, JSON.stringify(steps), budgetUsd])
    await record(db, {
      owner: accountId, by: person(accountId), subject: 'project', id: projectId,
      action: 'create_cockpit_plan', detail: { planId: id, name, steps: steps.length }
    })
    return { id, revision: 1, steps }
  })
}

/** Resolve caller's owned Mac + permitted repo clone for Cockpit execution (lent analyzer Mac is refused). */
async function resolveExecutionTarget (db, accountId, projectId, deviceId, requestedAgent) {
  const { rows: [acct] } = await db.query('SELECT id, name, email FROM account WHERE id = $1', [accountId])
  const { rows: devices } = await db.query(
    `SELECT d.id, d.name, d.account_id, d.paused, d.accepting_work, d.agents, d.allowed_agents, d.workspace_settings, d.stats,
            (d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false)) AS online
     FROM device d WHERE d.account_id = $1 AND d.revoked_at IS NULL ORDER BY d.created_at DESC`,
    [accountId])
  let device = deviceId ? devices.find(d => d.id === deviceId) : devices.find(d => d.online) ?? devices[0]
  const blockers = []
  if (deviceId && !device) {
    // Check if the caller tried to use a lent analyzer Mac for Cockpit workflow execution.
    const { rows: [other] } = await db.query('SELECT id, name FROM device WHERE id = $1 AND revoked_at IS NULL', [deviceId])
    if (other) {
      throw new HttpError(403, `A lent Code Analyzer grant on ${other.name} cannot authorize Cockpit workflow execution. Choose one of your own Macs.`)
    }
    throw new HttpError(404, 'Unknown computer')
  }
  if (!device) {
    blockers.push('Pair one of your own Macs to execute Cockpit plans.')
  } else {
    if (!device.online) blockers.push(`${device.name} is offline.`)
    if (device.paused) blockers.push(`${device.name} is paused.`)
  }

  const readyAgents = (device?.agents ?? []).filter(a => a.available && (!device.allowed_agents || device.allowed_agents.includes(a.id)))
  const chosenAgentId = requestedAgent || readyAgents[0]?.id || 'codex'
  const chosenAgent = (device?.agents ?? []).find(a => a.id === chosenAgentId) ?? { id: chosenAgentId, name: chosenAgentId, available: false }
  if (device && !readyAgents.some(a => a.id === chosenAgentId)) {
    blockers.push(`Agent "${chosenAgentId}" is not ready on ${device.name}.`)
  }

  const { rows: ownClones } = device ? await db.query(
    `SELECT r.id, r.name, r.path, r.project_repository_id, r.default_branch, r.head_commit, r.git_address
     FROM repository r WHERE r.device_id = $1 AND r.removed_at IS NULL AND r.kind = 'git'`, [device.id]) : { rows: [] }

  return {
    account: acct,
    device: device ? {
      id: device.id, name: device.name, online: Boolean(device.online), paused: Boolean(device.paused),
      workspacePath: device.stats?.workspace ?? device.workspace_settings?.path ?? null
    } : null,
    agent: { id: chosenAgentId, name: chosenAgent.name ?? chosenAgentId, available: Boolean(chosenAgent.available) },
    ownClones,
    blockers
  }
}

/** Build a complete Launch Preview before confirming execution (shows account, Mac, agent, limit, concurrency = 1, graphs, feature worktrees). */
export async function previewLaunch (pool, accountId, projectId, input = {}) {
  return transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    let planId = null
    let planName = 'Manual pilot queue'
    let planRevision = 1
    let planBudget = budgetNumber(input.budgetUsd)
    let steps = []

    if (input.planId) {
      const { rows: [plan] } = await db.query(
        `SELECT * FROM cockpit_plan WHERE id = $1 AND project_id = $2`, [input.planId, projectId])
      if (!plan) throw new HttpError(404, 'Unknown Cockpit plan')
      planId = plan.id
      planName = plan.name
      planRevision = Number(plan.revision)
      if (planBudget == null && plan.budget_usd != null) planBudget = Number(plan.budget_usd)
      steps = await validatePlanSteps(db, accountId, projectId, plan.steps)
    } else if (Array.isArray(input.steps) && input.steps.length) {
      steps = await validatePlanSteps(db, accountId, projectId, input.steps)
    } else if (Array.isArray(input.workItemIds) && input.workItemIds.length) {
      const rawSteps = input.workItemIds.map((wid, idx) => ({
        key: `item-${idx + 1}`,
        workItemId: wid,
        stepType: input.stepType === 'workflow' ? 'workflow' : 'task',
        workflowId: input.workflowId,
        instruction: input.instruction,
        testCommand: input.testCommand,
        agent: input.agent
      }))
      steps = await validatePlanSteps(db, accountId, projectId, rawSteps)
    } else {
      throw new HttpError(400, 'Select at least one ready work item or a saved Cockpit plan to preview.')
    }

    const target = await resolveExecutionTarget(db, accountId, projectId, input.deviceId, input.agent)
    const blockers = [...target.blockers]

    // Existing project budget limits for visibility in preview
    const { rows: projectBudgets } = await db.query(
      `SELECT id, scope, metric, amount, per_step FROM budget
       WHERE account_id = $1 AND removed_at IS NULL AND (scope_key IS NULL OR scope_key = $2)
       ORDER BY created_at`, [accountId, projectId])

    const expandedSteps = []
    for (const step of steps) {
      const stepBlockers = []
      if (!['ready', 'implementing'].includes(step.itemState)) {
        stepBlockers.push(`Item #${step.itemNumber} is "${step.itemState}" (must be ready or implementing).`)
      }
      const clone = target.ownClones.find(c =>
        (step.projectRepositoryId && c.project_repository_id === step.projectRepositoryId) || c.id === step.repositoryId)
      if (target.device && !clone) {
        stepBlockers.push(`${target.device.name} does not have a prepared clone for this item's repository.`)
      }
      const { rows: [existingWs] } = step.projectRepositoryId ? await db.query(
        `SELECT id, branch, status, last_checkpoint_sha, writer_locked_by
         FROM feature_workspace WHERE project_id = $1 AND project_repository_id = $2 AND feature_key = $3`,
        [projectId, step.projectRepositoryId, step.workItemId]) : { rows: [] }
      if (existingWs?.writer_locked_by) {
        stepBlockers.push(`Feature workspace is currently locked by active task ${existingWs.writer_locked_by}.`)
      }
      if (existingWs?.status === 'quarantined') {
        stepBlockers.push(`Feature workspace is quarantined and needs inspection before continuing.`)
      }
      for (const b of stepBlockers) blockers.push(`Step ${step.ordinal} (${step.title}): ${b}`)
      expandedSteps.push({
        ...step,
        localRepositoryId: clone?.id ?? null,
        repositoryName: clone?.name ?? null,
        baseCommit: clone?.head_commit ?? null,
        defaultBranch: clone?.default_branch ?? null,
        featureWorkspace: existingWs
          ? { id: existingWs.id, branch: existingWs.branch, status: existingWs.status, lastCheckpointSha: existingWs.last_checkpoint_sha, locked: Boolean(existingWs.writer_locked_by) }
          : { id: null, branch: `nightshift/task-feature-${step.itemNumber}`, status: 'new', lastCheckpointSha: null, locked: false },
        blockers: stepBlockers
      })
    }

    return {
      planId,
      planName,
      planRevision,
      initiator: target.account,
      executionAccount: target.account,
      computer: target.device,
      agent: target.agent,
      budgetUsd: planBudget,
      projectBudgets: projectBudgets.map(b => ({ id: b.id, scope: b.scope, metric: b.metric, amount: Number(b.amount), perStep: Number(b.per_step) })),
      concurrency: 1,
      steps: expandedSteps,
      canLaunch: blockers.length === 0,
      blockers
    }
  })
}

/** Acquire or create a durable feature workspace with single-writer lease isolation. */
async function acquireFeatureWorkspace (db, { projectId, projectRepositoryId, workItemId, itemTitle, accountId, deviceId, repositoryId, baseSha, lockBy }) {
  if (!projectRepositoryId) return null
  const { rows: [existing] } = await db.query(
    `SELECT * FROM feature_workspace
     WHERE project_id = $1 AND project_repository_id = $2 AND feature_key = $3 FOR UPDATE`,
    [projectId, projectRepositoryId, workItemId])
  if (existing) {
    if (existing.status === 'quarantined') {
      throw new HttpError(409, `Feature workspace ${existing.feature_slug} is quarantined: ${existing.quarantine_reason || 'inspect local changes'}`)
    }
    if (existing.writer_locked_by && existing.writer_locked_by !== lockBy) {
      throw new HttpError(409, `Feature workspace ${existing.feature_slug} already has an active writer (${existing.writer_locked_by}).`)
    }
    const nextGen = Number(existing.writer_lease_generation) + 1
    await db.query(
      `UPDATE feature_workspace
       SET writer_locked_by = $2, writer_lease_generation = $3, device_id = $4, repository_id = $5,
           status = 'active', updated_at = now()
       WHERE id = $1`,
      [existing.id, lockBy, nextGen, deviceId, repositoryId])
    return { ...existing, writer_locked_by: lockBy, writer_lease_generation: nextGen }
  }
  const id = newId('fws')
  const slug = SLUG(itemTitle)
  const branch = `nightshift/task-f-${id.slice(-8).toLowerCase()}`
  const { rows: [created] } = await db.query(
    `INSERT INTO feature_workspace (
       id, project_id, project_repository_id, feature_key, feature_slug, work_item_id,
       account_id, device_id, repository_id, branch, base_sha, writer_lease_generation, writer_locked_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,1,$12) RETURNING *`,
    [id, projectId, projectRepositoryId, workItemId, slug, workItemId, accountId, deviceId, repositoryId, branch, baseSha ?? null, lockBy])
  return created
}

/** Start a sequential Cockpit pilot batch (concurrency = 1, idempotent via Idempotency-Key). */
export async function startBatch (pool, accountId, projectId, requestKey, input = {}) {
  if (typeof requestKey !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(requestKey)) {
    throw new HttpError(400, 'An Idempotency-Key header of 8 to 100 characters is required.')
  }
  const payloadHash = sha256(canonical({
    planId: input.planId ?? null,
    workItemIds: input.workItemIds ?? null,
    steps: input.steps ?? null,
    deviceId: input.deviceId ?? null,
    agent: input.agent ?? null,
    budgetUsd: input.budgetUsd ?? null,
    stepType: input.stepType ?? null,
    workflowId: input.workflowId ?? null
  }))

  // Fast-path idempotency check before computing launch preview (which may see workspaces already locked by the first request).
  const { rows: [fastKnown] } = await pool.query(
    `SELECT b.id, b.request_hash FROM cockpit_batch b
     WHERE b.account_id = $1 AND b.project_id = $2 AND b.request_key = $3
       AND ${projectMembership('b.project_id', '$1')}`,
    [accountId, projectId, requestKey])
  if (fastKnown) {
    if (fastKnown.request_hash !== payloadHash) {
      throw new HttpError(409, 'This Idempotency-Key was already used with a different Cockpit batch selection.')
    }
    return { id: fastKnown.id, existing: true }
  }

  const preview = await previewLaunch(pool, accountId, projectId, input)
  const created = await transaction(pool, async db => {
    await db.query(
      `SELECT pg_advisory_xact_lock(hashtext('cockpit_batch'), hashtext($1))`,
      [`${accountId}:${projectId}:${requestKey}`])
    const { rows: [known] } = await db.query(
      `SELECT id, request_hash FROM cockpit_batch WHERE account_id = $1 AND project_id = $2 AND request_key = $3`,
      [accountId, projectId, requestKey])
    if (known) {
      if (known.request_hash !== payloadHash) {
        throw new HttpError(409, 'This Idempotency-Key was already used with a different Cockpit batch selection.')
      }
      return { id: known.id, existing: true }
    }
    if (!preview.canLaunch) {
      throw new HttpError(409, `Cannot launch Cockpit batch: ${preview.blockers.join(' ')}`)
    }
    const batchId = newId('cbch')
    const { rows: [inserted] } = await db.query(
      `INSERT INTO cockpit_batch (
         id, project_id, plan_id, plan_revision, account_id, execution_account_id,
         device_id, agent, budget_usd, concurrency, request_key, request_hash, frozen_plan, status
       ) VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$8,1,$9,$10,$11,'running')
       ON CONFLICT (account_id, project_id, request_key) DO NOTHING
       RETURNING id`,
      [batchId, projectId, preview.planId, preview.planRevision, accountId,
        preview.computer.id, preview.agent.id, preview.budgetUsd, requestKey, payloadHash, JSON.stringify(preview)])
    if (!inserted) {
      const { rows: [existing] } = await db.query(
        `SELECT id, request_hash FROM cockpit_batch WHERE account_id = $1 AND project_id = $2 AND request_key = $3`,
        [accountId, projectId, requestKey])
      if (existing) {
        if (existing.request_hash !== payloadHash) {
          throw new HttpError(409, 'This Idempotency-Key was already used with a different Cockpit batch selection.')
        }
        return { id: existing.id, existing: true }
      }
    }

    for (const step of preview.steps) {
      const stepRowId = newId('cstp')
      const dispatchKey = `${batchId}-${step.key}-1`.slice(0, 100)
      await db.query(
        `INSERT INTO cockpit_batch_step (
           id, batch_id, ordinal, iteration, current, plan_step_key, title, work_item_id,
           step_type, workflow_id, workflow_version_id, workflow_version_number, dispatch_key,
           status, prerequisite_keys, step_snapshot
         ) VALUES ($1,$2,$3,1,true,$4,$5,$6,$7,$8,$9,$10,$11,'queued',$12,$13)`,
        [stepRowId, batchId, step.ordinal, step.key, step.title, step.workItemId,
          step.stepType, step.workflowId, step.workflowVersionId, step.workflowVersionNumber,
          dispatchKey, step.prerequisites, JSON.stringify(step)])
    }
    await record(db, {
      owner: accountId, by: person(accountId), subject: 'project', id: projectId,
      action: 'start_cockpit_batch', detail: { batchId, steps: preview.steps.length, deviceId: preview.computer.id, concurrency: 1 }
    })
    return { id: batchId, existing: false }
  })

  if (!created.existing) await advanceBatch(pool, created.id)
  return created
}

/** Advance every running Cockpit batch (invoked from channel.tick alongside advanceRuns). */
export async function advanceCockpitBatches (pool) {
  const { rows } = await pool.query(`SELECT id FROM cockpit_batch WHERE status = 'running'`)
  for (const { id } of rows) {
    await advanceBatch(pool, id).catch(() => {})
  }
}

async function releaseWorkspace (db, workspaceId, { checkpointSha, worktreePath, taskId } = {}) {
  if (!workspaceId) return
  await db.query(
    `UPDATE feature_workspace
     SET writer_locked_by = NULL,
         last_checkpoint_sha = coalesce($2, last_checkpoint_sha),
         worktree_path = coalesce($3, worktree_path),
         writer_task_id = coalesce($4, writer_task_id),
         updated_at = now()
     WHERE id = $1`,
    [workspaceId, checkpointSha ?? null, worktreePath ?? null, taskId ?? null])
}

/** Advance a single sequential Cockpit batch with strict concurrency = 1. */
export async function advanceBatch (pool, batchId) {
  let childRunToAdvance = null
  await transaction(pool, async db => {
    const { rows: [batch] } = await db.query(
      `SELECT * FROM cockpit_batch WHERE id = $1 FOR UPDATE SKIP LOCKED`, [batchId])
    if (!batch || batch.status !== 'running') return

    const { rows: steps } = await db.query(
      `SELECT * FROM cockpit_batch_step WHERE batch_id = $1 AND current = true ORDER BY ordinal ASC`, [batchId])
    const byKey = new Map(steps.map(s => [s.plan_step_key, s]))

    // 1. Reconcile any currently running step (task or nested workflow run).
    for (const step of steps) {
      if (step.status !== 'running') continue
      if (step.step_type === 'task' && step.task_id) {
        const { rows: [task] } = await db.query('SELECT * FROM task WHERE id = $1', [step.task_id])
        if (!task || !FINISHED.includes(task.status)) continue
        const { rows: [att] } = await db.query(
          `SELECT id, branch, worktree, result FROM attempt WHERE task_id = $1 AND generation = $2`,
          [task.id, task.generation])
        const nextStatus = task.status === 'succeeded' ? 'succeeded'
          : task.status === 'cancelled' ? 'stopped' : 'failed'
        const reason = nextStatus === 'succeeded' ? null : (task.status_reason || att?.result?.reason || `Task #${task.number} ${task.status}`)
        const headSha = att?.result?.headCommit ?? null
        await db.query(
          `UPDATE cockpit_batch_step SET status = $2, reason = $3, output_sha = $4, finished_at = now(), updated_at = now()
           WHERE id = $1`, [step.id, nextStatus, reason, headSha])
        await releaseWorkspace(db, step.feature_workspace_id, {
          checkpointSha: headSha, worktreePath: att?.worktree ?? att?.result?.worktree, taskId: task.id
        })
        if (att?.branch && step.feature_workspace_id) {
          await db.query('UPDATE feature_workspace SET branch = $2 WHERE id = $1', [step.feature_workspace_id, att.branch])
        }
        step.status = nextStatus
        step.reason = reason
        step.output_sha = headSha
      } else if (step.step_type === 'workflow' && step.child_run_id) {
        const { rows: [run] } = await db.query('SELECT * FROM run WHERE id = $1', [step.child_run_id])
        if (!run || run.status === 'running') continue
        const { rows: [lastHead] } = await db.query(
          `SELECT a.result->>'headCommit' AS head, a.branch, a.worktree, t.id AS task_id
           FROM run_step rs JOIN task t ON t.id = rs.task_id
           JOIN attempt a ON a.task_id = t.id AND a.generation = t.generation
           WHERE rs.run_id = $1 AND a.result->>'headCommit' IS NOT NULL
           ORDER BY rs.started_at DESC, rs.iteration DESC LIMIT 1`, [run.id])
        const nextStatus = run.status === 'succeeded' ? 'succeeded'
          : run.status === 'stopped' ? 'stopped' : 'failed'
        const reason = nextStatus === 'succeeded' ? null : (run.reason || `Workflow run #${run.number} ${run.status}`)
        await db.query(
          `UPDATE cockpit_batch_step SET status = $2, reason = $3, output_sha = $4, finished_at = now(), updated_at = now()
           WHERE id = $1`, [step.id, nextStatus, reason, lastHead?.head ?? null])
        await releaseWorkspace(db, step.feature_workspace_id, {
          checkpointSha: lastHead?.head, worktreePath: lastHead?.worktree, taskId: lastHead?.task_id
        })
        if (lastHead?.branch && step.feature_workspace_id) {
          await db.query('UPDATE feature_workspace SET branch = $2 WHERE id = $1', [step.feature_workspace_id, lastHead.branch])
        }
        step.status = nextStatus
        step.reason = reason
        step.output_sha = lastHead?.head ?? null
      }
    }

    // 2. Enforce strict concurrency = 1: if any step is still active, wait for it to finish.
    if (steps.some(s => s.status === 'running')) return

    // 3. Block queued steps whose prerequisite failed/stopped/blocked; otherwise dispatch the FIRST ready step.
    for (const step of steps) {
      if (step.status !== 'queued') continue
      const failedPrereq = (step.prerequisite_keys ?? [])
        .map(k => byKey.get(k))
        .find(p => p && ['failed', 'stopped', 'blocked'].includes(p.status))
      if (failedPrereq) {
        const blockReason = `Blocked by prerequisite "${failedPrereq.title}" (${failedPrereq.status}${failedPrereq.reason ? `: ${failedPrereq.reason}` : ''}).`
        await db.query(
          `UPDATE cockpit_batch_step SET status = 'blocked', reason = $2, finished_at = now(), updated_at = now() WHERE id = $1`,
          [step.id, blockReason])
        step.status = 'blocked'
        step.reason = blockReason
        continue
      }
      const waitingPrereq = (step.prerequisite_keys ?? [])
        .map(k => byKey.get(k))
        .find(p => p && p.status !== 'succeeded')
      if (waitingPrereq) continue

      const snap = step.step_snapshot ?? {}
      const { rows: [item] } = await db.query('SELECT * FROM work_item WHERE id = $1', [step.work_item_id])
      if (!item) {
        await db.query(`UPDATE cockpit_batch_step SET status = 'failed', reason = 'Work item no longer exists', finished_at = now(), updated_at = now() WHERE id = $1`, [step.id])
        step.status = 'failed'
        continue
      }
      const { rows: [clone] } = await db.query(
        `SELECT id, head_commit FROM repository
         WHERE device_id = $1 AND removed_at IS NULL AND kind = 'git'
           AND (($2::text IS NOT NULL AND project_repository_id = $2) OR id = $3)
         ORDER BY (id = $3) DESC, id LIMIT 1`,
        [batch.device_id, item.project_repository_id, item.repository_id])
      if (!clone) {
        const msg = 'The selected Mac no longer has a prepared clone for this repository.'
        await db.query(`UPDATE cockpit_batch_step SET status = 'failed', reason = $2, finished_at = now(), updated_at = now() WHERE id = $1`, [step.id, msg])
        step.status = 'failed'
        step.reason = msg
        continue
      }

      let ws = null
      try {
        ws = await acquireFeatureWorkspace(db, {
          projectId: batch.project_id,
          projectRepositoryId: item.project_repository_id,
          workItemId: item.id,
          itemTitle: item.title,
          accountId: batch.execution_account_id,
          deviceId: batch.device_id,
          repositoryId: clone.id,
          baseSha: clone.head_commit,
          lockBy: step.id
        })
      } catch (err) {
        await db.query(`UPDATE cockpit_batch_step SET status = 'failed', reason = $2, finished_at = now(), updated_at = now() WHERE id = $1`, [step.id, err.message])
        step.status = 'failed'
        step.reason = err.message
        continue
      }

      if (step.step_type === 'workflow') {
        try {
          const started = await workflows.startRunIn(db, batch.execution_account_id, step.dispatch_key, {
            workflowId: step.workflow_id,
            versionId: step.workflow_version_id,
            workItemId: item.id,
            repositoryId: clone.id,
            priority: 'normal'
          })
          await db.query(
            `UPDATE cockpit_batch_step
             SET status = 'running', child_run_id = $2, feature_workspace_id = $3, started_at = now(), updated_at = now()
             WHERE id = $1`,
            [step.id, started.id, ws?.id ?? null])
          childRunToAdvance = started.id
          return // Concurrency = 1: stop after launching one step!
        } catch (err) {
          await releaseWorkspace(db, ws?.id)
          await db.query(`UPDATE cockpit_batch_step SET status = 'failed', reason = $2, finished_at = now(), updated_at = now() WHERE id = $1`, [step.id, err.message])
          step.status = 'failed'
          step.reason = err.message
          continue
        }
      } else {
        const { rows: criteria } = await db.query(
          `SELECT id, position, body, check_command FROM criterion WHERE work_item_id = $1 AND removed_at IS NULL ORDER BY position`,
          [item.id])
        const testCommand = snap.testCommand || criteria.find(c => c.check_command)?.check_command || 'true'
        const instruction = [
          snap.instruction || `Implement ${item.kind} #${item.number}: ${item.title}${item.description ? `\n\n${item.description}` : ''}`,
          criteria.length ? `Acceptance criteria:\n${criteria.map(c => `${c.position}. ${c.body}`).join('\n')}` : '',
          snap.exitCriteria ? `Exit criteria: ${snap.exitCriteria}` : ''
        ].filter(Boolean).join('\n\n').slice(0, 20000)

        const task = await insertTask(db, batch.execution_account_id, step.dispatch_key, {
          repositoryId: clone.id,
          projectRepository: item.project_repository_id,
          instruction,
          testCommand,
          agent: snap.agent || batch.agent,
          mode: 'change',
          workItemId: item.id,
          criteria: criteria.map(c => c.id),
          data: {
            cockpitBatchId: batch.id,
            cockpitStepId: step.id,
            ...(ws ? { featureWorkspace: { id: ws.id, featureSlug: ws.feature_slug, branch: ws.branch, lastCheckpointSha: ws.last_checkpoint_sha } } : {})
          }
        }, person(batch.account_id))
        if (item.state === 'ready') {
          await db.query(`UPDATE work_item SET state = 'implementing', updated_at = now() WHERE id = $1`, [item.id])
        }
        await db.query(
          `UPDATE cockpit_batch_step
           SET status = 'running', task_id = $2, feature_workspace_id = $3, started_at = now(), updated_at = now()
           WHERE id = $1`,
          [step.id, task.id, ws?.id ?? null])
        if (ws) {
          await db.query('UPDATE feature_workspace SET writer_task_id = $2, writer_locked_by = $2 WHERE id = $1', [ws.id, task.id])
        }
        return // Concurrency = 1: stop after launching one step!
      }
    }

    // 4. No running and no queued steps left -> finalize batch status.
    const hasFailed = steps.some(s => s.status === 'failed' || s.status === 'blocked')
    const hasStopped = steps.some(s => s.status === 'stopped')
    const finalStatus = hasFailed ? 'failed' : hasStopped ? 'stopped' : 'succeeded'
    const finalReason = hasFailed
      ? steps.filter(s => s.status === 'failed' || s.status === 'blocked').map(s => `${s.title}: ${s.reason || s.status}`).join('; ').slice(0, 1000)
      : hasStopped ? 'Stopped before all steps completed.' : null
    await db.query(
      `UPDATE cockpit_batch SET status = $2, reason = $3, finished_at = now(), updated_at = now() WHERE id = $1`,
      [batch.id, finalStatus, finalReason])
  })

  if (childRunToAdvance) await workflows.advance(pool, childRunToAdvance)
}

export async function pauseBatch (pool, accountId, batchId) {
  return transaction(pool, async db => {
    const { rows: [batch] } = await db.query('SELECT * FROM cockpit_batch WHERE id = $1 FOR UPDATE', [batchId])
    if (!batch) throw new HttpError(404, 'Unknown Cockpit batch')
    await projectForMember(db, accountId, batch.project_id)
    if (batch.status !== 'running') return { id: batchId, status: batch.status }
    await db.query(`UPDATE cockpit_batch SET status = 'paused', reason = 'Paused by operator', updated_at = now() WHERE id = $1`, [batchId])
    await record(db, { owner: batch.account_id, by: person(accountId), subject: 'project', id: batch.project_id, action: 'pause_cockpit_batch', detail: { batchId } })
    return { id: batchId, status: 'paused' }
  })
}

export async function resumeBatch (pool, accountId, batchId) {
  await transaction(pool, async db => {
    const { rows: [batch] } = await db.query('SELECT * FROM cockpit_batch WHERE id = $1 FOR UPDATE', [batchId])
    if (!batch) throw new HttpError(404, 'Unknown Cockpit batch')
    await projectForMember(db, accountId, batch.project_id)
    if (!['paused', 'failed'].includes(batch.status)) return
    await db.query(`UPDATE cockpit_batch SET status = 'running', reason = NULL, finished_at = NULL, updated_at = now() WHERE id = $1`, [batchId])
    await record(db, { owner: batch.account_id, by: person(accountId), subject: 'project', id: batch.project_id, action: 'resume_cockpit_batch', detail: { batchId } })
  })
  await advanceBatch(pool, batchId)
  return { id: batchId, status: 'running' }
}

export async function stopBatch (pool, accountId, batchId) {
  const toCancelTasks = []
  const toStopRuns = []
  const owner = await transaction(pool, async db => {
    const { rows: [batch] } = await db.query('SELECT * FROM cockpit_batch WHERE id = $1 FOR UPDATE', [batchId])
    if (!batch) throw new HttpError(404, 'Unknown Cockpit batch')
    await projectForMember(db, accountId, batch.project_id)
    const { rows: activeSteps } = await db.query(
      `SELECT * FROM cockpit_batch_step WHERE batch_id = $1 AND current = true AND status IN ('queued', 'running')`, [batchId])
    for (const s of activeSteps) {
      if (s.task_id && s.status === 'running') toCancelTasks.push(s.task_id)
      if (s.child_run_id && s.status === 'running') toStopRuns.push(s.child_run_id)
      await releaseWorkspace(db, s.feature_workspace_id)
      await db.query(`UPDATE cockpit_batch_step SET status = 'stopped', reason = 'Stopped by operator', finished_at = now(), updated_at = now() WHERE id = $1`, [s.id])
    }
    await db.query(`UPDATE cockpit_batch SET status = 'stopped', reason = 'Stopped by operator', finished_at = now(), updated_at = now() WHERE id = $1`, [batchId])
    await record(db, { owner: batch.account_id, by: person(accountId), subject: 'project', id: batch.project_id, action: 'stop_cockpit_batch', detail: { batchId } })
    return batch.execution_account_id
  })
  for (const runId of toStopRuns) await workflows.stopRun(pool, accountId, runId).catch(() => {})
  for (const taskId of toCancelTasks) await cancelTask(pool, owner, taskId, person(accountId)).catch(() => {})
  return { id: batchId, status: 'stopped' }
}

/**
 * Selectively retry ONE chosen failed/stopped step in a Cockpit batch.
 * Preserves all succeeded steps without re-running them, reconciles delivery evidence before replay,
 * and re-opens downstream steps that were blocked solely by this prerequisite.
 */
export async function retryBatchStep (pool, accountId, batchId, { stepKey, confirmReconciled = false } = {}) {
  const result = await transaction(pool, async db => {
    const { rows: [batch] } = await db.query('SELECT * FROM cockpit_batch WHERE id = $1 FOR UPDATE', [batchId])
    if (!batch) throw new HttpError(404, 'Unknown Cockpit batch')
    if (batch.account_id !== accountId && batch.execution_account_id !== accountId) {
      throw new HttpError(404, 'Unknown Cockpit batch')
    }
    const { rows: currentSteps } = await db.query(
      `SELECT * FROM cockpit_batch_step WHERE batch_id = $1 AND current = true ORDER BY ordinal ASC`, [batchId])
    const target = stepKey
      ? currentSteps.find(s => s.plan_step_key === stepKey)
      : currentSteps.find(s => s.status === 'failed' || s.status === 'stopped')
    if (!target) throw new HttpError(404, 'No failed or stopped step found to retry.')
    if (target.status === 'succeeded') {
      throw new HttpError(409, `Step "${target.title}" already succeeded and is preserved without replay.`)
    }
    if (target.status === 'blocked') {
      throw new HttpError(409, `Step "${target.title}" is blocked by a failed step; retry the failed step first.`)
    }
    if (target.status === 'running' || target.status === 'queued') {
      throw new HttpError(409, `Step "${target.title}" is already ${target.status}.`)
    }
    if (!['failed', 'stopped'].includes(target.status)) {
      throw new HttpError(409, `Step "${target.title}" cannot be retried from status "${target.status}".`)
    }

    // Reconcile delivery evidence before retrying so we never produce duplicate PRs or duplicate merges.
    if (target.task_id) {
      const { rows: [pd] } = await db.query('SELECT pr_state, pr_number FROM pull_request_delivery WHERE task_id = $1', [target.task_id])
      if (pd?.pr_state === 'merged') {
        throw new HttpError(409, `PR #${pd.pr_number} for "${target.title}" is already merged. Reconcile instead of replaying.`)
      }
      const { rows: [taskRow] } = await db.query('SELECT status FROM task WHERE id = $1', [target.task_id])
      if (taskRow?.status === 'interrupted' && !confirmReconciled) {
        throw new HttpError(409, `Step "${target.title}" ended interrupted with unknown side effects. Confirm reconciliation before retrying.`)
      }
    }

    await releaseWorkspace(db, target.feature_workspace_id)
    const nextIter = Number(target.iteration) + 1
    const newStepId = newId('cstp')
    const dispatchKey = `${batch.id}-${target.plan_step_key}-${nextIter}`.slice(0, 100)
    await db.query('UPDATE cockpit_batch_step SET current = false, updated_at = now() WHERE id = $1', [target.id])
    await db.query(
      `INSERT INTO cockpit_batch_step (
         id, batch_id, ordinal, iteration, current, plan_step_key, title, work_item_id,
         step_type, workflow_id, workflow_version_id, workflow_version_number, dispatch_key,
         status, prerequisite_keys, step_snapshot
       ) VALUES ($1,$2,$3,$4,true,$5,$6,$7,$8,$9,$10,$11,$12,'queued',$13,$14)`,
      [newStepId, batch.id, target.ordinal, nextIter, target.plan_step_key, target.title, target.work_item_id,
        target.step_type, target.workflow_id, target.workflow_version_id, target.workflow_version_number,
        dispatchKey, target.prerequisite_keys, target.step_snapshot])

    // Re-queue downstream steps that were blocked by this retried prerequisite.
    const reopened = new Set([target.plan_step_key])
    for (const downstream of currentSteps) {
      if (downstream.ordinal <= target.ordinal || downstream.status !== 'blocked') continue
      if ((downstream.prerequisite_keys ?? []).some(k => reopened.has(k))) {
        reopened.add(downstream.plan_step_key)
        const dIter = Number(downstream.iteration) + 1
        await db.query('UPDATE cockpit_batch_step SET current = false, updated_at = now() WHERE id = $1', [downstream.id])
        await db.query(
          `INSERT INTO cockpit_batch_step (
             id, batch_id, ordinal, iteration, current, plan_step_key, title, work_item_id,
             step_type, workflow_id, workflow_version_id, workflow_version_number, dispatch_key,
             status, prerequisite_keys, step_snapshot
           ) VALUES ($1,$2,$3,$4,true,$5,$6,$7,$8,$9,$10,$11,$12,'queued',$13,$14)`,
          [newId('cstp'), batch.id, downstream.ordinal, dIter, downstream.plan_step_key, downstream.title,
            downstream.work_item_id, downstream.step_type, downstream.workflow_id, downstream.workflow_version_id,
            downstream.workflow_version_number, `${batch.id}-${downstream.plan_step_key}-${dIter}`.slice(0, 100),
            downstream.prerequisite_keys, downstream.step_snapshot])
      }
    }

    await db.query(`UPDATE cockpit_batch SET status = 'running', reason = NULL, finished_at = NULL, updated_at = now() WHERE id = $1`, [batch.id])
    await record(db, {
      owner: batch.account_id, by: person(accountId), subject: 'project', id: batch.project_id,
      action: 'retry_cockpit_step', detail: { batchId: batch.id, stepKey: target.plan_step_key, iteration: nextIter }
    })
    return { id: batch.id, stepKey: target.plan_step_key, iteration: nextIter }
  })

  await advanceBatch(pool, batchId)
  return result
}

/** Read detailed batch status including all step iterations, child workflow steps, checks, PRs, feature workspaces and logs. */
export async function getBatch (pool, accountId, batchId) {
  const { rows: [batch] } = await pool.query(
    `SELECT b.*,
            (SELECT name FROM account WHERE id = b.account_id) AS initiator_name,
            (SELECT name FROM account WHERE id = b.execution_account_id) AS execution_account_name,
            d.name AS device_name, (d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false)) AS device_online
     FROM cockpit_batch b JOIN device d ON d.id = b.device_id
     WHERE b.id = $1 AND (b.account_id = $2 OR ${projectMembership('b.project_id', '$2')})`,
    [batchId, accountId])
  if (!batch) throw new HttpError(404, 'Unknown Cockpit batch')

  const { rows: steps } = await pool.query(
    `SELECT s.*, w.number AS item_number, w.title AS item_title, w.state AS item_state,
            t.number AS task_number, t.status AS task_status, t.status_reason AS task_reason,
            att.branch AS task_branch, att.result->>'headCommit' AS task_head, att.result->'test' AS task_test,
            att.result->>'summary' AS task_summary,
            pd.pr_number, pd.pr_url, pd.pr_state, pd.ci_state,
            fw.branch AS workspace_branch, fw.feature_slug AS workspace_slug, fw.last_checkpoint_sha AS workspace_sha, fw.status AS workspace_status,
            r.number AS run_number, r.status AS run_status, r.reason AS run_reason
     FROM cockpit_batch_step s
     JOIN work_item w ON w.id = s.work_item_id
     LEFT JOIN task t ON t.id = s.task_id
     LEFT JOIN attempt att ON att.task_id = t.id AND att.generation = t.generation
     LEFT JOIN pull_request_delivery pd ON pd.task_id = t.id
     LEFT JOIN feature_workspace fw ON fw.id = s.feature_workspace_id
     LEFT JOIN run r ON r.id = s.child_run_id
     WHERE s.batch_id = $1
     ORDER BY s.ordinal ASC, s.iteration ASC`, [batchId])

  const childRunIds = [...new Set(steps.map(s => s.child_run_id).filter(Boolean))]
  const childStepsByRun = new Map()
  if (childRunIds.length) {
    const { rows: childRows } = await pool.query(
      `SELECT rs.run_id, rs.step_id, rs.iteration, rs.current, rs.status, rs.task_id, rs.output, rs.started_at, rs.finished_at,
              t.number AS task_number, t.status AS task_status, a.agent, d.name AS computer,
              a.result->>'headCommit' AS head_commit, a.result->'test' AS test
       FROM run_step rs
       LEFT JOIN task t ON t.id = rs.task_id
       LEFT JOIN attempt a ON a.task_id = t.id AND (a.id = rs.attempt_id OR (rs.attempt_id IS NULL AND a.generation = t.generation))
       LEFT JOIN device d ON d.id = a.device_id
       WHERE rs.run_id = ANY($1)
       ORDER BY rs.started_at ASC, rs.iteration ASC`, [childRunIds])
    for (const cr of childRows) {
      const list = childStepsByRun.get(cr.run_id) ?? []
      list.push(cr)
      childStepsByRun.set(cr.run_id, list)
    }
  }

  return {
    id: batch.id,
    projectId: batch.project_id,
    planId: batch.plan_id,
    planRevision: Number(batch.plan_revision),
    initiator: batch.initiator_name,
    executionAccount: batch.execution_account_name,
    device: { id: batch.device_id, name: batch.device_name, online: Boolean(batch.device_online) },
    agent: batch.agent,
    budgetUsd: batch.budget_usd != null ? Number(batch.budget_usd) : null,
    concurrency: Number(batch.concurrency),
    status: batch.status,
    reason: batch.reason,
    frozenPlan: batch.frozen_plan,
    startedAt: batch.started_at,
    finishedAt: batch.finished_at,
    steps: steps.map(s => ({
      id: s.id,
      ordinal: Number(s.ordinal),
      iteration: Number(s.iteration),
      current: Boolean(s.current),
      stepKey: s.plan_step_key,
      title: s.title,
      workItemId: s.work_item_id,
      itemNumber: Number(s.item_number),
      itemTitle: s.item_title,
      itemState: s.item_state,
      stepType: s.step_type,
      workflowId: s.workflow_id,
      workflowVersionNumber: s.workflow_version_number ? Number(s.workflow_version_number) : null,
      status: s.status,
      reason: s.reason,
      outputSha: s.output_sha ?? s.task_head ?? s.workspace_sha ?? null,
      prerequisites: s.prerequisite_keys ?? [],
      task: s.task_id ? {
        id: s.task_id, number: Number(s.task_number), status: s.task_status, reason: s.task_reason,
        branch: s.task_branch, headCommit: s.task_head, test: s.task_test, summary: s.task_summary
      } : null,
      pullRequest: s.pr_number ? { number: Number(s.pr_number), url: s.pr_url, state: s.pr_state, ciState: s.ci_state } : null,
      featureWorkspace: s.feature_workspace_id ? {
        id: s.feature_workspace_id, slug: s.workspace_slug, branch: s.workspace_branch,
        lastCheckpointSha: s.workspace_sha, status: s.workspace_status
      } : null,
      childRun: s.child_run_id ? {
        id: s.child_run_id, number: Number(s.run_number), status: s.run_status, reason: s.run_reason,
        steps: childStepsByRun.get(s.child_run_id) ?? []
      } : null,
      startedAt: s.started_at,
      finishedAt: s.finished_at
    }))
  }
}

/** Cockpit workspace summary for one project: plans, ready items, published workflows, own Macs, active/recent batches, feature workspaces. */
export async function getWorkspace (pool, accountId, projectId) {
  await transaction(pool, db => projectForMember(db, accountId, projectId))
  const [plans, batches, readyItems, publishedWorkflows, ownDevices, workspaces] = await Promise.all([
    pool.query(
      `SELECT id, name, description, revision, steps, budget_usd, account_id, created_at, updated_at
       FROM cockpit_plan WHERE project_id = $1 ORDER BY updated_at DESC LIMIT 30`, [projectId]),
    pool.query(
      `SELECT b.id, b.plan_id, b.plan_revision, b.agent, b.budget_usd, b.concurrency, b.status, b.reason,
              b.started_at, b.finished_at, b.created_at,
              (SELECT name FROM account WHERE id = b.account_id) AS initiator_name,
              d.name AS device_name,
              (SELECT count(*)::int FROM cockpit_batch_step s WHERE s.batch_id = b.id AND s.current = true) AS total_steps,
              (SELECT count(*)::int FROM cockpit_batch_step s WHERE s.batch_id = b.id AND s.current = true AND s.status = 'succeeded') AS succeeded_steps,
              (SELECT count(*)::int FROM cockpit_batch_step s WHERE s.batch_id = b.id AND s.current = true AND s.status IN ('failed', 'blocked')) AS failed_steps
       FROM cockpit_batch b JOIN device d ON d.id = b.device_id
       WHERE b.project_id = $1 ORDER BY b.created_at DESC LIMIT 30`, [projectId]),
    pool.query(
      `SELECT w.id, w.number, w.kind, w.title, w.state, w.project_repository_id, w.repository_id,
              coalesce(p.name, r.name) AS repository_name,
              (SELECT count(*)::int FROM criterion c WHERE c.work_item_id = w.id AND c.removed_at IS NULL) AS criteria_count
       FROM work_item w JOIN repository r ON r.id = w.repository_id
       LEFT JOIN project_repository p ON p.id = w.project_repository_id
       WHERE CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END = $1
         AND w.state IN ('ready', 'implementing', 'draft')
       ORDER BY (w.state = 'ready') DESC, w.number DESC LIMIT 100`, [projectId]),
    pool.query(
      `SELECT w.id, w.name, w.project_id, w.unpublished_at,
              v.id AS version_id, v.number AS version_number, v.definition
       FROM workflow w
       JOIN LATERAL (SELECT id, number, definition FROM workflow_version WHERE workflow_id = w.id ORDER BY number DESC LIMIT 1) v ON true
       WHERE w.removed_at IS NULL AND w.unpublished_at IS NULL
         AND ((w.project_id = $1 AND (w.account_id = $2 OR ${projectMembership('w.project_id', '$2')}))
              OR (w.project_id IS NULL AND w.account_id = $2))
       ORDER BY (w.project_id = $1) DESC, w.name`, [projectId, accountId]),
    pool.query(
      `SELECT id, name, paused, agents, allowed_agents,
              (revoked_at IS NULL AND coalesce(connected_until > now(), false)) AS online
       FROM device WHERE account_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC`, [accountId]),
    pool.query(
      `SELECT fw.id, fw.feature_slug, fw.work_item_id, fw.branch, fw.last_checkpoint_sha, fw.status,
              fw.writer_locked_by, d.name AS device_name, pr.name AS repository_name
       FROM feature_workspace fw
       JOIN device d ON d.id = fw.device_id
       JOIN project_repository pr ON pr.id = fw.project_repository_id
       WHERE fw.project_id = $1 ORDER BY fw.updated_at DESC LIMIT 40`, [projectId])
  ])
  return {
    projectId,
    plans: plans.rows.map(p => ({ ...p, revision: Number(p.revision), budgetUsd: p.budget_usd != null ? Number(p.budget_usd) : null })),
    batches: batches.rows.map(b => ({
      id: b.id, planId: b.plan_id, planRevision: Number(b.plan_revision), agent: b.agent,
      budgetUsd: b.budget_usd != null ? Number(b.budget_usd) : null, concurrency: Number(b.concurrency),
      status: b.status, reason: b.reason, initiator: b.initiator_name, deviceName: b.device_name,
      totalSteps: b.total_steps, succeededSteps: b.succeeded_steps, failedSteps: b.failed_steps,
      startedAt: b.started_at, finishedAt: b.finished_at, createdAt: b.created_at
    })),
    readyItems: readyItems.rows.map(i => ({ ...i, number: Number(i.number) })),
    workflows: publishedWorkflows.rows.map(w => ({
      id: w.id, name: w.name, projectId: w.project_id, versionId: w.version_id,
      versionNumber: Number(w.version_number), steps: w.definition?.steps ?? [],
      worstCaseIterations: worstCaseIterations(w.definition)
    })),
    devices: ownDevices.rows.map(d => ({
      id: d.id, name: d.name, online: Boolean(d.online), paused: Boolean(d.paused),
      agents: (d.agents ?? []).filter(a => a.available).map(a => ({ id: a.id, name: a.name ?? a.id }))
    })),
    featureWorkspaces: workspaces.rows
  }
}
