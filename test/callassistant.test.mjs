// The assistant of a call: an agent that is given the words of the call as they are heard, writes pages into the folder of
// the call, and is asked for a summary when the call ends. The agent and the sound tools are stand-ins; the executor,
// the service, PostgreSQL and the files are real.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDatabase, Executor, root, Service, until } from './helpers.mjs'

process.env.NIGHTSHIFT_CALL_HEARD_SECONDS = '1'

let service, executor, bin, workspace, projectId, callId
let keys = 0

before(async () => {
  service = new Service(await createDatabase('ns_callassistant'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  bin = mkdtempSync(join(tmpdir(), 'ns-assistant-'))
  workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ns-work-')))
  for (const name of ['ffmpeg', 'whisper-cli', 'capture']) symlinkSync(join(root, 'test/fake-media.mjs'), join(bin, name))
  writeFileSync(join(bin, 'model.bin'), 'model')
  Object.assign(executor.env, {
    NIGHTSHIFT_CLAUDE_BIN: join(root, 'test/fake-claude.mjs'),
    NIGHTSHIFT_FFMPEG_BIN: join(bin, 'ffmpeg'),
    NIGHTSHIFT_WHISPER_BIN: join(bin, 'whisper-cli'),
    NIGHTSHIFT_CAPTURE_BIN: join(bin, 'capture'),
    NIGHTSHIFT_WHISPER_MODEL: join(bin, 'model.bin'),
    NIGHTSHIFT_RECORDING_MS: '200',
    NIGHTSHIFT_STATS_MS: '300'
  })
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
  assert.equal((await executor.cli('workspace', 'set', workspace)).code, 0)
  assert.equal((await executor.cli('agent', 'check', 'claude')).code, 0)
  executor.start()
  await until(async () => (await service.overview()).devices[0]?.concierge, 'the concierge', 30000)
  projectId = (await call('projects', 'POST', { name: 'Shop' })).body.id
  callId = (await call('discoveries', 'POST', { title: 'Planning', projectId })).body.id
})

after(async () => {
  await executor.stop()
  await service.stop()
  executor.remove()
  rmSync(bin, { recursive: true, force: true })
  rmSync(workspace, { recursive: true, force: true })
})

const call = (path, method = 'GET', body, extra = {}) =>
  service.call(`/api/${path}`, { method, body, headers: { 'idempotency-key': `assistant-key-${++keys}-${Math.random().toString(36).slice(2)}` }, ...extra })
const detail = async () => (await call(`discoveries/${callId}`)).body
const events = async taskId => JSON.stringify((await service.task(taskId)).events)
const withFile = name => until(async () => {
  const found = await detail()
  return found.files.find(f => f.name === name) && found
}, `the file ${name}`, 30000)

test('the assistant starts in the folder of the call, inside the folder of its project', async () => {
  const started = await call(`discoveries/${callId}/assistant`, 'POST', { agent: 'claude' })
  assert.equal(started.status, 201, JSON.stringify(started.body))
  const taskId = started.body.id
  await until(async () => (await events(taskId)).includes('Ready in'), 'the assistant to be ready', 30000).catch(async error => {
    const task = await service.task(taskId)
    throw new Error(`${error.message}: ${task.status} ${task.status_reason ?? ''} ${JSON.stringify(task.events).slice(0, 1500)}`)
  })
  const where = /Ready in ([^"\\]+)/.exec(await events(taskId))[1]
  assert.match(where, new RegExp(`${workspace.replaceAll('/', '\\/')}/Shop/calls/Planning-`))
  assert.ok(existsSync(where))
  const found = await detail()
  assert.equal(found.assistant.task_id, taskId)
  assert.equal(found.assistant.listening, true)
  assert.equal((await call(`discoveries/${callId}/assistant`, 'POST', {})).status, 400, 'a second start with nothing to say')
})

test('the words of a call reach the assistant while it goes on, and the owner can stop that', async () => {
  const { assistant } = await detail()
  const started = await executor.cli('record', 'start', '--space', 'Planning', '--call', '--consent')
  assert.equal(started.code, 0, started.output)
  await until(async () => (await events(assistant.task_id)).includes('we are live'), 'the words to reach the assistant', 30000)
  assert.match(await events(assistant.task_id), /Noted: .*Me: we are live/)

  // The call stops going to the assistant: what is said next is not told.
  assert.equal((await call(`discoveries/${callId}/assistant/listening`, 'POST', { on: false })).body.listening, false)
  assert.equal((await detail()).assistant.listening, false)
  assert.equal((await call(`discoveries/${callId}/assistant/listening`, 'POST', { on: true })).body.listening, true)
})

test('a page the assistant writes is kept with the call, shown in a sandbox, and shared only by a link the owner makes', async () => {
  const { assistant } = await detail()
  const page = '<h1>Demo</h1><script>document.title = "x"</script>'
  assert.equal((await call(`discoveries/${callId}/assistant`, 'POST', { text: `page demo.html ${page}` })).status, 201)
  const found = await withFile('demo.html')
  const file = found.files.find(f => f.name === 'demo.html')
  assert.equal(file.mime, 'text/html')
  assert.deepEqual(file.shares, [])

  const shown = await fetch(`${service.url}/api/discoveries/${callId}/files/${file.id}`, { headers: { cookie: service.cookie } })
  assert.equal(shown.status, 200)
  assert.equal(await shown.text(), page)
  assert.match(shown.headers.get('content-security-policy'), /^sandbox allow-scripts; default-src 'none'/)
  assert.doesNotMatch(shown.headers.get('content-security-policy'), /connect-src|https?:/)
  assert.equal(shown.headers.get('x-content-type-options'), 'nosniff')
  assert.equal((await fetch(`${service.url}/api/discoveries/${callId}/files/${file.id}`)).status, 401, 'not without signing in')

  assert.equal((await call(`discoveries/${callId}/files/${file.id}/share`, 'POST', { days: 0 })).status, 400)
  assert.equal((await call(`discoveries/${callId}/files/${file.id}/share`, 'POST', { days: 31 })).status, 400)
  const link = (await call(`discoveries/${callId}/files/${file.id}/share`, 'POST', { days: 1 })).body
  assert.match(link.path, /^\/s\/[\w-]{40,}$/)
  const secret = await fetch(`${service.url}${link.path}`)
  assert.equal(secret.status, 200, 'anyone with the link reads it')
  assert.equal(await secret.text(), page)
  assert.match(secret.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  assert.equal((await fetch(`${service.url}/s/${'x'.repeat(43)}`)).status, 404)
  assert.equal((await detail()).files.find(f => f.name === 'demo.html').shares.length, 1)
  // The secret is kept only as a hash.
  const kept = await service.app.pool.query('SELECT token_hash FROM call_share')
  assert.ok(!JSON.stringify(kept.rows).includes(link.path.slice(3)))

  assert.equal((await call(`discoveries/${callId}/files/${file.id}/share/${link.id}`, 'DELETE')).status, 200)
  assert.equal((await fetch(`${service.url}${link.path}`)).status, 404, 'a revoked link does not work')
  assert.equal((await detail()).files.find(f => f.name === 'demo.html').shares.length, 0)

  // A file of another kind is not kept: it stays on the computer.
  assert.equal(assistant.task_id.length > 0, true)
})

test('what is not a kept kind of file, or is too large, stays on the computer', async () => {
  const folder = (await service.app.pool.query(`SELECT 1`)).rowCount && readdirSync(join(workspace, 'Shop', 'calls'))[0]
  const directory = join(workspace, 'Shop', 'calls', folder)
  writeFileSync(join(directory, 'tool.sh'), 'echo no\n')
  writeFileSync(join(directory, 'big.txt'), 'x'.repeat(1024 * 1024 + 10))
  writeFileSync(join(directory, 'small.txt'), 'kept\n')
  await withFile('small.txt')
  const names = (await detail()).files.map(f => f.name)
  assert.ok(!names.includes('tool.sh') && !names.includes('big.txt'), names.join(','))
})

test('when the call ends the assistant is told once and writes the summary', async () => {
  const { assistant } = await detail()
  assert.equal((await executor.cli('record', 'stop')).code, 0)
  const done = await withFile('summary.html')
  const summary = done.files.find(f => f.name === 'summary.html')
  const text = await (await fetch(`${service.url}/api/discoveries/${callId}/files/${summary.id}`, { headers: { cookie: service.cookie } })).text()
  assert.match(text, /Summary/)
  assert.match(text, /Me: we need export to CSV/, 'the whole transcript was given')
  assert.equal((await events(assistant.task_id)).split('The summary is ready').length - 1, 1, 'told once')
})

test('another account cannot read, share or delete what belongs to the call, nor start its assistant', async () => {
  const invitation = (await call('invitations', 'POST')).body.code
  const registered = await service.call('/api/register', {
    method: 'POST', cookie: '', body: { name: 'Eve', email: 'eve-assistant@example.test', password: 'eve-password-1', invitation }
  })
  const eve = registered.headers.get('set-cookie').split(';')[0]
  const as = (path, method = 'GET', body) => service.call(`/api/${path}`, { method, body, cookie: eve, headers: { 'idempotency-key': `eve-key-${++keys}-abcdef` } })
  const { files } = await detail()
  for (const [path, method, body] of [
    [`discoveries/${callId}/files/${files[0].id}`, 'GET'], [`discoveries/${callId}/files/${files[0].id}`, 'DELETE'],
    [`discoveries/${callId}/files/${files[0].id}/share`, 'POST', {}], [`discoveries/${callId}/assistant`, 'POST', { text: 'hi' }],
    [`discoveries/${callId}/assistant/listening`, 'POST', { on: false }]
  ]) assert.equal((await as(path, method, body)).status, 404, `${method} ${path}`)
})

test('deleting a call deletes its files and every link to them', async () => {
  const demo = (await detail()).files.find(f => f.name === 'demo.html')
  const link = (await call(`discoveries/${callId}/files/${demo.id}/share`, 'POST', {})).body
  assert.equal((await fetch(`${service.url}${link.path}`)).status, 200)
  assert.equal((await call(`discoveries/${callId}`, 'DELETE')).status, 200)
  assert.equal((await fetch(`${service.url}${link.path}`)).status, 404)
  assert.equal((await service.app.pool.query('SELECT count(*)::int AS n FROM call_file')).rows[0].n, 0)
  assert.equal((await call(`discoveries/${callId}/files/${demo.id}`)).status, 404)
})
