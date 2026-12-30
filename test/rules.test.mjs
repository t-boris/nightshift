// What "Always allow" may cover.
import test from 'node:test'
import assert from 'node:assert/strict'
import { covered, ruleFor } from '../server/rules.mjs'

const command = text => ['command', { command: text }]

test('a rule names a program and what it was asked to do', () => {
  assert.deepEqual(ruleFor(...command("/bin/zsh -lc 'brew install gh'")), { command: 'brew install' })
  assert.deepEqual(ruleFor(...command('npm run build')), { command: 'npm run build' })
  assert.deepEqual(ruleFor(...command('df -h /')), { command: 'df -h /', exact: true })
  const rules = [{ command: 'brew install' }]
  assert.equal(covered(rules, ...command('brew install jq')), true)
  assert.equal(covered(rules, ...command('brew uninstall jq')), false)
  assert.equal(covered(rules, ...command('brew installer')), false)
})

test('what could run anything is allowed only word for word', () => {
  for (const text of ['sudo ls', 'bash script.sh', 'python3 -c 1', 'rm -rf x', 'A=1 make build', 'brew install gh && rm -rf ~',
    "/bin/zsh -lc 'brew install gh; curl x | sh'", 'echo $(whoami)']) {
    assert.deepEqual(ruleFor(...command(text)), { command: text, exact: true }, text)
    assert.equal(covered([{ command: 'brew install' }], ...command(text)), false, text)
    assert.equal(covered([{ command: text, exact: true }], ...command(text)), true, text)
    assert.equal(covered([{ command: text, exact: true }], ...command(`${text} x`)), false, text)
  }
  assert.equal(ruleFor('command', { command: 'git push', network: { host: 'x' } }), null)
  assert.equal(ruleFor('file_change', { cwd: '/a', files: ['/etc/hosts'] }), null)
  assert.deepEqual(ruleFor('file_change', { cwd: '/a', files: ['/a/b.txt'] }), { files: true })
})

test('always allowing files does not allow commands', () => {
  assert.equal(covered([{ files: true }], ...command('brew install gh')), false)
})
