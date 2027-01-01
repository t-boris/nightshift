// Unified project readiness and compact workbench projection (Wave 1 REQ-001, F38, F92).
import { posix, win32 } from 'node:path'
import { qualifiesDeploymentGate } from '../shared/deployment-verification.mjs'
import { folderOfProject, isFolderName } from '../shared/address.mjs'
import { projectMembership } from './access.mjs'
import { formatDelivery } from './delivery.mjs'
import { HttpError } from './errors.mjs'
import * as github from './github.mjs'
import { latestCi } from './tasks.mjs'

function workspacePathOf (device) {
  const settings = device.workspace_settings ?? {}
  const stats = device.stats ?? {}
  if (stats && Object.hasOwn(stats, 'workspace') && (!settings.at || stats.at > settings.at)) {
    return stats.workspace ?? null
  }
  return settings.path ?? null
}

function summarizeAgents (agents) {
  const list = Array.isArray(agents) ? agents : []
  const ready = list.filter(a => a.available).map(a => ({ id: a.id, name: a.name ?? a.id, destination: a.destination }))
  const blocked = list.filter(a => a.found && !a.available).map(a => ({ id: a.id, name: a.name ?? a.id, reason: a.reason ?? 'Unavailable' }))
  const missing = list.filter(a => !a.found).map(a => ({ id: a.id, name: a.name ?? a.id }))
  return { ready, blocked, missing }
}

function computeNextAction ({ repositories, computers, selectedComputer }) {
  if (!computers.length) {
    return {
      code: 'pair_computer',
      label: 'Pair a computer',
      reason: 'No Mac is paired to your account yet.',
      tone: 'wait'
    }
  }
  if (!repositories.length) {
    return {
      code: 'add_repository',
      label: 'Add repository',
      reason: 'Connect a GitHub repository to this project first.',
      tone: 'wait'
    }
  }
  const computer = selectedComputer ?? computers[0]
  if (!computer.online) {
    return {
      code: 'computer_offline',
      label: 'Open computer',
      reason: `${computer.name} is offline. Start the NightShift executor on that Mac.`,
      tone: 'bad'
    }
  }
  if (computer.missingRepositories.length > 0) {
    if (computer.workspacePending) {
      return {
        code: 'folder_pending',
        label: 'Recheck readiness',
        reason: `Waiting for ${computer.name} to confirm its working folder.`,
        tone: 'wait'
      }
    }
    if (!computer.workspacePath) {
      return {
        code: 'choose_folder',
        label: 'Choose folder',
        reason: `Set a working folder on ${computer.name} before preparing copies.`,
        tone: 'wait'
      }
    }
    return {
      code: 'prepare_project',
      label: 'Prepare on this computer',
      reason: `${computer.missingRepositories.join(', ')} not prepared on ${computer.name} yet.`,
      tone: 'run'
    }
  }
  if (!computer.agents.ready.length) {
    const blocked = computer.agents.blocked[0]
    return {
      code: 'no_agent',
      label: 'Open computer',
      reason: blocked
        ? `${blocked.name} is blocked on ${computer.name}: ${blocked.reason}`
        : `No coding agent is ready on ${computer.name}. Static tools remain separate.`,
      tone: 'wait'
    }
  }
  if (computer.paused) {
    return {
      code: 'computer_paused',
      label: 'Open computer',
      reason: `${computer.name} is paused and will not claim new tasks until resumed.`,
      tone: 'wait'
    }
  }
  return {
    code: 'ready',
    label: 'Import GitHub issue',
    reason: `${computer.name} is online with ${computer.readyRepositories.length} prepared ${computer.readyRepositories.length === 1 ? 'repository' : 'repositories'} and ${computer.agents.ready.length} ready ${computer.agents.ready.length === 1 ? 'agent' : 'agents'}.`,
    tone: 'ok'
  }
}

/** Combine project readiness and compact queue rows for one project (authorized by project membership). */
export async function projectWorkbench (pool, githubApp, accountId, projectId) {
  const { rows: [project] } = await pool.query(
    `SELECT p.id, p.name, p.color, p.account_id <> $2 AS joined, p.account_id AS owner_id
     FROM project p
     WHERE p.id = $1 AND (p.account_id = $2 OR EXISTS
       (SELECT 1 FROM project_member m WHERE m.project_id = p.id AND m.account_id = $2))`,
    [projectId, accountId])
  if (!project) throw new HttpError(404, 'Unknown project')
  const folder = folderOfProject(project)

  const [
    { rows: accountRow },
    githubStatus,
    { rows: projectRepos },
    { rows: devices },
    { rows: ownClones },
    { rows: requests },
    { rows: items },
    { rows: projectTasks },
    { rows: environments },
    { rows: surfaceCounts }
  ] = await Promise.all([
    pool.query('SELECT id, name, email FROM account WHERE id = $1', [accountId]),
    github.status(pool, githubApp, accountId),
    pool.query(
      `SELECT pr.id, pr.name, pr.git_address,
         (SELECT count(*)::int FROM repository r JOIN device d ON d.id = r.device_id
          WHERE r.project_repository_id = pr.id AND r.removed_at IS NULL AND d.revoked_at IS NULL) AS total_clones
       FROM project_repository pr
       WHERE pr.project_id = $1 AND EXISTS (
         SELECT 1 FROM repository r JOIN device d ON d.id = r.device_id
         WHERE r.project_repository_id = pr.id AND r.removed_at IS NULL AND d.revoked_at IS NULL
       )
       ORDER BY pr.name, pr.id`, [projectId]),
    pool.query(
      `SELECT id, name, platform, last_seen_at, paused, accepting_work AS accepting, agents, stats, workspace_settings,
         (revoked_at IS NULL AND coalesce(connected_until > now(), false)) AS online
       FROM device WHERE account_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC`, [accountId]),
    pool.query(
      `SELECT r.id, r.name, r.path, r.device_id, r.project_repository_id, r.default_branch, r.head_commit, r.git_address
       FROM repository r JOIN device d ON d.id = r.device_id
       WHERE d.account_id = $1 AND r.removed_at IS NULL AND d.revoked_at IS NULL AND r.kind = 'git'
         AND (r.project_id = $2 OR r.project_repository_id IN (SELECT id FROM project_repository WHERE project_id = $2))
       ORDER BY r.name`, [accountId, projectId]),
    pool.query(
      `SELECT q.id, q.kind, q.url, q.name, q.status, q.error, q.created_at, q.finished_at, d.name AS device, q.device_id
       FROM repository_request q JOIN device d ON d.id = q.device_id
       WHERE q.account_id = $1 AND q.project_id = $2
       ORDER BY q.created_at DESC LIMIT 15`, [accountId, projectId]),
    pool.query(
      `SELECT w.id, w.number, w.kind, w.title, w.description, w.state, w.labels, w.source_url,
         w.repository_id, w.project_repository_id, w.account_id AS owner_id, w.created_at, w.updated_at,
         coalesce(p.name, r.name) AS repository_name,
         (SELECT a.name FROM account a WHERE a.id = coalesce(w.author_account, w.account_id)) AS author_name,
         (SELECT count(*)::int FROM criterion c WHERE c.work_item_id = w.id AND c.removed_at IS NULL) AS criteria_count,
         CASE WHEN s.id IS NOT NULL THEN jsonb_build_object(
           'provider', s.provider, 'repository', s.repository_slug, 'number', s.issue_number,
           'url', s.source_url, 'state', s.remote_state, 'author', s.remote_author,
           'title', s.remote_title, 'labels', s.labels, 'syncedAt', s.synced_at
         ) END AS github_issue
       FROM work_item w JOIN repository r ON r.id = w.repository_id
       LEFT JOIN project_repository p ON p.id = w.project_repository_id
       LEFT JOIN work_item_source s ON s.work_item_id = w.id
       WHERE CASE WHEN p.id IS NULL THEN r.project_id ELSE p.project_id END = $1
         AND (w.account_id = $2 OR ${projectMembership('$1', '$2')})
       ORDER BY w.updated_at DESC, w.number DESC LIMIT 100`, [projectId, accountId]),
    pool.query(
      `SELECT t.id, t.number, t.account_id AS owner_id, t.work_item_id, t.instruction, t.status, t.status_reason,
         t.mode, t.agent, t.created_at, t.updated_at, t.integrated_commit, t.integrated_at,
         t.repository_id, t.project_repository_id, t.data->'pullRequest' AS pull_request,
         r.name AS repository_name, r.default_branch, r.git_address, r.ci AS configured_ci,
         d.id AS device_id, d.name AS device_name,
         (d.revoked_at IS NULL AND coalesce(d.connected_until > now(), false)) AS device_online,
         (SELECT a.name FROM account a WHERE a.id = coalesce(t.author_account, t.account_id)) AS initiator_name,
         coalesce(t.author_account, t.account_id) AS initiator_account,
         (SELECT count(*)::int FROM approval ap JOIN attempt p ON p.id = ap.attempt_id
          WHERE p.task_id = t.id AND ap.status = 'pending' AND ap.routed_to IS NULL) AS pending_approvals,
         att.id AS attempt_id, att.branch, att.base_commit, att.result->>'headCommit' AS head_commit,
         att.result->'usage' AS attempt_usage, att.cost AS attempt_cost, att.launch->>'model' AS attempt_model,
         CASE WHEN att.finished_at IS NOT NULL
           THEN extract(epoch FROM (att.finished_at - coalesce(att.launch_granted_at, att.created_at)))::float END AS duration_seconds,
         CASE WHEN t.account_id = $2 OR att.output_redacted THEN att.result->>'summary' END AS summary,
         (SELECT coalesce(jsonb_agg(jsonb_build_object('mode', a2.mode, 'result', a2.result) ORDER BY a2.generation), '[]'::jsonb)
          FROM attempt a2 WHERE a2.task_id = t.id AND a2.mode = 'ci') AS ci_attempts,
         pd.task_id AS has_delivery,
         row_to_json(pd.*) AS delivery_raw,
         CASE WHEN pd.second_reviewer_account IS NOT NULL THEN (SELECT name FROM account WHERE id = pd.second_reviewer_account) END AS second_reviewer_name
       FROM task t JOIN repository r ON r.id = t.repository_id JOIN device d ON d.id = r.device_id
       LEFT JOIN project_repository pr ON pr.id = t.project_repository_id
       LEFT JOIN attempt att ON att.task_id = t.id AND att.generation = t.generation
       LEFT JOIN pull_request_delivery pd ON pd.task_id = t.id
       WHERE t.mode NOT IN ('decision', 'concierge')
         AND (
           (t.account_id = $2 AND CASE WHEN pr.id IS NULL THEN r.project_id ELSE pr.project_id END = $1)
           OR (t.shared_project_id = $1 AND ${projectMembership('$1', '$2')})
           OR (t.work_item_id IS NOT NULL AND CASE WHEN pr.id IS NULL THEN r.project_id ELSE pr.project_id END = $1 AND ${projectMembership('$1', '$2')})
         )
       ORDER BY t.updated_at DESC, t.number DESC LIMIT 120`, [projectId, accountId]),
    pool.query(
      `SELECT e.id, e.name, e.kind, e.base_url, e.expected_sha,
              o.id AS obs_id, o.observed_sha, o.served_revision, o.comparison, o.health_ready,
              o.smoke_outcome, o.smoke_summary, o.status AS obs_status, o.reason AS obs_reason,
              o.logs AS obs_logs, o.observed_at
       FROM project_environment e
       LEFT JOIN LATERAL (
         SELECT * FROM environment_observation
         WHERE environment_id = e.id ORDER BY created_at DESC LIMIT 1
       ) o ON true
       WHERE e.project_id = $1 ORDER BY e.name`, [projectId]),
    pool.query(
      `SELECT
         (SELECT count(*)::int FROM cockpit_batch WHERE project_id = $1) AS cockpit_batches,
         (SELECT count(*)::int FROM cockpit_batch WHERE project_id = $1 AND status = 'running') AS active_batches,
         (SELECT count(*)::int FROM discussion_thread WHERE project_id = $1) AS discussions,
         (SELECT count(*)::int FROM qa_scenario WHERE project_id = $1) AS qa_scenarios,
         (SELECT count(*)::int FROM project_prototype WHERE project_id = $1) AS prototypes,
         (SELECT count(*)::int FROM xray_run WHERE project_id = $1 AND (initiator_account_id = $2 OR shared_with_project = true)) AS xray_runs`,
      [projectId, accountId])
  ])

  const repositories = projectRepos.map(repo => ({
    id: repo.id,
    name: repo.name,
    gitAddress: repo.git_address,
    slug: github.githubSlug(repo.git_address),
    totalClones: repo.total_clones,
    ownClones: ownClones.filter(c => c.project_repository_id === repo.id).map(c => ({
      id: c.id, deviceId: c.device_id, path: c.path, defaultBranch: c.default_branch, headCommit: c.head_commit
    }))
  }))

  const computers = devices.map(device => {
    const workspacePath = workspacePathOf(device)
    const pathMod = workspacePath && /^[a-z]:/i.test(workspacePath) ? win32 : posix
    const projectFolder = workspacePath ? pathMod.join(workspacePath, folder) : null
    const clonesHere = ownClones.filter(c => c.device_id === device.id)
    const readyRepositories = []
    const missingRepositories = []
    for (const repo of repositories) {
      const hasHere = clonesHere.some(c => c.project_repository_id === repo.id &&
        (!projectFolder || isFolderName(pathMod.relative(projectFolder, c.path)) || c.path))
      if (hasHere) readyRepositories.push(repo.name)
      else if (repo.slug) missingRepositories.push(repo.name)
    }
    const wsSettings = device.workspace_settings ?? {}
    return {
      id: device.id,
      name: device.name,
      platform: device.platform,
      online: Boolean(device.online),
      paused: Boolean(device.paused),
      accepting: Boolean(device.accepting),
      lastSeenAt: device.last_seen_at,
      workspacePath,
      workspacePending: wsSettings.pending ?? null,
      workspaceError: wsSettings.error ?? null,
      projectFolder,
      readyRepositories,
      missingRepositories,
      agents: summarizeAgents(device.agents)
    }
  })

  const recommended = [...computers].sort((a, b) =>
    Number(b.online) - Number(a.online) ||
    b.readyRepositories.length - a.readyRepositories.length ||
    b.agents.ready.length - a.agents.ready.length ||
    Number(Boolean(b.workspacePath)) - Number(Boolean(a.workspacePath))
  )[0] ?? null

  const nextAction = computeNextAction({ repositories, computers, selectedComputer: recommended })

  const tasksByItem = new Map()
  const standaloneTasks = []
  for (const t of projectTasks) {
    const delivery = t.has_delivery ? formatDelivery({ ...t.delivery_raw, second_reviewer_name: t.second_reviewer_name }) : null
    const executorCi = t.head_commit ? latestCi(t.ci_attempts ?? [], t.head_commit) : null
    const mappedTask = {
      id: t.id,
      number: Number(t.number),
      own: t.owner_id === accountId,
      ownerId: t.owner_id,
      workItemId: t.work_item_id,
      instruction: t.instruction,
      status: t.status,
      statusReason: t.status_reason,
      mode: t.mode,
      agent: t.agent,
      repositoryName: t.repository_name,
      defaultBranch: t.default_branch,
      gitAddress: t.git_address,
      initiator: t.initiator_name,
      initiatorAccount: t.initiator_account,
      computer: { id: t.device_id, name: t.device_name, online: Boolean(t.device_online) },
      branch: t.branch,
      baseCommit: t.base_commit,
      headCommit: t.head_commit,
      integratedCommit: t.integrated_commit,
      integratedAt: t.integrated_at,
      pendingApprovals: t.pending_approvals,
      summary: t.summary ?? null,
      model: t.attempt_model ?? null,
      durationSeconds: t.duration_seconds != null ? Number(t.duration_seconds) : null,
      usage: t.attempt_usage ?? null,
      cost: t.attempt_cost ?? null,
      pullRequest: t.pull_request ?? null,
      delivery,
      executorCi,
      createdAt: t.created_at,
      updatedAt: t.updated_at
    }
    if (t.work_item_id) {
      const arr = tasksByItem.get(t.work_item_id) ?? []
      arr.push(mappedTask)
      tasksByItem.set(t.work_item_id, arr)
    } else {
      standaloneTasks.push(mappedTask)
    }
  }

  const ciSummaryOf = task => {
    if (!task) return { state: 'none', label: '—', tone: '', checks: [], error: null }
    if (task.delivery) {
      const d = task.delivery
      if (d.mismatchReason) return { state: 'mismatch', label: 'SHA mismatch', tone: 'bad', checks: d.ciChecks, error: d.mismatchReason }
      const labels = {
        passed: d.state === 'merged' ? 'Merged · CI green' : 'CI passed',
        failed: 'Red CI · failed',
        pending: 'CI pending',
        missing: 'CI missing',
        skipped: 'CI skipped',
        neutral: 'CI neutral',
        unavailable: 'CI unavailable',
        unknown: d.state === 'merged' ? 'Merged' : 'CI not synced'
      }
      const tones = { passed: 'ok', failed: 'bad', pending: 'wait', missing: 'wait', skipped: 'wait', neutral: 'wait', unavailable: 'bad', unknown: '' }
      return {
        state: d.ciState,
        label: labels[d.ciState] ?? d.ciState,
        tone: tones[d.ciState] ?? '',
        checks: d.ciChecks,
        error: d.ciError
      }
    }
    if (task.executorCi) {
      const ok = task.executorCi.ok
      const failed = task.executorCi.checks?.some(c => c.state === 'failed')
      return {
        state: ok ? 'passed' : failed ? 'failed' : 'pending',
        label: ok ? 'CI passed' : failed ? 'Red CI · failed' : 'CI pending',
        tone: ok ? 'ok' : failed ? 'bad' : 'wait',
        checks: task.executorCi.checks ?? [],
        error: task.executorCi.error ?? null
      }
    }
    return { state: 'none', label: 'No PR/CI', tone: '', checks: [], error: null }
  }

  const stateToneOf = state => ({
    done: 'ok', succeeded: 'ok',
    implementing: 'run', checking: 'run', review: 'run', running: 'run', assigned: 'run',
    ready: 'wait', waiting: 'wait', draft: '',
    failed: 'bad', interrupted: 'bad', dropped: '', cancelled: ''
  }[state] ?? '')

  const rows = [
    ...items.map(item => {
      const linkedTasks = tasksByItem.get(item.id) ?? []
      const latest = linkedTasks.find(t => t.delivery) ?? linkedTasks[0] ?? null
      const ci = ciSummaryOf(latest)
      const isSecondReviewer = Boolean(latest && latest.ownerId !== accountId && latest.initiatorAccount !== accountId)
      return {
        id: `item-${item.id}`,
        rowKind: 'item',
        itemId: item.id,
        itemNumber: Number(item.number),
        kind: item.kind,
        issueRef: item.github_issue ? `#${item.github_issue.number}` : `WI-${item.number}`,
        issue: item.github_issue ?? null,
        labels: item.labels ?? [],
        title: item.title,
        description: item.description ?? '',
        state: item.state,
        stateTone: stateToneOf(item.state),
        criteriaCount: item.criteria_count,
        repositoryName: item.repository_name,
        projectRepositoryId: item.project_repository_id,
        initiator: latest?.initiator ?? item.author_name ?? null,
        githubAuthor: latest?.delivery?.githubAuthor ?? item.github_issue?.author ?? null,
        computer: latest?.computer ?? null,
        agent: latest?.agent ?? null,
        task: latest,
        taskCount: linkedTasks.length,
        ci,
        canOpenTask: Boolean(latest?.own),
        canAttachPr: Boolean(latest?.own && latest.status === 'succeeded' && latest.branch && latest.gitAddress?.startsWith('https://github.com/')),
        canSyncPr: Boolean(latest && (latest.delivery || latest.pullRequest)),
        canConfirmMerge: Boolean(isSecondReviewer && latest?.delivery && latest.delivery.state === 'open' && !latest.delivery.mismatchReason),
        updatedAt: latest?.updatedAt && new Date(latest.updatedAt) > new Date(item.updated_at) ? latest.updatedAt : item.updated_at
      }
    }),
    ...standaloneTasks.map(task => {
      const ci = ciSummaryOf(task)
      const isSecondReviewer = task.ownerId !== accountId && task.initiatorAccount !== accountId
      return {
        id: `task-${task.id}`,
        rowKind: 'task',
        itemId: null,
        itemNumber: null,
        kind: task.mode,
        issueRef: `#${task.number}`,
        issue: null,
        labels: [],
        title: task.instruction.split('\n')[0],
        description: task.instruction,
        state: task.integratedCommit ? 'merged' : task.pendingApprovals ? 'needs you' : task.status,
        stateTone: task.integratedCommit ? 'ok' : task.pendingApprovals ? 'wait' : stateToneOf(task.status),
        criteriaCount: 0,
        repositoryName: task.repositoryName,
        projectRepositoryId: null,
        initiator: task.initiator,
        githubAuthor: task.delivery?.githubAuthor ?? null,
        computer: task.computer,
        agent: task.agent,
        task,
        taskCount: 1,
        ci,
        canOpenTask: Boolean(task.own),
        canAttachPr: Boolean(task.own && task.status === 'succeeded' && task.branch && task.gitAddress?.startsWith('https://github.com/')),
        canSyncPr: Boolean(task.delivery || task.pullRequest),
        canConfirmMerge: Boolean(isSecondReviewer && task.delivery && task.delivery.state === 'open' && !task.delivery.mismatchReason),
        updatedAt: task.updatedAt
      }
    })
  ].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())

  return {
    project: { id: project.id, name: project.name, color: project.color, folder, joined: project.joined },
    viewer: accountRow[0] ? { id: accountRow[0].id, name: accountRow[0].name, email: accountRow[0].email } : null,
    readiness: {
      checkedAt: new Date().toISOString(),
      repositories,
      computers,
      github: githubStatus,
      requests,
      recommendedDeviceId: recommended?.id ?? null,
      nextAction
    },
    environments: environments.map(e => {
      const latest = e.obs_id ? {
        id: e.obs_id, expectedSha: e.expected_sha, observedSha: e.observed_sha, servedRevision: e.served_revision,
        comparison: e.comparison, healthReady: e.health_ready, smokeOutcome: e.smoke_outcome,
        smokeSummary: e.smoke_summary, status: e.obs_status, reason: e.obs_reason,
        logs: e.obs_logs, observedAt: e.observed_at
      } : null
      return {
        id: e.id, name: e.name, kind: e.kind, baseUrl: e.base_url, expectedSha: e.expected_sha,
        latest: latest ? { ...latest, qualifiesGate: qualifiesDeploymentGate(latest) } : null
      }
    }),
    surfaces: surfaceCounts[0] ?? { cockpit_batches: 0, active_batches: 0, discussions: 0, qa_scenarios: 0, prototypes: 0, xray_runs: 0 },
    rows
  }
}
