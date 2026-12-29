// Limits (F29), rates (F28) and subscriptions (F30).
import { field, form, dollars } from './work.js'

const $ = id => document.getElementById(id)
let ui = null
let month = new Date().toISOString().slice(0, 7)
let proposal = null

export function setup (helpers) { ui = helpers }

const send = (path, body = {}, method = 'POST', key) => ui.api(path,
  { method, body, headers: key ? { 'Idempotency-Key': key } : {} })
const UNITS = { usd: 'USD (API equivalent)', tokens: 'tokens', requests: 'requests', seconds: 'seconds', repairs: 'repair attempts' }
const select = (name, options) => ui.el('select', { name }, options.map(([v, text]) => ui.el('option', { value: v }, text)))
const price = value => value === null || value === undefined ? '—' : `$${value}`

function budgetsView (budgets) {
  const { el, act } = ui
  const repositories = ui.overview().repositories
  return el('section', {}, el('h2', {}, 'Limits'),
    el('p', { class: 'hint' }, 'Before a step starts, its share is held against every limit that applies. If it does not fit, the step does not start and names the limit.'),
    el('ul', {}, budgets.map(b => el('li', {},
      el('strong', {}, `Per ${b.scope}: ${b.amount} ${UNITS[b.metric]}`),
      b.scope_key && ` · ${repositories.find(r => r.id === b.scope_key)?.name ?? b.scope_key}`,
      b.metric !== 'repairs' && el('small', {}, ` · holds ${b.per_step} per step`),
      b.buckets.map(bucket => el('small', { class: 'block' },
        `${bucket.bucket}: ${Number(bucket.used.toFixed(6))} used, ${Number(bucket.held.toFixed(6))} held, ${Number((b.amount - bucket.used - bucket.held).toFixed(6))} left` +
        (bucket.unknown ? ` · ${bucket.unknown} without a reading, counted at the held amount` : ''))),
      el('details', {}, el('summary', {}, 'History'), b.entries.map(e => el('small', { class: 'block' },
        `${new Date(e.at).toLocaleString()} · ${e.kind} ${e.amount ?? ''} ${e.note}`))),
      form(`budget-${b.id}`, 'Change', [field('New limit', el('input', { name: 'amount', type: 'number', min: 0, step: 'any', required: true }))],
        values => send(`/api/budgets/${b.id}`, values, 'PATCH')),
      el('button', { class: 'plain danger', onclick: () => act(() => send(`/api/budgets/${b.id}`, { remove: true }, 'PATCH')) }, 'Remove')))),
    el('h3', {}, 'New limit'),
    form('new-budget', 'Add limit', [
      field('Per', select('scope', [['run', 'workflow run'], ['task', 'task'], ['day', 'day'], ['project', 'folder']])),
      field('Folder (for a folder limit)', select('scopeKey', [['', 'each folder'], ...repositories.map(r => [r.id, `${r.name} on ${r.device}`])])),
      field('Measured in', select('metric', Object.entries(UNITS))),
      field('Limit', el('input', { name: 'amount', type: 'number', min: 0, step: 'any', required: true })),
      field('Hold per step', el('input', { name: 'perStep', type: 'number', min: 0, step: 'any' }))
    ], values => send('/api/budgets', { ...values, scopeKey: values.scope === 'project' ? values.scopeKey : '' })))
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

function subscriptionsView (statement) {
  const { el, act } = ui
  const picker = el('input', { type: 'month', value: month })
  picker.addEventListener('change', () => { month = picker.value; ui.refresh() })
  return el('section', {}, el('h2', {}, 'Subscriptions'),
    el('p', { class: 'hint' }, 'An estimate: the monthly price split in proportion to the API equivalent of the work of that month. It is not a bill.'),
    field('Month', picker),
    statement.unpriced > 0 && el('p', { class: 'note' }, `${statement.unpriced} attempts of this month have no estimate and take no share.`),
    statement.subscriptions.map(s => el('div', { class: 'review' },
      el('h3', {}, `${s.name} · ${s.provider} · ${dollars(s.monthly_usd)} a month`),
      el('p', {}, `Used outside NightShift: ${s.outsidePercent}% (${dollars(s.outside)})${s.outsideSource ? `, by ${s.outsideSource} figures` : ''}`),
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
    ], values => send('/api/subscriptions', values)))
}

export async function renderSpending () {
  const { api, draw } = ui
  const [{ budgets }, rates, statement] = await Promise.all(
    [api('/api/budgets'), api('/api/rates'), api(`/api/statement?period=${month}`)])
  draw('spending', [budgets, rates, statement, proposal, ui.overview().repositories.map(r => r.id)], () => {
    $('spending').replaceChildren(budgetsView(budgets), ratesView(rates), subscriptionsView(statement))
  })
}
