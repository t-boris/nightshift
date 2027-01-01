import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fixtureRepository, root } from './helpers.mjs'

test('a checked task pushes only its exact branch and opens a PR against the shared GitHub repository', t => {
  const fixture = fixtureRepository()
  const bin = mkdtempSync(join(tmpdir(), 'ns-publish-git-'))
  t.after(() => { fixture.remove(); rmSync(bin, { recursive: true, force: true }) })
  fixture.git('remote', 'add', 'origin', 'https://github.com/example/nightshift.git')
  const commit = fixture.git('rev-parse', 'HEAD')
  const branch = 'nightshift/task-42-123abc'
  fixture.git('branch', branch)
  const log = join(bin, 'push.log')
  writeFileSync(join(bin, 'git'), `#!/bin/sh
for value do
  case "$value" in
    push) printf '%s\n' "$@" > "$NS_TEST_PUSH_LOG"; exit 0 ;;
    ls-remote) printf '%s\trefs/heads/${branch}\n' "$NS_TEST_PUSH_COMMIT"; exit 0 ;;
  esac
done
exec "$NS_TEST_REAL_GIT" "$@"
`, { mode: 0o700 })
  const real = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
  const script = `import { publishTaskBranch } from './executor/git.mjs';
const [path, branch, commit] = process.argv.slice(1);
const input = { number: 42, branch, commit, base: 'main', forkOwner: 'teammate' };
console.log(JSON.stringify(await publishTaskBranch(path, input)));
await publishTaskBranch(path, { ...input, branch: 'main' }).then(() => process.exit(2), () => {});
await publishTaskBranch(path, { ...input, commit: '0'.repeat(40) }).then(() => process.exit(3), () => {});`
  const result = execFileSync(process.execPath, ['--input-type=module', '-e', script, fixture.directory, branch, commit], {
    cwd: root, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`,
      NS_TEST_REAL_GIT: real, NS_TEST_PUSH_COMMIT: commit, NS_TEST_PUSH_LOG: log }
  })
  assert.equal(JSON.parse(result).url, 'https://github.com/example/nightshift/compare/main...teammate:nightshift%2Ftask-42-123abc?expand=1')
  const push = readFileSync(log, 'utf8').trim().split('\n')
  assert.deepEqual(push.slice(-2), ['https://github.com/teammate/nightshift.git', `${commit}:refs/heads/${branch}`])
  assert.ok(!push.some(arg => arg.startsWith('--force')))
})
