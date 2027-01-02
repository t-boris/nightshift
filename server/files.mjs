// Files & Docs on exact SHA, safe HTML Prototypes, and UI Preview with visual diff (Wave 1 Step 6, F111).
// Adapted from MarkView WorkspaceFileTreeStore.swift, MarkdownDocumentChunker.swift, markview-document-files.js,
// PrototypeRuntime.swift, WebAppPreview.swift and QAVisualDiff.swift @ 1f99a29956f132d3f1acf76708c2b69495e5ac4f.
import { isExcludedRepoPath, normalizeRepoPath } from '../shared/document-files.mjs'
import { isFullHexSha } from '../shared/deployment-verification.mjs'
import { newId } from '../shared/protocol.mjs'
import { comparePNG, decodePNG } from '../shared/visual-diff.mjs'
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

/** Normalize prototype role names (ported from MarkView PrototypeRuntime.roleNames). */
export function normalizePrototypeRoles (roles) {
  const names = []
  for (const raw of Array.isArray(roles) ? roles : []) {
    let name = String(raw ?? '')
    for (const sep of [':', ' — ', ' – ', ' - ', '(', ',']) {
      const idx = name.indexOf(sep)
      if (idx >= 0) name = name.slice(0, idx)
    }
    name = name.replace(/^[\s*`"']+|[\s*`"']+$/g, '')
    if (name && name.length <= 40 && !names.includes(name)) names.push(name)
  }
  return names.length ? names.slice(0, 8) : ['User']
}

/** Validate prototype seed data (adapted from MarkView PrototypeRuntime.seedProblem). */
export function validatePrototypeSeed (seedData) {
  if (seedData == null || typeof seedData !== 'object' || Array.isArray(seedData)) {
    throw new HttpError(400, 'Prototype seed data must be a JSON object of entities (e.g. { Items: [...] }).')
  }
  const entities = Object.keys(seedData)
  if (!entities.length) throw new HttpError(400, 'Prototype seed data must define at least one entity.')
  for (const key of entities) {
    if (!Array.isArray(seedData[key])) throw new HttpError(400, `Seed entity "${key}" must be an array of records.`)
  }
  return seedData
}

function escapeHtml (str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * Build an isolated HTML document for `<iframe sandbox="allow-scripts" srcdoc="...">`:
 * zero cookies, zero parent/IPC bridge (`window.__TAURI__` unreachable), strict CSP, and in-memory seed DB.
 */
export function buildSandboxedPrototypeHtml (proto) {
  const csp = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:"
  const rawHtml = String(proto.htmlBundle || '')
  const seedJson = JSON.stringify(proto.seedData ?? {}).replace(/</g, '\\u003c')
  const routesJson = JSON.stringify(proto.routes ?? []).replace(/</g, '\\u003c')
  const rolesJson = JSON.stringify(proto.roles ?? ['User']).replace(/</g, '\\u003c')
  const runtimeScript = `<script>
(function(){
  'use strict';
  var seed = ${seedJson};
  var routes = ${routesJson};
  var roles = ${rolesJson};
  var state = JSON.parse(JSON.stringify(seed));
  var forcedEmpty = false;
  window.DB = {
    entities: function(){ return Object.keys(state); },
    all: function(e){ return forcedEmpty ? [] : JSON.parse(JSON.stringify(state[e] || [])); },
    count: function(e){ return forcedEmpty ? 0 : (state[e] || []).length; },
    reset: function(){ state = JSON.parse(JSON.stringify(seed)); forcedEmpty = false; },
    setForcedEmpty: function(v){ forcedEmpty = !!v; }
  };
  window.ProtoRuntime = { routes: routes, roles: roles, revision: ${JSON.stringify(proto.revisionSha || '')} };
})();
</script>`

  if (/<html[\s>]/i.test(rawHtml)) {
    const withCsp = /<head[\s>]/i.test(rawHtml)
      ? rawHtml.replace(/<head([^>]*)>/i, `<head$1><meta http-equiv="Content-Security-Policy" content="${csp}">${runtimeScript}`)
      : `<meta http-equiv="Content-Security-Policy" content="${csp}">${runtimeScript}${rawHtml}`
    return withCsp
  }
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>${escapeHtml(proto.title)}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;margin:16px;background:#16181c;color:#e6edf3;} a{color:#58a6ff;}</style>
${runtimeScript}
</head>
<body>${rawHtml}</body>
</html>`
}

/**
 * Queue a permitted repository read job (tree, search, read_blob, or preview_capture) on the caller's own Mac.
 * Borrowed X-Ray `code.analyze.read` grants NEVER authorize Files/Docs or UI Preview jobs.
 */
export async function requestRepoRead (pool, accountId, projectId, input = {}, { waitMs = 6000, onQueued } = {}) {
  const kind = ['tree', 'search', 'read_blob', 'preview_capture'].includes(input.kind) ? input.kind : 'tree'
  const created = await transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    const { rows: [project] } = await db.query('SELECT id, output_policy FROM project WHERE id = $1', [projectId])
    const secretFiles = project?.output_policy?.secretFiles ?? []

    const { rows: clones } = await db.query(
      `SELECT r.id, r.name, r.device_id, r.project_repository_id, r.head_commit, r.git_address, d.name AS device_name,
              (d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false)) AS online
       FROM repository r JOIN device d ON d.id = r.device_id
       JOIN project_repository pr ON pr.id = r.project_repository_id
       WHERE pr.project_id = $1 AND d.account_id = $2 AND r.removed_at IS NULL AND d.revoked_at IS NULL AND r.kind = 'git'
         AND ($3::text IS NULL OR pr.id = $3 OR r.id = $3)
         AND ($4::text IS NULL OR d.id = $4)
       ORDER BY (d.connected_until > now()) DESC, r.id`,
      [projectId, accountId, input.projectRepositoryId || null, input.deviceId || null])

    const clone = clones[0]
    if (!clone) {
      if (input.deviceId) {
        const { rows: [other] } = await db.query('SELECT id FROM device WHERE id = $1 AND revoked_at IS NULL', [input.deviceId])
        if (other) {
          throw new HttpError(403, 'A borrowed Code Analyzer grant does not permit reading Files/Docs or running UI Preview. Use one of your own Macs with this repository prepared.')
        }
      }
      throw new HttpError(409, 'Prepare a permitted copy of this repository on one of your own Macs first.')
    }

    const sha = input.resolvedSha ? String(input.resolvedSha).trim().toLowerCase() : clone.head_commit
    if (!sha || !isFullHexSha(sha)) {
      throw new HttpError(400, 'A full 40- or 64-character commit SHA is required for Files/Docs access.')
    }

    const params = {}
    if (kind === 'read_blob') {
      const cleanPath = normalizeRepoPath(input.path)
      if (!cleanPath) throw new HttpError(403, 'Invalid path: paths must stay inside the repository tree.')
      if (isExcludedRepoPath(cleanPath, secretFiles)) {
        throw new HttpError(403, `Path "${cleanPath}" is excluded or marked secret by project policy.`)
      }
      params.path = cleanPath
    } else if (kind === 'search') {
      params.query = String(input.query ?? '').trim().slice(0, 200)
    } else if (kind === 'preview_capture') {
      let parsedUrl
      try { parsedUrl = new URL(String(input.targetUrl ?? '').trim()) } catch {
        throw new HttpError(400, 'UI Preview target URL must be a valid http(s) URL.')
      }
      if (!['http:', 'https:'].includes(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password) {
        throw new HttpError(400, 'UI Preview target URL must use http or https without credentials.')
      }
      const allowlist = Array.isArray(input.allowlistOrigins) && input.allowlistOrigins.length
        ? input.allowlistOrigins.map(o => new URL(String(o)).origin)
        : [parsedUrl.origin]
      if (!allowlist.includes(parsedUrl.origin)) {
        throw new HttpError(403, `Origin ${parsedUrl.origin} is forbidden by the UI Preview allowlist.`)
      }
      params.targetUrl = parsedUrl.href
      params.allowlistOrigins = allowlist
      params.route = String(input.route || parsedUrl.pathname || '/').slice(0, 300)
      params.label = String(input.label || 'capture').slice(0, 80)
      params.seedKey = String(input.seedKey || 'default').slice(0, 80)
      params.viewportWidth = Math.min(4096, Math.max(240, Number(input.viewportWidth) || 1440))
      params.viewportHeight = Math.min(4096, Math.max(240, Number(input.viewportHeight) || 900))
      params.workItemId = input.workItemId || null
      params.prototypeId = input.prototypeId || null
    }

    const id = newId('rjob')
    await db.query(
      `INSERT INTO repo_read_job (
         id, project_id, project_repository_id, device_id, repository_id, initiator_account_id,
         kind, resolved_sha, params, status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'queued')`,
      [id, projectId, clone.project_repository_id, clone.device_id, clone.id, accountId,
        kind, sha, JSON.stringify({ ...params, secretFiles, expectedGitAddress: clone.git_address })])
    return { id, projectId, deviceId: clone.device_id, resolvedSha: sha, kind }
  })

  if (onQueued) onQueued()

  // Wait briefly for the online Mac executor to complete interactive tree/search/blob/preview reads.
  const defaultCap = kind === 'preview_capture' ? 20000 : 10000
  const deadline = Date.now() + Math.max(0, Math.min(waitMs, defaultCap))
  while (Date.now() < deadline) {
    const job = await getReadJob(pool, accountId, created.id)
    if (['succeeded', 'failed', 'blocked'].includes(job.status)) return job
    await new Promise(resolve => setTimeout(resolve, 120))
  }
  return getReadJob(pool, accountId, created.id)
}

export async function getReadJob (pool, accountId, jobId) {
  const { rows: [job] } = await pool.query(
    `SELECT j.*, d.name AS device_name, pr.name AS repository_name
     FROM repo_read_job j JOIN device d ON d.id = j.device_id JOIN project_repository pr ON pr.id = j.project_repository_id
     WHERE j.id = $1 AND j.initiator_account_id = $2 AND ${projectMembership('j.project_id', '$2')}`,
    [jobId, accountId])
  if (!job) throw new HttpError(404, 'Unknown repository read job')
  return {
    id: job.id,
    projectId: job.project_id,
    projectRepositoryId: job.project_repository_id,
    repositoryName: job.repository_name,
    deviceId: job.device_id,
    deviceName: job.device_name,
    kind: job.kind,
    resolvedSha: job.resolved_sha,
    status: job.status,
    reason: job.reason,
    result: job.result,
    createdAt: job.created_at,
    finishedAt: job.finished_at
  }
}

export async function claimReadJob (pool, deviceId, leaseSeconds = 30) {
  return transaction(pool, async db => {
    await db.query(
      `UPDATE repo_read_job SET status = 'failed', reason = 'Read lease expired.', finished_at = now()
       WHERE device_id = $1 AND status = 'running' AND lease_expires_at < now()`, [deviceId])
    const { rows: [job] } = await db.query(
      `SELECT * FROM repo_read_job WHERE device_id = $1 AND status = 'queued'
       ORDER BY created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED`, [deviceId])
    if (!job) return { job: null }
    const leaseId = newId('rls')
    await db.query(
      `UPDATE repo_read_job SET status = 'running', lease_id = $2, lease_expires_at = now() + make_interval(secs => $3)
       WHERE id = $1`, [job.id, leaseId, leaseSeconds])
    return {
      job: {
        id: job.id,
        projectId: job.project_id,
        projectRepositoryId: job.project_repository_id,
        repositoryId: job.repository_id,
        kind: job.kind,
        resolvedSha: job.resolved_sha,
        params: job.params ?? {},
        leaseId
      }
    }
  })
}

export async function finishReadJob (pool, deviceId, jobId, body = {}) {
  return transaction(pool, async db => {
    const { rows: [job] } = await db.query(
      'SELECT * FROM repo_read_job WHERE id = $1 AND device_id = $2 FOR UPDATE', [jobId, deviceId])
    if (!job || job.status !== 'running' || job.lease_id !== body.leaseId) {
      throw new HttpError(409, 'Read job lease is no longer valid')
    }
    const status = ['succeeded', 'failed', 'blocked'].includes(body.status) ? body.status : 'failed'
    let savedSnapshotId = null
    if (status === 'succeeded' && job.kind === 'preview_capture' && body.result?.pngBase64) {
      const p = job.params ?? {}
      const decoded = decodePNG(body.result.pngBase64)
      if (!decoded) throw new HttpError(400, 'Preview capture did not return a valid PNG image.')
      savedSnapshotId = newId('snap')
      await db.query(
        `INSERT INTO ui_preview_snapshot (
           id, project_id, work_item_id, prototype_id, author_account_id, label, route,
           viewport_width, viewport_height, revision_sha, seed_key, png_base64, console_errors
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [savedSnapshotId, job.project_id, p.workItemId || null, p.prototypeId || null, job.initiator_account_id,
          p.label || 'capture', p.route || '/', decoded.width || p.viewportWidth || 1440, decoded.height || p.viewportHeight || 900,
          body.result.observedSha || job.resolved_sha, p.seedKey || 'default',
          body.result.pngBase64, JSON.stringify(body.result.consoleErrors ?? [])])
    }
    const result = savedSnapshotId ? { ...(body.result ?? {}), snapshotId: savedSnapshotId } : (body.result ?? null)
    await db.query(
      `UPDATE repo_read_job SET status = $2, reason = $3, result = $4, finished_at = now() WHERE id = $1`,
      [job.id, status, typeof body.reason === 'string' ? body.reason.slice(0, 600) : null, result ? JSON.stringify(result) : null])
    return { id: job.id, status, snapshotId: savedSnapshotId }
  })
}

/** Create and store a safe HTML prototype artifact for a project / work item. */
export async function createPrototype (pool, accountId, projectId, input = {}) {
  const title = text(input.title, 'Prototype title', 160)
  const htmlBundle = text(input.htmlBundle, 'HTML prototype content', 256 * 1024)
  const seedData = validatePrototypeSeed(input.seedData ?? { Items: [{ id: 'item-1', title: 'Sample record', status: 'ready' }] })
  const roles = normalizePrototypeRoles(input.roles ?? ['User'])
  const routes = Array.isArray(input.routes) && input.routes.length
    ? input.routes.slice(0, 30).map(r => ({
        route: String(r?.route ?? '/').slice(0, 120),
        title: String(r?.title ?? 'Home').slice(0, 80),
        broken: Boolean(r?.broken)
      }))
    : [{ route: '/', title: 'Home', broken: false }]
  const revisionSha = input.revisionSha ? String(input.revisionSha).trim().toLowerCase() : null
  if (revisionSha && !isFullHexSha(revisionSha)) throw new HttpError(400, 'Prototype revision SHA must be a full commit hash.')

  return transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    let workItemId = null
    if (input.workItemId) {
      const { rows: [item] } = await db.query(
        `SELECT w.id, CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END AS project_id
         FROM work_item w JOIN repository r ON r.id = w.repository_id
         LEFT JOIN project_repository p ON p.id = w.project_repository_id WHERE w.id = $1`, [input.workItemId])
      if (!item || item.project_id !== projectId) throw new HttpError(404, 'Unknown work item')
      workItemId = item.id
    }
    const id = newId('prto')
    await db.query(
      `INSERT INTO project_prototype (
         id, project_id, work_item_id, author_account_id, title, revision_sha, html_bundle, seed_data, routes, roles
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, projectId, workItemId, accountId, title, revisionSha, htmlBundle, JSON.stringify(seedData), JSON.stringify(routes), roles])
    await record(db, {
      owner: accountId, by: person(accountId), subject: 'project', id: projectId,
      action: 'create_prototype', detail: { prototypeId: id, title, revisionSha }
    })
    return getPrototype(pool, accountId, id, db)
  })
}

export async function getPrototype (pool, accountId, prototypeId, db = pool) {
  const { rows: [p] } = await db.query(
    `SELECT pr.*, (SELECT name FROM account WHERE id = pr.author_account_id) AS author_name,
            w.number AS item_number, w.title AS item_title
     FROM project_prototype pr LEFT JOIN work_item w ON w.id = pr.work_item_id
     WHERE pr.id = $1 AND ${projectMembership('pr.project_id', '$2')}`,
    [prototypeId, accountId])
  if (!p) throw new HttpError(404, 'Unknown prototype')
  const mapped = {
    id: p.id, projectId: p.project_id, workItemId: p.work_item_id,
    itemNumber: p.item_number ? Number(p.item_number) : null, itemTitle: p.item_title ?? null,
    title: p.title, revisionSha: p.revision_sha, htmlBundle: p.html_bundle,
    seedData: p.seed_data ?? {}, routes: p.routes ?? [], roles: p.roles ?? ['User'],
    authorName: p.author_name, createdAt: p.created_at
  }
  return { ...mapped, sandboxedHtml: buildSandboxedPrototypeHtml(mapped) }
}

/** Save a labeled UI preview PNG snapshot pinned to revision, route, viewport and test seed. */
export async function saveSnapshot (pool, accountId, projectId, input = {}) {
  const label = text(input.label, 'Snapshot label', 80)
  const route = String(input.route ?? '/').trim().slice(0, 300) || '/'
  const revisionSha = text(input.revisionSha, 'Revision SHA', 64).toLowerCase()
  if (!isFullHexSha(revisionSha)) throw new HttpError(400, 'Snapshot revisionSha must be a full commit SHA.')
  const pngBase64 = text(input.pngBase64, 'PNG image', 2 * 1024 * 1024)
  const decoded = decodePNG(pngBase64)
  if (!decoded) throw new HttpError(400, 'Snapshot image must be a valid 8-bit PNG.')
  const viewportWidth = Math.round(Number(input.viewportWidth) || decoded.width)
  const viewportHeight = Math.round(Number(input.viewportHeight) || decoded.height)
  if (!Number.isInteger(viewportWidth) || viewportWidth < 240 || viewportWidth > 4096 ||
      !Number.isInteger(viewportHeight) || viewportHeight < 240 || viewportHeight > 4096) {
    throw new HttpError(400, 'Snapshot viewport width and height must be between 240 and 4096 pixels.')
  }
  const seedKey = String(input.seedKey ?? 'default').trim().slice(0, 80) || 'default'
  const consoleErrors = Array.isArray(input.consoleErrors) ? input.consoleErrors.slice(0, 50).map(e => String(e).slice(0, 500)) : []

  return transaction(pool, async db => {
    await projectForMember(db, accountId, projectId)
    const id = newId('snap')
    await db.query(
      `INSERT INTO ui_preview_snapshot (
         id, project_id, work_item_id, prototype_id, author_account_id, label, route,
         viewport_width, viewport_height, revision_sha, seed_key, png_base64, console_errors
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [id, projectId, input.workItemId || null, input.prototypeId || null, accountId, label, route,
        viewportWidth, viewportHeight, revisionSha, seedKey, pngBase64, JSON.stringify(consoleErrors)])
    return { id, label, route, viewportWidth, viewportHeight, revisionSha, seedKey, width: decoded.width, height: decoded.height }
  })
}

/** Compare before/after labeled UI Preview snapshots (ported from MarkView QAVisualDiff.swift). */
export async function compareSnapshots (pool, accountId, projectId, input = {}) {
  await transaction(pool, db => projectForMember(db, accountId, projectId))
  const { rows } = await pool.query(
    `SELECT * FROM ui_preview_snapshot WHERE project_id = $1 AND id = ANY($2)`,
    [projectId, [String(input.beforeId ?? ''), String(input.afterId ?? '')]])
  const before = rows.find(r => r.id === input.beforeId)
  const after = rows.find(r => r.id === input.afterId)
  if (!before || !after) throw new HttpError(404, 'Both before and after snapshots must belong to this project.')

  const contextWarnings = []
  if (before.route !== after.route) contextWarnings.push(`Route differs: "${before.route}" vs "${after.route}"`)
  if (before.seed_key !== after.seed_key) contextWarnings.push(`Test seed differs: "${before.seed_key}" vs "${after.seed_key}"`)
  if (before.viewport_width !== after.viewport_width || before.viewport_height !== after.viewport_height) {
    contextWarnings.push(`Viewport differs: ${before.viewport_width}x${before.viewport_height} vs ${after.viewport_width}x${after.viewport_height}`)
  }

  const diff = comparePNG(after.png_base64, before.png_base64, {
    threshold: input.threshold !== undefined ? Number(input.threshold) : 0.05,
    maxDiffPixelRatio: input.maxDiffPixelRatio !== undefined ? Number(input.maxDiffPixelRatio) : 0.01
  })
  return {
    before: {
      id: before.id, label: before.label, route: before.route, seedKey: before.seed_key,
      viewportWidth: before.viewport_width, viewportHeight: before.viewport_height,
      revisionSha: before.revision_sha, consoleErrors: before.console_errors ?? [], pngBase64: before.png_base64
    },
    after: {
      id: after.id, label: after.label, route: after.route, seedKey: after.seed_key,
      viewportWidth: after.viewport_width, viewportHeight: after.viewport_height,
      revisionSha: after.revision_sha, consoleErrors: after.console_errors ?? [], pngBase64: after.png_base64
    },
    contextWarnings,
    diff
  }
}

/** Files, Docs, Prototype & UI Preview workspace summary for one project. */
export async function getWorkspace (pool, accountId, projectId) {
  await transaction(pool, db => projectForMember(db, accountId, projectId))
  const [repos, prototypes, snapshots, items] = await Promise.all([
    pool.query(
      `SELECT pr.id, pr.name, pr.git_address,
              r.id AS local_id, r.device_id, r.head_commit, r.default_branch, d.name AS device_name,
              (d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false)) AS online
       FROM project_repository pr
       LEFT JOIN repository r ON r.project_repository_id = pr.id AND r.removed_at IS NULL AND r.kind = 'git'
       LEFT JOIN device d ON d.id = r.device_id AND d.account_id = $2 AND d.revoked_at IS NULL
       WHERE pr.project_id = $1 ORDER BY pr.name, (d.id IS NOT NULL) DESC`,
      [projectId, accountId]),
    pool.query(
      `SELECT id, work_item_id, title, revision_sha, routes, roles, created_at
       FROM project_prototype WHERE project_id = $1 ORDER BY created_at DESC LIMIT 30`, [projectId]),
    pool.query(
      `SELECT id, work_item_id, prototype_id, label, route, viewport_width, viewport_height,
              revision_sha, seed_key, console_errors, created_at
       FROM ui_preview_snapshot WHERE project_id = $1 ORDER BY created_at DESC LIMIT 40`, [projectId]),
    pool.query(
      `SELECT w.id, w.number, w.title, w.state
       FROM work_item w JOIN repository r ON r.id = w.repository_id
       LEFT JOIN project_repository p ON p.id = w.project_repository_id
       WHERE CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END = $1
       ORDER BY w.number DESC LIMIT 60`, [projectId])
  ])

  const repoMap = new Map()
  for (const row of repos.rows) {
    const entry = repoMap.get(row.id) ?? { id: row.id, name: row.name, gitAddress: row.git_address, ownClones: [] }
    if (row.device_name) {
      entry.ownClones.push({
        localId: row.local_id, deviceId: row.device_id, deviceName: row.device_name,
        online: Boolean(row.online), headCommit: row.head_commit, defaultBranch: row.default_branch
      })
    }
    repoMap.set(row.id, entry)
  }

  return {
    projectId,
    repositories: [...repoMap.values()],
    prototypes: prototypes.rows.map(p => ({
      id: p.id, workItemId: p.work_item_id, title: p.title, revisionSha: p.revision_sha,
      routes: p.routes ?? [], roles: p.roles ?? ['User'], createdAt: p.created_at
    })),
    snapshots: snapshots.rows.map(s => ({
      id: s.id, workItemId: s.work_item_id, prototypeId: s.prototype_id, label: s.label,
      route: s.route, viewportWidth: s.viewport_width, viewportHeight: s.viewport_height,
      revisionSha: s.revision_sha, seedKey: s.seed_key, consoleErrors: s.console_errors ?? [], createdAt: s.created_at
    })),
    items: items.rows.map(i => ({ id: i.id, number: Number(i.number), title: i.title, state: i.state }))
  }
}
