// Usage is recorded once per finished attempt, with model-level counters where the provider reports them.
// Deduplication and monotonic high-water rules adapted from MarkView UsageLedger.swift @ 1f99a29956f132d3f1acf76708c2b69495e5ac4f.
import { projectMembership } from './access.mjs'
import { total as estimate } from './pricing.mjs'
import { starterAccount, starterName } from './tasks.mjs'
import { analysisStarter } from './discovery.mjs'

const GROUPS = new Set(['task', 'agent', 'computer', 'project', 'repository', 'item', 'model', 'operation', 'type', 'source', 'person', 'billing'])
const COUNTERS = ['totalTokens', 'input', 'cacheRead', 'cacheWrite', 'output', 'reasoning', 'requests']
const METRICS = new Set(['totalTokens', 'usd', 'requests', 'assistantSeconds'])
const DAY = 86400000
const validDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') && Number.isFinite(Date.parse(date)) && iso(Date.parse(date)) === date
const iso = at => new Date(at).toISOString().slice(0, 10)
const number = value => typeof value === 'number' && Number.isFinite(value) ? value : null
const addKnown = (a, b) => b === null ? a : (a ?? 0) + b
const ROLLED_UP = { change: 'Code change', investigate: 'Investigation', concierge: 'Concierge', analysis: 'Transcript reading' }

function windowOf (from, to) {
  if (!validDate(from) || !validDate(to) || from > to) return null
  const first = Date.parse(from)
  const end = Date.parse(to) + DAY
  return { first, end, previous: first - (end - first) }
}

function empty () {
  return { attempts: 0, unknown: 0, seconds: null, waitingSeconds: null, assistantSeconds: null,
    failed: 0, stopped: 0, active: 0, unassigned: 0, usd: null, unpriced: 0, ...Object.fromEntries(COUNTERS.map(c => [c, null])) }
}

function count (sum, row) {
  sum.attempts++
  if (row.usage?.totalTokens == null) sum.unknown++
  if (row.cost?.usd == null) sum.unpriced++
  if (row.outcome === 'failed' || row.outcome === 'interrupted') sum.failed++
  else if (row.outcome === 'cancelled') sum.stopped++
  else if (row.state === 'open' || row.state === 'pending' || row.state === 'running') sum.active++
  if (row.item_id == null) sum.unassigned++
  sum.seconds = addKnown(sum.seconds, number(row.seconds))
  sum.waitingSeconds = addKnown(sum.waitingSeconds, number(row.waiting_seconds))
  sum.assistantSeconds = addKnown(sum.assistantSeconds, number(row.assistant_seconds))
  sum.usd = addKnown(sum.usd, number(row.cost?.usd))
  for (const metric of COUNTERS) sum[metric] = addKnown(sum[metric], number(row.usage?.[metric]))
  return sum
}

const operation = row => row.manager ? 'Project manager' : row.call ? 'Call assistant' : ROLLED_UP[row.mode] ?? row.mode
const workType = row => ({ change: 'Implementation', investigate: 'Research and review', analysis: 'Discovery' })[row.mode] ?? 'Coordination'
const source = row => row.run_id ? 'Workflow' : row.author_device ? 'On-device request' : row.mode === 'analysis' ? 'Discovery' : 'NightShift'
const titleForTask = row => row.task_number == null ? 'Transcript reading' : `#${row.task_number}`
function dimension (row, group) {
  switch (group) {
    case 'project': return [row.project_id ?? row.project ?? 'Unassigned project', row.project ?? 'Unassigned project']
    case 'task': return [titleForTask(row), titleForTask(row)]
    case 'agent': return [row.agent, row.agent]
    case 'computer': return [row.device_id ?? 'unknown', row.computer ?? 'Unknown computer']
    case 'item': return [row.item_title ?? 'No work item', row.item_title ?? 'No work item']
    case 'model': return [row.model_name ?? 'unknown', row.model_name ?? 'Model not reported']
    case 'operation': return [operation(row), operation(row)]
    case 'type': return [workType(row), workType(row)]
    case 'person': return [row.starter_id ?? 'unknown', row.started_by ?? 'Initiator not recorded']
    case 'source': return [source(row), source(row)]
    case 'billing': return [row.billing_method ?? 'unknown', { api: 'API', plan: 'Subscription', local: 'Local' }[row.billing_method] ?? 'Billing not reported']
    default: return [row.repository_id ?? 'unknown', row.repository ?? 'No repository']
  }
}

const modelNames = row => Object.keys(row.usage?.byModel ?? {}).length
  ? Object.keys(row.usage.byModel) : row.model_name ? [row.model_name] : []

/** Keep totals conserved for multi-model attempts. Time and requests aren't apportioned without evidence. */
function splitModels (row) {
  const names = modelNames(row)
  if (names.length <= 1) return [{ ...row, model_name: names[0] ?? null }]
  return names.map(name => {
    const usage = row.usage.byModel[name]
    const tokens = ['input', 'cacheRead', 'cacheWrite', 'output'].map(k => number(usage[k])).filter(v => v !== null)
    const lines = row.cost?.lines?.filter(line => line.model === name) ?? []
    return { ...row, model_name: name, seconds: null, waiting_seconds: null, assistant_seconds: null,
      usage: { ...usage, totalTokens: tokens.length ? tokens.reduce((sum, n) => sum + n, 0) : null },
      cost: typeof row.cost?.usd === 'number' && lines.length ? { ...row.cost, lines, usd: estimate(lines) } : null }
  })
}

function groupRows (rows, group) {
  const buckets = new Map()
  for (const row of rows) {
    const [key, label] = dimension(row, group)
    const bucket = buckets.get(key) ?? { key, label, ...empty() }
    buckets.set(key, count(bucket, row))
  }
  return buckets
}

function bucketStart (at, bucket) {
  const date = new Date(at)
  date.setUTCHours(0, 0, 0, 0)
  const day = date.getTime()
  if (bucket === 'month') return date.setUTCDate(1)
  if (bucket === 'week') return day - ((date.getUTCDay() + 6) % 7) * DAY
  return day
}

function previousBucket (date, bucket) {
  if (bucket === 'month') {
    const start = new Date(date)
    return start.setUTCMonth(start.getUTCMonth() - 1)
  }
  return date - (bucket === 'week' ? 7 : 1) * DAY
}

function timeline (rows, range, bucket, group, leaders, metric) {
  const dates = new Map()
  for (const row of rows) {
    const date = bucketStart(row.created_at, bucket)
    const point = dates.get(date) ?? new Map()
    const [key] = dimension(row, group)
    const series = leaders.has(key) ? leaders.get(key) : 'Other'
    point.set(series, count(point.get(series) ?? empty(), row))
    dates.set(date, point)
  }
  if (!range && !dates.size) return []
  const earliest = bucketStart(range?.first ?? rows.at(-1)?.created_at, bucket)
  const latest = bucketStart(range ? range.end - 1 : rows[0].created_at, bucket)
  const points = []
  for (let date = latest; date >= earliest && points.length < 180; date = previousBucket(date, bucket)) {
    const segments = [...(dates.get(date) ?? [])].map(([label, sum]) => ({ label, value: sum[metric] }))
    points.push({ date: iso(date), segments, value: segments.reduce((sum, segment) => addKnown(sum, segment.value), segments.length ? null : 0) })
  }
  return points.reverse()
}

/**
 * Deduplicate attempt rows by attempt_id, keeping monotonic maximum figures so a replay or reconnect
 * never double-counts or lowers previously reported counters (MarkView UsageLedger.swift).
 */
export function deduplicateAttempts (entries) {
  const byId = new Map()
  const maxKnown = (a, b) => a == null ? b : b == null ? a : Math.max(a, b)
  for (const row of entries) {
    const prev = byId.get(row.attempt_id)
    if (!prev) { byId.set(row.attempt_id, row); continue }
    const mergedUsage = prev.usage || row.usage ? {
      ...(prev.usage ?? {}),
      ...(row.usage ?? {}),
      ...Object.fromEntries(COUNTERS.map(c => [c, maxKnown(number(prev.usage?.[c]), number(row.usage?.[c]))]).filter(([, v]) => v !== null))
    } : null
    byId.set(row.attempt_id, {
      ...prev,
      ...row,
      seconds: maxKnown(number(prev.seconds), number(row.seconds)),
      waiting_seconds: maxKnown(number(prev.waiting_seconds), number(row.waiting_seconds)),
      usage: mergedUsage,
      cost: (number(row.cost?.usd) ?? -1) >= (number(prev.cost?.usd) ?? -1) ? (row.cost ?? prev.cost) : prev.cost
    })
  }
  return [...byId.values()]
}

export async function usage (pool, accountId, { group = 'project', key, project, from, to, bucket = 'day', metric = 'totalTokens', detail, offset = 0 } = {}) {
  group = GROUPS.has(group) ? group : 'project'
  bucket = ['day', 'week', 'month'].includes(bucket) ? bucket : 'day'
  metric = METRICS.has(metric) ? metric : 'totalTokens'
  const scope = project || null
  const range = windowOf(from, to)
  const args = [accountId, scope, range ? new Date(range.previous) : null, range ? new Date(range.end) : null]
  const { rows } = await pool.query(
    `SELECT a.id AS attempt_id, a.generation, a.mode, a.agent, a.state, a.cost, a.billing_method,
       coalesce(a.result->>'status', a.state) AS outcome, a.launch->>'model' AS model_name, a.result->'usage' AS usage, a.created_at,
       CASE WHEN a.result->>'status' IS DISTINCT FROM 'not started'
          THEN extract(epoch FROM (a.finished_at - coalesce(a.launch_granted_at, a.created_at)))::float END AS seconds,
       (SELECT coalesce(sum(extract(epoch FROM upper(span) - lower(span))), 0)::float FROM (
          SELECT unnest(range_agg(tstzrange(greatest(p.created_at, coalesce(a.launch_granted_at, a.created_at)), least(p.answered_at, a.finished_at)))) AS span
          FROM approval p WHERE p.attempt_id = a.id AND p.answered_at IS NOT NULL AND a.finished_at IS NOT NULL
            AND least(p.answered_at, a.finished_at) > greatest(p.created_at, coalesce(a.launch_granted_at, a.created_at))
       ) segments) AS waiting_seconds,
       t.id AS task_id, t.number AS task_number, left(split_part(t.instruction, chr(10), 1), 100) AS task_title,
       d.name AS computer, d.id AS device_id, r.id AS repository_id, r.name AS repository,
       p.id AS project_id, p.name AS project, w.id AS item_id, w.title AS item_title, t.run_id, t.author_device,
       t.data ? 'manager' AS manager, t.data ? 'call' AS call, NULL::text AS discovery_id,
       ${starterAccount('a.generation')} AS starter_id, ${starterName('a.generation')} AS started_by
     FROM attempt a JOIN task t ON t.id = a.task_id JOIN device d ON d.id = a.device_id
     JOIN repository r ON r.id = coalesce(a.repository_id, t.repository_id) LEFT JOIN work_item w ON w.id = t.work_item_id
     LEFT JOIN project_repository pr ON pr.id = t.project_repository_id
     LEFT JOIN project p ON p.id = coalesce(t.data->'manager'->>'project', t.data->'call'->>'project', pr.project_id, r.project_id)
     WHERE (
         ($2::text IS NULL AND t.account_id = $1)
         OR ($2::text IS NOT NULL AND p.id = $2 AND (t.account_id = $1 OR ${projectMembership('$2', '$1')}))
       )
       AND a.mode NOT IN ('check','refresh','merge','decision','ci')
       AND ($3::timestamptz IS NULL OR a.created_at >= $3) AND ($4::timestamptz IS NULL OR a.created_at < $4)`, args)

  const { rows: readings } = await pool.query(
    `SELECT a.id AS attempt_id, 1 AS generation, 'analysis' AS mode, a.agent, a.state, a.cost,
       CASE WHEN a.state = 'done' THEN 'completed' ELSE a.state END AS outcome, a.usage, a.created_at,
       NULL::float AS seconds, 0::float AS waiting_seconds, NULL::text AS task_id, NULL::int AS task_number,
       d.name AS computer, d.id AS device_id, p.id AS project_id, coalesce(p.name, 'Discovery: ' || v.title) AS project,
       v.id AS discovery_id, NULL AS item_id, NULL AS item_title, starter.starter_id, starter.started_by
     FROM analysis a JOIN source s ON s.id = a.source_id JOIN discovery v ON v.id = s.discovery_id
     LEFT JOIN device d ON d.id = a.device_id LEFT JOIN project p ON p.id = v.project_id ${analysisStarter}
     WHERE (
         ($2::text IS NULL AND v.account_id = $1)
         OR ($2::text IS NOT NULL AND v.project_id = $2 AND (v.account_id = $1 OR ${projectMembership('$2', '$1')}))
       ) AND a.usage IS NOT NULL
       AND ($3::timestamptz IS NULL OR a.created_at >= $3) AND ($4::timestamptz IS NULL OR a.created_at < $4)`, args)

  const { rows: [staticStats] } = await pool.query(
    `SELECT count(*)::int AS runs, coalesce(sum(tokens_used), 0)::int AS tokens, coalesce(sum(provider_calls), 0)::int AS calls
     FROM xray_run xr
     WHERE (($2::text IS NULL AND xr.initiator_account_id = $1)
            OR ($2::text IS NOT NULL AND xr.project_id = $2 AND (xr.initiator_account_id = $1 OR xr.shared_with_project = true) AND ${projectMembership('$2', '$1')}))
       AND ($3::timestamptz IS NULL OR xr.created_at >= $3) AND ($4::timestamptz IS NULL OR xr.created_at < $4)`,
    args)

  const base = deduplicateAttempts([...rows, ...readings])
    .sort((a, b) => b.created_at - a.created_at || a.attempt_id.localeCompare(b.attempt_id))
    .map(row => ({
      ...row,
      assistant_seconds: row.seconds === null ? null : Math.max(0, row.seconds - row.waiting_seconds),
      models: modelNames(row)
    }))
  const now = range ? base.filter(row => row.created_at >= range.first) : base
  const before = range ? base.filter(row => row.created_at < range.first) : []
  const split = groups => group === 'model' ? groups.flatMap(splitModels) : groups
  const current = groupRows(split(now), group)
  const previous = groupRows(split(before), group)
  const totals = [...current.values()].sort((a, b) => (b[metric] ?? -1) - (a[metric] ?? -1) || a.label.localeCompare(b.label))
    .map(row => ({ ...row, before: previous.get(row.key)?.[metric] ?? null }))
  const match = rows => key == null ? rows : split(rows).filter(row => dimension(row, group)[0] === key)
  const selected = match(now)
  const prior = match(before)
  const limit = 200
  const showDetail = detail === 'attempts' || key != null
  const start = Math.max(0, Number.parseInt(offset) || 0)
  const leaders = new Map(totals.slice(0, 6).map(row => [row.key, row.label]))
  return { group, totals, summary: selected.reduce(count, empty()), overall: now.reduce(count, empty()), previous: range ? prior.reduce(count, empty()) : null,
    staticAnalysis: { runs: staticStats?.runs ?? 0, tokens: staticStats?.tokens ?? 0, providerCalls: staticStats?.calls ?? 0 },
    trend: detail || from || to ? timeline(key == null ? split(now) : selected, range, bucket, group, leaders, metric) : [],
    attempts: showDetail ? selected.slice(start, start + limit).map(row => ({ ...row, operation: operation(row), workType: workType(row), source: source(row) })) : [],
    totalAttempts: selected.length, nextOffset: showDetail && start + limit < selected.length ? start + limit : null }
}
