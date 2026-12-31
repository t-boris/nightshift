import pg from 'pg'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'

const MIGRATIONS = new URL('../db/migrations/', import.meta.url)
const LOCK_KEY = 0x6e696768 // "nigh"

export function createPool (connectionString) {
  const pool = new pg.Pool({
    connectionString, max: 8, connectionTimeoutMillis: 3000, query_timeout: 10000, idleTimeoutMillis: 5000
  })
  pool.on('error', () => console.warn('Database connection dropped'))
  // The pool listens only to idle connections. One that drops while a transaction holds it would otherwise
  // end the process; its query still fails and is reported where it was made.
  pool.on('connect', client => client.on('error', () => {}))
  return pool
}

/** Run `work` in one transaction. Any throw rolls everything back. */
export async function transaction (pool, work) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

/** Run `work` against a single repeatable-read snapshot on one client so multi-query reads never observe torn state. */
export async function readSnapshot (pool, work) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

export async function loadMigrations (directory = MIGRATIONS) {
  const names = (await readdir(directory)).filter(n => /^\d{3}_[a-z0-9_]+\.sql$/.test(n)).sort()
  return Promise.all(names.map(async name => {
    const sql = await readFile(new URL(name, directory), 'utf8')
    return { version: Number(name.slice(0, 3)), name, sql, checksum: createHash('sha256').update(sql).digest('hex') }
  }))
}

/**
 * Apply each pending migration once. Concurrent starters are serialized by an advisory lock.
 * Throws when the database is newer than this build or an applied file has changed.
 */
export async function migrate (pool, migrations, { allowNewer = false } = {}) {
  const client = await pool.connect()
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY])
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migration (
      version integer PRIMARY KEY, name text NOT NULL, checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now())`)
    const { rows } = await client.query('SELECT version, checksum FROM schema_migration ORDER BY version')
    const applied = new Map(rows.map(r => [r.version, r.checksum]))
    checkCompatible(applied, migrations, allowNewer)
    for (const migration of migrations) {
      if (applied.has(migration.version)) continue
      await client.query('BEGIN')
      try {
        await client.query(migration.sql)
        await client.query('INSERT INTO schema_migration (version, name, checksum) VALUES ($1,$2,$3)',
          [migration.version, migration.name, migration.checksum])
        await client.query('COMMIT')
      } catch (error) {
        await client.query('ROLLBACK')
        throw new Error(`Migration ${migration.name} failed: ${error.message}`)
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {})
    client.release()
  }
}

function checkCompatible (applied, migrations, allowNewer) {
  const known = new Map(migrations.map(m => [m.version, m.checksum]))
  for (const [version, checksum] of applied) {
    if (!known.has(version)) {
      if (allowNewer) continue
      throw new Error(`Database schema revision ${version} is newer than this build`)
    }
    if (known.get(version) !== checksum) throw new Error(`Applied migration ${version} has changed`)
  }
}

/**
 * True when the database has this build's revision. A deployment that cannot migrate also accepts later
 * revisions: migrations only add, so a rolled back release keeps serving the records written since.
 */
export async function schemaIsCurrent (pool, migrations, { allowNewer = false } = {}) {
  const { rows } = await pool.query('SELECT version, checksum FROM schema_migration')
  return (allowNewer || rows.length === migrations.length) &&
    migrations.every(m => rows.some(r => r.version === m.version && r.checksum === m.checksum))
}
