// Limits (F29), rates (F28) and subscriptions (F30).
import { field, form, dollars } from './work.js'
import { PLACES, moneyTabs, pageHead } from './layout.js'

const $ = id => document.getElementById(id)
let ui = null
let month = new Date().toISOString().slice(0, 7)
let proposal = null

export function reset () { month = ui.panel().get('month') ?? new Date().toISOString().slice(0, 7) }

export function setup (helpers) { ui = helpers }

const send = (path, body = {}, method = 'POST', key) => ui.api(path,
  { method, body, headers: key ? { 'Idempotency-Key': key } : {} })
const UNITS = { usd: 'USD (API equivalent)', tokens: 'tokens', requests: 'requests', seconds: 'seconds', repairs: 'repair attempts' }
const select = (name, options) => ui.el('select', { name }, options.map(([v, text]) => ui.el('option', { value: v }, text)))
const price = value => value === null || value === undefined ? '—' : `$${value}`

/** What a limit or one of its buckets is about, in words: a project or a folder has a name, a task or a day does not. */
export function aboutBucket (scope, key) {
  const overview = ui.overview()
  if (scope === 'project_total') return overview.projects.find(p => p.id === key)?.name ?? key
  if (scope === 'project') return overview.everything.find(r => r.id === key)?.name ?? key
  return key
}

function budgetsView (budgets) {
  const { el, act } = ui
  const { repositories, projects } = ui.overview()
  return el('section', {}, el('h2', {}, 'Limits'),
    el('p', { class: 'hint' }, 'Before a step starts, its share is held against every limit that applies. If it does not fit, the step does not start and names the limit.'),
    el('ul', {}, budgets.map(b => el('li', {},
      el('strong', {}, `${b.scope === 'project_total' ? 'Project total' : b.scope === 'project' ? 'Per folder' : `Per ${b.scope}`}: ${b.amount} ${UNITS[b.metric]}`),
      b.scope_key && ` · ${aboutBucket(b.scope, b.scope_key)}`,
      b.metric !== 'repairs' && el('small', {}, ` · holds ${b.per_step} per step`),
      b.buckets.map(bucket => el('small', { class: 'block' },
        `${aboutBucket(b.scope, bucket.bucket)}: ${Number(bucket.used.toFixed(6))} used, ${Number(bucket.held.toFixed(6))} held, ${Number((b.amount - bucket.used - bucket.held).toFixed(6))} left` +
        (bucket.unknown ? ` · ${bucket.unknown} without a reading, counted at the held amount` : ''))),
      el('details', {}, el('summary', {}, 'History'), b.entries.map(e => el('small', { class: 'block' },
        `${new Date(e.at).toLocaleString()} · ${e.kind} ${e.amount ?? ''} ${e.note}`))),
      form(`budget-${b.id}`, 'Change', [field('New limit', el('input', { name: 'amount', type: 'number', min: 0, step: 'any', required: true }))],
        values => send(`/api/budgets/${b.id}`, values, 'PATCH')),
      el('button', { class: 'plain danger', onclick: () => act(() => send(`/api/budgets/${b.id}`, { remove: true }, 'PATCH')) }, 'Remove')))),
    el('h3', {}, 'New limit'),
    form('new-budget', 'Add limit', [
      field('Per', select('scope', [['run', 'workflow run'], ['task', 'task'], ['day', 'day'], ['project', 'folder'], ['project_total', 'project (all its repositories together, until changed)']])),
      field('Project (for a project limit)', select('projectKey', [['', 'each project'], ...projects.map(p => [p.id, p.name])])),
      field('Folder (for a folder limit)', select('scopeKey', [['', 'each folder'], ...repositories.map(r => [r.id, `${r.name} on ${r.device}`])])),
      field('Measured in', select('metric', Object.entries(UNITS))),
      field('Limit', el('input', { name: 'amount', type: 'number', min: 0, step: 'any', required: true })),
      field('Hold per step', el('input', { name: 'perStep', type: 'number', min: 0, step: 'any' }))
    ], ({ projectKey, ...values }) => send('/api/budgets',
      { ...values, scopeKey: values.scope === 'project' ? values.scopeKey : values.scope === 'project_total' ? projectKey : '' })))
}

function ratesView ({ rates, checkedAt }) {
  const { el, act } = ui
  const age = checkedAt && Math.floor((Date.now() - new Date(checkedAt)) / 86400000)
  const latest = [...new Map([...rates].reverse().map(r => [r.model, r])).values()].sort((a, b) => a.model.localeCompare(b.model))
  const check = el('button', {
    onclick: () => {
      check.disabled = true
      check.textContent = 'Reading the price pages…'
      act(async () => {
        try {
          proposal = await send('/api/rates/check')
        } finally {
          check.disabled = false
          check.textContent = 'Refresh prices'
        }
      })
    }
  }, 'Refresh prices')
  return el('section', {}, el('h2', {}, 'API prices'),
    el('p', { class: checkedAt && age < 30 ? 'hint' : 'note' },
      checkedAt ? `Checked against the official pages ${age === 0 ? 'today' : `${age} day${age === 1 ? '' : 's'} ago`}.` : 'Not yet checked against the official pages from here.'),
    check,
    proposal && el('div', { class: 'review' },
      proposal.errors.map(e => el('p', { class: 'error' }, e)),
      proposal.changes.length
        ? [el('p', {}, `${proposal.changes.length} of ${proposal.read} prices are new or different. They apply from today. Earlier estimates keep their rates.`),
            table(['Model', 'Input', 'Cached', 'Cache write', 'Output'], proposal.changes.map(c => [c.model,
              ...['input', 'cacheRead', 'cacheWrite', 'output'].map(k => c.old && c.old[k] !== c[k] ? `${price(c.old[k])} → ${price(c[k])}` : price(c[k]))])),
            el('div', { class: 'actions' },
              el('button', {
                onclick: () => act(async () => {
                  await send('/api/rates/apply', { revision: proposal.revision })
                  proposal = null
                })
              }, `Apply ${proposal.changes.length} changes`),
              el('button', { class: 'plain', onclick: () => { proposal = null; ui.refresh() } }, 'Discard'))]
        : el('p', {}, `All ${proposal.read} prices read are already stored.`)),
    el('details', {}, el('summary', {}, `Stored prices (${latest.length} models, USD per 1M tokens)`),
      table(['Model', 'Input', 'Cached', 'Cache write', 'Output', 'From', 'Source'], latest.map(r => [r.model, price(r.input), price(r.cache_read), price(r.cache_write), price(r.output), r.effective_from, r.source]))),
    el('details', {}, el('summary', {}, 'Enter a price by hand'),
      form('new-rate', 'Add price', [
        field('Provider', select('provider', [['OpenAI', 'OpenAI'], ['Anthropic', 'Anthropic']])),
        ...[['model', 'Model id'], ['input', 'Input'], ['cacheRead', 'Cached input'], ['cacheWrite', 'Cache write'], ['output', 'Output']]
          .map(([name, label]) => field(label, el('input', { name, required: name === 'model' || name === 'input' || name === 'output' }))),
        field('From date', el('input', { name: 'effectiveFrom', type: 'date', required: true })),
        field('Source', el('input', { name: 'source', required: true }))
      ], values => send('/api/rates', values))))
}

function table (headers, rows) {
  const { el } = ui
  return el('table', {}, el('tr', {}, headers.map(h => el('th', {}, h))), rows.map(row => el('tr', {}, row.map(v => el('td', {}, String(v))))))
}

export function activePlanLimit (subscription) {
  if (!subscription.plan_limit_at) return null
  if (!subscription.plan_reset_at) return 'Plan limit reached. Reset time unknown'
  const reset = new Date(subscription.plan_reset_at)
  return reset.getTime() > Date.now() ? `Plan limit reached. Resets ${reset.toLocaleString()}` : null
}

function paymentMethods (statement) {
  const { el } = ui
  const provider = { codex: 'OpenAI', claude: 'Anthropic' }
  const computers = (statement.billingDevices ?? []).filter(d => d.agents.some(a => provider[a.id]))
  return el('div', {}, el('h3', {}, 'Agent payment on each computer'),
    computers.length === 0 && el('p', { class: 'hint' }, 'Connect a computer with Codex or Claude Code to assign a payment method.'),
    computers.map(d => el('div', { class: 'review' }, el('h4', {}, d.name),
      !d.billing_control && el('p', { class: 'note' }, 'Update this executor before using a configured payment method.'),
      d.agents.filter(a => provider[a.id]).map(agent => {
        const plans = statement.subscriptions.filter(s => s.provider.toLowerCase() === provider[agent.id].toLowerCase())
        const current = d.bindings[agent.id]
        const options = [['', 'Unassigned'], ['api', 'API key'], ...plans.map(s => [s.id, s.name])]
        if (current?.subscriptionId && !plans.some(s => s.id === current.subscriptionId)) {
          options.push([current.subscriptionId, 'Removed subscription'])
        }
        const choice = select('funding', options)
        choice.value = current?.subscriptionId ?? current?.method ?? ''
        return form(`payment-${d.id}-${agent.id}`, 'Save', [field(ui.agentName(agent.id), choice)], ({ funding }) =>
          send(`/api/devices/${d.id}/agent-billing`, {
            agent: agent.id,
            method: funding === 'api' ? 'api' : funding ? 'plan' : null,
            subscriptionId: funding && funding !== 'api' ? funding : null
          }, 'PATCH'))
      }))))
}

function subscriptionsView (statement) {
  const { el, act } = ui
  const picker = el('input', { type: 'month', value: month })
  picker.addEventListener('change', () => { month = picker.value; ui.panel().put('month', month); ui.refresh() })
  return el('section', {}, el('h2', {}, 'Subscriptions'),
    el('p', { class: 'hint' }, 'An estimate: the monthly price split in proportion to the API equivalent of the work of that month. It is not a bill.'),
    field('Month', picker),
    statement.unpriced > 0 && el('p', { class: 'note' }, `${statement.unpriced} attempts of this month have no estimate and take no share.`),
    statement.subscriptions.map(s => el('div', { class: 'review' },
      el('h3', {}, `${s.name} · ${s.provider} · ${dollars(s.monthly_usd)} a month`),
      el('p', {}, `Used outside NightShift: ${s.outsidePercent}% (${dollars(s.outside)})${s.outsideSource ? `, by ${s.outsideSource} figures` : ''}`),
      activePlanLimit(s) && el('p', { class: 'note' }, activePlanLimit(s)),
      activePlanLimit(s) && el('button', { class: 'plain', onclick: () => act(() =>
        send(`/api/subscriptions/${s.id}/limit`, {}, 'DELETE')) }, 'Clear plan limit'),
      s.shares.length ? table(['Project', 'API equivalent', 'Share'], s.shares.map(x => [x.project, dollars(x.apiEquivalent), dollars(x.usd)]))
        : el('p', {}, `Unallocated: ${dollars(s.unallocated)}`),
      form(`correct-${s.id}-${month}`, 'Correct', [
        field('Share used outside NightShift, %', el('input', { name: 'outsidePercent', type: 'number', min: 0, max: 100, step: 'any', required: true })),
        field('Source', select('source', [['owner', 'my estimate'], ['provider', 'provider figures']]))
      ], (values, key) => send(`/api/subscriptions/${s.id}/corrections`, { ...values, period: month }, 'POST', key)),
      s.history.length > 0 && el('details', {}, el('summary', {}, 'Corrections'), s.history.map(h =>
        el('small', { class: 'block' }, `${new Date(h.created_at).toLocaleString()} · ${h.outside_percent}% by ${h.source}`))),
      el('button', { class: 'plain danger', onclick: () => act(() => send(`/api/subscriptions/${s.id}`, {}, 'DELETE')) }, 'Remove'))),
    form('new-subscription', 'Add subscription', [
      field('Name', el('input', { name: 'name', required: true, placeholder: 'ChatGPT Pro' })),
      field('Provider', select('provider', [['OpenAI', 'OpenAI'], ['Anthropic', 'Anthropic']])),
      field('Price per month, USD', el('input', { name: 'monthlyUsd', type: 'number', min: 0, step: 'any', required: true }))
    ], values => send('/api/subscriptions', values)),
    paymentMethods(statement))
}

/** One input per project; an empty one takes no share. */
function shareFields (current = []) {
  const { el } = ui
  const projects = [...new Set([...ui.overview().repositories.map(r => r.name), ...current.map(s => s.project)])]
  return projects.map(project => field(`Share of ${project}, USD`, el('input', {
    name: `share:${project}`, type: 'number', min: 0, step: '0.01', value: current.find(s => s.project === project)?.usd ?? ''
  })))
}
const shares = values => Object.entries(values).filter(([k, v]) => k.startsWith('share:') && v !== '')
  .map(([k, v]) => ({ project: k.slice(6), usd: Number(v) }))

function costsView (statement) {
  const { el, act } = ui
  return el('section', {}, el('h2', {}, 'Cost per project'),
    el('p', { class: 'hint' }, `${statement.period}. Three separate figures: the API price of the AI work and the subscription share are estimates, infrastructure is what you entered. They are not added up.`),
    statement.projects.length ? table(['Project', 'AI (API equivalent)', 'Subscriptions', 'Infrastructure'],
      statement.projects.map(p => [p.project, `${dollars(p.ai)}${p.unpriced ? ` (${p.unpriced} unpriced)` : ''}`, dollars(p.subscriptions), dollars(p.infrastructure)]))
      : el('p', {}, 'Nothing recorded for this month.'),
    el('h3', {}, 'Operating expenses'),
    statement.expenses.map(x => el('div', { class: 'review' },
      el('p', {}, el('strong', {}, `${x.name} · ${dollars(x.usd)}`), ` · unallocated ${dollars(x.unallocated)}`),
      el('details', {}, el('summary', {}, 'Change shares'),
        form(`shares-${x.id}`, 'Save shares', shareFields(x.shares), values => send(`/api/expenses/${x.id}`, { shares: shares(values) }, 'PATCH'))),
      el('button', { class: 'plain danger', onclick: () => act(() => send(`/api/expenses/${x.id}`, { remove: true }, 'PATCH')) }, 'Remove'))),
    form(`new-expense-${statement.period}`, 'Add expense', [
      field('What was paid for', el('input', { name: 'name', required: true, placeholder: 'Vercel and Neon' })),
      field('Amount, USD', el('input', { name: 'usd', type: 'number', min: 0, step: '0.01', required: true })),
      ...shareFields()
    ], (values, key) => send('/api/expenses', { name: values.name, usd: values.usd, period: statement.period, shares: shares(values) }, 'POST', key)))
}

export async function renderSpending () {
  const { api, draw } = ui
  const [{ budgets }, rates, statement] = await Promise.all(
    [api('/api/budgets'), api('/api/rates'), api(`/api/statement?period=${month}`)])
  draw('spending', [budgets, rates, statement, proposal, ui.overview().repositories.map(r => r.id)], () => {
    $('spending').replaceChildren(pageHead(ui, { ...PLACES.spending, tabs: moneyTabs(ui, 'spending') }), budgetsView(budgets), ratesView(rates), subscriptionsView(statement), costsView(statement))
  })
}
