// Migrations and readiness (F02) and the channel framing (F76).
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { createPool, loadMigrations, migrate, schemaIsCurrent } from '../server/db.mjs'
import { acceptUpgrade } from '../shared/websocket.mjs'
import { createDatabase, Service } from './helpers.mjs'

const extra = (version, sql, checksum = sql) => ({ version, name: `00${version}_test.sql`, sql, checksum })

test('concurrent starters apply each migration once, and an upgrade reaches the same revision', async () => {
  const url = await createDatabase('ns_schema')
  const migrations = await loadMigrations()
  const pools = [createPool(url), createPool(url)]
  await Promise.all(pools.map(pool => migrate(pool, migrations)))
  const count = async () => (await pools[0].query('SELECT count(*)::int AS n FROM schema_migration')).rows[0].n
  assert.equal(await count(), migrations.length)

  const next = migrations.length + 1
  const upgraded = [...migrations, extra(next, 'CREATE TABLE added (id int)')]
  await migrate(pools[0], upgraded)
  await migrate(pools[0], upgraded)
  assert.equal(await count(), next)
  assert.equal(await schemaIsCurrent(pools[0], upgraded), true)
  // An older build must not start against a newer database, nor over an edited file.
  await assert.rejects(migrate(pools[1], migrations), /newer than this build/)
  await assert.rejects(migrate(pools[1], [...migrations, extra(next, 'x', 'changed')]), /has changed/)
  await Promise.all(pools.map(pool => pool.end()))
})

test('a failed migration leaves nothing behind and the schema is not current', async () => {
  const pool = createPool(await createDatabase('ns_failed'))
  const migrations = await loadMigrations()
  const broken = [...migrations, extra(migrations.length + 1, 'CREATE TABLE partial (id int); SELECT nonsense')]
  await assert.rejects(migrate(pool, broken), /failed/)
  assert.equal((await pool.query("SELECT to_regclass('partial') AS t")).rows[0].t, null)
  assert.equal(await schemaIsCurrent(pool, broken), false)
  await pool.end()
})

test('readiness reflects the database without leaking connection details', async () => {
  const service = new Service('postgres://nobody:secret@127.0.0.1:1/none')
  await service.start()
  const health = await service.call('/api/health')
  // It says which part is missing, and nothing else about it.
  assert.deepEqual([health.status, health.body], [503, { ready: false, cause: 'database' }])
  const refused = await service.call('/api/overview')
  assert.equal(refused.status, 503)
  assert.equal(refused.body.cause, 'database')
  assert.match(refused.body.error, /cannot reach its database/)
  assert(!JSON.stringify(refused.body).includes('secret'))
  assert(!JSON.stringify([health.body, refused.body]).includes('127.0.0.1'))
  await service.stop()
})

test('the channel carries small and large messages both ways', async () => {
  const server = http.createServer()
  server.on('upgrade', (request, socket, head) => {
    const link = acceptUpgrade(request, socket, head)
    link.on('message', message => link.send(message))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const client = new WebSocket(`ws://127.0.0.1:${server.address().port}`)
  await new Promise(resolve => client.addEventListener('open', resolve))
  for (const size of [1, 125, 126, 65535, 65536, 1_500_000]) {
    const sent = 'я'.repeat(size)
    const reply = new Promise(resolve => client.addEventListener('message', e => resolve(e.data), { once: true }))
    client.send(sent)
    assert.equal(await reply, sent)
  }
  client.close()
  await new Promise(resolve => client.addEventListener('close', resolve))
  server.close()
})
