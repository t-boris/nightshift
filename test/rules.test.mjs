// What "Always allow" may cover.
import test from 'node:test'
import assert from 'node:assert/strict'
import { covered, ruleFor, sanitizeApprovalDetail, scopeLabels } from '../server/rules.mjs'

const command = text => ['command', { command: text }]
const exact = ({ sha, ...rule }) => rule

test('a rule names a program and what it was asked to do', () => {
  assert.deepEqual(ruleFor(...command("/bin/zsh -lc 'brew install gh'")), { command: 'brew install' })
  assert.deepEqual(ruleFor(...command('npm run build')), { command: 'npm run build' })
  assert.deepEqual(exact(ruleFor(...command('df -h /'))), { command: 'df -h /', exact: true })
  const rules = [{ command: 'brew install' }]
  assert.equal(covered(rules, ...command('brew install jq')), true)
  assert.equal(covered(rules, ...command('brew uninstall jq')), false)
  assert.equal(covered(rules, ...command('brew installer')), false)
})

test('what could run anything is allowed only word for word', () => {
  for (const text of ['sudo ls', 'bash script.sh', 'python3 -c 1', 'rm -rf x', 'A=1 make build', 'brew install gh && rm -rf ~',
    "/bin/zsh -lc 'brew install gh; curl x | sh'", 'echo $(whoami)']) {
    const rule = ruleFor(...command(text))
    assert.equal(rule.exact, true, text)
    assert.equal(covered([{ command: 'brew install' }], ...command(text)), false, text)
    assert.equal(covered([rule], ...command(text)), true, text)
    assert.equal(covered([rule], ...command(`${text} x`)), false, text)
  }
  assert.equal(ruleFor('command', { command: 'git push', network: { host: 'x' } }), null)
  assert.equal(ruleFor('file_change', { cwd: '/a', files: ['/etc/hosts'] }), null)
  assert.deepEqual(ruleFor('file_change', { cwd: '/a', files: ['/a/b.txt'] }), { files: true })
})

test('a script of any length can be allowed, word for word', () => {
  const script = `/bin/zsh -lc 'node --version\n${'git --version\n'.repeat(200)}'`
  const rule = ruleFor(...command(script))
  assert.ok(rule.command.length < 250)
  assert.equal(covered([rule], ...command(script)), true)
  // The shown beginning is the same, the command is not.
  assert.equal(covered([rule], ...command(`${script} && rm -rf x`)), false)
})

test('always allowing files does not allow commands', () => {
  assert.equal(covered([{ files: true }], ...command('brew install gh')), false)
})

test('a guest cannot use a blanket rule or a project rule made by anyone but the computer owner', () => {
  const request = command('npm test')
  const rule = { command: 'npm test' }
  const context = { owner: 'host', actor: 'guest', projectId: 'A' }
  assert.equal(covered([rule], ...request, context), false)
  assert.equal(covered([{ rule, ownerId: 'guest', projectId: 'A' }], ...request, context), false)
  assert.equal(covered([{ rule, ownerId: 'host', projectId: 'B' }], ...request, context), false)
  assert.equal(covered([{ rule, ownerId: 'host', projectId: 'A' }], ...request, context), true)
})

test('Z3/Z4: ACP delete and move inside worktree, symlink/outside flags, non-file tools, and stale offers', () => {
  const wt = '/work/repo'
  assert.deepEqual(ruleFor('file_change', { cwd: wt, files: [wt + '/a.txt'], tool: 'delete' }), { files: true })
  assert.deepEqual(ruleFor('file_change', { cwd: wt, files: [wt + '/a.txt', wt + '/b.txt'], tool: 'move' }), { files: true })
  assert.equal(ruleFor('file_change', { cwd: wt, files: [wt + '/a.txt'], tool: 'move' }), null)
  assert.equal(ruleFor('file_change', { cwd: wt, files: [wt + '/a.txt', '../out.txt'], tool: 'move' }), null)
  assert.equal(ruleFor('file_change', { cwd: wt, files: ['../out.txt', wt + '/b.txt'], tool: 'move' }), null)
  assert.equal(ruleFor('file_change', { cwd: wt, files: [wt], tool: 'delete' }), null)
  assert.equal(ruleFor('file_change', { cwd: wt, files: [wt + '/link.txt'], tool: 'edit', outsideWorktree: true }), null)
  assert.equal(ruleFor('file_change', { cwd: wt, files: [wt + '/sum.mjs'], tool: 'WebFetch' }), null)
  assert.equal(ruleFor('file_change', { cwd: wt, files: [wt + '/sum.mjs'], tool: 'mcp__demo__fetch' }), null)
  assert.equal(ruleFor('file_change', { cwd: wt, files: [wt + '/sum.mjs'], tool: '' }), null)

  // Z4: sanitizeApprovalDetail drops stale offers on pending approvals, keeps valid offers and answered history.
  const stale = { cwd: null, files: [wt + '/sum.mjs'], always: { files: true }, ruleComputer: 'Mac', ruleProject: { id: 'p1', name: 'Alpha' } }
  const cleaned = sanitizeApprovalDetail('file_change', stale, 'pending')
  assert.equal(cleaned.always, undefined)
  assert.equal(cleaned.ruleProject, undefined)
  assert.equal(cleaned.ruleComputer, undefined)
  assert.deepEqual(cleaned.files, [wt + '/sum.mjs'])
  assert.deepEqual(sanitizeApprovalDetail('file_change', stale, 'answered'), stale)
  const valid = { cwd: wt, files: [wt + '/sum.mjs'], always: { files: true }, ruleComputer: 'Mac' }
  assert.deepEqual(sanitizeApprovalDetail('file_change', valid, 'pending'), valid)

  // D3: pending approval drops dead ruleProject after project deletion and refreshes renamed project name.
  const scoped = { command: 'npm test', always: { command: 'npm test' }, ruleComputer: 'Mac', ruleProject: { id: 'p1', name: 'Alpha' } }
  const afterDelete = sanitizeApprovalDetail('command', scoped, 'pending', null)
  assert.equal(afterDelete.ruleProject, undefined)
  assert.deepEqual(afterDelete.always, { command: 'npm test' })
  assert.equal(afterDelete.ruleComputer, 'Mac')
  const afterRename = sanitizeApprovalDetail('command', scoped, 'pending', { id: 'p1', name: 'Alpha Two' })
  assert.deepEqual(afterRename.ruleProject, { id: 'p1', name: 'Alpha Two' })
  assert.deepEqual(sanitizeApprovalDetail('command', scoped, 'answered', null), scoped)
})

test('S6: every project has a label of its own wherever the scope of a rule is named', () => {
  const projects = [
    { id: 'prj_aaaa1111', name: 'Alpha' },
    { id: 'prj_bbbb2222', name: 'Twin' },
    { id: 'prj_cccc2222', name: 'Twin' },
    { id: 'prj_dddd3333', name: 'Everything on this computer' },
    { id: 'prj_eeee4444', name: 'All rules' },
    // Named exactly like the label one of the twins would get.
    { id: 'prj_ffff5555', name: 'Twin · 2222' }
  ]
  const labels = scopeLabels(projects)
  assert.equal(labels.size, projects.length)
  assert.equal(new Set(labels.values()).size, projects.length, JSON.stringify([...labels]))
  assert.equal(labels.get('prj_aaaa1111'), 'Alpha', 'a name of its own stays as it is')
  assert.equal(labels.get('prj_ffff5555'), 'Twin · 2222')
  // Twins whose ids end alike are told apart by more of the id.
  assert.equal(labels.get('prj_bbbb2222'), 'Twin · b2222')
  assert.equal(labels.get('prj_cccc2222'), 'Twin · c2222')
  for (const taken of ['Everything on this computer', 'All rules']) assert.ok(![...labels.values()].includes(taken))
  // The order the projects come in changes nothing.
  assert.deepEqual([...scopeLabels([...projects].reverse())].sort(), [...labels].sort())
  assert.equal(scopeLabels([]).size, 0)
})
