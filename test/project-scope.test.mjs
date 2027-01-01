import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { managerAccess, projectCodexAvailable, projectCodexLaunch } from '../executor/project-scope.mjs'
import { projectReadiness } from '../executor/workspace.mjs'

test('a project-only manager can read its files and cannot read another folder or write during initialization', { skip: !projectCodexAvailable() }, t => {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'ns-manager-scope-')))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  const project = join(parent, 'project')
  mkdirSync(project)
  const allowed = join(project, 'inside')
  const outside = join(parent, 'outside')
  writeFileSync(allowed, 'inside')
  writeFileSync(outside, 'outside')
  symlinkSync(outside, join(project, 'link'))
  const scope = projectCodexLaunch(project, { executorHome: parent, readOnly: true })
  const run = (...args) => spawnSync(scope.binary, [...scope.prefix.slice(0, -1), ...args],
    { cwd: project, env: scope.env, encoding: 'utf8' })
  assert.equal(run('/bin/cat', allowed).stdout, 'inside')
  assert.notEqual(run('/bin/cat', outside).status, 0)
  assert.notEqual(run('/bin/cat', join(project, 'link')).status, 0)
  assert.notEqual(run('/usr/bin/touch', join(project, 'denied')).status, 0)
  assert.equal(run('/usr/bin/touch', join(scope.env.TMPDIR, 'allowed')).status, 0)
  assert.notEqual(run('/usr/bin/touch', join(scope.env.CODEX_HOME, 'auth.json')).status, 0)
  assert.notEqual(run('/usr/bin/touch', join(scope.env.HOME, 'auth.json')).status, 0)
  const auth = join(scope.profile.directory, 'auth.json')
  writeFileSync(auth, JSON.stringify({ tokens: { access_token: 'fixture-token', refresh_token: 'fixture-refresh', account_id: 'fixture-account' } }), { mode: 0o600 })
  assert.deepEqual(managerAccess(scope.profile), { accessToken: 'fixture-token', chatgptAccountId: 'fixture-account' })
  assert.notEqual(run('/bin/cat', auth).status, 0)
})

test('the readiness report checks the project’s own copies and ignores source symlinks', t => {
  const parent = mkdtempSync(join(tmpdir(), 'ns-manager-readiness-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  const project = join(parent, 'project')
  const repository = join(project, 'working-copy')
  mkdirSync(join(repository, '.git'), { recursive: true })
  mkdirSync(join(parent, 'other', '.git'), { recursive: true })
  symlinkSync(join(parent, 'other'), join(project, 'other'))
  writeFileSync(join(repository, 'README.md'), '')
  writeFileSync(join(repository, 'package.json'), '{}')
  const report = projectReadiness(project)
  assert.match(report, /working-copy: README found, package\.json/)
  assert.doesNotMatch(report, /other:/)
})
