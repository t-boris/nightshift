// End-to-End QA (F111): versioned web & API scenarios, opt-in isolated test browser (default off),
// strict origin allowlist, reproducible per-step reports (HTTP & PNG screenshots),
// linked bug creation in the run's own project, and standalone Playwright regression export.
// Adapted from MarkView QAScenario.swift, QARunModel.swift, QAWebActor.swift, QAAPIClient.swift,
// and QARegressionExporter.swift @ 1f99a29956f132d3f1acf76708c2b69495e5ac4f.
import { canonical, newId, sha256 } from '../shared/protocol.mjs'
import { isFullHexSha } from '../shared/deployment-verification.mjs'
import { exportPlaywrightRegression } from '../shared/qa-exporter.mjs'
import { projectMembership } from './access.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import { projectForMember } from './project-members.mjs'

const text = (value, name, max) => {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `${name} is required`)
  if (value.length > max) throw new HttpError(400, `${name} is too long`)
  return value.trim()
}

function parseOriginUrl (raw, label = 'Target URL') {
  let url
  try { url = new URL(String(raw ?? '').trim()) } catch {
    throw new HttpError(400, `${label} must be a valid http(s) URL.`)
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new HttpError(400, `${label} must use http or https without embedded credentials.`)
  }
  return url
}

function normalizeAllowlist (rawList, targetUrl) {
  const targetOrigin = parseOriginUrl(targetUrl).origin
  const set = new Set([targetOrigin])
  for (const item of Array.isArray(rawList) ? rawList : []) {
    const trimmed = String(item ?? '').trim()
    if (!trimmed) continue
    set.add(parseOriginUrl(trimmed, 'Allowlisted origin').origin)
  }
  return [...set].slice(0, 20)
}

function normalizeSteps (kind, rawSteps) {
  if (!Array.isArray(rawSteps) || !rawSteps.length || rawSteps.length > 30) {
    throw new HttpError(400, 'A QA scenario requires between 1 and 30 steps.')
  }
  return rawSteps.map((raw, idx) => {
    const step = raw ?? {}
    const stepKind = kind === 'api'
      ? 'api'
      : ['goto', 'assert', 'click', 'fill', 'api'].includes(step.kind) ? step.kind : 'goto'
    const method = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(String(step.method ?? 'GET').toUpperCase())
      ? String(step.method ?? 'GET').toUpperCase() : 'GET'
    const path = typeof step.path === 'string' && step.path.trim() ? step.path.trim().slice(0, 2000) : '/'
    const title = typeof step.title === 'string' && step.title.trim() ? step.title.trim().slice(0, 140) : `Step ${idx + 1}`
    const expectStatus = step.expectStatus !== undefined && step.expectStatus !== null && step.expectStatus !== ''
      ? Number(step.expectStatus) : null
    if (expectStatus !== null && (!Number.isInteger(expectStatus) || expectStatus < 100 || expectStatus > 599)) {
      throw new HttpError(400, `Step ${idx + 1}: expected HTTP status must be between 100 and 599.`)
    }
    return {
      id: typeof step.id === 'string' && /^[\w-]{1,40}$/.test(step.id) ? step.id : `step-${idx + 1}`,
      kind: stepKind,
      title,
      method,
      path,
      headers: step.headers && typeof step.headers === 'object' && !Array.isArray(step.headers) ? step.headers : {},
      body: step.body ?? null,
      selector: typeof step.selector === 'string' ? step.selector.trim().slice(0, 300) : '',
      value: typeof step.value === 'string' ? step.value.slice(0, 2000) : '',
      envVarName: typeof step.envVarName === 'string' && /^[A-Z0-9_]{1,64}$/.test(step.envVarName) ? step.envVarName : null,
      expectStatus,
      expectText: typeof step.expectText === 'string' ? step.expectText.slice(0, 1000) : '',
      expectJsonPath: typeof step.expectJsonPath === 'string' ? step.expectJsonPath.trim().slice(0, 200) : '',
      expectEquals: step.expectEquals !== undefined ? step.expectEquals : undefined,
      captureScreenshot: Boolean(step.captureScreenshot || kind === 'web')
    }
  })
}

/** Save or update a versioned QA scenario (browserEnabled defaults to false). */
export async function saveScenario (pool, accountId, projectId, scenarioId, input = {}) {
  const name = text(input.name, 'Scenario name', 140)
  const kind = input.kind === 'web' ? 'web' : 'api'
  const targetUrl = parseOriginUrl(input.targetUrl).href
  const allowlist = normalizeAllowlist(input.allowlistOrigins, targetUrl)
  const steps = normalizeSteps(kind, input.steps)
  // Default browser OFF unless explicitly opted in.
  const browserEnabled = input.browserEnabled === true

  return transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    let workItemId = null
    if (input.workItemId) {
      const { rows: [item] } = await db.query(
        `SELECT w.id, CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END AS project_id
         FROM work_item w JOIN repository r ON r.id = w.repository_id
         LEFT JOIN project_repository p ON p.id = w.project_repository_id WHERE w.id = $1`,
        [input.workItemId])
      if (!item || item.project_id !== projectId) throw new HttpError(404, 'Unknown work item')
      workItemId = item.id
    }
    let projectRepositoryId = null
    if (input.projectRepositoryId) {
      const { rows: [pr] } = await db.query(
        'SELECT id FROM project_repository WHERE id = $1 AND project_id = $2', [input.projectRepositoryId, projectId])
      if (!pr) throw new HttpError(404, 'Unknown repository')
      projectRepositoryId = pr.id
    }
    if (scenarioId) {
      const { rows: [existing] } = await db.query(
        'SELECT * FROM qa_scenario WHERE id = $1 AND project_id = $2 FOR UPDATE', [scenarioId, projectId])
      if (!existing) throw new HttpError(404, 'Unknown QA scenario')
      const nextVersion = Number(existing.version) + 1
      await db.query(
        `UPDATE qa_scenario
         SET name = $2, kind = $3, version = $4, target_url = $5, allowlist_origins = $6,
             steps = $7, browser_enabled = $8, work_item_id = $9, project_repository_id = $10, updated_at = now()
         WHERE id = $1`,
        [scenarioId, name, kind, nextVersion, targetUrl, allowlist, JSON.stringify(steps), browserEnabled, workItemId, projectRepositoryId])
      return { id: scenarioId, version: nextVersion }
    }
    const id = newId('qas')
    await db.query(
      `INSERT INTO qa_scenario (
         id, project_id, work_item_id, project_repository_id, account_id, name, kind, version,
         target_url, allowlist_origins, steps, browser_enabled
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,1,$8,$9,$10,$11)`,
      [id, projectId, workItemId, projectRepositoryId, accountId, name, kind, targetUrl, allowlist, JSON.stringify(steps), browserEnabled])
    await record(db, {
      owner: accountId, by: person(accountId), subject: 'project', id: projectId,
      action: 'create_qa_scenario', detail: { scenarioId: id, name, kind, browserEnabled }
    })
    return { id, version: 1 }
  })
}

/** Queue a reproducible QA run on the caller's own authorized Mac (never on a lent analyzer Mac). */
export async function startRun (pool, accountId, projectId, requestKey, input = {}) {
  if (typeof requestKey !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(requestKey)) {
    throw new HttpError(400, 'An Idempotency-Key header of 8 to 100 characters is required.')
  }
  const expectedSha = input.expectedSha ? String(input.expectedSha).trim().toLowerCase() : null
  if (expectedSha && !isFullHexSha(expectedSha)) {
    throw new HttpError(400, 'Expected SHA must be a full 40- or 64-character commit hash.')
  }
  const payloadHash = sha256(canonical({
    scenarioId: input.scenarioId, deviceId: input.deviceId ?? null, environmentId: input.environmentId ?? null,
    targetUrl: input.targetUrl ?? null, expectedSha, browserEnabled: input.browserEnabled ?? null
  }))

  return transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    await db.query(
      `SELECT pg_advisory_xact_lock(hashtext('qa_run'), hashtext($1))`,
      [`${accountId}:${projectId}:${requestKey}`])
    const { rows: [known] } = await db.query(
      'SELECT id, request_hash FROM qa_run WHERE initiator_account_id = $1 AND project_id = $2 AND request_key = $3',
      [accountId, projectId, requestKey])
    if (known) {
      if (known.request_hash !== payloadHash) throw new HttpError(409, 'Idempotency-Key reused with different QA run parameters.')
      return { id: known.id, existing: true }
    }

    const { rows: [scenario] } = await db.query(
      'SELECT * FROM qa_scenario WHERE id = $1 AND project_id = $2', [input.scenarioId, projectId])
    if (!scenario) throw new HttpError(404, 'Unknown QA scenario')

    const { rows: devices } = await db.query(
      `SELECT id, name, (revoked_at IS NULL AND coalesce(connected_until > now(), false)) AS online
       FROM device WHERE account_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC`, [accountId])
    const device = input.deviceId ? devices.find(d => d.id === input.deviceId) : devices.find(d => d.online) ?? devices[0]
    if (!device) {
      if (input.deviceId) {
        const { rows: [other] } = await db.query('SELECT id FROM device WHERE id = $1 AND revoked_at IS NULL', [input.deviceId])
        if (other) throw new HttpError(403, 'A lent Code Analyzer Mac cannot run End-to-End QA. Select one of your own Macs.')
      }
      throw new HttpError(409, 'No paired Mac of yours is available to run QA.')
    }

    let env = null
    if (input.environmentId) {
      const { rows: [found] } = await db.query(
        'SELECT * FROM project_environment WHERE id = $1 AND project_id = $2', [input.environmentId, projectId])
      if (!found) throw new HttpError(404, 'Unknown environment')
      env = found
    }

    const targetUrl = input.targetUrl ? parseOriginUrl(input.targetUrl).href : (env?.base_url || scenario.target_url)
    const allowlist = normalizeAllowlist(scenario.allowlist_origins, targetUrl)
    const browserEnabled = input.browserEnabled !== undefined ? Boolean(input.browserEnabled) : Boolean(scenario.browser_enabled)
    if (scenario.kind === 'web' && !browserEnabled) {
      throw new HttpError(400, 'Isolated test browser is disabled by default for this scenario. Enable it explicitly before running web checks.')
    }
    const effectiveExpectedSha = expectedSha || env?.expected_sha || null

    const id = newId('qar')
    const snapshot = {
      id: scenario.id, name: scenario.name, kind: scenario.kind, version: Number(scenario.version),
      steps: scenario.steps, targetUrl, allowlistOrigins: allowlist, browserEnabled,
      versionPath: env?.version_path ?? null
    }
    await db.query(
      `INSERT INTO qa_run (
         id, project_id, scenario_id, scenario_version, work_item_id, device_id, initiator_account_id,
         environment_id, target_url, allowlist_origins, expected_sha, request_key, request_hash,
         status, browser_enabled, scenario_snapshot
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'queued',$14,$15)`,
      [id, projectId, scenario.id, scenario.version, input.workItemId || scenario.work_item_id || null,
        device.id, accountId, env?.id ?? null, targetUrl, allowlist, effectiveExpectedSha,
        requestKey, payloadHash, browserEnabled, JSON.stringify(snapshot)])
    await record(db, {
      owner: accountId, by: person(accountId), subject: 'project', id: projectId,
      action: 'start_qa_run', detail: { qaRunId: id, scenarioId: scenario.id, version: Number(scenario.version), deviceId: device.id }
    })
    return { id, existing: false, scenarioVersion: Number(scenario.version) }
  })
}

/** Claim the next queued QA run for an authorized Mac executor. */
export async function claimRun (pool, deviceId, leaseSeconds = 60) {
  return transaction(pool, async db => {
    await db.query(
      `UPDATE qa_run SET status = 'failed', reason = 'QA runner lease expired before completion.',
         finished_at = now(), updated_at = now()
       WHERE device_id = $1 AND status = 'running' AND lease_expires_at < now()`, [deviceId])
    const { rows: [run] } = await db.query(
      `SELECT r.*, p.output_policy
       FROM qa_run r JOIN project p ON p.id = r.project_id
       WHERE r.device_id = $1 AND r.status = 'queued'
       ORDER BY r.created_at ASC LIMIT 1 FOR UPDATE OF r SKIP LOCKED`, [deviceId])
    if (!run) return { run: null }
    const leaseId = newId('qls')
    const generation = Number(run.generation) + 1
    await db.query(
      `UPDATE qa_run SET status = 'running', lease_id = $2, lease_expires_at = now() + make_interval(secs => $3),
         generation = $4, started_at = now(), updated_at = now()
       WHERE id = $1`, [run.id, leaseId, leaseSeconds, generation])
    return {
      run: {
        id: run.id,
        projectId: run.project_id,
        scenarioId: run.scenario_id,
        scenarioVersion: Number(run.scenario_version),
        leaseId,
        generation,
        targetUrl: run.target_url,
        allowlistOrigins: run.allowlist_origins ?? [],
        expectedSha: run.expected_sha,
        browserEnabled: Boolean(run.browser_enabled),
        scenario: run.scenario_snapshot,
        secretFiles: run.output_policy?.secretFiles ?? []
      }
    }
  })
}

/** Store the executor's QA run results; enforces expected vs observed SHA match before passing. */
export async function finishRun (pool, deviceId, runId, body = {}) {
  return transaction(pool, async db => {
    const { rows: [run] } = await db.query(
      'SELECT * FROM qa_run WHERE id = $1 AND device_id = $2 FOR UPDATE', [runId, deviceId])
    if (!run || run.status !== 'running' || run.lease_id !== body.leaseId) {
      throw new HttpError(409, 'QA lease is no longer valid')
    }
    const observedSha = typeof body.observedSha === 'string' && body.observedSha.trim() ? body.observedSha.trim().toLowerCase() : null
    const stepResults = Array.isArray(body.stepResults) ? body.stepResults : []
    let status = ['passed', 'failed', 'blocked', 'cancelled'].includes(body.status) ? body.status : 'failed'
    let reason = typeof body.reason === 'string' ? body.reason.slice(0, 1000) : null

    // A revision mismatch blocks a passing QA qualification.
    if (status === 'passed' && run.expected_sha && observedSha && run.expected_sha.toLowerCase() !== observedSha) {
      status = 'failed'
      reason = `Observed revision ${observedSha.slice(0, 12)} does not match expected SHA ${run.expected_sha.slice(0, 12)}.`
    }

    const summary = {
      total: stepResults.length,
      passed: stepResults.filter(s => s.status === 'passed').length,
      failed: stepResults.filter(s => s.status === 'failed').length,
      blocked: stepResults.filter(s => s.status === 'blocked').length,
      durationMs: stepResults.reduce((n, s) => n + (Number(s.durationMs) || 0), 0),
      ...(body.summary && typeof body.summary === 'object' ? body.summary : {})
    }
    await db.query(
      `UPDATE qa_run
       SET status = $2, reason = $3, observed_sha = $4, step_results = $5, summary = $6,
           finished_at = now(), updated_at = now()
       WHERE id = $1`,
      [run.id, status, reason, observedSha, JSON.stringify(stepResults), JSON.stringify(summary)])
    return { id: run.id, status, reason }
  })
}

/** Read a single QA run with all per-step results, HTTP reports, screenshots and linked bug. */
export async function getRun (pool, accountId, runId) {
  const { rows: [run] } = await pool.query(
    `SELECT r.*, s.name AS scenario_name, s.kind AS scenario_kind,
            (SELECT name FROM account WHERE id = r.initiator_account_id) AS initiator_name,
            d.name AS device_name,
            w.number AS item_number, w.title AS item_title,
            b.number AS bug_number, b.title AS bug_title, b.state AS bug_state
     FROM qa_run r
     JOIN qa_scenario s ON s.id = r.scenario_id
     JOIN device d ON d.id = r.device_id
     LEFT JOIN work_item w ON w.id = r.work_item_id
     LEFT JOIN work_item b ON b.id = r.linked_bug_item_id
     WHERE r.id = $1 AND ${projectMembership('r.project_id', '$2')}`,
    [runId, accountId])
  if (!run) throw new HttpError(404, 'Unknown QA run')
  return {
    id: run.id,
    projectId: run.project_id,
    scenarioId: run.scenario_id,
    scenarioName: run.scenario_name,
    scenarioKind: run.scenario_kind,
    scenarioVersion: Number(run.scenario_version),
    workItemId: run.work_item_id,
    workItem: run.work_item_id ? { id: run.work_item_id, number: Number(run.item_number), title: run.item_title } : null,
    deviceId: run.device_id,
    deviceName: run.device_name,
    initiator: run.initiator_name,
    environmentId: run.environment_id,
    targetUrl: run.target_url,
    allowlistOrigins: run.allowlist_origins ?? [],
    expectedSha: run.expected_sha,
    observedSha: run.observed_sha,
    browserEnabled: Boolean(run.browser_enabled),
    status: run.status,
    reason: run.reason,
    stepResults: run.step_results ?? [],
    summary: run.summary ?? {},
    linkedBug: run.linked_bug_item_id ? { id: run.linked_bug_item_id, number: Number(run.bug_number), title: run.bug_title, state: run.bug_state } : null,
    startedAt: run.started_at,
    finishedAt: run.finished_at,
    createdAt: run.created_at
  }
}

/**
 * Create ONE linked bug work item from a failed QA run — ALWAYS anchored to the run's own project
 * (a project switch in the UI can never file a bug into the wrong project). Idempotent on repeat.
 */
export async function createBugFromRun (pool, accountId, runId, { expectedProjectId } = {}) {
  return transaction(pool, async db => {
    const { rows: [run] } = await db.query(
      `SELECT r.*, s.name AS scenario_name, s.project_repository_id
       FROM qa_run r JOIN qa_scenario s ON s.id = r.scenario_id
       WHERE r.id = $1 AND ${projectMembership('r.project_id', '$2')} FOR UPDATE OF r`,
      [runId, accountId])
    if (!run) throw new HttpError(404, 'Unknown QA run')
    if (expectedProjectId && expectedProjectId !== run.project_id) {
      throw new HttpError(409, 'This QA run belongs to another project; cannot file its bug into the current project.')
    }
    if (run.status !== 'failed') throw new HttpError(409, 'Only a failed QA run can create a bug.')
    if (run.linked_bug_item_id) {
      const { rows: [existing] } = await db.query('SELECT id, number, title, state FROM work_item WHERE id = $1', [run.linked_bug_item_id])
      if (existing) return { id: existing.id, number: Number(existing.number), projectId: run.project_id, existing: true }
    }

    const { rows: [repo] } = await db.query(
      `SELECT r.id AS local_id, pr.id AS project_repo_id
       FROM project_repository pr JOIN repository r ON r.project_repository_id = pr.id
       JOIN device d ON d.id = r.device_id
       WHERE pr.project_id = $1 AND r.removed_at IS NULL AND d.revoked_at IS NULL AND r.kind = 'git'
         AND ($2::text IS NULL OR pr.id = $2)
       ORDER BY (d.account_id = $3) DESC, r.id LIMIT 1`,
      [run.project_id, run.project_repository_id || null, accountId])
    if (!repo) throw new HttpError(409, 'Bind an active Git repository to this project before filing a QA bug.')

    const failedStep = (run.step_results ?? []).find(s => s.status === 'failed')
    const title = `QA failure: ${run.scenario_name}${failedStep ? ` — ${failedStep.title}` : ''}`.slice(0, 200)
    const description = [
      `End-to-End QA scenario "${run.scenario_name}" (v${run.scenario_version}) failed in run \`${run.id}\`.`,
      `Target: ${run.target_url}`,
      run.observed_sha ? `Observed SHA: \`${run.observed_sha}\`` : null,
      failedStep ? `Failed step: ${failedStep.title} — ${failedStep.detail || run.reason || 'assertion failed'}` : (run.reason ? `Reason: ${run.reason}` : null),
      failedStep?.httpReport ? `HTTP report: ${failedStep.httpReport.method} ${failedStep.httpReport.url} -> ${failedStep.httpReport.status} (${failedStep.httpReport.durationMs} ms)` : null
    ].filter(Boolean).join('\n\n')

    const bugId = newId('item')
    const { rows: [created] } = await db.query(
      `INSERT INTO work_item (id, account_id, repository_id, project_repository_id, kind, title, description, author_account)
       VALUES ($1,$2,$3,$4,'bug',$5,$6,$2) RETURNING number`,
      [bugId, accountId, repo.local_id, repo.project_repo_id, title, description])
    await db.query(
      `INSERT INTO criterion (id, work_item_id, position, body, author_account)
       VALUES ($1,$2,1,$3,$4)`,
      [newId('crit'), bugId, `Replay QA scenario "${run.scenario_name}" v${run.scenario_version} and pass all assertions`, accountId])
    await db.query('UPDATE qa_run SET linked_bug_item_id = $2, updated_at = now() WHERE id = $1', [run.id, bugId])
    await record(db, {
      owner: accountId, by: person(accountId), subject: 'item', id: bugId,
      action: 'create_qa_bug', detail: { qaRunId: run.id, scenarioId: run.scenario_id, projectId: run.project_id }
    })
    return { id: bugId, number: Number(created.number), projectId: run.project_id, existing: false }
  })
}

/** Export a standalone, secret-scanned Playwright regression bundle from a QA run. */
export async function exportRegression (pool, accountId, runId) {
  const run = await getRun(pool, accountId, runId)
  const { rows: [raw] } = await pool.query('SELECT scenario_snapshot FROM qa_run WHERE id = $1', [runId])
  const scenario = raw?.scenario_snapshot ?? { id: run.scenarioId, name: run.scenarioName, kind: run.scenarioKind, version: run.scenarioVersion, targetUrl: run.targetUrl, steps: [] }
  try {
    return exportPlaywrightRegression({ scenario, run })
  } catch (err) {
    throw new HttpError(err.code === 'SECRET_LEAK' ? 409 : 400, err.message)
  }
}

/** Project QA workspace summary: scenarios, recent runs, environments, own Macs, work items. */
export async function getWorkspace (pool, accountId, projectId) {
  await transaction(pool, db => projectForMember(db, accountId, projectId))
  const [scenarios, runs, environments, devices, items] = await Promise.all([
    pool.query(
      `SELECT s.*, w.number AS item_number, w.title AS item_title
       FROM qa_scenario s LEFT JOIN work_item w ON w.id = s.work_item_id
       WHERE s.project_id = $1 ORDER BY s.updated_at DESC LIMIT 60`, [projectId]),
    pool.query(
      `SELECT r.id, r.scenario_id, r.scenario_version, r.work_item_id, r.device_id, r.target_url,
              r.expected_sha, r.observed_sha, r.status, r.reason, r.browser_enabled, r.summary,
              r.linked_bug_item_id, r.started_at, r.finished_at, r.created_at,
              s.name AS scenario_name, s.kind AS scenario_kind, d.name AS device_name,
              (SELECT name FROM account WHERE id = r.initiator_account_id) AS initiator_name,
              b.number AS bug_number
       FROM qa_run r JOIN qa_scenario s ON s.id = r.scenario_id JOIN device d ON d.id = r.device_id
       LEFT JOIN work_item b ON b.id = r.linked_bug_item_id
       WHERE r.project_id = $1 ORDER BY r.created_at DESC LIMIT 50`, [projectId]),
    pool.query(
      `SELECT id, name, kind, base_url, expected_sha FROM project_environment WHERE project_id = $1 ORDER BY name`, [projectId]),
    pool.query(
      `SELECT id, name, (revoked_at IS NULL AND coalesce(connected_until > now(), false)) AS online
       FROM device WHERE account_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC`, [accountId]),
    pool.query(
      `SELECT w.id, w.number, w.kind, w.title, w.state
       FROM work_item w JOIN repository r ON r.id = w.repository_id
       LEFT JOIN project_repository p ON p.id = w.project_repository_id
       WHERE CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END = $1
       ORDER BY w.number DESC LIMIT 80`, [projectId])
  ])
  return {
    projectId,
    scenarios: scenarios.rows.map(s => ({
      id: s.id, name: s.name, kind: s.kind, version: Number(s.version), targetUrl: s.target_url,
      allowlistOrigins: s.allowlist_origins ?? [], steps: s.steps ?? [], browserEnabled: Boolean(s.browser_enabled),
      workItemId: s.work_item_id, itemNumber: s.item_number ? Number(s.item_number) : null, itemTitle: s.item_title ?? null,
      updatedAt: s.updated_at
    })),
    runs: runs.rows.map(r => ({
      id: r.id, scenarioId: r.scenario_id, scenarioName: r.scenario_name, scenarioKind: r.scenario_kind,
      scenarioVersion: Number(r.scenario_version), workItemId: r.work_item_id, deviceId: r.device_id,
      deviceName: r.device_name, initiator: r.initiator_name, targetUrl: r.target_url,
      expectedSha: r.expected_sha, observedSha: r.observed_sha, status: r.status, reason: r.reason,
      browserEnabled: Boolean(r.browser_enabled), summary: r.summary ?? {},
      linkedBugId: r.linked_bug_item_id, linkedBugNumber: r.bug_number ? Number(r.bug_number) : null,
      startedAt: r.started_at, finishedAt: r.finished_at, createdAt: r.created_at
    })),
    environments: environments.rows,
    devices: devices.rows.map(d => ({ id: d.id, name: d.name, online: Boolean(d.online) })),
    items: items.rows.map(i => ({ id: i.id, number: Number(i.number), kind: i.kind, title: i.title, state: i.state }))
  }
}
