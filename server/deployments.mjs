// Project Environments & Read-Only Deployment Verification (F110).
// Adapted from MarkView DeploymentVerification.swift and SmokeChecks.swift @ 1f99a29956f132d3f1acf76708c2b69495e5ac4f.
// Strictly read-only probes (/api/version, /api/health, optional bounded redacted logs);
// requires exact full 40/64-char SHA match + current-observation smoke checks to pass the deployment gate.
import {
  compareRevisions, evaluateSmokeChecks, isFullHexSha, qualifiesDeploymentGate
} from '../shared/deployment-verification.mjs'
import { newId } from '../shared/protocol.mjs'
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

function parseBaseUrl (raw) {
  let url
  try { url = new URL(String(raw ?? '').trim()) } catch {
    throw new HttpError(400, 'Environment base URL must be a valid http(s) URL.')
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new HttpError(400, 'Environment base URL must use http or https without credentials.')
  }
  return url.origin + url.pathname.replace(/\/+$/, '')
}

function safeEndpointPath (raw, fallback) {
  const s = String(raw ?? fallback).trim()
  if (!s.startsWith('/') || s.startsWith('//') || s.includes('..') || /\s/.test(s)) {
    throw new HttpError(400, `Invalid probe path "${s}".`)
  }
  return s.slice(0, 200)
}

/** Create or update a named project environment (preview, staging, production) bound to an approved reader Mac. */
export async function saveEnvironment (pool, accountId, projectId, envId, input = {}) {
  const name = text(input.name, 'Environment name', 80)
  const kind = ['preview', 'staging', 'production'].includes(input.kind) ? input.kind : 'preview'
  const baseUrl = parseBaseUrl(input.baseUrl)
  const versionPath = safeEndpointPath(input.versionPath, '/api/version')
  const healthPath = safeEndpointPath(input.healthPath, '/api/health')
  const expectedSha = input.expectedSha ? String(input.expectedSha).trim().toLowerCase() : null
  if (expectedSha && !isFullHexSha(expectedSha)) {
    throw new HttpError(400, 'Expected SHA must be a full 40- or 64-character commit hash.')
  }
  const requiredChecks = Array.isArray(input.requiredChecks)
    ? [...new Set(input.requiredChecks.map(c => String(c ?? '').trim()).filter(Boolean))].slice(0, 10)
    : ['version', 'health']
  const logAllowed = input.logAllowed !== false

  return transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    const { rows: devices } = await db.query(
      `SELECT id, name, (revoked_at IS NULL AND coalesce(connected_until > now(), false)) AS online
       FROM device WHERE account_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC`, [accountId])
    const reader = input.readerDeviceId
      ? devices.find(d => d.id === input.readerDeviceId)
      : devices.find(d => d.online) ?? devices[0]
    if (!reader) throw new HttpError(409, 'Select one of your paired Macs as the approved environment reader.')

    if (envId) {
      const { rows: [existing] } = await db.query(
        'SELECT * FROM project_environment WHERE id = $1 AND project_id = $2 FOR UPDATE', [envId, projectId])
      if (!existing) throw new HttpError(404, 'Unknown environment')
      await db.query(
        `UPDATE project_environment
         SET name = $2, kind = $3, base_url = $4, version_path = $5, health_path = $6,
             reader_device_id = $7, expected_sha = $8, required_checks = $9, log_allowed = $10, updated_at = now()
         WHERE id = $1`,
        [envId, name, kind, baseUrl, versionPath, healthPath, reader.id, expectedSha, requiredChecks, logAllowed])
      return { id: envId }
    }
    const id = newId('env')
    try {
      await db.query(
        `INSERT INTO project_environment (
           id, project_id, project_repository_id, account_id, name, kind, base_url,
           version_path, health_path, reader_device_id, expected_sha, required_checks, log_allowed
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [id, projectId, input.projectRepositoryId || null, accountId, name, kind, baseUrl,
          versionPath, healthPath, reader.id, expectedSha, requiredChecks, logAllowed])
    } catch (err) {
      if (err.code === '23505') throw new HttpError(409, `An environment named "${name}" already exists in this project.`)
      throw err
    }
    await record(db, {
      owner: accountId, by: person(accountId), subject: 'project', id: projectId,
      action: 'configure_environment', detail: { environmentId: id, name, kind, baseUrl }
    })
    return { id }
  })
}

/** Queue a read-only environment observation on the approved reader Mac (no deployment mutations). */
export async function requestObservation (pool, accountId, envId, input = {}, { waitMs = 6000, onQueued } = {}) {
  const includeLogs = Boolean(input.includeLogs)
  const overrideSha = input.expectedSha ? String(input.expectedSha).trim().toLowerCase() : null
  if (overrideSha && !isFullHexSha(overrideSha)) {
    throw new HttpError(400, 'Expected SHA must be a full 40- or 64-character commit hash.')
  }

  const created = await transaction(pool, async db => {
    const { rows: [env] } = await db.query(
      `SELECT * FROM project_environment WHERE id = $1 AND ${projectMembership('project_id', '$2')}`,
      [envId, accountId])
    if (!env) throw new HttpError(404, 'Unknown environment')
    if (includeLogs && !env.log_allowed) {
      throw new HttpError(403, `Log reading is disabled on environment "${env.name}".`)
    }
    const id = newId('eobs')
    const expectedSha = overrideSha || env.expected_sha || null
    await db.query(
      `INSERT INTO environment_observation (
         id, project_id, environment_id, device_id, initiator_account_id, work_item_id, task_id,
         expected_sha, include_logs, status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'queued')`,
      [id, env.project_id, env.id, env.reader_device_id, accountId,
        input.workItemId || null, input.taskId || null, expectedSha, includeLogs])
    return { id, projectId: env.project_id }
  })

  if (onQueued) onQueued()

  const deadline = Date.now() + Math.max(0, Math.min(waitMs, 10000))
  while (Date.now() < deadline) {
    const obs = await getObservation(pool, accountId, created.id)
    if (['succeeded', 'failed'].includes(obs.status)) return obs
    await new Promise(resolve => setTimeout(resolve, 120))
  }
  return getObservation(pool, accountId, created.id)
}

export async function getObservation (pool, accountId, obsId) {
  const { rows: [obs] } = await pool.query(
    `SELECT o.*, e.name AS environment_name, e.kind AS environment_kind, e.base_url, e.required_checks,
            d.name AS device_name, (SELECT name FROM account WHERE id = o.initiator_account_id) AS initiator_name
     FROM environment_observation o
     JOIN project_environment e ON e.id = o.environment_id
     JOIN device d ON d.id = o.device_id
     WHERE o.id = $1 AND ${projectMembership('o.project_id', '$2')}`,
    [obsId, accountId])
  if (!obs) throw new HttpError(404, 'Unknown environment observation')
  const mapped = {
    id: obs.id,
    projectId: obs.project_id,
    environmentId: obs.environment_id,
    environmentName: obs.environment_name,
    environmentKind: obs.environment_kind,
    baseUrl: obs.base_url,
    deviceId: obs.device_id,
    deviceName: obs.device_name,
    initiator: obs.initiator_name,
    workItemId: obs.work_item_id,
    taskId: obs.task_id,
    expectedSha: obs.expected_sha,
    observedSha: obs.observed_sha,
    servedRevision: obs.served_revision,
    comparison: obs.comparison,
    healthReady: obs.health_ready,
    smokeOutcome: obs.smoke_outcome,
    smokeSummary: obs.smoke_summary,
    requiredChecks: obs.required_checks ?? [],
    checkResults: obs.check_results ?? [],
    logs: obs.logs,
    status: obs.status,
    reason: obs.reason,
    observedAt: obs.observed_at,
    createdAt: obs.created_at,
    finishedAt: obs.finished_at
  }
  return { ...mapped, qualifiesGate: qualifiesDeploymentGate(mapped) }
}

/** Claim the next queued read-only environment observation for this reader Mac. */
export async function claimObservation (pool, deviceId, leaseSeconds = 30) {
  return transaction(pool, async db => {
    await db.query(
      `UPDATE environment_observation SET status = 'failed', reason = 'Probe lease expired.',
         smoke_outcome = 'Unknown', finished_at = now()
       WHERE device_id = $1 AND status = 'running' AND lease_expires_at < now()`, [deviceId])
    const { rows: [obs] } = await db.query(
      `SELECT o.*, e.name AS env_name, e.base_url, e.version_path, e.health_path, e.required_checks, p.output_policy
       FROM environment_observation o
       JOIN project_environment e ON e.id = o.environment_id
       JOIN project p ON p.id = o.project_id
       WHERE o.device_id = $1 AND o.status = 'queued'
       ORDER BY o.created_at ASC LIMIT 1 FOR UPDATE OF o SKIP LOCKED`, [deviceId])
    if (!obs) return { observation: null }
    const leaseId = newId('ols')
    await db.query(
      `UPDATE environment_observation SET status = 'running', lease_id = $2, lease_expires_at = now() + make_interval(secs => $3)
       WHERE id = $1`, [obs.id, leaseId, leaseSeconds])
    return {
      observation: {
        id: obs.id,
        environmentName: obs.env_name,
        baseUrl: obs.base_url,
        versionPath: obs.version_path,
        healthPath: obs.health_path,
        expectedSha: obs.expected_sha,
        requiredChecks: obs.required_checks ?? ['version', 'health'],
        includeLogs: Boolean(obs.include_logs),
        secretFiles: obs.output_policy?.secretFiles ?? [],
        leaseId
      }
    }
  })
}

/** Finalize an observation using strict full-SHA matching & current-observation smoke evaluation. */
export async function finishObservation (pool, deviceId, obsId, body = {}) {
  return transaction(pool, async db => {
    const { rows: [obs] } = await db.query(
      `SELECT o.*, e.name AS env_name, e.required_checks, e.account_id AS env_owner
       FROM environment_observation o JOIN project_environment e ON e.id = o.environment_id
       WHERE o.id = $1 AND o.device_id = $2 FOR UPDATE OF o`, [obsId, deviceId])
    if (!obs || obs.status !== 'running' || obs.lease_id !== body.leaseId) {
      throw new HttpError(409, 'Observation lease is no longer valid')
    }
    const observedSha = typeof body.observedSha === 'string' && body.observedSha.trim() ? body.observedSha.trim().toLowerCase() : null
    const servedRevision = typeof body.servedRevision === 'string' ? body.servedRevision.trim().slice(0, 120) : null
    const healthReady = typeof body.healthReady === 'boolean' ? body.healthReady : null
    const checkResults = Array.isArray(body.checkResults) ? body.checkResults : []
    const comparison = compareRevisions(obs.expected_sha, observedSha)
    const smoke = evaluateSmokeChecks(obs.required_checks ?? ['version', 'health'], checkResults, {
      version: 'Version probe (/api/version)',
      health: 'Health readiness (/api/health)'
    })
    const status = body.status === 'failed' ? 'failed' : 'succeeded'
    const reason = typeof body.reason === 'string' && body.reason.trim()
      ? body.reason.trim().slice(0, 600)
      : comparison === 'mismatch'
        ? `Served SHA ${observedSha ? observedSha.slice(0, 12) : 'unknown'} does not match expected ${obs.expected_sha?.slice(0, 12) ?? 'unknown'}.`
        : smoke.outcome !== 'Pass' ? smoke.summary : null
    const logs = obs.include_logs && typeof body.logs === 'string' ? body.logs.slice(0, 32000) : null

    await db.query(
      `UPDATE environment_observation
       SET status = $2, reason = $3, observed_sha = $4, served_revision = $5, comparison = $6,
           health_ready = $7, smoke_outcome = $8, smoke_summary = $9, check_results = $10,
           logs = $11, observed_at = now(), finished_at = now()
       WHERE id = $1`,
      [obs.id, status, reason, observedSha, servedRevision, comparison, healthReady,
        smoke.outcome, smoke.summary, JSON.stringify(checkResults), logs])
    await record(db, {
      owner: obs.env_owner, by: person(obs.initiator_account_id), subject: 'project', id: obs.project_id,
      action: 'observe_environment',
      detail: { environment: obs.env_name, comparison, healthReady, smokeOutcome: smoke.outcome, observedSha }
    })
    return { id: obs.id, status, comparison, smokeOutcome: smoke.outcome }
  })
}

/** Project Deployments, Git & CI workspace summary. */
export async function getWorkspace (pool, accountId, projectId) {
  await transaction(pool, db => projectForMember(db, accountId, projectId))
  const [envs, observations, devices, deliveries] = await Promise.all([
    pool.query(
      `SELECT e.*, d.name AS reader_device_name,
              (d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false)) AS reader_online
       FROM project_environment e JOIN device d ON d.id = e.reader_device_id
       WHERE e.project_id = $1 ORDER BY e.name`, [projectId]),
    pool.query(
      `SELECT o.*, e.name AS environment_name, d.name AS device_name,
              (SELECT name FROM account WHERE id = o.initiator_account_id) AS initiator_name
       FROM environment_observation o
       JOIN project_environment e ON e.id = o.environment_id
       JOIN device d ON d.id = o.device_id
       WHERE o.project_id = $1 ORDER BY o.created_at DESC LIMIT 40`, [projectId]),
    pool.query(
      `SELECT id, name, (revoked_at IS NULL AND coalesce(connected_until > now(), false)) AS online
       FROM device WHERE account_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC`, [accountId]),
    pool.query(
      `SELECT t.id AS task_id, t.number AS task_number, t.instruction, t.status, t.work_item_id,
              r.name AS repository_name, r.default_branch, d.name AS computer_name,
              att.branch, att.result->>'headCommit' AS head_commit,
              pd.pr_number, pd.pr_url, pd.pr_state, pd.ci_state, pd.ci_checks, pd.head_sha, pd.merge_commit_sha
       FROM task t JOIN repository r ON r.id = t.repository_id JOIN device d ON d.id = r.device_id
       LEFT JOIN project_repository pr ON pr.id = t.project_repository_id
       LEFT JOIN attempt att ON att.task_id = t.id AND att.generation = t.generation
       LEFT JOIN pull_request_delivery pd ON pd.task_id = t.id
       WHERE CASE WHEN pr.id IS NULL THEN r.project_id ELSE pr.project_id END = $1
         AND t.mode NOT IN ('concierge', 'decision')
       ORDER BY t.updated_at DESC LIMIT 30`, [projectId])
  ])

  const latestByEnv = new Map()
  for (const obs of observations.rows) {
    if (!latestByEnv.has(obs.environment_id)) {
      const mapped = {
        id: obs.id, environmentId: obs.environment_id, environmentName: obs.environment_name,
        expectedSha: obs.expected_sha, observedSha: obs.observed_sha, servedRevision: obs.served_revision,
        comparison: obs.comparison, healthReady: obs.health_ready, smokeOutcome: obs.smoke_outcome,
        smokeSummary: obs.smoke_summary, checkResults: obs.check_results ?? [], logs: obs.logs,
        status: obs.status, reason: obs.reason, observedAt: obs.observed_at, createdAt: obs.created_at
      }
      latestByEnv.set(obs.environment_id, { ...mapped, qualifiesGate: qualifiesDeploymentGate(mapped) })
    }
  }

  return {
    projectId,
    environments: envs.rows.map(e => ({
      id: e.id, name: e.name, kind: e.kind, baseUrl: e.base_url,
      versionPath: e.version_path, healthPath: e.health_path,
      readerDeviceId: e.reader_device_id, readerDeviceName: e.reader_device_name,
      readerOnline: Boolean(e.reader_online), expectedSha: e.expected_sha,
      requiredChecks: e.required_checks ?? ['version', 'health'], logAllowed: Boolean(e.log_allowed),
      latest: latestByEnv.get(e.id) ?? null
    })),
    observations: observations.rows.map(obs => {
      const m = {
        id: obs.id, environmentId: obs.environment_id, environmentName: obs.environment_name,
        deviceName: obs.device_name, initiator: obs.initiator_name,
        expectedSha: obs.expected_sha, observedSha: obs.observed_sha, servedRevision: obs.served_revision,
        comparison: obs.comparison, healthReady: obs.health_ready, smokeOutcome: obs.smoke_outcome,
        smokeSummary: obs.smoke_summary, checkResults: obs.check_results ?? [], logs: obs.logs,
        status: obs.status, reason: obs.reason, observedAt: obs.observed_at, createdAt: obs.created_at
      }
      return { ...m, qualifiesGate: qualifiesDeploymentGate(m) }
    }),
    devices: devices.rows.map(d => ({ id: d.id, name: d.name, online: Boolean(d.online) })),
    gitAndCi: deliveries.rows.map(row => ({
      taskId: row.task_id, taskNumber: Number(row.task_number), title: row.instruction.split('\n')[0].slice(0, 120),
      status: row.status, workItemId: row.work_item_id, repositoryName: row.repository_name,
      defaultBranch: row.default_branch, computerName: row.computer_name, branch: row.branch,
      headCommit: row.head_sha || row.head_commit, prNumber: row.pr_number ? Number(row.pr_number) : null,
      prUrl: row.pr_url, prState: row.pr_state, ciState: row.ci_state, ciChecks: row.ci_checks ?? [],
      mergeCommitSha: row.merge_commit_sha
    }))
  }
}
