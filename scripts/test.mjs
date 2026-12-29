// Run the test suite against a throwaway PostgreSQL container, removed afterwards.
import { execFileSync, spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'

const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim()
const external = process.env.NIGHTSHIFT_TEST_DATABASE_URL
let container

try {
  if (!external) {
    container = docker('run', '-d', '--rm', '-e', 'POSTGRES_PASSWORD=test-only', '-p', '127.0.0.1::5432', 'postgres:18-alpine')
    for (let attempt = 0; ; attempt++) {
      // TCP readiness: the image starts a socket-only server first while it initializes.
      if (spawnSync('docker', ['exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']).status === 0) break
      if (attempt > 100) throw new Error('PostgreSQL did not become ready')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200)
    }
  }
  const url = external ?? `postgres://postgres:test-only@${docker('port', container, '5432/tcp').split('\n')[0]}/postgres`
  const only = process.argv.slice(2)
  const files = only.length ? only : readdirSync('test').filter(n => n.endsWith('.test.mjs')).map(n => `test/${n}`)
  const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...files], {
    stdio: 'inherit', env: { ...process.env, NIGHTSHIFT_TEST_DATABASE_URL: url }
  })
  process.exitCode = result.status ?? 1
} finally {
  if (container) docker('rm', '-f', '-v', container)
}
