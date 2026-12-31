// What a computer says about its operating system (F79). Computers shows the system, and what this system cannot do
// (noticing calls, recording a call, dictation) is information there, not an error. The sandbox of the owner's tests
// is part of it: a Linux computer without bubblewrap says so before a test is refused.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sandboxStatus } from '../executor/check.mjs'
import { describeSystem } from '../executor/system.mjs'
import { callService } from '../executor/client.mjs'
import { createBrowser } from './dom-harness.mjs'
import { createDatabase, Executor, Service, until } from './helpers.mjs'

const UBUNTU = 'PRETTY_NAME="Ubuntu 24.04.5 LTS"\nNAME="Ubuntu"\nVERSION_ID="24.04"\n'
const READY = { kind: 'bubblewrap', ready: true }
const ids = system => system.unavailable.map(feature => feature.id)

test('Linux names its system and marks the three call features unavailable, each with a reason', () => {
  const system = describeSystem({ platform: 'linux', arch: 'x64', kernel: '6.8.0', release: UBUNTU, env: {}, sandbox: READY })
  assert.deepEqual({ name: system.name, platform: system.platform, arch: system.arch, kernel: system.kernel },
    { name: 'Ubuntu 24.04.5 LTS', platform: 'linux', arch: 'x64', kernel: '6.8.0' })
  assert.deepEqual(ids(system), ['call-capture', 'call-notice', 'dictation'])
  for (const feature of system.unavailable) assert.match(feature.why, /Linux/, feature.id)
  assert.deepEqual(system.sandbox, READY)
})

test('a Linux computer with no os-release still has a name, and macOS has none of the three unavailable', () => {
  assert.equal(describeSystem({ platform: 'linux', arch: 'arm64', release: '', env: {}, sandbox: READY }).name, 'Linux')
  assert.equal(describeSystem({ platform: 'linux', arch: 'arm64', release: 'ID=alpine\nNAME="Alpine Linux"\n', env: {}, sandbox: READY }).name, 'Alpine Linux')
  const mac = describeSystem({ platform: 'darwin', arch: 'arm64', version: '15.1', env: {}, sandbox: { kind: 'seatbelt', ready: true } })
  assert.equal(mac.name, 'macOS 15.1')
  assert.deepEqual(mac.unavailable, [])
})

test('a program the owner points at makes its feature available, so the stand-ins of the tests keep working', () => {
  const only = env => ids(describeSystem({ platform: 'linux', arch: 'x64', release: UBUNTU, env, sandbox: READY }))
  assert.deepEqual(only({ NIGHTSHIFT_CAPTURE_BIN: '/x/capture' }), ['call-notice'])
  assert.deepEqual(only({ NIGHTSHIFT_MICWATCH_BIN: '/x/micwatch' }), ['call-capture', 'dictation'])
  assert.deepEqual(only({ NIGHTSHIFT_CAPTURE_BIN: '/x/capture', NIGHTSHIFT_MICWATCH_BIN: '/x/micwatch' }), [])
})

test('the report carries nothing but short names, and says why a sandbox is not ready', () => {
  const system = describeSystem({
    platform: 'linux', arch: 'x64', release: `PRETTY_NAME="${'x'.repeat(500)}"\n`, env: {},
    sandbox: { kind: 'none', ready: false, why: 'bubblewrap is not installed. Install it: sudo apt install bubblewrap' }
  })
  assert.ok(system.name.length <= 60, 'a name is cut')
  assert.equal(system.sandbox.ready, false)
  assert.match(system.sandbox.why, /apt install bubblewrap/)
  assert.deepEqual(Object.keys(system).sort(), ['arch', 'kernel', 'name', 'platform', 'sandbox', 'unavailable'])
})

let service, executor, device
// This computer as the executor describes it: its own system, and the sandbox it really has.
const here = describeSystem({ sandbox: await sandboxStatus() })

before(async () => {
  service = new Service(await createDatabase('ns_system'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  executor.env.NIGHTSHIFT_STATS_MS = '300'
  const { body: { code } } = await service.call('/api/pairing-codes', { method: 'POST' })
  assert.equal((await executor.cli('pair', service.url, code, '--name', 'System test computer')).code, 0)
  executor.start()
})

after(async () => {
  await executor?.stop()
  await service?.stop()
  executor?.remove()
})

test('the computer reports its system, and the site keeps it with the measurements', async () => {
  const shown = await until(async () => (await service.overview()).devices[0].stats?.system, 'the system report', 30000)
  device = (await service.overview()).devices[0].id
  assert.equal(shown.name, here.name)
  assert.equal(shown.platform, process.platform)
  assert.deepEqual(shown.unavailable.map(f => f.id), ids(here))
  assert.equal(shown.sandbox.kind, here.sandbox.kind)
  assert.equal(shown.sandbox.ready, here.sandbox.ready)
  if (process.platform === 'linux') {
    assert.deepEqual(ids(shown), ['call-capture', 'call-notice', 'dictation'], 'this stand-in has no call program')
    assert.ok(['bubblewrap', 'none'].includes(shown.sandbox.kind), 'never the Codex sandbox on Linux')
  }
})

test('the site keeps only what it can show: short strings, known features, nothing else', async () => {
  const { credential } = JSON.parse(readFileSync(join(executor.home, 'pairing.json'), 'utf8'))
  await executor.stop()
  const put = system => callService(service.url, '/api/executor/stats', {
    method: 'PUT', credential, body: { cpu: 3, system }
  })
  await put({
    name: 'x'.repeat(5000), platform: 'linux<script>', arch: 'y'.repeat(900), kernel: 7,
    unavailable: [{ id: 'call-capture', why: 'w'.repeat(900) }, { id: 'unknown-feature', why: 'x' }, { id: 'dictation', why: 'ok', extra: 'drop me' }, 'dictation', null],
    sandbox: { kind: 'chroot', ready: 'yes', why: 'z'.repeat(900), secret: 'drop me' },
    secret: 'drop me'
  })
  const stored = (await service.overview()).devices[0].stats.system
  assert.ok(stored.name.length <= 60 && stored.arch.length <= 20, JSON.stringify(stored))
  assert.doesNotMatch(stored.platform, /[<>]/)
  assert.equal(typeof stored.kernel === 'string' || stored.kernel === null, true)
  assert.deepEqual(stored.unavailable.map(f => f.id), ['call-capture', 'dictation'], 'an unknown feature is dropped')
  assert.ok(stored.unavailable[0].why.length <= 200)
  assert.deepEqual(Object.keys(stored.unavailable[1]).sort(), ['id', 'why'])
  assert.equal(stored.sandbox.kind, 'none', 'a sandbox the site does not know is stored as none')
  assert.equal(stored.sandbox.ready, false, 'only true is ready')
  assert.ok(stored.sandbox.why.length <= 300)
  assert.ok(!JSON.stringify(stored).includes('drop me'))

  await put({ platform: ['linux'], sandbox: { kind: 'unknown', ready: true } })
  const malformed = (await service.overview()).devices[0].stats.system
  assert.equal(malformed.platform, 'unknown')
  assert.equal(malformed.sandbox.ready, false)

  await put(undefined)
  assert.equal((await service.overview()).devices[0].stats.system, null, 'a report with no system clears the old one')
})

test('Computers shows the system as plain information, and marks what is unavailable as unavailable, not as failed', async () => {
  executor.start()
  await until(async () => (await service.overview()).devices[0].stats?.system?.name === here.name, 'the system report again', 30000)
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: `/#/computers/${device}`, cookie: service.cookie })
    await win.waitFor(`return !!document.querySelector('.tile.system')`, 'the system tile', 15000)
    const tile = await win.eval(`const t = document.querySelector('.tile.system'); return {
      label: t.querySelector('small').textContent.trim(), value: t.querySelector('strong').textContent.trim(),
      classes: t.className, title: t.title }`)
    assert.equal(tile.label, 'System')
    assert.ok(tile.value.includes(here.name), tile.value)
    assert.doesNotMatch(tile.classes, /\b(bad|warn)\b/, 'a system that cannot do something is not a fault')

    const notes = await win.eval(`return Array.from(document.querySelectorAll('.system-note')).map(n => ({
      text: n.textContent.trim().replace(/\\s+/g, ' '), classes: n.className, role: n.getAttribute('role') }))`)
    const names = { 'call-capture': 'Call capture', 'call-notice': 'Noticing calls', dictation: 'Dictation' }
    for (const feature of here.unavailable) {
      const note = notes.find(n => n.text.startsWith(names[feature.id]))
      assert.ok(note, `${feature.id} in ${JSON.stringify(notes)}`)
      assert.match(note.text, /not available on Linux/i)
      assert.doesNotMatch(note.classes, /\b(bad|error|failed)\b/)
      assert.notEqual(note.role, 'alert', 'nothing announces it as an error')
    }
    if (!here.unavailable.length) assert.deepEqual(notes, [], 'macOS can do all three, so nothing is listed')

    // A sandbox that cannot run is something the owner can fix, so it is a warning that says how.
    const sandbox = await win.eval(`const s = document.querySelector('.tile.sandbox'); return s && { text: s.textContent.replace(/\\s+/g, ' ').trim(), classes: s.className }`)
    assert.ok(sandbox, 'the sandbox of the tests is on the page')
    assert.match(sandbox.text, here.sandbox.kind === 'seatbelt' ? /Seatbelt/ : /bubblewrap|not available/i)
    if (!here.sandbox.ready) assert.match(sandbox.classes, /\bwarn\b/)

    const errors = await win.eval(`return window.__errors ?? []`).catch(() => [])
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})
