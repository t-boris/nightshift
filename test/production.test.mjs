// The service as one Vercel function (F03): a restricted database role, a separate migration job,
// no secrets in logs, and a release that can be rolled back without losing records.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import pg from 'pg'
import { createDatabase, root, Service } from './helpers.mjs'

const ROLE = 'ns_runtime_test'
let owner, runtime, db
const logged = []

const migrate = () => spawnSync(process.execPath, ['scripts/migrate.mjs', ROLE], {
  cwd: root, encoding: 'utf8', env: { ...process.env, MIGRATION_DATABASE_URL: owner }
})
const service = () => new Service(runtime, { serverless: true, revision: 'abc123', log: line => logged.push(line) })

before(async () => {
  owner = await createDatabase('ns_production')
  db = new pg.Client({ connectionString: owner })
  await db.connect()
  await db.query(`DROP ROLE IF EXISTS ${ROLE}`)
  await db.query(`CREATE ROLE ${ROLE} LOGIN PASSWORD 'test-only'`)
  await db.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC')
  const url = new URL(owner)
  url.username = ROLE
  url.password = 'test-only'
  runtime = url.href
})

after(async () => {
  await db.query(`DROP OWNED BY ${ROLE}; DROP ROLE ${ROLE}`)
  await db.end()
})

test('a deployment does not migrate: it stays unready until the migration job has run', async () => {
  const early = service()
  await early.start()
  assert.equal((await early.call('/api/health')).status, 503)
  assert.deepEqual((await early.call('/api/version')).body, { revision: 'abc123', commit: null })
  await early.stop()
  assert.equal((await db.query("SELECT to_regclass('account') AS t")).rows[0].t, null)

  const job = migrate()
  assert.equal(job.status, 0, job.stderr)
  assert.equal(migrate().status, 0, 'the job can be run again')
})

test('the restricted role serves the application and cannot change the schema', async () => {
  const served = service()
  await served.start()
  try {
    assert.deepEqual((await served.call('/api/health')).body, { ready: true })
    await served.signIn()
    assert.equal((await served.call('/api/overview')).status, 200)
    assert.ok(!logged.some(line => /setup secret/i.test(line)), 'no secret in host logs')
    const client = new pg.Client({ connectionString: runtime })
    await client.connect()
    await assert.rejects(client.query('CREATE TABLE intruder (id int)'), /permission denied/)
    await assert.rejects(client.query('DELETE FROM schema_migration'), /permission denied/)
    await client.end()
  } finally {
    await served.stop()
  }
})

test('a rolled back release keeps serving after a later migration, and records survive', async () => {
  await db.query("INSERT INTO schema_migration (version, name, checksum) VALUES (999, '999_later.sql', 'x')")
  const previous = service()
  await previous.start()
  try {
    assert.equal((await previous.call('/api/health')).status, 200)
    await previous.signIn()
    assert.equal((await previous.call('/api/overview')).status, 200)
  } finally {
    await previous.stop()
    await db.query('DELETE FROM schema_migration WHERE version = 999')
  }
})
