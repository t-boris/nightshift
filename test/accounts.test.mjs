// Accounts, sign-in methods, sessions and isolation between accounts (F04). GitHub and Google are stand-ins.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { createHash } from 'node:crypto'
import { providersFromEnvironment } from '../server/oauth.mjs'
import { createDatabase, Executor, fixtureRepository, Service } from './helpers.mjs'

let service, provider, repository
const identities = {}
const challenges = {}

/** A provider that knows the users in `identities` by the code it is handed and checks PKCE. */
function fakeProvider () {
  return http.createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    const send = (status, value) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    if (request.url === '/token') {
      const form = new URLSearchParams(body)
      const code = form.get('code')
      const challenge = createHash('sha256').update(form.get('code_verifier')).digest('base64url')
      if (form.get('client_secret') !== 'fake-secret' || challenges[code] !== challenge) return send(400, {})
      return send(200, { access_token: code })
    }
    const user = identities[request.headers.authorization?.split(' ')[1]]
    return user ? send(200, user) : send(401, {})
  })
}

before(async () => {
  provider = fakeProvider()
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${provider.address().port}`
  const endpoints = { authorize: `${base}/authorize`, token: `${base}/token`, user: `${base}/user` }
  const env = {
    GITHUB_CLIENT_ID: 'gh', GITHUB_CLIENT_SECRET: 'fake-secret',
    GOOGLE_CLIENT_ID: 'gg', GOOGLE_CLIENT_SECRET: 'fake-secret'
  }
  service = new Service(await createDatabase('ns_accounts'), {
    providers: providersFromEnvironment(env, { github: endpoints, google: endpoints })
  })
  await service.start()
  repository = fixtureRepository()
})

after(async () => {
  await service.stop()
  provider.close()
  repository.remove()
})

const cookieOf = response => response.headers.get('set-cookie')?.split(';')[0]
const post = (path, body, cookie = service.cookie) => service.call(path, { method: 'POST', body, cookie })
const account = async cookie => (await service.call('/api/account', { cookie })).body
const person = { name: 'Ada', email: 'ada@example.test', password: 'a-long-password' }

/** Drive one provider sign-in as the browser would. `tamper` edits the callback. */
async function providerSignIn (id, user, body = {}, { cookie = service.cookie, tamper = x => x } = {}) {
  const started = await post(`/api/auth/${id}/start`, body, cookie)
  if (started.status !== 200) return started
  const url = new URL(started.body.url)
  const code = `code-${Object.keys(identities).length}`
  identities[code] = user
  challenges[code] = url.searchParams.get('code_challenge')
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
  const stateCookie = cookieOf(started)
  const callback = tamper({ state: url.searchParams.get('state'), code, cookies: [cookie, stateCookie].filter(Boolean) })
  const response = await fetch(`${service.url}/api/auth/${id}/callback?state=${callback.state}&code=${callback.code}`,
    { redirect: 'manual', headers: { cookie: callback.cookies.join('; ') } })
  const sessionCookie = response.headers.getSetCookie().map(c => c.split(';')[0])
    .find(c => c.startsWith('ns_session=') && c.length > 'ns_session='.length)
  const location = response.headers.get('location')
  return {
    status: response.status, cookie: sessionCookie, url, callback,
    error: new URL(location, service.url).searchParams.get('error')
  }
}

test('the setup secret creates the first account only', async () => {
  const config = (await service.call('/api/auth/config', { cookie: '' })).body
  assert.equal(config.needsSetup, true)
  assert.deepEqual(config.providers.map(p => p.id), ['github', 'google'])
  assert.equal((await post('/api/register', { ...person, setupSecret: 'wrong' }, '')).status, 401)
  assert.equal((await post('/api/register', { ...person, password: 'short', setupSecret: 'x' }, '')).status, 400)

  const secret = await service.app.createSetupSecret()
  const spare = await service.app.createSetupSecret()
  const created = await post('/api/register', { ...person, setupSecret: secret }, '')
  assert.equal(created.status, 201)
  assert.match(created.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/)
  service.cookie = cookieOf(created)
  assert.equal((await account(service.cookie)).email, person.email)
  const second = await post('/api/register', { ...person, email: 'eve@example.test', setupSecret: spare }, '')
  assert.equal(second.status, 409)
  assert.equal((await service.call('/api/auth/config', { cookie: '' })).body.needsSetup, false)
})

test('passwords sign in, wrong ones are limited and a second browser can be revoked', async () => {
  const signIn = password => post('/api/session', { email: ' ADA@example.test ', password }, '')
  const phone = await signIn(person.password)
  assert.equal(phone.status, 201)
  const phoneCookie = cookieOf(phone)
  assert.equal((await service.call('/api/overview', { cookie: phoneCookie })).status, 200)

  const sessions = (await account(service.cookie)).sessions
  assert.equal(sessions.length, 2)
  const other = sessions.find(s => !s.current)
  assert.equal((await post(`/api/account/sessions/${other.id}/revoke`)).status, 200)
  assert.equal((await service.call('/api/overview', { cookie: phoneCookie })).status, 401)
  assert.equal((await service.call('/api/overview')).status, 200)

  for (let i = 0; i < 10; i++) assert.equal((await signIn('not-the-password')).status, 401)
  assert.equal((await signIn(person.password)).status, 429)
  await service.app.pool.query('DELETE FROM login_failure')
  const unknown = await post('/api/session', { email: 'nobody@example.test', password: 'x'.repeat(12) }, '')
  assert.equal(unknown.status, 401)
})

test('changing the password asks for the current one and ends other sessions', async () => {
  const phone = cookieOf(await post('/api/session', person, ''))
  const patch = body => service.call('/api/account', { method: 'PATCH', body })
  assert.equal((await patch({ password: 'another-password', currentPassword: 'wrong' })).status, 403)
  assert.equal((await patch({ password: 'another-password', currentPassword: person.password })).status, 200)
  assert.equal((await service.call('/api/overview', { cookie: phone })).status, 401)
  assert.equal((await service.call('/api/overview')).status, 200)
  person.password = 'another-password'
  assert.equal((await patch({ name: 'Ada L' })).status, 200)
  assert.equal((await account(service.cookie)).name, 'Ada L')
})

const octocat = { id: 583231, login: 'octocat', name: 'The Octocat', email: null }
const gmail = { sub: '1098', email: 'ada@example.test', email_verified: true, name: 'Ada' }

test('a provider reaches an account only after it is linked while signed in', async () => {
  // The same email address grants nothing.
  const stranger = await providerSignIn('google', gmail, {}, { cookie: '' })
  assert.equal(stranger.status, 303)
  assert.equal(stranger.cookie, undefined)
  assert.match(stranger.error, /link it in your profile/)

  assert.equal((await post('/api/auth/github/start', { purpose: 'link' }, '')).status, 401)
  for (const [id, user] of [['github', octocat], ['google', gmail]]) {
    const linked = await providerSignIn(id, user, { purpose: 'link' })
    assert.equal(linked.error, null)
  }
  assert.deepEqual((await account(service.cookie)).identities.map(i => i.provider), ['github', 'google'])
  for (const [id, user] of [['github', octocat], ['google', gmail]]) {
    const signed = await providerSignIn(id, user, {}, { cookie: '' })
    assert.equal(signed.error, null)
    assert.equal((await account(signed.cookie)).name, 'Ada L')
    assert.equal(signed.url.searchParams.get('scope'), id === 'github' ? 'read:user' : 'openid email profile')
  }
})

test('a callback with a missing, reused or mismatched state creates no session', async () => {
  const refused = async tamper => {
    const result = await providerSignIn('github', octocat, {}, { cookie: '', tamper })
    assert.equal(result.cookie, undefined)
    assert(result.error, 'an error is shown')
  }
  await refused(c => ({ ...c, state: '' }))
  await refused(c => ({ ...c, state: 'forged' }))
  await refused(c => ({ ...c, cookies: [] }))
  const once = await providerSignIn('github', octocat, {}, { cookie: '' })
  const replay = await fetch(`${service.url}/api/auth/github/callback?state=${once.callback.state}&code=${once.callback.code}`,
    { redirect: 'manual', headers: { cookie: once.callback.cookies.join('; ') } })
  assert.match(replay.headers.get('location'), /error=/)
  assert(!replay.headers.getSetCookie().some(c => c.startsWith('ns_session=')))
})

test('an invitation creates one separate account and the last sign-in method stays', async () => {
  const invite = async () => (await post('/api/invitations')).body.code
  const code = await invite()
  const bob = { id: 7, login: 'bob', name: 'Bob', email: null }
  const created = await providerSignIn('github', bob, { invitation: code }, { cookie: '' })
  assert.equal(created.error, null)
  const profile = await account(created.cookie)
  assert.equal(profile.name, 'Bob')
  assert.equal(profile.hasPassword, false)
  const unlink = await service.call('/api/account/identities/github', { method: 'DELETE', cookie: created.cookie })
  assert.equal(unlink.status, 409)
  assert.equal((await post('/api/register', { name: 'C', email: 'c@example.test', password: 'long-enough-1', invitation: code }, '')).status, 401)
  const taken = await post('/api/register', { ...person, invitation: await invite() }, '')
  assert.equal(taken.status, 409)
  const already = await providerSignIn('github', bob, { purpose: 'link' })
  assert.match(already.error, /another NightShift account/)
  assert.equal((await service.call('/api/account/identities/google', { method: 'DELETE' })).status, 200)
})

test('each account sees and controls only its own computers and tasks', async () => {
  const computer = new Executor()
  try {
    const { body: { code } } = await post('/api/pairing-codes')
    assert.equal((await computer.cli('pair', service.url, code, '--name', 'Ada laptop')).code, 0)
    assert.equal((await computer.cli('repo', 'add', repository.directory)).code, 0)
    const mine = await service.overview()
    const task = (await service.submit('isolation-key-1',
      { repositoryId: mine.repositories[0].id, instruction: 'x', testCommand: 'true' })).body

    const invitation = (await post('/api/invitations')).body.code
    const eve = cookieOf(await post('/api/register',
      { name: 'Eve', email: 'eve@example.test', password: 'eve-password-1', invitation }, ''))
    const view = (await service.call('/api/overview', { cookie: eve })).body
    assert.deepEqual([view.devices, view.repositories, view.tasks, view.active], [[], [], [], []])
    const as = (path, method = 'GET', body) => service.call(path, { method, body, cookie: eve })
    assert.equal((await as(`/api/tasks/${task.id}`)).status, 404)
    assert.equal((await as(`/api/tasks/${task.id}/cancel`, 'POST')).status, 404)
    assert.equal((await as(`/api/devices/${mine.devices[0].id}/revoke`, 'POST')).status, 404)
    assert.equal((await as(`/api/account/sessions/${(await account(service.cookie)).sessions[0].id}/revoke`, 'POST')).status, 404)
    const borrowed = await service.call('/api/tasks', {
      method: 'POST', cookie: eve, headers: { 'idempotency-key': 'isolation-key-1' },
      body: { repositoryId: mine.repositories[0].id, instruction: 'x', testCommand: 'true' }
    })
    // Another account's folder is not found, as one that does not exist (F86).
    assert.deepEqual([borrowed.status, borrowed.body], [404, { error: 'Unknown repository' }])
  } finally {
    computer.remove()
  }
})

test('a computer is paired by approving its request in a signed-in browser', async () => {
  const computer = new Executor()
  try {
    const started = await computer.cli('pair', service.url, '--start', '--name', 'Browser paired')
    assert.equal(started.code, 0, started.output)
    const { userCode, approveUrl } = JSON.parse(started.output)
    const id = new URL(approveUrl).searchParams.get('pair')
    assert.deepEqual(JSON.parse((await computer.cli('pair', '--finish', '--json')).output), { paired: false })
    const shown = (await service.call(`/api/pair-requests/${id}`)).body
    assert.deepEqual([shown.userCode, shown.name, shown.approved], [userCode, 'Browser paired', false])
    assert.equal((await post(`/api/pair-requests/${id}/approve`, undefined, '')).status, 401)
    // Knowing the request id is not enough to collect the credential.
    assert.equal((await post('/api/executor/pair-claim', { requestId: id, secret: 'guess' }, '')).status, 401)
    assert.equal((await post(`/api/pair-requests/${id}/approve`)).status, 200)
    assert.equal((await post(`/api/pair-requests/${id}/approve`)).status, 404)
    assert.deepEqual(JSON.parse((await computer.cli('pair', '--finish', '--json')).output), { paired: true })
    assert((await service.overview()).devices.some(d => d.name === 'Browser paired'))
  } finally {
    computer.remove()
  }
})

test('F33 Z3: GitHub and Google sign-in, linking and error return preserve a valid fragment and refuse unsafe returnTo', async () => {
  // Start with a real browser-like helper that sends every Set-Cookie returned by /start (including ns_oauth_return).
  async function signInWithCookies (id, user, body = {}, { cookie = '' } = {}) {
    const started = await post(`/api/auth/${id}/start`, body, cookie)
    assert.equal(started.status, 200, JSON.stringify(started.body))
    const url = new URL(started.body.url)
    const code = `code-z3-${Object.keys(identities).length}`
    identities[code] = user
    challenges[code] = url.searchParams.get('code_challenge')
    const startCookies = started.headers.getSetCookie().map(c => c.split(';')[0])
    const allCookies = [cookie, ...startCookies].filter(Boolean)
    const response = await fetch(`${service.url}/api/auth/${id}/callback?state=${url.searchParams.get('state')}&code=${code}`,
      { redirect: 'manual', headers: { cookie: allCookies.join('; ') } })
    const sessionCookie = response.headers.getSetCookie().map(c => c.split(';')[0])
      .find(c => c.startsWith('ns_session=') && c.length > 'ns_session='.length)
    return { status: response.status, location: response.headers.get('location'), cookie: sessionCookie, setCookies: response.headers.getSetCookie() }
  }

  // Re-link Google so both providers are active on Ada's account.
  const relink = await signInWithCookies('google', gmail, { purpose: 'link', returnTo: '#/account' }, { cookie: service.cookie })
  assert.equal(relink.status, 303)
  assert.equal(relink.location, '/#/account', 'linking from #/account returns to #/account')

  // Signing in with GitHub and Google while starting on a shared item link preserves the exact fragment.
  const target = '#/projects/prj_demo1/items/item_demo1'
  for (const [id, user] of [['github', octocat], ['google', gmail]]) {
    const res = await signInWithCookies(id, user, { returnTo: target })
    assert.equal(res.status, 303)
    assert.ok(res.cookie, `${id} sign-in sets session cookie`)
    assert.equal(res.location, '/' + target, `${id} callback preserves fragment`)
    assert.ok(res.setCookies.some(c => c.startsWith('ns_oauth_return=;') || c.includes('ns_oauth_return=; Max-Age=0')),
      `${id} callback clears ns_oauth_return cookie`)
  }

  // Legacy task bookmark hash (#task_...) is also preserved.
  const legacy = await signInWithCookies('github', octocat, { returnTo: '#task_legacy1' })
  assert.equal(legacy.location, '/#task_legacy1')

  // Failed provider sign-in (unlinked account) preserves the fragment alongside ?error= so retry keeps destination.
  const unlinked = { id: 99999, login: 'stranger', name: 'Stranger', email: null }
  const failed = await signInWithCookies('github', unlinked, { returnTo: target })
  assert.equal(failed.status, 303)
  assert.equal(failed.cookie, undefined)
  assert.ok(failed.location.startsWith('/?error=') && failed.location.endsWith(target),
    `expected error redirect ending with ${target}, got ${failed.location}`)

  // Malicious or non-fragment returnTo values are rejected and fall back safely to '/'.
  for (const bad of ['//evil.example/x', 'https://evil.example/#a', '/api/overview', 'javascript:alert(1)', '#/bad\r\nX-Test: 1', '#/a?q=1', '#/..']) {
    const res = await signInWithCookies('github', octocat, { returnTo: bad })
    assert.equal(res.status, 303)
    assert.equal(res.location, '/', `unsafe returnTo ${JSON.stringify(bad)} must fall back to /`)
  }
})

test('a project invitation signs in a matching GitHub account or creates one, then grants the one project', async () => {
  const makeProject = async name => (await post('/api/projects', { name })).body.id
  const invite = async (projectId, cookie) => (await post('/api/projects/' + projectId + '/invitations', {}, cookie)).body.code
  const alpha = await makeProject('OAuth project Alpha')
  const beta = await makeProject('OAuth project Beta')
  const identity = { id: 890123, login: 'project-guest', name: 'Project guest', email: null }
  const initial = await invite(alpha, service.cookie)
  const joined = await providerSignIn('github', identity, { invitation: initial }, { cookie: '' })
  assert.equal(joined.error, null)
  assert.ok(joined.cookie)
  const caller = await account(joined.cookie)
  const first = (await service.call('/api/overview', { cookie: joined.cookie })).body.projects
  assert.deepEqual(first.map(p => p.id), [alpha])
  const used = await providerSignIn('github', identity, { invitation: initial }, { cookie: '' })
  assert.equal(used.cookie, undefined)

  const renewal = await invite(beta, service.cookie)
  const existing = await providerSignIn('github', identity, { invitation: renewal }, { cookie: '' })
  assert.equal(existing.error, null)
  assert.ok(existing.cookie)
  assert.equal((await account(existing.cookie)).id, caller.id)
  const both = (await service.call('/api/overview', { cookie: existing.cookie })).body.projects
  assert.deepEqual(both.map(p => p.id), [alpha, beta])
})
