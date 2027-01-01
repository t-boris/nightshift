// Back up and restore the records of an installation (F10). Git holds the code and published decisions;
// this holds everything else: accounts, tasks, history, usage and limits.
//   node scripts/backup.mjs save <file>
//   node scripts/backup.mjs restore <file>      into an empty database
//   node scripts/backup.mjs reconcile           the second half of restore, also usable after a Neon branch restore
// Without DATABASE_URL the local Compose database is used. With it, the database at that address.
import { spawnSync } from 'node:child_process'
import { closeSync, openSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPool, loadMigrations, migrate } from '../server/db.mjs'
import { reconcile } from '../server/recovery.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const PROJECT = process.env.NIGHTSHIFT_PROJECT || 'nightshift'
const url = process.env.DATABASE_URL

/** Run a PostgreSQL 18 tool: next to the Compose database, or in a container of its own for any other. */
function postgres (tool, args, stdio) {
  const tools = process.env.NIGHTSHIFT_POSTGRES_TOOLS
  if (url && tools) {
    const target = new URL(url)
    const password = target.searchParams.get('password') ?? decodeURIComponent(target.password)
    target.password = ''
    target.searchParams.delete('password')
    const native = spawnSync(join(tools, tool), [...args.split(' '), '--dbname', target.href], {
      stdio, env: { ...process.env, ...(password && { PGPASSWORD: password }) }
    })
    if (native.error || native.status !== 0) throw new Error(`${tool} failed${native.error?.code ? ` (${native.error.code})` : ''}`)
    return
  }
  const result = url
    ? spawnSync('docker', ['run', '--rm', '-i', '--add-host=host.docker.internal:host-gateway', '-e', 'TARGET',
      'postgres:18-alpine', 'sh', '-c', `exec ${tool} ${args} --dbname="$TARGET"`],
    // The address holds a password, so it travels in the environment and not in the argument list.
    { stdio, env: { ...process.env, TARGET: url.replace(/@(127\.0\.0\.1|localhost)(?=[:/])/, '@host.docker.internal') } })
    : spawnSync('docker', ['compose', '-p', PROJECT, 'exec', '-T', 'db', 'sh', '-c',
      `exec ${tool} ${args} --username=nightshift --dbname=nightshift`], { cwd: root, stdio })
  if (result.status !== 0) throw new Error(`${tool} failed`)
}

const compose = (args, stdio = 'inherit') =>
  spawnSync('docker', ['compose', '-p', PROJECT, ...args], { cwd: root, stdio, encoding: 'utf8' })

/** Whether the database to restore into already has records. */
async function occupied () {
  const query = "SELECT to_regclass('public.account') IS NOT NULL"
  if (!url) {
    // The service must not be running: on an empty database it would create the tables first.
    compose(['stop', 'web'])
    if (compose(['up', '-d', '--wait', 'db']).status !== 0) throw new Error('The database did not start')
    const answer = compose(['exec', '-T', 'db', 'psql', '-U', 'nightshift', '-d', 'nightshift', '-tAc', query], ['ignore', 'pipe', 'inherit'])
    return answer.stdout.trim() !== 'f'
  }
  const pool = createPool(url)
  try { return (await pool.query(`${query} AS found`)).rows[0].found } finally { await pool.end() }
}

/** Bring the schema to this build and give up what the backup cannot know to be true any more. */
async function settle (target) {
  const pool = createPool(target)
  try {
    await migrate(pool, await loadMigrations())
    const report = await reconcile(pool)
    console.log(JSON.stringify(report, null, 2))
    console.log(`Restored. The records reach ${report.backupHolds?.toISOString() ?? 'no task yet'}.
Every computer is paused, ${report.interrupted.length} unfinished attempt(s) are marked interrupted and everyone must sign in again.
Not in this backup: changes on the computers (worktrees, branches and their journals) and anything recorded after it was taken.
A computer revoked after the backup is active again: revoke it once more before resuming.`)
  } finally {
    await pool.end()
  }
}

const [command, file] = process.argv.slice(2)
try {
  if (command === 'save' && file) {
    // Password hashes are inside: the file is the owner's alone.
    const output = openSync(file, 'wx', 0o600)
    try { postgres('pg_dump', '--format=custom --no-owner --no-acl', ['ignore', output, 'inherit']) } finally { closeSync(output) }
    console.log(`Saved ${statSync(file).size} bytes to ${file}`)
  } else if (command === 'restore' && file) {
    if (await occupied()) throw new Error('This database already holds records. Restore into an empty one')
    const input = openSync(file, 'r')
    try {
      postgres('pg_restore', '--no-owner --no-acl --single-transaction --exit-on-error', [input, 'inherit', 'inherit'])
    } finally { closeSync(input) }
    if (url) await settle(url)
    // The Compose database has no published port, so the rest runs beside it.
    else if (compose(['run', '--rm', '--no-deps', 'web', 'node', 'scripts/backup.mjs', 'reconcile']).status !== 0) {
      throw new Error('Reconciliation failed. Do not start the service before it succeeds')
    }
  } else if (command === 'reconcile') {
    await settle(url)
  } else {
    console.error('Use: backup.mjs save <file> | restore <file>')
    process.exitCode = 1
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
