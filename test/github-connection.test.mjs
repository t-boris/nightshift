import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { createDatabase, Executor, Service } from './helpers.mjs'

test('GitHub repository authorization is tied to its browser session and clone requester', async t => {
  let exchanges = 0
  const provider = createServer(async (request, response) => {
    response.setHeader('content-type', 'application/json')
    if (request.url === '/token') {
      exchanges++
      return response.end(JSON.stringify({ access_token: `ghu_fixture${exchanges}`, refresh_token: `ghr_fixture${exchanges}`,
        expires_in: 28_800, refresh_token_expires_in: 15_897_600 }))
    }
    if (request.headers.authorization?.startsWith('Bearer ghu_fixture')) return response.end(JSON.stringify({ id: 123, login: 'fixture-owner' }))
    response.writeHead(401).end('{}')
  })
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${provider.address().port}`
  const service = new Service(await createDatabase('ns_github_connection'), {
    githubApp: { id: 'fixture-client', secret: 'fixture-secret', key: Buffer.alloc(32, 9), slug: 'nightshift-test',
      authorize: `${origin}/authorize`, token: `${origin}/token`, api: origin }
  })
  const one = new Executor()
  const another = new Executor()
  t.after(async () => { await service.stop(); one.remove(); another.remove(); provider.close() })
  await service.start()
  await service.signIn()
  const start = await service.call('/api/account/github/start', { method: 'POST' })
  assert.equal(start.status, 200)
  const flow = new URL(start.body.url)
  assert.equal(flow.searchParams.get('code_challenge_method'), 'S256')
  const callback = `${service.url}/api/account/github/callback?state=${flow.searchParams.get('state')}&code=fixture-code`
  const finish = cookie => fetch(callback, { redirect: 'manual', headers: { cookie } })
  assert.equal((await finish('')).status, 401)
  assert.equal(exchanges, 0)
  assert.equal((await finish(service.cookie)).headers.get('location'), '/#/account')
  assert.match((await finish(service.cookie)).headers.get('location'), /error=/)
  assert.equal(exchanges, 1)
  const profile = (await service.call('/api/account/github')).body
  assert.deepEqual(profile.connection, { id: '123', login: 'fixture-owner', expired: false })
  assert.ok(!JSON.stringify(profile).includes('ghu_'))
  const { rows: [saved] } = await service.app.pool.query('SELECT credentials FROM github_connection')
  assert.ok(!saved.credentials.includes('ghu_') && !saved.credentials.includes('ghr_'))
  for (const executor of [one, another]) {
    const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
    assert.equal((await executor.cli('pair', service.url, code)).code, 0)
  }
  const pairing = executor => JSON.parse(readFileSync(join(executor.home, 'pairing.json'), 'utf8'))
  const { deviceId } = pairing(one)
  const request = await service.call('/api/repository-requests', { method: 'POST', body: {
    url: 'git@github.com:fixture-owner/project.git', deviceId, kind: 'clone'
  } })
  assert.equal(request.status, 201)
  const credentials = executor => service.call(`/api/executor/repository-requests/${request.body.id}/github`, {
    method: 'POST', body: {}, cookie: '', headers: { authorization: `Bearer ${pairing(executor).credential}` }
  })
  assert.equal((await credentials(another)).status, 404)
  assert.deepEqual((await credentials(one)).body, { url: 'https://github.com/fixture-owner/project.git', token: 'ghu_fixture1' })
  await service.app.pool.query("UPDATE github_connection SET expires_at = now() - interval '1 minute'")
  assert.equal((await service.call('/api/account/github/check', { method: 'POST' })).status, 200)
  assert.equal((await credentials(one)).body.token, 'ghu_fixture2')
  assert.equal((await service.call('/api/account/github', { method: 'DELETE' })).status, 200)
  assert.equal((await credentials(one)).body.token, null)
})
