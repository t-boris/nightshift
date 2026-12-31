// What a Linux computer cannot do (F79) is said at once and in plain words, and nothing is half-started:
// noticing calls, recording a call and dictation all need macOS programs. Adding a file to transcribe works everywhere.
// These run on a Linux computer without the stand-in programs of the call tests; elsewhere there is nothing to see.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CallWatcher } from '../executor/callwatch.mjs'
import { root } from './helpers.mjs'

const lacking = process.platform === 'linux' && !process.env.NIGHTSHIFT_CAPTURE_BIN && !process.env.NIGHTSHIFT_MICWATCH_BIN
const only = { skip: lacking ? false : 'only a Linux computer without call programs lacks these features' }

let home
const env = () => {
  const copy = { ...process.env, NIGHTSHIFT_HOME: home, NIGHTSHIFT_NO_LOCAL_NOTICE: '1' }
  delete copy.NODE_TEST_CONTEXT
  return copy
}
const cli = (...args) => new Promise(resolve => {
  const child = spawn(process.execPath, ['executor/cli.mjs', ...args], { cwd: root, env: env() })
  let output = ''
  child.stdout.on('data', d => { output += d })
  child.stderr.on('data', d => { output += d })
  child.on('close', code => resolve({ code, output }))
})

before(() => { home = mkdtempSync(join(tmpdir(), 'ns-unavailable-')) })
after(() => { rmSync(home, { recursive: true, force: true }) })

test('noticing calls cannot be turned on, nothing is saved, and the status says it is unavailable', only, async () => {
  const on = await cli('record', 'watch', 'on')
  assert.notEqual(on.code, 0)
  assert.match(on.output, /Noticing calls is not available on Linux/)
  assert.doesNotMatch(on.output, /^On\b/m, 'it must not say it is on')
  const status = await cli('record', 'watch')
  assert.equal(status.code, 0, 'asking is not a failure')
  assert.match(status.output, /Noticing calls is not available on Linux/)
  assert.doesNotMatch(status.output, /Noticing calls is (on|off)/)
  const saved = join(home, 'recording-settings.json')
  if (existsSync(saved)) assert.notEqual(JSON.parse(readFileSync(saved, 'utf8')).watch, true, 'the setting was not saved')
  const off = await cli('record', 'watch', 'off')
  assert.equal(off.code, 0, 'turning off what cannot be on is harmless')
})

test('recording a call and dictation say they are unavailable before anything starts, and point at what works', only, async () => {
  for (const args of [['record', 'start'], ['record', 'start', '--call', '--consent']]) {
    const done = await cli(...args)
    assert.notEqual(done.code, 0, args.join(' '))
    assert.match(done.output, /Call capture is not available on Linux/)
    assert.match(done.output, /record add <file>/, 'the way that works is named')
    assert.doesNotMatch(done.output, /macOS only/)
  }
  const dictation = await cli('dictate', 'start')
  assert.notEqual(dictation.code, 0)
  assert.match(dictation.output, /Dictation is not available on Linux/)
  assert.doesNotMatch(dictation.output, /Listening|Recording is available on macOS only/)
  const state = await cli('dictate', 'state')
  assert.equal(state.code, 0)
  assert.deepEqual(JSON.parse(state.output), { listening: false })
})

test('a stale setting from another system does not make the executor complain every few seconds', only, async () => {
  writeFileSync(join(home, 'recording-settings.json'), JSON.stringify({ watch: true }))
  const lines = []
  const watcher = new CallWatcher({ home, call: async () => ({}), log: line => lines.push(line) })
  await watcher.sync()
  await watcher.sync()
  watcher.stop()
  assert.deepEqual(lines.filter(line => /cannot be noticed|macOS only/i.test(line)), [], 'nothing is reported for what this system cannot do')
})
