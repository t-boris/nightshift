import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { OutputRedactor, REMOVED } from '../executor/output-redaction.mjs'

test('an environment value, an embedded provider token and authorization headers are removed', () => {
  const secret = 'fixture-env-value-with-punctuation!'
  const token = 'ghp_' + 'A'.repeat(36)
  const redactor = new OutputRedactor({ env: { TEST_TOKEN: secret, NORMAL: 'ordinary words' } })
  assert.equal(redactor.text('begin ' + secret + ' then ' + token + ' ordinary words'),
    'begin ' + REMOVED + ' then ' + REMOVED + ' ordinary words')
  assert.equal(redactor.text('Authorization: Bearer test-auth-value'), 'Authorization: Bearer ' + REMOVED)
  assert.equal(redactor.text('normal Git hash deadbeef01234567890123456789012345678901'),
    'normal Git hash deadbeef01234567890123456789012345678901')
})

test('marked file values are recognized even in an assignment and after the file disappears', t => {
  const directory = mkdtempSync(join(tmpdir(), 'ns-secret-file-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const file = join(directory, '.fixture-private')
  const secret = 'fixture-content-90a7'
  writeFileSync(file, 'PASSWORD=' + secret + '\n')
  const redactor = new OutputRedactor({ env: {}, files: ['.fixture-private'] })
  redactor.open(directory)
  assert.equal(redactor.text('got ' + secret), 'got ' + REMOVED)
  assert.equal(redactor.text('PASSWORD=' + secret), REMOVED)
  rmSync(file)
  assert.equal(redactor.text(secret), REMOVED)
})

test('an unsafe marked file fails closed without reading a file outside the worktree', t => {
  const root = mkdtempSync(join(tmpdir(), 'ns-secret-link-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const outside = join(root, 'outside')
  const directory = mkdtempSync(join(root, 'worktree-'))
  writeFileSync(outside, 'synthetic secret')
  symlinkSync(outside, join(directory, 'linked'))
  const redactor = new OutputRedactor({ env: {}, files: ['linked'] })
  redactor.open(directory)
  assert.equal(redactor.text('anything'), REMOVED)
})
