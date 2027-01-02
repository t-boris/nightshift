// Personal X-Ray settings, revision resolution, F06/F23 narrow Code Analyzer grants,
// static run orchestration (zero model tokens), Audit findings and revision-pinned Review marks (F49, F06, F23).
import { posix, win32 } from 'node:path'
import { folderOfProject, folderNameOf, githubCloneAddress, projectFolderOf } from '../shared/address.mjs'
import { canonical, newId, sha256 } from '../shared/protocol.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'
import * as github from './github.mjs'
import { projectForMember } from './project-members.mjs'

export const ANALYZER_NAME = 'nightshift-xray-static'
export const ANALYZER_VERSION = '1.0.0'
export const SCHEMA_VERSION = 1

const SHA_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i
const VIEWS = ['code', 'structure', 'pr_impact', 'audit', 'review']
const RUN_KINDS = ['static_map', 'pr_impact', 'audit']
const SELECTOR_KINDS = ['branch', 'commit', 'pr']

const logLine = (message, level = 'info') => ({ at: new Date().toISOString(), level, message: String(message).slice(0, 600) })

function copyLabelOf (clone) {
  if (!clone) return null
  const parts = String(clone.path ?? '').split(/[\\/]/).filter(Boolean)
  return parts.length >= 2 ? `${parts.at(-2)}/${parts.at(-1)}` : (parts.at(-1) || clone.name || null)
}

async function isProjectMember (db, projectId, accountId) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM project p WHERE p.id = $1 AND (p.account_id = $2 OR EXISTS (
       SELECT 1 FROM project_member m WHERE m.project_id = p.id AND m.account_id = $2
     ))`, [projectId, accountId])
  return rowCount > 0
}

/** Verify project repository belongs to `projectId`. */
async function projectRepoIn (db, projectId, projectRepositoryId) {
  const { rows: [row] } = await db.query(
    `SELECT id, project_id, name, git_address FROM project_repository
     WHERE id = $1 AND project_id = $2`, [projectRepositoryId, projectId])
  if (!row) throw new HttpError(404, 'Unknown repository for this project')
  return row
}

/**
 * Resolve effective Code Analyzer authority for `accountId` on `(projectId, projectRepositoryId, deviceId)`.
 * Device ownership replaces ONLY the lending check; membership and repository binding are always checked.
 */
async function resolveAuthority (db, { accountId, projectId, projectRepositoryId, deviceId, lock = false }) {
  const { rows: [device] } = await db.query(
    `SELECT d.id, d.name, d.account_id AS owner_id, d.revoked_at, d.paused, d.accepting_work,
            (d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false)) AS online,
            d.workspace_settings, d.stats, a.name AS owner_name
     FROM device d JOIN account a ON a.id = d.account_id
     WHERE d.id = $1 ${lock ? 'FOR SHARE OF d' : ''}`, [deviceId])
  if (!device || device.revoked_at) {
    return { ok: false, status: 404, code: 'device_unavailable', reason: 'This computer is unavailable or revoked.', nextAction: 'change_computer' }
  }
  const ownDevice = device.owner_id === accountId
  let grant = null
  if (!ownDevice) {
    const { rows: [g] } = await db.query(
      `SELECT g.*, owner.name AS owner_name
       FROM code_analyzer_grant g JOIN account owner ON owner.id = g.owner_account_id
       WHERE g.project_id = $1 AND g.project_repository_id = $2 AND g.device_id = $3
         AND g.grantee_account_id = $4 AND g.capability = 'code.analyze.read'
         AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at > now())
       ${lock ? 'FOR SHARE OF g' : ''}`,
      [projectId, projectRepositoryId, deviceId, accountId])
    if (!g) {
      return {
        ok: false, status: 403, code: 'grant_required',
        reason: `No active Code Analyzer grant on ${device.name} for this repository.`,
        nextAction: 'request_access', device
      }
    }
    grant = g
  }

  // Locate active permitted clone bound to this logical repository on this Mac.
  let clone = null
  if (grant?.repository_id) {
    const { rows: [bound] } = await db.query(
      `SELECT id, name, path, default_branch, head_commit, git_address, project_repository_id
       FROM repository
       WHERE id = $1 AND device_id = $2 AND project_repository_id = $3 AND removed_at IS NULL AND kind = 'git'`,
      [grant.repository_id, deviceId, projectRepositoryId])
    clone = bound ?? null
  } else {
    const { rows: [found] } = await db.query(
      `SELECT id, name, path, default_branch, head_commit, git_address, project_repository_id
       FROM repository
       WHERE device_id = $1 AND project_repository_id = $2 AND removed_at IS NULL AND kind = 'git'
       ORDER BY created_at DESC LIMIT 1`,
      [deviceId, projectRepositoryId])
    clone = found ?? null
  }

  return {
    ok: true,
    ownDevice,
    device,
    grant,
    clone,
    copyLabel: copyLabelOf(clone)
  }
}

// ---------------------------------------------------------------------------
// F06 / F23 Narrow Code Analyzer Grants & Single-Repo Lent-Mac Preparation
// ---------------------------------------------------------------------------

/** List active & recent Code Analyzer grants visible to `accountId` in `projectId`. */
export async function listGrants (pool, accountId, projectId) {
  await transaction(pool, db => projectForMember(db, accountId, projectId))
  const [{ rows: grants }, { rows: prepares }, { rows: members }, { rows: ownDevices }, { rows: projectRepos }] = await Promise.all([
    pool.query(
      `SELECT g.*, d.name AS device_name, (d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false)) AS device_online,
              owner.name AS owner_name, grantee.name AS grantee_name,
              pr.name AS repository_name, pr.git_address,
              r.path AS clone_path, r.removed_at AS clone_removed_at
       FROM code_analyzer_grant g
       JOIN device d ON d.id = g.device_id
       JOIN account owner ON owner.id = g.owner_account_id
       JOIN account grantee ON grantee.id = g.grantee_account_id
       JOIN project_repository pr ON pr.id = g.project_repository_id
       LEFT JOIN repository r ON r.id = g.repository_id AND r.removed_at IS NULL
       WHERE g.project_id = $1 AND (g.owner_account_id = $2 OR g.grantee_account_id = $2)
       ORDER BY g.revoked_at IS NOT NULL, g.created_at DESC`, [projectId, accountId]),
    pool.query(
      `SELECT p.*, d.name AS device_name, pr.name AS repository_name,
              req.name AS requester_name, owner.name AS owner_name
       FROM code_analyzer_prepare_request p
       JOIN device d ON d.id = p.device_id
       JOIN project_repository pr ON pr.id = p.project_repository_id
       JOIN account req ON req.id = p.requester_account_id
       JOIN account owner ON owner.id = p.owner_account_id
       WHERE p.project_id = $1 AND (p.owner_account_id = $2 OR p.requester_account_id = $2)
       ORDER BY p.created_at DESC LIMIT 30`, [projectId, accountId]),
    pool.query(
      `SELECT a.id, a.name, a.id = p.account_id AS owner
       FROM project p JOIN account a ON a.id = p.account_id OR a.id IN
         (SELECT account_id FROM project_member WHERE project_id = p.id)
       WHERE p.id = $1 ORDER BY a.name, a.id`, [projectId]),
    pool.query(
      `SELECT d.id, d.name, (d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false)) AS online
       FROM device d WHERE d.account_id = $1 AND d.revoked_at IS NULL ORDER BY d.name`, [accountId]),
    pool.query(
      `SELECT pr.id, pr.name, pr.git_address FROM project_repository pr
       WHERE pr.project_id = $1 ORDER BY pr.name, pr.id`, [projectId])
  ])

  return {
    grants: grants.map(g => ({
      id: g.id,
      projectId: g.project_id,
      projectRepositoryId: g.project_repository_id,
      repositoryName: g.repository_name,
      repositorySlug: github.githubSlug(g.git_address),
      deviceId: g.device_id,
      deviceName: g.device_name,
      deviceOnline: Boolean(g.device_online),
      repositoryId: g.clone_path ? g.repository_id : null,
      copyLabel: g.clone_path ? copyLabelOf({ path: g.clone_path, name: g.repository_name }) : null,
      ownerAccountId: g.owner_account_id,
      ownerName: g.owner_name,
      granteeAccountId: g.grantee_account_id,
      granteeName: g.grantee_name,
      capability: g.capability,
      version: g.version,
      expiresAt: g.expires_at,
      revokedAt: g.revoked_at,
      revokedReason: g.revoked_reason,
      active: !g.revoked_at && (!g.expires_at || new Date(g.expires_at) > new Date()),
      createdAt: g.created_at
    })),
    prepareRequests: prepares.map(p => ({
      id: p.id,
      projectId: p.project_id,
      projectRepositoryId: p.project_repository_id,
      repositoryName: p.repository_name,
      deviceId: p.device_id,
      deviceName: p.device_name,
      grantId: p.grant_id,
      requesterAccountId: p.requester_account_id,
      requesterName: p.requester_name,
      ownerAccountId: p.owner_account_id,
      ownerName: p.owner_name,
      status: p.status,
      repositoryId: p.repository_id,
      selection: p.selection_snapshot ?? {},
      error: p.error,
      createdAt: p.created_at
    })),
    members,
    ownDevices,
    repositories: projectRepos.map(r => ({ id: r.id, name: r.name, slug: github.githubSlug(r.git_address) }))
  }
}

/** Issue or bump a narrow `code.analyze.read` grant on one of the caller's own Macs for a named project member. */
export async function createGrant (pool, accountId, projectId, input) {
  const deviceId = String(input?.deviceId ?? '')
  const projectRepositoryId = String(input?.projectRepositoryId ?? '')
  const grantee = String(input?.grantee ?? '').trim()
  const explicitRepoId = input?.repositoryId ? String(input.repositoryId) : null
  let expiresAt = null
  if (input?.expiresAt) {
    const parsed = new Date(input.expiresAt)
    if (Number.isNaN(parsed.getTime()) || parsed <= new Date()) {
      throw new HttpError(400, 'Grant expiry must be a future date and time')
    }
    expiresAt = parsed.toISOString()
  }
  if (!grantee) throw new HttpError(400, 'Choose a project member to grant Code Analyzer access')
  if (grantee === accountId) throw new HttpError(400, 'You already own this computer')

  return transaction(pool, async db => {
    const { rows: [project] } = await db.query('SELECT id, account_id AS owner FROM project WHERE id = $1 FOR SHARE', [projectId])
    if (!project || !(await isProjectMember(db, projectId, accountId))) throw new HttpError(404, 'Unknown project')
    if (!(await isProjectMember(db, projectId, grantee))) throw new HttpError(404, 'Unknown project member')
    const { rows: [device] } = await db.query(
      'SELECT id, name FROM device WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL FOR UPDATE',
      [deviceId, accountId])
    if (!device) throw new HttpError(404, 'Unknown computer')
    const repo = await projectRepoIn(db, projectId, projectRepositoryId)

    let boundCloneId = null
    if (explicitRepoId) {
      const { rows: [clone] } = await db.query(
        `SELECT id FROM repository WHERE id = $1 AND device_id = $2 AND project_repository_id = $3
           AND removed_at IS NULL AND kind = 'git'`,
        [explicitRepoId, deviceId, projectRepositoryId])
      if (!clone) throw new HttpError(409, 'That local copy does not match this computer and repository')
      boundCloneId = clone.id
    } else {
      const { rows: [clone] } = await db.query(
        `SELECT id FROM repository WHERE device_id = $1 AND project_repository_id = $2
           AND removed_at IS NULL AND kind = 'git' ORDER BY created_at DESC LIMIT 1`,
        [deviceId, projectRepositoryId])
      boundCloneId = clone?.id ?? null
    }

    const { rows: [existing] } = await db.query(
      `SELECT id, version FROM code_analyzer_grant
       WHERE project_id = $1 AND project_repository_id = $2 AND device_id = $3
         AND grantee_account_id = $4 AND capability = 'code.analyze.read' AND revoked_at IS NULL
       FOR UPDATE`,
      [projectId, projectRepositoryId, deviceId, grantee])

    let id, version
    if (existing) {
      id = existing.id
      version = existing.version + 1
      await db.query(
        `UPDATE code_analyzer_grant SET repository_id = $2, version = $3, expires_at = $4, updated_at = now()
         WHERE id = $1`,
        [id, boundCloneId, version, expiresAt])
    } else {
      id = newId('xgr')
      version = 1
      await db.query(
        `INSERT INTO code_analyzer_grant
           (id, project_id, project_repository_id, device_id, repository_id, owner_account_id, grantee_account_id, capability, version, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'code.analyze.read',1,$8)`,
        [id, projectId, projectRepositoryId, deviceId, boundCloneId, accountId, grantee, expiresAt])
    }

    const detail = { grantId: id, deviceId, deviceName: device.name, projectRepositoryId, repositoryName: repo.name, grantee, version, capability: 'code.analyze.read' }
    await record(db, { owner: project.owner, by: person(accountId), subject: 'project', id: projectId, action: 'grant_code_analyzer', detail })
    await record(db, { owner: accountId, by: person(accountId), subject: 'device', id: deviceId, action: 'grant_code_analyzer', detail })
    return { id, version, repositoryId: boundCloneId, capability: 'code.analyze.read', expiresAt }
  })
}

/** Revoke a Code Analyzer grant: immediately blocks queued runs, invalidates leases, and stops late output. */
export async function revokeGrant (pool, accountId, grantId, input = {}) {
  const reason = String(input?.reason ?? 'Revoked by the computer owner').trim().slice(0, 300) || 'Revoked by the computer owner'
  return transaction(pool, async db => {
    const { rows: [grant] } = await db.query(
      `SELECT g.*, p.account_id AS project_owner FROM code_analyzer_grant g
       JOIN project p ON p.id = g.project_id
       WHERE g.id = $1 AND g.owner_account_id = $2 FOR UPDATE OF g`, [grantId, accountId])
    if (!grant) throw new HttpError(404, 'Unknown analyzer grant')
    if (grant.revoked_at) return { id: grantId, revoked: true, blockedRuns: 0 }

    await db.query(
      `UPDATE code_analyzer_grant SET revoked_at = now(), revoked_reason = $2, updated_at = now() WHERE id = $1`,
      [grantId, reason])

    // Block all queued runs and invalidate active leases on running runs bound to this grant
    const blocked = await db.query(
      `UPDATE xray_run SET
         status = 'blocked',
         status_reason = $2,
         next_action = 'request_access',
         lease_expires_at = now(),
         cancel_requested_at = coalesce(cancel_requested_at, now()),
         cancelled_by = $3,
         finished_at = coalesce(finished_at, now()),
         logs = logs || $4::jsonb,
         updated_at = now()
       WHERE grant_id = $1 AND status IN ('queued', 'running')
       RETURNING id`,
      [grantId, `Code Analyzer access revoked: ${reason}`, accountId,
        JSON.stringify([logLine(`Access revoked by computer owner: ${reason}`, 'warn')])])

    await db.query(
      `UPDATE code_analyzer_prepare_request SET status = 'cancelled', error = $2, updated_at = now()
       WHERE grant_id = $1 AND status IN ('pending', 'queued')`,
      [grantId, `Grant revoked: ${reason}`])

    const detail = { grantId, deviceId: grant.device_id, projectRepositoryId: grant.project_repository_id, grantee: grant.grantee_account_id, blockedRuns: blocked.rowCount }
    await record(db, { owner: grant.project_owner, by: person(accountId), subject: 'project', id: grant.project_id, action: 'revoke_code_analyzer', detail })
    await record(db, { owner: accountId, by: person(accountId), subject: 'device', id: grant.device_id, action: 'revoke_code_analyzer', detail })
    return { id: grantId, revoked: true, blockedRuns: blocked.rowCount, deviceId: grant.device_id }
  })
}

/**
 * Request preparation of a single repository on a chosen Mac while preserving the user's X-Ray selection.
 * Own Mac: queues a single-repo clone immediately (when working folder is set).
 * Lent Mac: creates a pending single-repo preparation request addressed to the Mac's owner (never clones under a read grant).
 */
export async function requestPrepare (pool, accountId, projectId, input) {
  const projectRepositoryId = String(input?.projectRepositoryId ?? '')
  const deviceId = String(input?.deviceId ?? '')
  const selectionSnapshot = {
    selectorKind: SELECTOR_KINDS.includes(input?.selectorKind) ? input.selectorKind : 'branch',
    selectorValue: String(input?.selectorValue ?? '').slice(0, 200),
    resolvedSha: SHA_RE.test(input?.resolvedSha ?? '') ? input.resolvedSha.toLowerCase() : null,
    mode: VIEWS.includes(input?.mode) ? input.mode : 'code'
  }

  return transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    const repo = await projectRepoIn(db, projectId, projectRepositoryId)
    const auth = await resolveAuthority(db, { accountId, projectId, projectRepositoryId, deviceId, lock: true })
    if (!auth.ok) throw new HttpError(auth.status, auth.reason)
    if (auth.clone) {
      return { status: 'ready', repositoryId: auth.clone.id, copyLabel: auth.copyLabel, selection: selectionSnapshot }
    }
    const cloneUrl = githubCloneAddress(repo.git_address)
    if (!cloneUrl) throw new HttpError(409, 'This repository does not have a GitHub address to clone automatically.')

    if (auth.ownDevice) {
      const ws = auth.device.workspace_settings ?? {}
      const stats = auth.device.stats ?? {}
      const workspace = stats && Object.hasOwn(stats, 'workspace') && (!ws.at || stats.at > ws.at) ? stats.workspace : ws.path
      if (ws.pending) throw new HttpError(409, 'Wait for this computer to confirm its working folder.')
      if (!workspace) throw new HttpError(409, 'Choose a working folder for this computer first.')
      await db.query(
        `SELECT pg_advisory_xact_lock(hashtext('repo_prepare'), hashtext($1))`,
        [`${deviceId}:${projectId}:${cloneUrl}`])
      const { rows: [existingReq] } = await db.query(
        `SELECT id FROM repository_request
         WHERE device_id = $1 AND project_id = $2 AND kind = 'clone' AND url = $3 AND status = 'pending'
         ORDER BY created_at DESC LIMIT 1`,
        [deviceId, projectId, cloneUrl])
      if (existingReq) {
        return { status: 'queued', repositoryRequestId: existingReq.id, ownDevice: true, existing: true, selection: selectionSnapshot }
      }
      const reqId = newId('repreq')
      const name = projectFolderOf(folderNameOf(cloneUrl), repo.id)
      await db.query(
        `INSERT INTO repository_request (id, account_id, device_id, project_id, kind, url, name)
         VALUES ($1,$2,$3,$4,'clone',$5,$6)`,
        [reqId, accountId, deviceId, projectId, cloneUrl, name])
      return { status: 'queued', repositoryRequestId: reqId, ownDevice: true, existing: false, selection: selectionSnapshot }
    }

    // Lent Mac: send a single-repo preparation request to the Mac owner (never clone under a read grant!)
    const { rows: [existing] } = await db.query(
      `SELECT id, status FROM code_analyzer_prepare_request
       WHERE project_id = $1 AND project_repository_id = $2 AND device_id = $3
         AND requester_account_id = $4 AND status IN ('pending', 'queued')
       LIMIT 1`,
      [projectId, projectRepositoryId, deviceId, accountId])
    if (existing) {
      await db.query('UPDATE code_analyzer_prepare_request SET selection_snapshot = $2, updated_at = now() WHERE id = $1',
        [existing.id, JSON.stringify(selectionSnapshot)])
      return { id: existing.id, status: existing.status, ownDevice: false, existing: true, selection: selectionSnapshot }
    }
    const id = newId('xprep')
    await db.query(
      `INSERT INTO code_analyzer_prepare_request
         (id, project_id, project_repository_id, device_id, grant_id, requester_account_id, owner_account_id, status, selection_snapshot)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8)`,
      [id, projectId, projectRepositoryId, deviceId, auth.grant.id, accountId, auth.device.owner_id, JSON.stringify(selectionSnapshot)])
    return { id, status: 'pending', ownDevice: false, ownerName: auth.device.owner_name, selection: selectionSnapshot }
  })
}

/** Computer owner approves or declines a teammate's single-repo preparation request on their Mac. */
export async function answerPrepareRequest (pool, accountId, prepareId, input = {}) {
  const approve = input?.approve === true
  const reason = String(input?.reason ?? '').trim().slice(0, 300)
  return transaction(pool, async db => {
    const { rows: [prep] } = await db.query(
      `SELECT p.*, pr.git_address, pr.name AS repo_name
       FROM code_analyzer_prepare_request p
       JOIN project_repository pr ON pr.id = p.project_repository_id
       WHERE p.id = $1 AND p.owner_account_id = $2 FOR UPDATE OF p`,
      [prepareId, accountId])
    if (!prep) throw new HttpError(404, 'Unknown preparation request')
    if (prep.status !== 'pending') return { id: prep.id, status: prep.status }
    if (!approve) {
      await db.query(`UPDATE code_analyzer_prepare_request SET status = 'declined', error = $2, updated_at = now() WHERE id = $1`,
        [prep.id, reason || 'Declined by the computer owner'])
      return { id: prep.id, status: 'declined' }
    }
    const { rows: [device] } = await db.query(
      'SELECT id, workspace_settings, stats FROM device WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL FOR UPDATE',
      [prep.device_id, accountId])
    if (!device) throw new HttpError(409, 'This computer is no longer active')
    // Check if already cloned on this device
    const { rows: [existingClone] } = await db.query(
      `SELECT id FROM repository WHERE device_id = $1 AND project_repository_id = $2 AND removed_at IS NULL AND kind = 'git' LIMIT 1`,
      [prep.device_id, prep.project_repository_id])
    if (existingClone) {
      await db.query(`UPDATE code_analyzer_prepare_request SET status = 'done', repository_id = $2, updated_at = now() WHERE id = $1`,
        [prep.id, existingClone.id])
      if (prep.grant_id) {
        await db.query(`UPDATE code_analyzer_grant SET repository_id = $2, updated_at = now() WHERE id = $1 AND revoked_at IS NULL`,
          [prep.grant_id, existingClone.id])
      }
      return { id: prep.id, status: 'done', repositoryId: existingClone.id }
    }

    const ws = device.workspace_settings ?? {}
    const stats = device.stats ?? {}
    const workspace = stats && Object.hasOwn(stats, 'workspace') && (!ws.at || stats.at > ws.at) ? stats.workspace : ws.path
    if (ws.pending) throw new HttpError(409, 'Wait for this computer to confirm its working folder.')
    if (!workspace) throw new HttpError(409, 'Choose a working folder for this computer first.')
    const cloneUrl = githubCloneAddress(prep.git_address)
    if (!cloneUrl) throw new HttpError(409, 'This repository has no GitHub clone URL.')

    await db.query(
      `SELECT pg_advisory_xact_lock(hashtext('repo_prepare'), hashtext($1))`,
      [`${prep.device_id}:${prep.project_id}:${cloneUrl}`])
    const { rows: [existingReq] } = await db.query(
      `SELECT id FROM repository_request
       WHERE device_id = $1 AND project_id = $2 AND kind = 'clone' AND url = $3 AND status = 'pending'
       ORDER BY created_at DESC LIMIT 1`,
      [prep.device_id, prep.project_id, cloneUrl])
    const reqId = existingReq?.id ?? newId('repreq')
    if (!existingReq) {
      const name = projectFolderOf(folderNameOf(cloneUrl), prep.project_repository_id)
      await db.query(
        `INSERT INTO repository_request (id, account_id, device_id, project_id, kind, url, name)
         VALUES ($1,$2,$3,$4,'clone',$5,$6)`,
        [reqId, accountId, prep.device_id, prep.project_id, cloneUrl, name])
    }
    await db.query(
      `UPDATE code_analyzer_prepare_request SET status = 'queued', repository_request_id = $2, updated_at = now() WHERE id = $1`,
      [prep.id, reqId])
    return { id: prep.id, status: 'queued', repositoryRequestId: reqId }
  })
}

// ---------------------------------------------------------------------------
// F49 Personal Workspace, Preferences & Revision Resolution
// ---------------------------------------------------------------------------

/** Full personal X-Ray workspace snapshot for one project member. */
export async function getWorkspace (pool, githubApp, accountId, projectId) {
  await transaction(pool, db => projectForMember(db, accountId, projectId))
  const [
    { rows: [pref] },
    { rows: projectRepos },
    { rows: ownDevices },
    { rows: ownClones },
    { rows: activeGrants },
    { rows: personalRuns },
    { rows: sharedRuns },
    { rows: deviceRuns },
    { rows: prepares },
    { rows: ownPrepares },
    { rows: findings },
    { rows: prDeliveries }
  ] = await Promise.all([
    pool.query('SELECT * FROM xray_preference WHERE account_id = $1 AND project_id = $2', [accountId, projectId]),
    pool.query(
      `SELECT pr.id, pr.name, pr.git_address,
         (SELECT r.default_branch FROM repository r JOIN device d ON d.id = r.device_id
          WHERE r.project_repository_id = pr.id AND r.removed_at IS NULL AND d.revoked_at IS NULL
          ORDER BY (d.account_id = $2) DESC, r.created_at DESC LIMIT 1) AS default_branch,
         (SELECT r.head_commit FROM repository r JOIN device d ON d.id = r.device_id
          WHERE r.project_repository_id = pr.id AND r.removed_at IS NULL AND d.revoked_at IS NULL
          ORDER BY (d.account_id = $2) DESC, (r.head_commit IS NOT NULL) DESC, r.created_at DESC LIMIT 1) AS head_commit
       FROM project_repository pr
       WHERE pr.project_id = $1 ORDER BY pr.name, pr.id`, [projectId, accountId]),
    pool.query(
      `SELECT d.id, d.name, d.platform, d.paused, d.accepting_work, d.account_id AS owner_id, a.name AS owner_name,
              (d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false)) AS online
       FROM device d JOIN account a ON a.id = d.account_id
       WHERE d.account_id = $1 AND d.revoked_at IS NULL ORDER BY d.name`, [accountId]),
    pool.query(
      `SELECT r.id, r.name, r.path, r.device_id, r.project_repository_id, r.default_branch, r.head_commit
       FROM repository r JOIN device d ON d.id = r.device_id
       WHERE d.account_id = $1 AND r.removed_at IS NULL AND d.revoked_at IS NULL AND r.kind = 'git'
         AND r.project_repository_id IN (SELECT id FROM project_repository WHERE project_id = $2)`,
      [accountId, projectId]),
    pool.query(
      `SELECT g.*, d.name AS device_name, d.platform, d.paused, d.accepting_work,
              (d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false)) AS online,
              owner.name AS owner_name, r.path AS clone_path, r.name AS clone_name, r.default_branch, r.head_commit
       FROM code_analyzer_grant g
       JOIN device d ON d.id = g.device_id AND d.revoked_at IS NULL
       JOIN account owner ON owner.id = g.owner_account_id
       LEFT JOIN repository r ON r.id = g.repository_id AND r.removed_at IS NULL AND r.kind = 'git'
       WHERE g.project_id = $1 AND g.grantee_account_id = $2 AND g.capability = 'code.analyze.read'
         AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at > now())
       ORDER BY d.name, g.created_at DESC`, [projectId, accountId]),
    pool.query(
      `SELECT xr.id, xr.project_repository_id, xr.device_id, xr.device_owner_id, xr.repository_id,
              xr.grant_id, xr.grant_version, xr.initiator_account_id, xr.task_id, xr.work_item_id,
              xr.kind, xr.selector_kind, xr.selector_value, xr.resolved_sha, xr.base_sha, xr.head_sha,
              xr.pr_number, xr.pr_url, xr.analyzer_name, xr.analyzer_version, xr.schema_version,
              xr.status, xr.status_reason, xr.next_action, xr.provider_calls, xr.tokens_used,
              xr.shared_with_project, xr.shared_at, xr.started_at, xr.finished_at, xr.created_at,
              xr.result->'counts' AS counts, xr.result->'snapshotHash' AS snapshot_hash,
              pr.name AS repository_name, pr.git_address, d.name AS device_name,
              init.name AS initiator_name, owner.name AS device_owner_name, r.path AS clone_path
       FROM xray_run xr
       JOIN project_repository pr ON pr.id = xr.project_repository_id
       JOIN device d ON d.id = xr.device_id
       JOIN account init ON init.id = xr.initiator_account_id
       JOIN account owner ON owner.id = xr.device_owner_id
       LEFT JOIN repository r ON r.id = xr.repository_id
       WHERE xr.project_id = $1 AND xr.initiator_account_id = $2
       ORDER BY xr.created_at DESC LIMIT 50`, [projectId, accountId]),
    pool.query(
      `SELECT xr.id, xr.project_repository_id, xr.device_id, xr.device_owner_id, xr.initiator_account_id,
              xr.kind, xr.selector_kind, xr.selector_value, xr.resolved_sha, xr.base_sha, xr.head_sha,
              xr.pr_number, xr.pr_url, xr.analyzer_name, xr.analyzer_version, xr.schema_version,
              xr.status, xr.provider_calls, xr.tokens_used, xr.shared_at, xr.finished_at, xr.created_at,
              xr.result->'counts' AS counts, xr.result->'snapshotHash' AS snapshot_hash,
              pr.name AS repository_name, pr.git_address, d.name AS device_name,
              init.name AS initiator_name, owner.name AS device_owner_name, r.path AS clone_path
       FROM xray_run xr
       JOIN project_repository pr ON pr.id = xr.project_repository_id AND pr.project_id = xr.project_id
       JOIN device d ON d.id = xr.device_id
       JOIN account init ON init.id = xr.initiator_account_id
       JOIN account owner ON owner.id = xr.device_owner_id
       LEFT JOIN repository r ON r.id = xr.repository_id
       WHERE xr.project_id = $1 AND xr.shared_with_project = true AND xr.status = 'succeeded'
         AND xr.initiator_account_id <> $2
       ORDER BY xr.shared_at DESC, xr.created_at DESC LIMIT 30`, [projectId, accountId]),
    // Mac owner sees metadata of guest runs on their Mac and can stop them — NEVER sees private maps or logs!
    pool.query(
      `SELECT xr.id, xr.project_repository_id, xr.device_id, xr.kind, xr.resolved_sha, xr.status,
              xr.status_reason, xr.created_at, xr.finished_at, xr.grant_id, xr.grant_version,
              pr.name AS repository_name, d.name AS device_name, init.name AS initiator_name
       FROM xray_run xr
       JOIN project_repository pr ON pr.id = xr.project_repository_id
       JOIN device d ON d.id = xr.device_id
       JOIN account init ON init.id = xr.initiator_account_id
       WHERE xr.project_id = $1 AND xr.device_owner_id = $2 AND xr.initiator_account_id <> $2
       ORDER BY xr.created_at DESC LIMIT 30`, [projectId, accountId]),
    pool.query(
      `SELECT p.*, d.name AS device_name, pr.name AS repository_name, owner.name AS owner_name, req.name AS requester_name
       FROM code_analyzer_prepare_request p
       JOIN device d ON d.id = p.device_id
       JOIN project_repository pr ON pr.id = p.project_repository_id
       JOIN account owner ON owner.id = p.owner_account_id
       JOIN account req ON req.id = p.requester_account_id
       WHERE p.project_id = $1 AND (p.requester_account_id = $2 OR p.owner_account_id = $2)
       ORDER BY p.created_at DESC LIMIT 20`, [projectId, accountId]),
    pool.query(
      `SELECT rq.id, rq.device_id, rq.url, rq.name, rq.status, rq.error, rq.repository_id, rq.created_at, rq.finished_at,
              d.name AS device_name
       FROM repository_request rq
       JOIN device d ON d.id = rq.device_id
       WHERE rq.project_id = $1 AND rq.account_id = $2 AND rq.kind = 'clone'
       ORDER BY rq.created_at DESC LIMIT 20`, [projectId, accountId]),
    pool.query(
      `SELECT f.*, a.name AS author_name, pr.name AS repository_name
       FROM xray_finding f
       JOIN account a ON a.id = f.author_account_id
       JOIN project_repository pr ON pr.id = f.project_repository_id
       WHERE f.project_id = $1 ORDER BY f.created_at DESC LIMIT 100`, [projectId]),
    pool.query(
      `SELECT pd.task_id, pd.project_repository_id, pd.work_item_id, pd.repository_slug, pd.pr_number, pd.pr_url,
              pd.head_branch, pd.head_sha, pd.base_branch, pd.pr_state, pd.ci_state, pd.github_author
       FROM pull_request_delivery pd
       WHERE pd.project_id = $1 ORDER BY pd.updated_at DESC LIMIT 30`, [projectId])
  ])

  const repoHeadById = new Map(projectRepos.map(r => [r.id, r.head_commit]))

  // Build eligible computers list per repository (own Macs + explicitly lent Macs)
  const computers = []
  for (const d of ownDevices) {
    const clones = ownClones.filter(c => c.device_id === d.id)
    computers.push({
      id: d.id,
      name: d.name,
      platform: d.platform,
      online: Boolean(d.online),
      paused: Boolean(d.paused),
      own: true,
      ownerId: d.owner_id,
      ownerName: d.owner_name,
      grant: null,
      copiesByRepo: Object.fromEntries(clones.map(c => [c.project_repository_id, {
        repositoryId: c.id,
        copyLabel: copyLabelOf(c),
        defaultBranch: c.default_branch,
        headCommit: c.head_commit
      }]))
    })
  }
  const lentByDevice = new Map()
  for (const g of activeGrants) {
    if (!lentByDevice.has(g.device_id)) {
      lentByDevice.set(g.device_id, {
        id: g.device_id,
        name: g.device_name,
        platform: g.platform,
        online: Boolean(g.online),
        paused: Boolean(g.paused),
        own: false,
        ownerId: g.owner_account_id,
        ownerName: g.owner_name,
        grantsByRepo: {},
        copiesByRepo: {}
      })
    }
    const entry = lentByDevice.get(g.device_id)
    entry.grantsByRepo[g.project_repository_id] = {
      id: g.id,
      version: g.version,
      capability: g.capability,
      ownerName: g.owner_name,
      expiresAt: g.expires_at,
      repositoryId: g.clone_path ? g.repository_id : null,
      copyLabel: g.clone_path ? copyLabelOf({ path: g.clone_path, name: g.clone_name }) : null
    }
    if (g.clone_path) {
      entry.copiesByRepo[g.project_repository_id] = {
        repositoryId: g.repository_id,
        copyLabel: copyLabelOf({ path: g.clone_path, name: g.clone_name }),
        defaultBranch: g.default_branch,
        headCommit: g.head_commit
      }
    }
  }
  computers.push(...lentByDevice.values())

  const formatRunSummary = r => {
    const currentHead = repoHeadById.get(r.project_repository_id)
    const branchMoved = Boolean(r.selector_kind === 'branch' && currentHead && r.resolved_sha && currentHead !== r.resolved_sha)
    const versionChanged = r.analyzer_version !== ANALYZER_VERSION || r.schema_version !== SCHEMA_VERSION
    return {
      id: r.id,
      projectRepositoryId: r.project_repository_id,
      repositoryName: r.repository_name,
      repositorySlug: github.githubSlug(r.git_address),
      deviceId: r.device_id,
      deviceName: r.device_name,
      deviceOwnerId: r.device_owner_id,
      deviceOwnerName: r.device_owner_name,
      copyLabel: copyLabelOf(r.clone_path ? { path: r.clone_path, name: r.repository_name } : null),
      grantId: r.grant_id,
      grantVersion: r.grant_version,
      initiatorAccountId: r.initiator_account_id,
      initiatorName: r.initiator_name,
      own: r.initiator_account_id === accountId,
      taskId: r.task_id,
      workItemId: r.work_item_id,
      kind: r.kind,
      selectorKind: r.selector_kind,
      selectorValue: r.selector_value,
      resolvedSha: r.resolved_sha,
      baseSha: r.base_sha,
      headSha: r.head_sha,
      prNumber: r.pr_number,
      prUrl: r.pr_url,
      analyzer: { name: r.analyzer_name, version: r.analyzer_version, schemaVersion: r.schema_version },
      status: r.status,
      statusReason: r.status_reason,
      nextAction: r.next_action,
      counts: r.counts ?? null,
      snapshotHash: r.snapshot_hash ?? null,
      providerCalls: r.provider_calls,
      tokensUsed: r.tokens_used,
      sharedWithProject: Boolean(r.shared_with_project),
      sharedAt: r.shared_at,
      stale: branchMoved || versionChanged,
      staleReasons: [
        branchMoved ? `Branch tip moved to ${currentHead.slice(0, 12)}` : null,
        versionChanged ? `Analyzer updated to ${ANALYZER_VERSION} (schema v${SCHEMA_VERSION})` : null
      ].filter(Boolean),
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      createdAt: r.created_at
    }
  }

  return {
    projectId,
    analyzer: { name: ANALYZER_NAME, version: ANALYZER_VERSION, schemaVersion: SCHEMA_VERSION },
    preferences: pref ? {
      projectRepositoryId: pref.project_repository_id,
      deviceId: pref.device_id,
      defaultView: pref.default_view,
      revisionByRepo: pref.revision_by_repo ?? {},
      filters: pref.filters ?? {}
    } : {
      projectRepositoryId: projectRepos[0]?.id ?? null,
      deviceId: computers[0]?.id ?? null,
      defaultView: 'code',
      revisionByRepo: {},
      filters: {}
    },
    repositories: projectRepos.map(r => ({
      id: r.id,
      name: r.name,
      gitAddress: r.git_address,
      slug: github.githubSlug(r.git_address),
      defaultBranch: r.default_branch ?? 'main',
      headCommit: r.head_commit
    })),
    computers,
    pullRequests: prDeliveries,
    runs: personalRuns.map(formatRunSummary),
    sharedRuns: sharedRuns.map(formatRunSummary),
    deviceRuns: deviceRuns.map(r => ({
      id: r.id,
      projectRepositoryId: r.project_repository_id,
      repositoryName: r.repository_name,
      deviceId: r.device_id,
      deviceName: r.device_name,
      initiatorName: r.initiator_name,
      kind: r.kind,
      resolvedSha: r.resolved_sha,
      grantId: r.grant_id,
      grantVersion: r.grant_version,
      status: r.status,
      statusReason: r.status_reason,
      createdAt: r.created_at,
      finishedAt: r.finished_at
    })),
    prepareRequests: prepares,
    ownPrepareRequests: ownPrepares.map(rq => {
      const matched = projectRepos.find(pr => {
        const cloneUrl = githubCloneAddress(pr.git_address)
        return (cloneUrl && rq.url && cloneUrl === rq.url) || (pr.git_address && rq.url && pr.git_address === rq.url)
      })
      return {
        id: rq.id,
        deviceId: rq.device_id,
        deviceName: rq.device_name,
        projectRepositoryId: matched?.id ?? null,
        url: rq.url,
        name: rq.name,
        status: rq.status,
        error: rq.error,
        repositoryId: rq.repository_id,
        createdAt: rq.created_at,
        finishedAt: rq.finished_at
      }
    }),
    findings: findings.map(formatFinding)
  }
}

/** Save personal X-Ray defaults (strictly private per account + project, with per-repo revision preferences). */
export async function savePreferences (pool, accountId, projectId, input = {}) {
  const defaultView = VIEWS.includes(input.defaultView) ? input.defaultView : 'code'
  const projectRepositoryId = input.projectRepositoryId ? String(input.projectRepositoryId) : null
  const deviceId = input.deviceId ? String(input.deviceId) : null
  const revisionByRepo = (input.revisionByRepo && typeof input.revisionByRepo === 'object' && !Array.isArray(input.revisionByRepo))
    ? input.revisionByRepo : null
  const filters = (input.filters && typeof input.filters === 'object' && !Array.isArray(input.filters))
    ? input.filters : null

  return transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    if (projectRepositoryId) await projectRepoIn(db, projectId, projectRepositoryId)
    if (deviceId && projectRepositoryId) {
      const auth = await resolveAuthority(db, { accountId, projectId, projectRepositoryId, deviceId })
      if (!auth.ok) throw new HttpError(auth.status, auth.reason)
    }
    await db.query(
      `INSERT INTO xray_preference (account_id, project_id, project_repository_id, device_id, default_view, revision_by_repo, filters, updated_at)
       VALUES ($1,$2,$3,$4,$5, coalesce($6::jsonb, '{}'::jsonb), coalesce($7::jsonb, '{}'::jsonb), now())
       ON CONFLICT (account_id, project_id) DO UPDATE SET
         project_repository_id = coalesce($3, xray_preference.project_repository_id),
         device_id = coalesce($4, xray_preference.device_id),
         default_view = $5,
         revision_by_repo = CASE WHEN $6::jsonb IS NULL THEN xray_preference.revision_by_repo ELSE xray_preference.revision_by_repo || $6::jsonb END,
         filters = CASE WHEN $7::jsonb IS NULL THEN xray_preference.filters ELSE $7::jsonb END,
         updated_at = now()`,
      [accountId, projectId, projectRepositoryId, deviceId, defaultView,
        revisionByRepo ? JSON.stringify(revisionByRepo) : null,
        filters ? JSON.stringify(filters) : null])
    const { rows: [saved] } = await db.query(
      'SELECT * FROM xray_preference WHERE account_id = $1 AND project_id = $2', [accountId, projectId])
    return {
      projectRepositoryId: saved.project_repository_id,
      deviceId: saved.device_id,
      defaultView: saved.default_view,
      revisionByRepo: saved.revision_by_repo,
      filters: saved.filters
    }
  })
}

/**
 * Resolve a repository + branch/PR/commit selector + chosen Mac into an opaque verified full-SHA selection.
 */
export async function resolveSelection (pool, githubApp, accountId, projectId, input = {}) {
  const projectRepositoryId = String(input.projectRepositoryId ?? '')
  const deviceId = String(input.deviceId ?? '')
  const selectorKind = SELECTOR_KINDS.includes(input.selectorKind) ? input.selectorKind : 'branch'
  const selectorValue = String(input.selectorValue ?? '').trim().slice(0, 200)
  const taskId = input.taskId ? String(input.taskId) : null
  const workItemId = input.workItemId ? String(input.workItemId) : null

  return transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    const repo = await projectRepoIn(db, projectId, projectRepositoryId)
    const slug = github.githubSlug(repo.git_address)
    const auth = await resolveAuthority(db, { accountId, projectId, projectRepositoryId, deviceId })
    if (!auth.ok) throw new HttpError(auth.status, auth.reason)

    let resolvedSha = null
    let baseSha = input.baseSha && SHA_RE.test(input.baseSha) ? input.baseSha.toLowerCase() : null
    let headSha = input.headSha && SHA_RE.test(input.headSha) ? input.headSha.toLowerCase() : null
    let prNumber = null
    let prUrl = null
    let effectiveSelector = selectorValue || auth.clone?.default_branch || 'main'

    if (selectorKind === 'commit') {
      if (!SHA_RE.test(selectorValue)) {
        throw new HttpError(400, 'Enter a full 40-character (or 64-character) commit SHA.')
      }
      resolvedSha = selectorValue.toLowerCase()
    } else if (selectorKind === 'pr') {
      // Support PR number, PR URL, or taskId with linked pull_request_delivery
      const urlMatch = /^https:\/\/github\.com\/([a-z0-9-]+\/[a-z0-9_.-]+)\/pull\/([1-9]\d{0,9})\/?$/i.exec(selectorValue)
      if (urlMatch) {
        if (slug && urlMatch[1].toLowerCase() !== slug) {
          throw new HttpError(409, `Pull request belongs to ${urlMatch[1].toLowerCase()}, not bound repository ${slug}.`)
        }
        prNumber = Number(urlMatch[2])
        prUrl = `https://github.com/${urlMatch[1].toLowerCase()}/pull/${prNumber}`
      } else if (/^#?[1-9]\d{0,9}$/.test(selectorValue)) {
        prNumber = Number(selectorValue.replace(/^#/, ''))
        if (slug) prUrl = `https://github.com/${slug}/pull/${prNumber}`
      }
      // First look up NightShift delivery record for taskId or prNumber
      let deliveryRow = null
      if (taskId) {
        const { rows: [d] } = await db.query(
          `SELECT pd.*, att.base_commit, att.result->>'headCommit' AS att_head
           FROM pull_request_delivery pd
           LEFT JOIN task t ON t.id = pd.task_id
           LEFT JOIN attempt att ON att.task_id = t.id AND att.generation = t.generation
           WHERE pd.task_id = $1 AND pd.project_id = $2`, [taskId, projectId])
        deliveryRow = d ?? null
        if (!deliveryRow) {
          // Local task change without GitHub PR yet: use exact attempt base_commit + headCommit
          const { rows: [att] } = await db.query(
            `SELECT a.base_commit, a.result->>'headCommit' AS head_commit, a.branch
             FROM attempt a JOIN task t ON t.id = a.task_id
             WHERE t.id = $1 AND a.mode IN ('change', 'refresh') AND a.result->>'headCommit' IS NOT NULL
             ORDER BY a.generation DESC LIMIT 1`, [taskId])
          if (att?.head_commit && att?.base_commit) {
            baseSha = att.base_commit
            headSha = att.head_commit
            resolvedSha = att.head_commit
            effectiveSelector = att.branch || `task:${taskId}`
          }
        }
      } else if (prNumber) {
        const { rows: [d] } = await db.query(
          `SELECT pd.*, att.base_commit
           FROM pull_request_delivery pd
           LEFT JOIN task t ON t.id = pd.task_id
           LEFT JOIN attempt att ON att.task_id = t.id AND att.generation = t.generation
           WHERE pd.project_id = $1 AND pd.project_repository_id = $2 AND pd.pr_number = $3
           ORDER BY pd.updated_at DESC LIMIT 1`, [projectId, projectRepositoryId, prNumber])
        deliveryRow = d ?? null
      }

      if (deliveryRow) {
        prNumber = deliveryRow.pr_number
        prUrl = deliveryRow.pr_url
        headSha = deliveryRow.head_sha
        baseSha = baseSha || deliveryRow.base_commit || auth.clone?.head_commit || null
        resolvedSha = deliveryRow.head_sha
        effectiveSelector = `PR #${prNumber}`
      } else if (prNumber && slug && !resolvedSha) {
        const pr = await github.pullRequest(db, githubApp, accountId, slug, prNumber).catch(() => null)
        if (!pr?.head?.sha) throw new HttpError(404, `Pull request #${prNumber} was not found in ${slug}.`)
        if (pr.base?.repo?.full_name?.toLowerCase() !== slug) {
          throw new HttpError(409, `Pull request #${prNumber} does not target bound repository ${slug}.`)
        }
        headSha = pr.head.sha.toLowerCase()
        baseSha = pr.base?.sha?.toLowerCase() ?? baseSha
        prUrl = pr.html_url || prUrl
        resolvedSha = headSha
        effectiveSelector = `PR #${prNumber}`
      }
      if (!resolvedSha && headSha) resolvedSha = headSha
      if (!resolvedSha) throw new HttpError(400, 'Enter a PR number, PR URL, or choose a task with a checked revision.')
    } else {
      // Branch selector: match local clone default branch or query GitHub branch head
      const branch = effectiveSelector
      if (auth.clone && auth.clone.default_branch === branch && auth.clone.head_commit) {
        resolvedSha = auth.clone.head_commit.toLowerCase()
      } else if (slug) {
        const ghHead = await github.branchHead(db, githubApp, accountId, slug, branch).catch(() => null)
        if (ghHead) resolvedSha = ghHead
      }
      if (!resolvedSha && auth.clone?.head_commit && (!selectorValue || selectorValue === 'HEAD')) {
        resolvedSha = auth.clone.head_commit.toLowerCase()
      }
      if (!resolvedSha) {
        // Check any active clone of this project repository in the project as fallback metadata
        const { rows: [anyClone] } = await db.query(
          `SELECT r.head_commit FROM repository r JOIN device d ON d.id = r.device_id
           WHERE r.project_repository_id = $1 AND r.default_branch = $2 AND r.head_commit IS NOT NULL
             AND r.removed_at IS NULL AND d.revoked_at IS NULL LIMIT 1`,
          [projectRepositoryId, branch])
        if (anyClone?.head_commit) resolvedSha = anyClone.head_commit.toLowerCase()
      }
      if (!resolvedSha) {
        throw new HttpError(404, `Could not resolve branch "${branch}" to an exact commit SHA. Specify a full commit SHA or prepare the repository first.`)
      }
    }

    const selectionId = newId('xsel')
    await db.query(
      `INSERT INTO xray_selection
         (id, account_id, project_id, project_repository_id, device_id, device_owner_id, repository_id,
          grant_id, grant_version, selector_kind, selector_value, resolved_sha, base_sha, head_sha,
          pr_number, pr_url, task_id, work_item_id, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18, now() + interval '30 minutes')`,
      [selectionId, accountId, projectId, projectRepositoryId, deviceId, auth.device.owner_id, auth.clone?.id ?? null,
        auth.grant?.id ?? null, auth.grant?.version ?? null, selectorKind, effectiveSelector, resolvedSha,
        baseSha, headSha, prNumber, prUrl, taskId, workItemId])

    const missingCopy = !auth.clone
    const nextAction = missingCopy
      ? (auth.ownDevice ? 'prepare_copy' : 'request_prepare')
      : !auth.device.online
        ? 'reconnect'
        : 'run_analysis'

    return {
      selectionId,
      projectRepositoryId,
      repositoryName: repo.name,
      repositorySlug: slug,
      device: {
        id: auth.device.id,
        name: auth.device.name,
        online: Boolean(auth.device.online),
        own: auth.ownDevice,
        ownerId: auth.device.owner_id,
        ownerName: auth.device.owner_name
      },
      grant: auth.grant ? {
        id: auth.grant.id,
        version: auth.grant.version,
        capability: auth.grant.capability,
        ownerName: auth.grant.owner_name,
        expiresAt: auth.grant.expires_at
      } : null,
      copyReady: !missingCopy,
      missingCopy,
      copyLabel: auth.copyLabel,
      repositoryId: auth.clone?.id ?? null,
      selectorKind,
      selectorValue: effectiveSelector,
      resolvedSha,
      baseSha,
      headSha,
      prNumber,
      prUrl,
      nextAction
    }
  })
}

// ---------------------------------------------------------------------------
// F49 Run Submission, Execution Lifecycle, Lease Verification & Evidence Read
// ---------------------------------------------------------------------------

/** Submit a static X-Ray / PR Impact / Audit run (idempotent, verified, zero model calls). */
export async function createRun (pool, accountId, projectId, requestKey, input = {}) {
  const key = typeof requestKey === 'string' && /^[A-Za-z0-9_-]{8,100}$/.test(requestKey)
    ? requestKey : newId('xreq')
  const kind = RUN_KINDS.includes(input.kind) ? input.kind : 'static_map'
  const selectionId = input.selection ? String(input.selection) : null

  return transaction(pool, async db => {
    const { rows: [project] } = await db.query('SELECT id, account_id AS owner FROM project WHERE id = $1 FOR SHARE', [projectId])
    if (!project || !(await isProjectMember(db, projectId, accountId))) throw new HttpError(404, 'Unknown project')

    let sel = null
    if (selectionId) {
      const { rows: [s] } = await db.query(
        'SELECT * FROM xray_selection WHERE id = $1 AND account_id = $2 AND project_id = $3',
        [selectionId, accountId, projectId])
      if (!s) throw new HttpError(404, 'Unknown or expired revision selection. Resolve the revision again.')
      if (new Date(s.expires_at) <= new Date()) {
        throw new HttpError(409, 'Revision selection expired. Resolve the revision again before running.')
      }
      sel = s
    }

    const projectRepositoryId = String(input.projectRepositoryId || sel?.project_repository_id || '')
    const deviceId = String(input.deviceId || sel?.device_id || '')
    const selectorKind = SELECTOR_KINDS.includes(input.selectorKind) ? input.selectorKind : (sel?.selector_kind ?? 'commit')
    const selectorValue = String(input.selectorValue || sel?.selector_value || '').trim().slice(0, 200)
    const resolvedSha = String(input.resolvedSha || sel?.resolved_sha || '').toLowerCase()
    const baseSha = (input.baseSha || sel?.base_sha || null)?.toLowerCase() ?? null
    const headSha = (input.headSha || sel?.head_sha || (kind === 'pr_impact' ? resolvedSha : null))?.toLowerCase() ?? null
    const prNumber = input.prNumber ?? sel?.pr_number ?? null
    const prUrl = input.prUrl ?? sel?.pr_url ?? null
    const taskId = input.taskId || sel?.task_id || null
    const workItemId = input.workItemId || sel?.work_item_id || null

    if (!projectRepositoryId || !deviceId) throw new HttpError(400, 'Select a project repository and computer.')
    if (!SHA_RE.test(resolvedSha)) throw new HttpError(400, 'Resolve a full commit SHA before starting analysis.')
    if (kind === 'pr_impact' && (!baseSha || !SHA_RE.test(baseSha) || !headSha || !SHA_RE.test(headSha))) {
      throw new HttpError(400, 'PR Impact requires both exact base and head commit SHAs.')
    }

    // Validate project repo membership (rejects forged repo 2 under grant 1!)
    const repo = await projectRepoIn(db, projectId, projectRepositoryId)

    const payloadHash = sha256(canonical({
      projectRepositoryId, deviceId, kind, selectorKind, selectorValue, resolvedSha, baseSha, headSha, prNumber, taskId, workItemId
    }))
    await db.query(
      `SELECT pg_advisory_xact_lock(hashtext('xray_run'), hashtext($1))`,
      [`${accountId}:${projectId}:${key}`])
    const { rows: [existing] } = await db.query(
      'SELECT id, request_hash, status, status_reason, next_action, resolved_sha FROM xray_run WHERE initiator_account_id = $1 AND project_id = $2 AND request_key = $3',
      [accountId, projectId, key])
    if (existing) {
      if (existing.request_hash !== payloadHash) {
        throw new HttpError(409, 'This request key was already used with a different X-Ray selection.')
      }
      return { id: existing.id, existing: true, status: existing.status, statusReason: existing.status_reason, nextAction: existing.next_action, resolvedSha: existing.resolved_sha }
    }

    // Re-check effective authority at submit time (membership + device + repo + grant + version + clone)
    const auth = await resolveAuthority(db, { accountId, projectId, projectRepositoryId, deviceId, lock: true })
    if (!auth.ok) {
      throw new HttpError(auth.status, auth.reason)
    }
    if (sel?.grant_id && auth.grant && (sel.grant_id !== auth.grant.id || sel.grant_version !== auth.grant.version)) {
      throw new HttpError(409, 'The Code Analyzer grant changed since selection. Resolve and confirm again.')
    }

    // Missing local copy -> fail clearly with prepare action without cloning under read grant
    if (!auth.clone) {
      throw new HttpError(409, auth.ownDevice
        ? `${repo.name} is not prepared on ${auth.device.name}. Use Prepare on this computer first.`
        : `${repo.name} is not prepared on ${auth.device.name}. Request preparation from ${auth.device.owner_name} first.`)
    }

    const id = newId('xrun')
    const offline = !auth.device.online
    const statusReason = offline ? `${auth.device.name} is offline. Queued until it reconnects.` : null
    const nextAction = offline ? 'reconnect' : null
    const initLogs = [
      logLine(`Queued static ${kind} for ${repo.name} @ ${resolvedSha.slice(0, 12)} on ${auth.device.name} (owner: ${auth.device.owner_name}, copy: ${auth.copyLabel})`),
      ...(auth.grant ? [logLine(`Authorized by Code Analyzer grant ${auth.grant.id} v${auth.grant.version} (code.analyze.read)`)] : []),
      ...(offline ? [logLine(`${auth.device.name} is currently offline; waiting for reconnection`, 'warn')] : [])
    ]

    // Persist optional custom workflow citations & QA links cleanly in logs/result seed metadata if provided
    const initialInput = (input.workflows || input.qaLinks || input.qaScenarios)
      ? {
          _input: {
            workflows: Array.isArray(input.workflows) ? input.workflows : [],
            qaLinks: Array.isArray(input.qaLinks) ? input.qaLinks : [],
            qaScenarios: Array.isArray(input.qaScenarios) ? input.qaScenarios : []
          }
        }
      : null

    await db.query(
      `INSERT INTO xray_run
         (id, project_id, project_repository_id, device_id, device_owner_id, repository_id, grant_id, grant_version,
          initiator_account_id, selection_id, request_key, request_hash, task_id, work_item_id,
          kind, selector_kind, selector_value, resolved_sha, base_sha, head_sha, pr_number, pr_url,
          analyzer_name, analyzer_version, schema_version, status, status_reason, next_action, logs, result,
          provider_calls, tokens_used)
       VALUES
         ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,'queued',$26,$27,$28::jsonb,$29::jsonb,0,0)`,
      [id, projectId, projectRepositoryId, deviceId, auth.device.owner_id, auth.clone.id,
        auth.grant?.id ?? null, auth.grant?.version ?? null,
        accountId, selectionId, key, payloadHash, taskId, workItemId,
        kind, selectorKind, selectorValue || resolvedSha.slice(0, 12), resolvedSha, baseSha, headSha, prNumber, prUrl,
        ANALYZER_NAME, ANALYZER_VERSION, SCHEMA_VERSION, statusReason, nextAction,
        JSON.stringify(initLogs), initialInput ? JSON.stringify(initialInput) : null])

    await record(db, {
      owner: project.owner, by: person(accountId), subject: 'project', id: projectId,
      action: 'start_xray_run',
      detail: { runId: id, kind, projectRepositoryId, deviceId, resolvedSha, grantId: auth.grant?.id ?? null, grantVersion: auth.grant?.version ?? null }
    })

    return {
      id,
      existing: false,
      status: 'queued',
      statusReason,
      nextAction,
      deviceId,
      resolvedSha,
      baseSha,
      headSha,
      copyLabel: auth.copyLabel,
      grantVersion: auth.grant?.version ?? null,
      providerCalls: 0,
      tokensUsed: 0
    }
  })
}

/** Read one X-Ray run. Re-checks source repository rights on every read; never exposes private logs on shared reads. */
export async function getRun (pool, accountId, runId) {
  const { rows: [r] } = await pool.query(
    `SELECT xr.*, pr.name AS repository_name, pr.git_address, pr.project_id AS repo_project_id,
            d.name AS device_name, (d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false)) AS device_online,
            init.name AS initiator_name, owner.name AS device_owner_name,
            repo.path AS clone_path, repo.default_branch, repo.head_commit AS current_head,
            pd.head_sha AS current_pr_head
     FROM xray_run xr
     JOIN project_repository pr ON pr.id = xr.project_repository_id
     JOIN device d ON d.id = xr.device_id
     JOIN account init ON init.id = xr.initiator_account_id
     JOIN account owner ON owner.id = xr.device_owner_id
     LEFT JOIN repository repo ON repo.id = xr.repository_id
     LEFT JOIN pull_request_delivery pd ON pd.task_id = xr.task_id
     WHERE xr.id = $1`, [runId])
  if (!r) throw new HttpError(404, 'Unknown X-Ray run')

  const isInitiator = r.initiator_account_id === accountId
  const member = await isProjectMember(pool, r.project_id, accountId)
  // Source access check: even a shared map requires current project membership and repo still bound to project!
  if (!isInitiator) {
    if (!r.shared_with_project || !member || r.repo_project_id !== r.project_id) {
      throw new HttpError(404, 'Unknown X-Ray run')
    }
  } else if (!member) {
    throw new HttpError(404, 'Unknown X-Ray run')
  }

  const branchMoved = Boolean(r.selector_kind === 'branch' && r.current_head && r.current_head !== r.resolved_sha)
  const prHeadMoved = Boolean(r.kind === 'pr_impact' && r.current_pr_head && r.head_sha && r.current_pr_head !== r.head_sha)
  const versionChanged = r.analyzer_version !== ANALYZER_VERSION || r.schema_version !== SCHEMA_VERSION
  const staleReasons = [
    branchMoved ? `Branch tip moved from ${r.resolved_sha.slice(0, 12)} to ${r.current_head.slice(0, 12)}` : null,
    prHeadMoved ? `PR head moved from ${r.head_sha.slice(0, 12)} to ${r.current_pr_head.slice(0, 12)}` : null,
    versionChanged ? `Analyzer version ${r.analyzer_version} (current: ${ANALYZER_VERSION})` : null
  ].filter(Boolean)

  const cleanResult = r.result && !r.result._input ? r.result : null

  return {
    id: r.id,
    projectId: r.project_id,
    projectRepositoryId: r.project_repository_id,
    repositoryName: r.repository_name,
    repositorySlug: github.githubSlug(r.git_address),
    deviceId: r.device_id,
    deviceName: r.device_name,
    deviceOnline: Boolean(r.device_online),
    deviceOwnerId: r.device_owner_id,
    deviceOwnerName: r.device_owner_name,
    copyLabel: copyLabelOf(r.clone_path ? { path: r.clone_path, name: r.repository_name } : null),
    grantId: r.grant_id,
    grantVersion: r.grant_version,
    initiatorAccountId: r.initiator_account_id,
    initiatorName: r.initiator_name,
    own: isInitiator,
    taskId: r.task_id,
    workItemId: r.work_item_id,
    kind: r.kind,
    selectorKind: r.selector_kind,
    selectorValue: r.selector_value,
    resolvedSha: r.resolved_sha,
    baseSha: r.base_sha,
    headSha: r.head_sha,
    prNumber: r.pr_number,
    prUrl: r.pr_url,
    analyzer: { name: r.analyzer_name, version: r.analyzer_version, schemaVersion: r.schema_version },
    status: r.status,
    statusReason: r.status_reason,
    nextAction: r.next_action,
    // Private execution logs are strictly visible only to the initiator!
    logs: isInitiator ? (Array.isArray(r.logs) ? r.logs : []) : [],
    result: cleanResult,
    providerCalls: r.provider_calls,
    tokensUsed: r.tokens_used,
    sharedWithProject: Boolean(r.shared_with_project),
    sharedAt: r.shared_at,
    stale: staleReasons.length > 0,
    staleReasons,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    createdAt: r.created_at
  }
}

/** Toggle explicit sharing of a completed map with project members who still have source access. */
export async function shareRun (pool, accountId, runId, { shared } = {}) {
  const on = shared === true
  return transaction(pool, async db => {
    const { rows: [run] } = await db.query(
      'SELECT id, status, project_id, initiator_account_id FROM xray_run WHERE id = $1 AND initiator_account_id = $2 FOR UPDATE',
      [runId, accountId])
    if (!run) throw new HttpError(404, 'Unknown X-Ray run')
    if (on && run.status !== 'succeeded') throw new HttpError(409, 'Only a completed X-Ray map can be shared.')
    await db.query(
      `UPDATE xray_run SET shared_with_project = $2, shared_at = CASE WHEN $2 THEN now() ELSE NULL END, updated_at = now()
       WHERE id = $1`,
      [runId, on])
    return { id: runId, sharedWithProject: on }
  })
}

/** Cancel/stop an X-Ray run (allowed for the initiator OR the Mac owner per F06/F23 DEC-001). */
export async function cancelRun (pool, accountId, runId) {
  return transaction(pool, async db => {
    const { rows: [run] } = await db.query(
      `SELECT xr.*, p.account_id AS project_owner FROM xray_run xr JOIN project p ON p.id = xr.project_id
       WHERE xr.id = $1 AND (xr.initiator_account_id = $2 OR xr.device_owner_id = $2) FOR UPDATE OF xr`,
      [runId, accountId])
    if (!run) throw new HttpError(404, 'Unknown X-Ray run')
    if (!['queued', 'running'].includes(run.status)) return { id: run.id, status: run.status }
    const byOwner = run.device_owner_id === accountId && run.initiator_account_id !== accountId
    const { rows: [actor] } = await db.query('SELECT name FROM account WHERE id = $1', [accountId])
    const reason = byOwner
      ? `Stopped by the computer owner (${actor?.name ?? 'owner'})`
      : 'Cancelled by the initiator'
    await db.query(
      `UPDATE xray_run SET status = 'cancelled', status_reason = $2, cancel_requested_at = now(),
         cancelled_by = $3, lease_expires_at = now(), finished_at = now(),
         logs = logs || $4::jsonb, updated_at = now()
       WHERE id = $1`,
      [runId, reason, accountId, JSON.stringify([logLine(reason, 'warn')])])
    await record(db, {
      owner: run.project_owner, by: person(accountId), subject: 'project', id: run.project_id,
      action: 'cancel_xray_run', detail: { runId, byComputerOwner: byOwner }
    })
    return { id: run.id, status: 'cancelled', reason, deviceId: run.device_id }
  })
}

/** Open verified source evidence at an exact (repo, SHA, path, startLine-endLine) after rechecking source rights. */
export async function readEvidence (pool, accountId, runId, { path, line, endLine }) {
  const run = await getRun(pool, accountId, runId)
  if (!run.result) throw new HttpError(409, 'This run has no analyzed snapshot yet.')
  const relPath = String(path ?? '').trim()
  const start = Math.max(1, Number.parseInt(line, 10) || 1)
  const end = Math.max(start, Number.parseInt(endLine, 10) || start)
  const fileMeta = run.result.files?.[relPath]
  if (!fileMeta) throw new HttpError(404, `File "${relPath}" is not part of commit ${run.resolvedSha.slice(0, 12)}.`)

  const exactKey = `${relPath}:${start}:${end}`
  let excerpt = run.result.excerpts?.[exactKey] ?? null
  if (!excerpt) {
    // Find any overlapping excerpt in the same file at the exact verified commit
    const match = Object.values(run.result.excerpts ?? {}).find(e =>
      e.path === relPath && start >= e.contextStart && start <= e.contextEnd)
    if (match) excerpt = match
  }
  const slug = run.repositorySlug
  const githubUrl = slug ? `https://github.com/${slug}/blob/${run.resolvedSha}/${relPath}#L${start}${end > start ? `-L${end}` : ''}` : null
  return {
    runId: run.id,
    projectRepositoryId: run.projectRepositoryId,
    sha: run.resolvedSha,
    path: relPath,
    blobId: fileMeta.blobId,
    sha256: fileMeta.sha256,
    startLine: start,
    endLine: end,
    linesCount: fileMeta.linesCount,
    language: fileMeta.language,
    symbols: fileMeta.symbols ?? [],
    excerpt,
    githubUrl,
    stale: run.stale,
    staleReasons: run.staleReasons
  }
}

// ---------------------------------------------------------------------------
// Executor-Side Claim / Lease Renewal / Finish (Strictly Authorized + Zero Model Calls)
// ---------------------------------------------------------------------------

/** Re-verify ALL 5 invariants inside a DB transaction before claiming, renewing, or accepting output. */
async function verifyRunExecutionInvariants (db, deviceId, run) {
  const { rows: [device] } = await db.query(
    'SELECT id, account_id, revoked_at, paused, accepting_work FROM device WHERE id = $1 FOR SHARE', [deviceId])
  if (!device || device.revoked_at) return { ok: false, reason: 'This computer has been revoked.', nextAction: 'change_computer' }

  const member = await isProjectMember(db, run.project_id, run.initiator_account_id)
  if (!member) return { ok: false, reason: 'Initiator is no longer a member of this project.', nextAction: 'request_access' }

  const { rows: [pr] } = await db.query(
    'SELECT id, project_id, git_address FROM project_repository WHERE id = $1 AND project_id = $2',
    [run.project_repository_id, run.project_id])
  if (!pr) return { ok: false, reason: 'Repository is no longer bound to this project.', nextAction: 'change_repository' }

  const { rows: [clone] } = await db.query(
    `SELECT id, path, git_address FROM repository
     WHERE id = $1 AND device_id = $2 AND project_repository_id = $3 AND removed_at IS NULL AND kind = 'git'`,
    [run.repository_id, deviceId, run.project_repository_id])
  if (!clone) return { ok: false, reason: 'The permitted local copy is no longer available on this computer.', nextAction: 'prepare_copy' }

  if (run.initiator_account_id !== device.account_id) {
    if (!run.grant_id || !run.grant_version) {
      return { ok: false, reason: 'Missing Code Analyzer grant for this computer.', nextAction: 'request_access' }
    }
    const { rows: [grant] } = await db.query(
      `SELECT id, version, repository_id, revoked_at, expires_at FROM code_analyzer_grant
       WHERE id = $1 AND project_id = $2 AND project_repository_id = $3 AND device_id = $4
         AND grantee_account_id = $5 AND capability = 'code.analyze.read'`,
      [run.grant_id, run.project_id, run.project_repository_id, deviceId, run.initiator_account_id])
    if (!grant || grant.revoked_at) {
      return { ok: false, reason: 'Code Analyzer grant was revoked by the computer owner.', nextAction: 'request_access' }
    }
    if (grant.expires_at && new Date(grant.expires_at) <= new Date()) {
      return { ok: false, reason: 'Code Analyzer grant expired.', nextAction: 'request_access' }
    }
    if (grant.version !== run.grant_version) {
      return { ok: false, reason: 'Code Analyzer grant version changed; resolve and retry explicitly.', nextAction: 'resolve_again' }
    }
    if (grant.repository_id && grant.repository_id !== clone.id) {
      return { ok: false, reason: 'Permitted local copy binding changed.', nextAction: 'resolve_again' }
    }
  }

  return { ok: true, device, pr, clone }
}

/** Claim the next eligible queued X-Ray run for `deviceId`, blocking any queued runs whose grant/binding expired. */
export async function claimRun (pool, deviceId, leaseSeconds = 60) {
  return transaction(pool, async db => {
    const { rows: [dev] } = await db.query(
      'SELECT id, account_id, revoked_at, paused, accepting_work FROM device WHERE id = $1 FOR UPDATE', [deviceId])
    if (!dev || dev.revoked_at || dev.paused || !dev.accepting_work) return { run: null }

    const { rows: queued } = await db.query(
      `SELECT * FROM xray_run WHERE device_id = $1 AND status = 'queued' ORDER BY created_at ASC LIMIT 10 FOR UPDATE SKIP LOCKED`,
      [deviceId])

    for (const run of queued) {
      const valid = await verifyRunExecutionInvariants(db, deviceId, run)
      if (!valid.ok) {
        await db.query(
          `UPDATE xray_run SET status = 'blocked', status_reason = $2, next_action = $3,
             finished_at = now(), logs = logs || $4::jsonb, updated_at = now()
           WHERE id = $1`,
          [run.id, valid.reason, valid.nextAction, JSON.stringify([logLine(`Blocked before read: ${valid.reason}`, 'warn')])])
        continue
      }

      const leaseId = newId('xlse')
      const generation = run.generation + 1
      await db.query(
        `UPDATE xray_run SET status = 'running', status_reason = NULL, next_action = NULL,
           lease_id = $2, lease_expires_at = now() + make_interval(secs => $3), generation = $4,
           started_at = coalesce(started_at, now()), logs = logs || $5::jsonb, updated_at = now()
         WHERE id = $1`,
        [run.id, leaseId, leaseSeconds, generation,
          JSON.stringify([logLine(`Claimed by executor (lease ${leaseId}, generation ${generation})`)])])

      // Load project secretFiles policy so the executor never reads secret files
      const { rows: [proj] } = await db.query('SELECT output_policy FROM project WHERE id = $1', [run.project_id])
      const secretFiles = Array.isArray(proj?.output_policy?.secretFiles) ? proj.output_policy.secretFiles : []
      const seedInput = run.result?._input ?? {}

      return {
        run: {
          id: run.id,
          leaseId,
          generation,
          ttlSeconds: leaseSeconds,
          projectId: run.project_id,
          projectRepositoryId: run.project_repository_id,
          repositoryId: run.repository_id,
          expectedGitAddress: valid.pr.git_address || null,
          kind: run.kind,
          resolvedSha: run.resolved_sha,
          baseSha: run.base_sha,
          headSha: run.head_sha,
          prNumber: run.pr_number,
          secretFiles,
          workflows: seedInput.workflows ?? [],
          qaLinks: seedInput.qaLinks ?? [],
          qaScenarios: seedInput.qaScenarios ?? []
        }
      }
    }

    return { run: null }
  })
}

/** Online lease renewal called by the executor immediately before reading Git objects and before upload. */
export async function renewRun (pool, deviceId, runId, { leaseId, generation } = {}, leaseSeconds = 60) {
  return transaction(pool, async db => {
    const { rows: [run] } = await db.query(
      'SELECT * FROM xray_run WHERE id = $1 AND device_id = $2 FOR UPDATE', [runId, deviceId])
    if (!run) return { ok: false, reason: 'Unknown X-Ray run' }
    if (run.status !== 'running' || run.cancel_requested_at || run.lease_id !== leaseId || run.generation !== generation) {
      return { ok: false, reason: run.status_reason || 'Run was cancelled or superseded' }
    }
    if (run.lease_expires_at && new Date(run.lease_expires_at) <= new Date()) {
      return { ok: false, reason: 'Lease expired' }
    }
    const valid = await verifyRunExecutionInvariants(db, deviceId, run)
    if (!valid.ok) {
      await db.query(
        `UPDATE xray_run SET status = 'blocked', status_reason = $2, next_action = $3,
           lease_expires_at = now(), finished_at = now(), logs = logs || $4::jsonb, updated_at = now()
         WHERE id = $1`,
        [runId, valid.reason, valid.nextAction, JSON.stringify([logLine(`Lease refused: ${valid.reason}`, 'warn')])])
      return { ok: false, reason: valid.reason }
    }
    await db.query(
      `UPDATE xray_run SET lease_expires_at = now() + make_interval(secs => $2), updated_at = now() WHERE id = $1`,
      [runId, leaseSeconds])
    return { ok: true, ttlSeconds: leaseSeconds }
  })
}

/** Accept completed static analysis output ONLY if lease, grant, and membership are still valid. Rejects late output. */
export async function finishRun (pool, deviceId, runId, input = {}) {
  const { leaseId, generation, status, reason, nextAction, logs = [], result = null } = input
  return transaction(pool, async db => {
    const { rows: [run] } = await db.query(
      'SELECT * FROM xray_run WHERE id = $1 AND device_id = $2 FOR UPDATE', [runId, deviceId])
    if (!run) throw new HttpError(404, 'Unknown X-Ray run')
    // Strictly reject late output after cancellation, revocation, or lease expiry!
    if (run.status !== 'running' || run.cancel_requested_at || run.lease_id !== leaseId || run.generation !== generation) {
      return { accepted: false, reason: run.status_reason || 'Run is no longer active; late output rejected.' }
    }
    if (run.lease_expires_at && new Date(run.lease_expires_at) <= new Date()) {
      return { accepted: false, reason: 'Lease expired; late output rejected.' }
    }
    const valid = await verifyRunExecutionInvariants(db, deviceId, run)
    if (!valid.ok) {
      await db.query(
        `UPDATE xray_run SET status = 'blocked', status_reason = $2, next_action = $3,
           lease_expires_at = now(), finished_at = now(), logs = logs || $4::jsonb, updated_at = now()
         WHERE id = $1`,
        [runId, valid.reason, valid.nextAction, JSON.stringify([logLine(`Late output rejected: ${valid.reason}`, 'warn')])])
      return { accepted: false, reason: valid.reason }
    }

    const finalStatus = status === 'succeeded' ? 'succeeded' : (status === 'blocked' ? 'blocked' : 'failed')
    const appendedLogs = Array.isArray(logs) ? logs.slice(0, 200).map(l =>
      typeof l === 'string' ? logLine(l) : { at: l?.at || new Date().toISOString(), level: l?.level || 'info', message: String(l?.message ?? '').slice(0, 600) }
    ) : []

    // Enforce zero model calls / zero tokens invariant on static runs
    const sanitizedResult = finalStatus === 'succeeded' && result && typeof result === 'object'
      ? { ...result, providerCalls: 0, tokensUsed: 0 }
      : null

    await db.query(
      `UPDATE xray_run SET
         status = $2,
         status_reason = $3,
         next_action = $4,
         logs = logs || $5::jsonb,
         result = $6::jsonb,
         provider_calls = 0,
         tokens_used = 0,
         finished_at = now(),
         updated_at = now()
       WHERE id = $1`,
      [runId, finalStatus, reason ? String(reason).slice(0, 500) : null, nextAction ? String(nextAction).slice(0, 60) : null,
        JSON.stringify(appendedLogs), sanitizedResult ? JSON.stringify(sanitizedResult) : null])

    return { accepted: true, status: finalStatus }
  })
}

/** Check whether `deviceId` has queued X-Ray work (used by channel.mjs to nudge connected executors). */
export async function pendingDigest (pool, deviceId) {
  const { rows } = await pool.query(
    `SELECT id, status, cancel_requested_at IS NOT NULL AS cancelling FROM xray_run
     WHERE device_id = $1 AND status IN ('queued', 'running') ORDER BY created_at LIMIT 20`, [deviceId])
  return rows.map(r => `${r.id}:${r.status}:${r.cancelling ? 1 : 0}`).join(',')
}

// ---------------------------------------------------------------------------
// Audit Findings & Revision-Pinned Review Marks (AuditHost / ChangeReviewStore)
// ---------------------------------------------------------------------------

function formatFinding (row) {
  return {
    id: row.id,
    projectId: row.project_id,
    projectRepositoryId: row.project_repository_id,
    repositoryName: row.repository_name ?? null,
    xrayRunId: row.xray_run_id,
    workItemId: row.work_item_id,
    taskId: row.task_id,
    authorAccountId: row.author_account_id,
    authorName: row.author_name ?? null,
    headSha: row.head_sha,
    kind: row.kind,
    severity: row.severity,
    status: row.status,
    rule: row.rule,
    title: row.title,
    detail: row.detail,
    filePath: row.file_path,
    blobId: row.blob_id,
    startLine: row.start_line,
    endLine: row.end_line,
    symbol: row.symbol,
    prNumber: row.pr_number,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export async function createFinding (pool, accountId, projectId, input = {}) {
  const projectRepositoryId = String(input.projectRepositoryId ?? '')
  const headSha = String(input.headSha ?? '').toLowerCase()
  const kind = ['audit', 'review', 'unresolved', 'impact'].includes(input.kind) ? input.kind : 'audit'
  const severity = ['info', 'warning', 'high', 'bug'].includes(input.severity) ? input.severity : 'warning'
  const title = String(input.title ?? '').trim().slice(0, 300)
  const detail = String(input.detail ?? '').trim().slice(0, 4000)
  const filePath = String(input.filePath ?? '').trim().slice(0, 500)
  const startLine = Number.parseInt(input.startLine, 10)
  const endLine = Math.max(startLine || 1, Number.parseInt(input.endLine, 10) || startLine || 1)
  if (!SHA_RE.test(headSha)) throw new HttpError(400, 'A full commit SHA is required for a cited finding.')
  if (!title || !filePath || !Number.isInteger(startLine) || startLine < 1) {
    throw new HttpError(400, 'Title, file path, and a 1-based line number are required.')
  }

  return transaction(pool, async db => {
    const { rows: [project] } = await db.query('SELECT id, account_id AS owner FROM project WHERE id = $1 FOR SHARE', [projectId])
    if (!project || !(await isProjectMember(db, projectId, accountId))) throw new HttpError(404, 'Unknown project')
    await projectRepoIn(db, projectId, projectRepositoryId)

    const id = newId('xfnd')
    await db.query(
      `INSERT INTO xray_finding
         (id, project_id, project_repository_id, xray_run_id, work_item_id, task_id, author_account_id,
          head_sha, kind, severity, status, rule, title, detail, file_path, blob_id, start_line, end_line, symbol, pr_number)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'open',$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
      [id, projectId, projectRepositoryId, input.xrayRunId || null, input.workItemId || null, input.taskId || null,
        accountId, headSha, kind, severity, input.rule ? String(input.rule).slice(0, 120) : null,
        title, detail, filePath, input.blob ? String(input.blob).slice(0, 80) : null,
        startLine, endLine, input.symbol ? String(input.symbol).slice(0, 200) : null,
        Number.isInteger(input.prNumber) ? input.prNumber : null])

    await record(db, {
      owner: project.owner, by: person(accountId), subject: 'project', id: projectId,
      action: 'attach_xray_finding', detail: { findingId: id, filePath, startLine, headSha, taskId: input.taskId || null, workItemId: input.workItemId || null }
    })

    const { rows: [row] } = await db.query(
      `SELECT f.*, a.name AS author_name, pr.name AS repository_name
       FROM xray_finding f JOIN account a ON a.id = f.author_account_id
       JOIN project_repository pr ON pr.id = f.project_repository_id WHERE f.id = $1`, [id])
    return formatFinding(row)
  })
}

export async function updateFinding (pool, accountId, findingId, input = {}) {
  const status = String(input.status ?? '')
  if (!['open', 'kept', 'resolved', 'dismissed', 'superseded'].includes(status)) {
    throw new HttpError(400, 'Status must be open, kept, resolved, dismissed or superseded.')
  }
  return transaction(pool, async db => {
    const { rows: [f] } = await db.query('SELECT * FROM xray_finding WHERE id = $1 FOR UPDATE', [findingId])
    if (!f || !(await isProjectMember(db, f.project_id, accountId))) throw new HttpError(404, 'Unknown audit finding')
    await db.query('UPDATE xray_finding SET status = $2, updated_at = now() WHERE id = $1', [findingId, status])
    return { id: findingId, status }
  })
}

/** Save a revision-pinned file review mark; refuses to overwrite if the task's current PR head moved past `headSha`. */
export async function saveReviewMark (pool, accountId, projectId, input = {}) {
  const projectRepositoryId = String(input.projectRepositoryId ?? '')
  const headSha = String(input.headSha ?? '').toLowerCase()
  const filePath = String(input.filePath ?? '').trim().slice(0, 500)
  const verdict = String(input.verdict ?? '')
  const note = String(input.note ?? '').trim().slice(0, 2000)
  if (!SHA_RE.test(headSha)) throw new HttpError(400, 'A full commit SHA is required.')
  if (!filePath || !['ok', 'concern', 'bug', 'reviewed'].includes(verdict)) {
    throw new HttpError(400, 'File path and verdict (ok, concern, bug, reviewed) are required.')
  }

  return transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    await projectRepoIn(db, projectId, projectRepositoryId)
    if (input.taskId) {
      const { rows: [delivery] } = await db.query(
        'SELECT head_sha FROM pull_request_delivery WHERE task_id = $1', [input.taskId])
      if (delivery?.head_sha && delivery.head_sha.toLowerCase() !== headSha) {
        throw new HttpError(409, `Review head ${headSha.slice(0, 12)} is stale; PR is now at ${delivery.head_sha.slice(0, 12)}. Refresh before saving.`)
      }
    }
    const id = newId('xrev')
    const { rows: [saved] } = await db.query(
      `INSERT INTO xray_review_mark
         (id, project_id, project_repository_id, task_id, work_item_id, reviewer_account_id, head_sha, file_path, verdict, note, stale, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false,now())
       ON CONFLICT (project_id, project_repository_id, reviewer_account_id, head_sha, file_path) DO UPDATE SET
         verdict = EXCLUDED.verdict, note = EXCLUDED.note, stale = false, updated_at = now()
       RETURNING *`,
      [id, projectId, projectRepositoryId, input.taskId || null, input.workItemId || null, accountId, headSha, filePath, verdict, note])
    return {
      id: saved.id, headSha: saved.head_sha, filePath: saved.file_path, verdict: saved.verdict,
      note: saved.note, stale: Boolean(saved.stale), updatedAt: saved.updated_at
    }
  })
}

/** Return cited Audit/Review findings and revision-pinned review marks linked to a task (surviving reload). */
export async function listTaskEvidence (pool, accountId, taskId) {
  const [{ rows: findings }, { rows: marks }] = await Promise.all([
    pool.query(
      `SELECT f.*, a.name AS author_name, pr.name AS repository_name
       FROM xray_finding f
       JOIN account a ON a.id = f.author_account_id
       JOIN project_repository pr ON pr.id = f.project_repository_id
       WHERE f.task_id = $1 ORDER BY f.created_at DESC`, [taskId]),
    pool.query(
      `SELECT m.*, a.name AS reviewer_name
       FROM xray_review_mark m JOIN account a ON a.id = m.reviewer_account_id
       WHERE m.task_id = $1 ORDER BY m.updated_at DESC`, [taskId])
  ])
  return {
    findings: findings.map(formatFinding),
    marks: marks.map(m => ({
      id: m.id, headSha: m.head_sha, filePath: m.file_path, verdict: m.verdict, note: m.note,
      stale: Boolean(m.stale), reviewerName: m.reviewer_name, updatedAt: m.updated_at
    }))
  }
}
