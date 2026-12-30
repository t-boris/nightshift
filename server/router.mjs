// The routes of the service as a table (F86). A route declares every thing it reaches and every plain input field it
// reads: path parameters by kind (`/api/tasks/:task`), ids in query or body by field (`query`, `body`), and plain non-id
// fields (`queryFields`, `fields`). Undeclared query and body fields are stripped before the handler runs, so a handler
// cannot read an unchecked id, and `table()` refuses a route that declares none of this or puts an id-like field in
// plain fields.
import { ACTIONS, check, COMPUTER_KINDS, KINDS } from './access.mjs'

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
const ID = /^[\w-]+$/
// Field names that look like object references must be declared in `body` or `query` (checked by access.mjs), never as plain fields.
const REF_FIELD = /^(id|endpoint|.*(?:Id|Ids)|remove[A-Z]\w*|(?:task|project|device|repository|criterion|workflow|run|item|candidate|passage|discovery|share|file|voice|budget|expense|subscription|session|approval|evidence|callNotice|pairRequest))$/

/**
 * One route. `access` holds:
 * - `query`, `body`: `{ field: kind }` for ids read from there; a field is `a`, `a.b`, `a[]` or `a[].b`, and the kind
 *   may be a function of the query or body when the field means different things (a limit's scope key);
 * - `queryFields`, `fields`: arrays of plain non-id field paths allowed to reach the handler; everything else is stripped;
 * - `values`: `{ name: pattern }` for path parameters that are plain values, not things (a provider, a number);
 * - `action`: optional access action override (`claim`, `history`);
 * - `own`: why a route without any of these reaches only the caller's own account;
 * - `json` (true or a size limit) or `bytes` (a size limit): the body the route reads.
 */
export function route (method, path, access, handler) {
  return { method, path, access, handler }
}

const segmentsOf = path => path.split('/').slice(1)
const leafOf = field => field.split('.').at(-1).replace(/\[\]$/, '')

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
    if (access.action !== undefined && !ACTIONS.includes(access.action)) {
      found.push(`${name}: unknown action ${access.action}`)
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
    if (access.fields !== undefined) {
      if (!access.json) found.push(`${name}: plain body fields need a JSON body`)
      if (!Array.isArray(access.fields) || !access.fields.every(f => typeof f === 'string' && f)) {
        found.push(`${name}: fields must be a list of field names`)
      } else {
        const checked = new Set(Object.keys(access.body ?? {}))
        for (const field of access.fields) {
          if (checked.has(field)) found.push(`${name}: field ${field} is already declared in body`)
          else if (REF_FIELD.test(leafOf(field))) {
            found.push(`${name}: plain field ${field} looks like a reference and must be checked in body`)
          }
        }
      }
    }
    if (access.queryFields !== undefined) {
      if (!Array.isArray(access.queryFields) || !access.queryFields.every(f => typeof f === 'string' && f)) {
        found.push(`${name}: queryFields must be a list of field names`)
      } else {
        const checked = new Set(Object.keys(access.query ?? {}))
        for (const field of access.queryFields) {
          if (checked.has(field)) found.push(`${name}: queryField ${field} is already declared in query`)
          else if (REF_FIELD.test(leafOf(field))) {
            found.push(`${name}: plain queryField ${field} looks like a reference and must be checked in query`)
          }
        }
      }
    }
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

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/** Copy only the declared paths from a JSON body, stripping every undeclared field before the handler runs. */
export function pickBody (raw, access) {
  if (!isPlainObject(raw)) return {}
  const paths = [...Object.keys(access.body ?? {}), ...(access.fields ?? [])]
  return pickPaths(raw, paths.map(p => p.split('.').map(s => s.replace(/\[\]$/, ''))))
}

function pickPaths (source, segmentsList) {
  const out = {}
  const grouped = new Map()
  for (const segs of segmentsList) {
    const [head, ...rest] = segs
    if (!head) continue
    if (!rest.length) {
      grouped.set(head, null)
    } else if (grouped.get(head) !== null) {
      const list = grouped.get(head) ?? []
      list.push(rest)
      grouped.set(head, list)
    }
  }
  for (const [key, children] of grouped) {
    if (!Object.hasOwn(source, key)) continue
    if (children === null) {
      out[key] = source[key]
    } else if (isPlainObject(source[key])) {
      out[key] = pickPaths(source[key], children)
    } else {
      // Preserve non-object values (e.g. invalid type) so the handler's own validation returns its normal 400.
      out[key] = source[key]
    }
  }
  return out
}

/** Copy only the declared query parameters, stripping every undeclared query parameter before the handler runs. */
export function pickSearch (search, access) {
  const allowed = new Set([...Object.keys(access.query ?? {}), ...(access.queryFields ?? [])])
  const filtered = new URLSearchParams()
  for (const [key, value] of search.entries()) {
    if (allowed.has(key)) filtered.append(key, value)
  }
  return filtered
}

const actionOf = (method, access) => access.action ?? (method === 'GET' ? 'read' : 'change')

/**
 * Check the path parameters and the ids of the query, before the body is read. Every value of a repeated query field is
 * checked, so that a route that reads the first one and a check that read the last cannot disagree.
 */
export async function checkPath (db, who, { route: r, params }, search) {
  const action = actionOf(r.method, r.access)
  for (const [name, value] of Object.entries(params)) {
    if (!(name in (r.access.values ?? {}))) await check(db, who, action, name, [value])
  }
  const first = Object.fromEntries([...new Set(search.keys())].map(key => [key, search.get(key)]))
  await checkFields(db, who, action, r.access.query, first, field => search.getAll(field).filter(Boolean))
}

/** Check the ids of the body. */
export async function checkBody (db, who, { route: r }, body) {
  await checkFields(db, who, actionOf(r.method, r.access), r.access.body, body, field => valuesAt(body, field))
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
  method, path, own: access.own ?? null, action: access.action ?? null,
  values: Object.keys(access.values ?? {}), query: access.query ?? {}, body: access.body ?? {},
  fields: access.fields ?? [], queryFields: access.queryFields ?? []
}))

export { COMPUTER_KINDS }
