// When something cannot be reached, the message names the part that failed: the site, its database, a time limit.
// Nothing about the part is told except its kind: never a host, a query or a message of the driver.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { callService, ServiceError } from '../executor/client.mjs'
import { describeFailure } from '../executor/outage.mjs'
import { causeOf, WORDS } from '../server/outage.mjs'
import { banner, causeOfAnswer, causeOfSilence } from '../web/outage.js'
import { createDatabase, Executor, root, Service, until } from './helpers.mjs'

let service, executor

before(async () => {
  service = new Service(await createDatabase('ns_outage'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  await executor.cli('pair', service.url, code)
})

after(async () => {
  await executor.stop()
  await service.stop()
  executor.remove()
})

const driver = (message, code) => Object.assign(new Error(message), code ? { code } : {})

test('the service names its failed part, whatever the driver said', () => {
  assert.equal(causeOf(driver('Query read timeout')), 'database_timeout')
  assert.equal(causeOf(driver('canceling statement due to statement timeout', '57014')), 'database_timeout')
  assert.equal(causeOf(driver('connect ECONNREFUSED 10.0.0.1:5432', 'ECONNREFUSED')), 'database')
  assert.equal(causeOf(driver('timeout exceeded when trying to connect')), 'database')
  assert.equal(causeOf(driver('Connection terminated unexpectedly')), 'database')
  assert.equal(causeOf(driver('the database system is starting up', '57P03')), 'database')
  assert.equal(causeOf(Object.assign(new Error('x'), { reason: 'schema' })), 'schema')
  assert.equal(causeOf(new TypeError("Cannot read properties of undefined (reading 'id')")), 'internal')
  for (const text of Object.values(WORDS)) assert.doesNotMatch(text, /\d+\.\d+\.\d+\.\d+|postgres|neon|password/i)
})

test('a request that fails on the database says so, with a reference to look up, and nothing else', async () => {
  const query = service.app.pool.query
  const failures = [driver('Query read timeout'), driver('connect ECONNREFUSED 10.1.2.3:5432', 'ECONNREFUSED'), new TypeError('broken')]
  const answers = []
  try {
    for (const failure of failures) {
      service.app.pool.query = async () => { throw failure }
      answers.push(await service.call('/api/overview'))
    }
  } finally {
    service.app.pool.query = query
  }
  assert.deepEqual(answers.map(a => [a.status, a.body.cause]), [[503, 'database_timeout'], [503, 'database'], [503, 'internal']])
  assert.match(answers[0].body.error, /database took too long/)
  assert.match(answers[1].body.error, /cannot reach its database/)
  for (const answer of answers) {
    assert.match(answer.body.correlationId, /^[0-9a-f-]{36}$/)
    assert.doesNotMatch(JSON.stringify(answer.body), /10\.1\.2\.3|ECONNREFUSED|broken|Query read/)
  }
  assert.equal((await service.call('/api/overview')).status, 200, 'and it answers again when the database does')
})

test('the executor tells a refusal, a missing address, a silence and a failure of the site apart', async () => {
  // A port nobody listens on: one that was free a moment ago.
  const closed = http.createServer()
  await new Promise(resolve => closed.listen(0, '127.0.0.1', resolve))
  const { port } = closed.address()
  await new Promise(resolve => closed.close(resolve))
  const refused = await callService(`http://127.0.0.1:${port}`, '/x', { timeoutMs: 2000 }).catch(error => error)
  assert.equal(describeFailure(refused).cause, 'refused')
  assert.match(describeFailure(refused).text, /refused the connection/)

  const lost = await callService('https://nightshift-outage-test.invalid', '/x', { timeoutMs: 5000 }).catch(error => error)
  assert.equal(describeFailure(lost).cause, 'dns', String(lost.cause?.code))

  const silent = http.createServer(() => {})
  await new Promise(resolve => silent.listen(0, '127.0.0.1', resolve))
  const slow = await callService(`http://127.0.0.1:${silent.address().port}`, '/x', { timeoutMs: 300 }).catch(error => error)
  silent.closeAllConnections?.()
  await new Promise(resolve => silent.close(resolve))
  assert.equal(describeFailure(slow).cause, 'timeout')

  const answers = [[503, { error: 'x', cause: 'database' }], [503, { error: 'x', cause: 'schema' }], [502, {}], [504, {}], [500, {}], [403, { error: 'No' }]]
  const site = http.createServer((request, response) => {
    const [status, body] = answers[Number(request.url.slice(1))]
    response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  })
  await new Promise(resolve => site.listen(0, '127.0.0.1', resolve))
  const causes = []
  for (let i = 0; i < answers.length; i++) {
    const error = await callService(`http://127.0.0.1:${site.address().port}`, `/${i}`, { timeoutMs: 2000 }).catch(e => e)
    assert.ok(error instanceof ServiceError)
    causes.push(describeFailure(error).cause)
  }
  await new Promise(resolve => site.close(resolve))
  assert.deepEqual(causes, ['database', 'schema', 'gateway', 'server_timeout', 'internal', 'refused_request'])
  assert.equal(describeFailure(new Error('Unknown agent')).text, 'Unknown agent', 'a mistake of the program is told as it is')
})

test('a computer that cannot reach the site says why, in its status and its menu line', async () => {
  executor.start()
  await until(async () => JSON.parse((await executor.cli('status', '--json')).output).connected, 'the connection')
  assert.equal(JSON.parse((await executor.cli('status', '--json')).output).outage, null)
  await service.stop()
  const status = await until(async () => {
    const s = JSON.parse((await executor.cli('status', '--json')).output)
    return s.outage && s
  }, 'the reason the site cannot be reached', 30000)
  assert.equal(status.connected, false)
  assert.equal(status.outage.cause, 'refused')
  assert.match(status.outage.text, /refused the connection/)
  assert.match((await executor.cli('status')).output, /Connected: +no: The site refused the connection/)
  assert.match(executor.output, /Connection failed: The site refused the connection/)
  // It says so once for a cause, not at every attempt.
  assert.equal(executor.output.match(/Connection failed: The site refused/g).length, 1)

  // The site is back: the reason goes away with the outage.
  await service.start()
  await until(async () => {
    const s = JSON.parse((await executor.cli('status', '--json')).output)
    return s.connected && s.outage === null
  }, 'the connection again', 30000)
})

test('the page says which part failed, and tells a mistake of its own from a failure of the site', () => {
  const failure = (props, message = 'x') => Object.assign(new Error(message), { outage: true, ...props })
  assert.equal(causeOfSilence(new TypeError('Failed to fetch'), true), 'network')
  assert.equal(causeOfSilence(new TypeError('Failed to fetch'), false), 'offline')
  assert.equal(causeOfSilence(Object.assign(new Error('x'), { name: 'TimeoutError' }), true), 'timeout')
  assert.deepEqual([causeOfAnswer(503, 'database'), causeOfAnswer(503), causeOfAnswer(502), causeOfAnswer(504), causeOfAnswer(500, 'nonsense')],
    ['database', 'unavailable', 'gateway', 'server_timeout', 'internal'])
  assert.match(banner(failure({ cause: 'database', status: 503 })), /cannot reach its database\. Showing the last saved view/)
  assert.match(banner(failure({ cause: 'database_timeout', status: 503, correlationId: '12345678-aaaa' })), /database took too long.*reference 12345678/)
  assert.match(banner(failure({ cause: 'timeout' })), /timed out.*30 seconds/)
  assert.match(banner(failure({ cause: 'offline' })), /device is offline/)
  assert.match(banner(failure({ cause: 'network' })), /did not answer/)
  assert.match(banner(failure({ cause: 'gateway', status: 502 })), /gateway.*502/)
  assert.match(banner(failure({ status: 409 }, 'That is already done')), /^That is already done\. Showing/)
  // A mistake of the page is never told as a failure of the site.
  assert.match(banner(new ReferenceError('api is not defined')), /^The page could not draw the data \(api is not defined\)/)
  assert.doesNotMatch(banner(new ReferenceError('api is not defined')), /site|unreachable/i)
})

test('every module the page loads is served', async () => {
  // A module that is imported but not served leaves the whole page blank.
  const imported = [...readFileSync(join(root, 'web/app.js'), 'utf8').matchAll(/from '\.\/([\w/]+\.js)'/g)].map(m => m[1])
  const pages = ['app.js', ...imported]
  const served = new Service(await createDatabase('ns_outage_served'))
  await served.start()
  try {
    for (const file of [...new Set(pages)]) {
      const answer = await fetch(`${served.url}/${file}`)
      assert.equal(answer.status, 200, file)
      assert.match(answer.headers.get('content-type'), /javascript/, file)
    }
  } finally {
    await served.stop()
  }
})

test('BUG-014: no web module passes an unfiltered && expression straight to replaceChildren', () => {
  // Native replaceChildren converts null/false into literal text ("null" / "false"); only el() skips them.
  const bad = []
  for (const name of readdirSync(join(root, 'web')).filter(f => f.endsWith('.js'))) {
    const lines = readFileSync(join(root, 'web', name), 'utf8').split('\n')
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].includes('.replaceChildren(')) continue
      // Capture until the balancing closing paren of the replaceChildren call.
      let depth = 0
      let started = false
      let block = ''
      for (let j = i; j < Math.min(lines.length, i + 45); j++) {
        for (const ch of lines[j].slice(j === i ? lines[j].indexOf('.replaceChildren(') : 0)) {
          if (ch === '(') { depth++; started = true }
          else if (ch === ')') depth--
          block += ch
          if (started && depth === 0) break
        }
        if (started && depth === 0) break
        block += '\n'
      }
      // Split top-level arguments of .replaceChildren(...) and check none is a raw `a && b` without filter(Boolean).
      const inner = block.slice(block.indexOf('(') + 1, -1)
      let d = 0
      let cur = ''
      const args = []
      for (const ch of inner) {
        if ('([{'.includes(ch)) d++
        else if (')]}'.includes(ch)) d--
        if (ch === ',' && d === 0) { args.push(cur.trim()); cur = '' }
        else cur += ch
      }
      if (cur.trim()) args.push(cur.trim())
      for (const arg of args) {
        if (/&&/.test(arg) && !/^\.\.\./.test(arg) && !/^el\(/.test(arg)) bad.push(`${name}:${i + 1}: ${arg.slice(0, 80)}`)
      }
    }
  }
  assert.deepEqual(bad, [])
})
