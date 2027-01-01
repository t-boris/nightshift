const METRICS = { usd: 'API equivalent', totalTokens: 'Tokens', requests: 'Requests', assistantSeconds: 'Assistant time' }
const GROUPS = { project: 'Project', task: 'Task', item: 'Work item', model: 'Model', agent: 'Assistant', type: 'Type of work',
  operation: 'Operation', source: 'Started from', person: 'Initiator', computer: 'Computer', repository: 'Repository', billing: 'Billing' }
const PRESETS = { today: 'Today', week: '7 days', recent: '30 days', month: 'This month', all: 'All time', custom: 'Dates' }
const BUCKETS = { day: 'Day', week: 'Week', month: 'Month' }
const DAY = 86400000
const iso = date => new Date(date).toISOString().slice(0, 10)
const count = value => value == null ? '—' : value.toLocaleString()
const duration = value => value == null ? '—' : value < 60 ? `${Math.round(value)} s`
  : value < 3600 ? `${Math.round(value / 60)} min` : `${Math.floor(value / 3600)} h ${Math.floor(value % 3600 / 60)} min`

function dates (state) {
  const now = new Date()
  const today = iso(now)
  if (state.period === 'today') return { from: today, to: today }
  if (state.period === 'month') return { from: `${today.slice(0, 7)}-01`, to: today }
  if (state.period === 'custom' && state.from && state.to) return { from: state.from, to: state.to }
  if (state.period === 'all') return {}
  return { from: iso(now.getTime() - (state.period === 'recent' ? 29 : 6) * DAY), to: today }
}

function compare (current, previous) {
  if (current == null || previous == null) return '—'
  if (previous === 0) return current === 0 ? '0%' : 'new'
  const change = Math.round((current - previous) / previous * 100)
  return `${change > 0 ? '+' : ''}${change.toLocaleString()}%`
}

/** The dashboard has its own saved filters in each NightShift tab. */
export async function usageDashboard (ui, { dollars, costView, fixedProject = '' }) {
  const { el, api, draw, panel, refresh, openTask, openObject, openComputer } = ui
  const overview = ui.overview()
  const saved = panel().get('usageDashboard')
  const state = {
    group: fixedProject ? 'task' : 'project', period: 'week', metric: 'usd', bucket: 'day', key: null, offset: 0,
    attempts: Boolean(fixedProject), ...saved,
    project: fixedProject || saved?.project || overview.project || ''
  }
  const range = dates(state)
  const query = new URLSearchParams({ group: state.group, metric: state.metric, bucket: state.bucket, ...range,
    ...(state.project ? { project: state.project } : {}), ...(state.key == null ? {} : { key: state.key }),
    detail: state.attempts ? 'attempts' : 'summary', offset: state.offset })
  const report = await api(`/api/usage?${query}`)
  draw('usage', [report, state, fixedProject, overview.projects.map(p => [p.id, p.name])], () => {
    const change = (values, withOffset = false) => {
      panel().put('usageDashboard', { ...state, ...(withOffset ? {} : { offset: 0 }), ...values })
      refresh()
    }
    const select = (label, values, selected, onchange) => {
      const input = el('select', { 'aria-label': label }, values.map(([value, title]) => el('option', { value }, title)))
      input.value = selected
      input.addEventListener('change', () => onchange(input.value))
      return el('label', {}, label, input)
    }
    const choices = (label, options, choice, apply) => el('div', { class: 'usage-choices', role: 'group', 'aria-label': label },
      Object.entries(options).map(([key, title]) => el('button', { type: 'button', class: 'plain', 'aria-pressed': key === choice,
        onclick: () => apply(key) }, title)))
    const value = (metric, number) => metric === 'usd' ? dollars(number) : metric === 'assistantSeconds' ? duration(number) : count(number)
    const card = (label, metric, note) => el('div', { class: 'usage-card' }, el('small', {}, label),
      el('strong', {}, value(metric, report.summary[metric])), el('span', {}, note),
      report.previous && el('small', {}, `${compare(report.summary[metric], report.previous[metric])} vs previous period`))

    const from = el('input', { type: 'date', required: true, value: state.from ?? range.from ?? iso(Date.now()), 'aria-label': 'From date' })
    const to = el('input', { type: 'date', required: true, value: state.to ?? range.to ?? iso(Date.now()), 'aria-label': 'To date' })
    const dateForm = el('form', { class: 'usage-filters' }, el('label', {}, 'From', from), el('label', {}, 'Through', to), el('button', {}, 'Apply dates'))
    dateForm.addEventListener('submit', event => {
      event.preventDefault()
      if (from.value && to.value && from.value <= to.value) change({ period: 'custom', from: from.value, to: to.value })
    })

    const { summary, totals, trend } = report
    const tallest = Math.max(0, ...trend.map(p => p.value ?? 0))
    const legend = [...new Set(trend.flatMap(p => p.segments.map(segment => segment.label)))].slice(0, 7)
    const track = el('div', { class: 'usage-plot', role: 'list', 'aria-label': `${METRICS[state.metric]} by ${state.bucket}` },
      trend.map(point => {
        const column = el('div', { class: 'usage-plot-column', role: 'listitem', title: `${point.date} · ${value(state.metric, point.value)}` },
          el('span', { class: 'usage-bar' }, point.segments.filter(s => s.value > 0).map(segment => {
            const index = legend.indexOf(segment.label)
            const part = el('i', { class: `usage-color-${index < 0 ? 6 : index}`, title: `${segment.label} · ${value(state.metric, segment.value)}` })
            part.style.height = `${100 * segment.value / point.value}%`
            return part
          })), el('time', { datetime: point.date }, point.date.slice(5)))
        column.firstElementChild.style.height = `${tallest ? 100 * (point.value ?? 0) / tallest : 0}%`
        return column
      }))
    const breakdown = el('div', { class: 'usage-table' }, el('table', {}, el('thead', {}, el('tr', {},
      [GROUPS[state.group], 'Attempts', 'New input', 'Cache read', 'Cache write', 'Output', 'Reasoning', 'Tokens', 'Requests', 'Assistant time', 'Decision wait', 'API equivalent', 'Share', 'Previous'].map(h => el('th', { scope: 'col' }, h)))),
    el('tbody', {}, totals.map(row => {
      const overall = report.overall[state.metric]
      const share = overall > 0 && row[state.metric] != null ? `${(100 * row[state.metric] / overall).toFixed(1)}%` : '—'
      return el('tr', { class: row.key === state.key ? 'usage-selected' : null },
        el('th', { scope: 'row' }, el('button', { type: 'button', class: 'plain', onclick: () => change({ key: row.key, attempts: true }) }, row.label)),
        [count(row.attempts), count(row.input), count(row.cacheRead), count(row.cacheWrite), count(row.output), count(row.reasoning), count(row.totalTokens), count(row.requests),
          duration(row.assistantSeconds), duration(row.waitingSeconds), `${dollars(row.usd)}${row.unpriced && row.usd != null ? ` · ${row.unpriced} unpriced` : ''}`,
          share, report.previous ? compare(row[state.metric], row.before) : '—'].map(text => el('td', {}, text)))
    }))))
    const attempts = state.attempts && el('section', { class: 'usage-panel' },
      el('h3', {}, state.key == null ? 'Attempts' : `Attempts for ${totals.find(r => r.key === state.key)?.label ?? state.key}`),
      el('div', { class: 'usage-table' }, el('table', {}, el('thead', {}, el('tr', {},
        ['When', 'Task', 'Attempt', 'Initiator', 'Computer', 'Work type', 'Operation', 'Assistant', 'Model', 'Result', 'Tokens', 'Requests', 'Duration', 'Assistant time', 'API equivalent'].map(h => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, report.attempts.map(row => el('tr', {}, el('td', {}, new Date(row.created_at).toLocaleString()),
        el('td', {}, row.task_id ? el('button', { type: 'button', class: 'plain', onclick: () => row.mode === 'concierge'
          ? openComputer(row.device_id, row.task_id) : openTask(row.task_id) }, `#${row.task_number}${row.task_title ? ` · ${row.task_title}` : ''}`)
          : row.discovery_id ? el('button', { type: 'button', class: 'plain', onclick: () => openObject('call', row.discovery_id, row.project_id ?? '') }, 'Transcript') : '—'),
        [row.generation, row.started_by ?? 'Unrecorded', row.computer ?? 'Unrecorded', row.workType ?? 'Coordination', row.operation, row.agent, row.models.join(', ') || 'Unreported', row.outcome,
          count(row.usage?.totalTokens), count(row.usage?.requests), duration(row.seconds), duration(row.assistant_seconds)].map(text => el('td', {}, text)),
        el('td', {}, row.cost ? costView(row.cost) : '—')))))),
      el('div', { class: 'usage-choices' },
        state.offset > 0 && el('button', { class: 'plain', onclick: () => change({ offset: Math.max(0, state.offset - 200) }, true) }, 'Previous page'),
        el('small', {}, `${report.attempts.length ? state.offset + 1 : 0}–${state.offset + report.attempts.length} of ${report.totalAttempts}`),
        report.nextOffset != null && el('button', { class: 'plain', onclick: () => change({ offset: report.nextOffset }, true) }, 'Next page')))

    const projectTitle = fixedProject ? overview.projects.find(p => p.id === fixedProject)?.name : null
    document.getElementById('usage').replaceChildren(el('div', { class: 'usage-dashboard' },
      el('div', { class: 'ws-row wrap' },
        el('h2', {}, projectTitle ? `${projectTitle} / AI usage` : 'AI usage'),
        el('span', { class: 'grow' }),
        fixedProject && el('button', { type: 'button', class: 'plain', onclick: () => ui.open('usage') }, 'All projects usage')),
      el('div', { class: 'usage-filters' },
        !fixedProject && select('Project', [['', 'All projects'], ...overview.projects.map(p => [p.id, p.name])], state.project,
          project => change({ project, key: null })),
        choices('Period', PRESETS, state.period, period => change({ period, key: null, bucket: period === 'all' ? 'month' : 'day' }))),
      state.period === 'custom' && dateForm,
      el('div', { class: 'usage-kpis' },
        card('API equivalent', 'usd', `${count(summary.unpriced)} unpriced attempts`),
        card('Tokens', 'totalTokens', `${count(summary.input)} new · ${count(summary.cacheRead)} cache read · ${count(summary.output)} output`),
        card('Requests', 'requests', `${count(summary.attempts)} attempts · ${count(summary.unknown)} without token counts`),
        card('Assistant time', 'assistantSeconds', `${duration(summary.waitingSeconds)} awaiting a decision`),
        el('div', { class: 'usage-card' }, el('small', {}, 'Failed or stopped'), el('strong', {}, count(summary.failed + summary.stopped)),
          el('span', {}, `${count(summary.failed)} failed · ${count(summary.stopped)} stopped`)),
        report.staticAnalysis && el('div', { class: 'usage-card' }, el('small', {}, 'Static X-Ray runs'),
          el('strong', {}, `${count(report.staticAnalysis.runs)} (${count(report.staticAnalysis.tokens)} tokens)`),
          el('span', {}, `${count(report.staticAnalysis.providerCalls)} model provider calls`))),
      el('section', { class: 'usage-panel' }, el('div', { class: 'usage-panel-head' }, el('h3', {}, 'Usage over time'),
        choices('Metric', METRICS, state.metric, metric => change({ metric })), choices('Time interval', BUCKETS, state.bucket, bucket => change({ bucket }))),
      trend.length && tallest > 0 ? track : el('p', { class: 'hint' }, 'No reported values for this metric in the selected period.'),
      legend.length > 0 && el('div', { class: 'usage-legend' }, legend.map((name, i) => el('span', {}, el('i', { class: `usage-color-${i}` }), name))),
      el('small', { class: 'hint' }, 'Dates in UTC. API equivalent is an estimate based on saved rates. Request counts use the totals reported by each assistant.')),
      el('section', { class: 'usage-panel' }, el('div', { class: 'usage-panel-head' }, el('h3', {}, 'Breakdown'),
        select('Break down by', Object.entries(GROUPS), state.group, group => change({ group, key: null })),
        state.key != null && el('button', { class: 'plain', onclick: () => change({ key: null }) }, 'Clear selection'),
        el('button', { class: 'plain', 'aria-pressed': Boolean(state.attempts), onclick: () => change({ attempts: !state.attempts }) }, 'Show attempts')),
      totals.length ? breakdown : el('p', { class: 'hint' }, 'No agent attempts in the selected period.')),
      attempts))
  })
}
