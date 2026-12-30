// Reading the official price pages on request (F28). Nothing changes until the owner accepts what was read.
import { canonical, newId, sha256 } from '../shared/protocol.mjs'
import { person, record } from './activity.mjs'
import { transaction } from './db.mjs'
import { HttpError } from './errors.mjs'

const money = cell => {
  const found = /\$\s*([\d.]+)/.exec(cell ?? '')
  return found ? Number(found[1]) : null
}
const cellsOf = line => line.split('|').slice(1, -1).map(cell => cell.trim())

/** Markdown tables of a text, each as header names and rows. */
function tables (text) {
  const found = []
  let table = null
  for (const line of text.split('\n')) {
    if (!line.startsWith('|')) {
      table = null
    } else if (!table) {
      table = { header: cellsOf(line).map(h => h.toLowerCase()), rows: [] }
      found.push(table)
    } else if (!/^\|[\s:|-]+\|?$/.test(line)) {
      table.rows.push(cellsOf(line))
    }
  }
  return found
}

const section = (text, heading) => {
  const start = text.indexOf(`\n${heading}\n`)
  if (start < 0) return ''
  const rest = text.slice(start + heading.length + 2)
  const end = rest.search(new RegExp(`^#{1,${heading.indexOf(' ')}} `, 'm'))
  return end < 0 ? rest : rest.slice(0, end)
}

const column = (header, ...names) => header.findIndex(h => names.includes(h))

function read (text, { heading, model, columns }) {
  const rates = new Map()
  for (const table of tables(section(text, heading))) {
    const at = Object.fromEntries(Object.entries(columns).map(([key, names]) => [key, column(table.header, ...names)]))
    if (at.input < 0 || at.output < 0) continue
    for (const row of table.rows) {
      const name = model(row[0])
      const rate = {
        input: money(row[at.input]),
        cacheRead: money(row[at.cacheRead]),
        cacheWrite: money(row[at.cacheWrite]),
        output: money(row[at.output])
      }
      if (name && rate.input !== null && rate.output !== null && !rates.has(name)) rates.set(name, rate)
    }
  }
  return rates
}

export const SOURCES = {
  OpenAI: {
    url: () => process.env.NIGHTSHIFT_PRICING_OPENAI || 'https://developers.openai.com/api/docs/pricing.md',
    page: 'https://developers.openai.com/api/docs/pricing',
    heading: '### Standard pricing data',
    model: cell => /^(gpt-[a-z0-9.-]+)/.exec(cell)?.[1],
    columns: {
      input: ['short context input', 'input'],
      cacheRead: ['short context cached input', 'cached input'],
      cacheWrite: [],
      output: ['short context output', 'output']
    }
  },
  Anthropic: {
    url: () => process.env.NIGHTSHIFT_PRICING_ANTHROPIC || 'https://platform.claude.com/docs/en/about-claude/pricing.md',
    page: 'https://platform.claude.com/docs/en/about-claude/pricing',
    heading: '## Model pricing',
    model: cell => {
      // The dearer row for very long prompts is not what a coding session is charged by default.
      if (/prompts over/i.test(cell)) return null
      const name = /^Claude ([A-Za-z]+ [\d.]+)/.exec(cell)?.[1]
      return name && `claude-${name.toLowerCase().replace(/[ .]+/g, '-')}`
    },
    columns: {
      input: ['base input tokens'],
      cacheRead: ['cache hits and refreshes'],
      cacheWrite: ['5m cache writes'],
      output: ['output tokens']
    }
  }
}

/** Fetch every source. One that cannot be read or no longer looks as expected contributes nothing. */
async function fetchAll () {
  const rates = []
  const errors = []
  await Promise.all(Object.entries(SOURCES).map(async ([provider, source]) => {
    try {
      const response = await fetch(source.url(), { signal: AbortSignal.timeout(20000) })
      if (!response.ok) throw new Error(`the page answered ${response.status}`)
      const found = read(await response.text(), source)
      if (found.size < 3) throw new Error('its price table is not in the expected form')
      for (const [model, rate] of found) rates.push({ provider, model, ...rate, source: source.page })
    } catch (error) {
      errors.push(`${provider}: ${error.message}`)
    }
  }))
  return { rates, errors }
}

async function differences (db, accountId, rates) {
  const { rows } = await db.query(
    `SELECT DISTINCT ON (model) model, input::float, cache_read::float, cache_write::float, output::float
     FROM rate WHERE (account_id IS NULL OR account_id = $1) AND effective_from <= current_date
     ORDER BY model, effective_from DESC, (account_id IS NOT NULL) DESC, created_at DESC`, [accountId])
  const known = new Map(rows.map(r => [r.model,
    { input: r.input, cacheRead: r.cache_read, cacheWrite: r.cache_write, output: r.output }]))
  return rates.filter(rate => {
    const old = known.get(rate.model)
    return !old || ['input', 'cacheRead', 'cacheWrite', 'output'].some(key => old[key] !== rate[key])
  }).map(rate => ({ ...rate, old: known.get(rate.model) ?? null })).sort((a, b) => a.model.localeCompare(b.model))
}

const revision = changes => sha256(canonical(changes.map(({ old, ...rate }) => rate)))

export async function checkPrices (pool, accountId) {
  const { rates, errors } = await fetchAll()
  const changes = await differences(pool, accountId, rates)
  // Only a check that read everything says that the stored prices were current at that moment.
  if (!errors.length) {
    await pool.query(`INSERT INTO rate_check (account_id) VALUES ($1)
      ON CONFLICT (account_id) DO UPDATE SET checked_at = now()`, [accountId])
  }
  return { changes, errors, read: rates.length, revision: revision(changes) }
}

/** Add the accepted prices from today. The page is read again, so only what it says can be stored. */
export async function applyPrices (pool, accountId, { revision: accepted } = {}) {
  const { rates } = await fetchAll()
  return transaction(pool, async db => {
    await db.query('SELECT 1 FROM account WHERE id = $1 FOR UPDATE', [accountId])
    const changes = await differences(db, accountId, rates)
    if (!changes.length) return { added: 0 }
    if (revision(changes) !== accepted) throw new HttpError(409, 'The price pages changed. Check the prices again')
    for (const rate of changes) {
      const id = newId('rate')
      await db.query(
        `INSERT INTO rate (id, account_id, provider, model, input, cache_read, cache_write, output, effective_from, source)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8, current_date, $9)`,
        [id, accountId, rate.provider, rate.model, rate.input, rate.cacheRead, rate.cacheWrite,
          rate.output, rate.source])
      await record(db, { owner: accountId, by: person(accountId), subject: 'rate', id, action: 'create', detail: { provider: rate.provider, model: rate.model, applied: true } })
    }
    return { added: changes.length }
  })
}
