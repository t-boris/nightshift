// The routes of the service as a table (F86). A route declares the things it reaches: a path parameter is named after a
// kind of thing (`/api/tasks/:task`), and ids it reads from the query or the body are listed with their kind. The router
// checks each of them with access.mjs before the route's own code runs. A route that reaches nothing of anyone says why
// (`own`). A route that does neither is refused when the table is built, so it can never be served unchecked.
import { check, COMPUTER_KINDS, KINDS } from './access.mjs'

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
const ID = /^[\w-]+$/

/**
 * One route. `access` holds:
 * - `query`, `body`: `{ field: kind }` for ids read from there; a field is `a`, `a.b`, `a[]` or `a[].b`, and the kind
 *   may be a function of the query or body when the field means different things (a limit's scope key);
 * - `values`: `{ name: pattern }` for path parameters that are plain values, not things (a provider, a number);
 * - `own`: why a route without any of these reaches only the caller's own account;
 * - `json` (true or a size limit) or `bytes` (a size limit): the body the route reads.
 */
export function route (method, path, access, handler) {
  return { method, path, access, handler }
}

const segmentsOf = path => path.split('/').slice(1)

/** The problems of a table, empty when every route is declared. `kinds` are the kinds its callers may reach. */
export function problems (routes, kinds = KINDS) {
  const found = []
  const seen = new Set()
  for (const { method, path, access, handler } of routes) {
    const name = `${method} ${path}`
    if (!METHODS.includes(method)) found.push(`${name}: unknown method`)
    if (!path?.startsWith('/api/')) found.push(`${name}: a route lives under /api/`)
    if (seen.has(name)) found.push(`${name}: declared twice`)
    seen.add(name)
    if (typeof handler !== 'function') found.push(`${name}: no handler`)
    if (!access || typeof access !== 'object') {
      found.push(`${name}: no access declaration`)
      continue
    }
    const values = access.values ?? {}
    const params = segmentsOf(path ?? '').filter(s => s.startsWith(':')).map(s => s.slice(1))
    for (const param of params) {
      if (param in values) {
        if (!(values[param] instanceof RegExp)) found.push(`${name}: the value :${param} needs a pattern`)
      } else if (!kinds.includes(param)) {
        found.push(`${name}: :${param} is neither a kind of thing that access.mjs knows nor a declared value`)
      }
    }
    for (const [where, fields] of [['query', access.query], ['body', access.body]]) {
      for (const [field, kind] of Object.entries(fields ?? {})) {
        if (typeof kind !== 'function' && !kinds.includes(kind)) found.push(`${name}: ${where} ${field} names no known kind`)
      }
    }
    if (access.body && !access.json) found.push(`${name}: ids in the body need a JSON body`)
    const reaches = params.some(p => !(p in values)) || Object.keys(access.query ?? {}).length || Object.keys(access.body ?? {}).length
    if (reaches && access.own) found.push(`${name}: a route that reaches things is not "own"`)
    if (!reaches && !(typeof access.own === 'string' && access.own.trim())) {
      found.push(`${name}: reaches no thing and does not say why it is the caller's own`)
    }
  }
  return found
}

/** A table that is checked once, when the service starts. */
export function table (routes, kinds = KINDS) {
  const found = problems(routes, kinds)
  if (found.length) throw new Error(`Routes without an access declaration:\n${found.join('\n')}`)
  return routes.map(r => ({ ...r, segments: segmentsOf(r.path), kinds }))
}

/** The route for this request and its path parameters, or null. */
export function find (routes, method, path) {
  const parts = segmentsOf(path)
  for (const r of routes) {
    if (r.method !== method || r.segments.length !== parts.length) continue
    const params = {}
    const match = r.segments.every((segment, i) => {
      if (!segment.startsWith(':')) return segment === parts[i]
      const name = segment.slice(1)
      params[name] = parts[i]
      return (r.access.values?.[name] ?? ID).test(parts[i])
    })
    if (match) return { route: r, params }
  }
  return null
}

/** The values found at a field of a body or a query: `a`, `a.b`, `a[]`, `a[].b`. Absent and empty values are left out. */
export function valuesAt (source, field) {
  let values = [source]
  for (const part of field.split('.')) {
    const list = part.endsWith('[]')
    const key = list ? part.slice(0, -2) : part
    values = values.flatMap(value => {
      const next = value !== null && typeof value === 'object' && !Array.isArray(value) ? value[key] : undefined
      if (!list) return [next]
      return Array.isArray(next) ? next : []
    })
  }
  return values.filter(v => v !== undefined && v !== null && v !== '')
    // An id is text. Anything else names nothing, and is checked as such so that it is refused the same way.
    .map(v => typeof v === 'string' || typeof v === 'number' ? String(v) : JSON.stringify(v))
}

const actionOf = method => method === 'GET' ? 'read' : 'change'

/**
 * Check the path parameters and the ids of the query, before the body is read. Every value of a repeated query field is
 * checked, so that a route that reads the first one and a check that read the last cannot disagree.
 */
export async function checkPath (db, who, { route: r, params }, search) {
  const action = actionOf(r.method)
  for (const [name, value] of Object.entries(params)) {
    if (!(name in (r.access.values ?? {}))) await check(db, who, action, name, [value])
  }
  const first = Object.fromEntries([...new Set(search.keys())].map(key => [key, search.get(key)]))
  await checkFields(db, who, action, r.access.query, first, field => search.getAll(field).filter(Boolean))
}

/** Check the ids of the body. */
export async function checkBody (db, who, { route: r }, body) {
  await checkFields(db, who, actionOf(r.method), r.access.body, body, field => valuesAt(body, field))
}

async function checkFields (db, who, action, fields, source, idsOf) {
  for (const [field, declared] of Object.entries(fields ?? {})) {
    const ids = idsOf(field)
    if (!ids.length) continue
    // A field whose meaning depends on another one names nothing when that one does not say what it is.
    const kind = typeof declared === 'function' ? declared(source) : declared
    if (!kind) continue
    await check(db, who, action, kind, ids)
  }
}

/** What a route declares about access, for the tests that walk every route. */
export const describe = routes => routes.map(({ method, path, access }) => ({
  method, path, own: access.own ?? null, values: Object.keys(access.values ?? {}),
  query: access.query ?? {}, body: access.body ?? {}
}))

export { COMPUTER_KINDS }
