// The site in the Docker image must load in a browser (BUG-019). The service can answer "ready" with the right revision
// while the page stays empty, because the allowlist of .dockerignore left out a module that the page imports. This
// walks what the page needs, the way `scripts/release.mjs verify` does over HTTP, and checks each file against the
// allowlist without Docker. The allowlist itself must stay one: what the image does not need stays out.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ALWAYS_SERVED, manifestAssets, moduleImports, pageAssets } from '../scripts/page-assets.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))

/** A .dockerignore pattern as a regular expression over a path: * stays inside one folder, ** crosses folders. */
const pattern = glob => new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  .replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '.*')}$`)

const rules = readFileSync(join(root, '.dockerignore'), 'utf8').split('\n').map(line => line.trim())
  .filter(line => line && !line.startsWith('#'))
  .map(line => ({ include: line.startsWith('!'), matches: pattern(line.replace(/^!/, '')) }))

/** The last rule that matches a path decides, as in Docker. */
const inImage = path => rules.reduce((included, rule) => rule.matches.test(path) ? rule.include : included, true)

test('the allowlist stays an allowlist', () => {
  for (const path of ['web/app.js', 'web/style.css', 'server/app.mjs', 'db/migrations/001_local_mvp.sql', 'shared/visual-diff.mjs']) {
    assert.equal(inImage(path), true, `${path} belongs in the image`)
  }
  for (const path of ['.env', 'test/helpers.mjs', 'executor/cli.mjs', 'desktop/src-tauri/Cargo.toml', 'web/notes.md', 'web/deep/other.js', 'tasks/todo.md']) {
    assert.equal(inImage(path), false, `${path} stays out of the image`)
  }
})

test('imports are followed into subfolders and parent folders, and only when they are local', () => {
  assert.deepEqual(moduleImports('/appearance.js', "import { createHost } from './backdrops/host.js'\nimport x from 'marked'\nimport('https://cdn.test/x.js')"),
    ['/backdrops/host.js'])
  assert.deepEqual(moduleImports('/markdown.js', "import { marked } from '../node_modules/marked/lib/marked.esm.js'"),
    ['/node_modules/marked/lib/marked.esm.js'])
  assert.deepEqual(moduleImports('/backdrops/host.js', "export * from '../themes.js'"), ['/themes.js'])
  assert.deepEqual(manifestAssets('{"icons":[{"src":"/icons/a.png"},{"src":"https://x.test/b.png"}]}'), ['/icons/a.png'])
})

test('every file the page needs is in the Docker image', () => {
  const production = Object.keys(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).dependencies)
  const wanted = [...new Set([...pageAssets(readFileSync(join(root, 'web/index.html'), 'utf8')), ...ALWAYS_SERVED])]
  const problems = []
  for (const path of wanted) {
    // The image installs the production dependencies itself (npm ci --omit=dev), so they are not part of the allowlist.
    const dependency = path.startsWith('/node_modules/') ? path.split('/')[2] : null
    const file = dependency ? `node_modules${path.slice('/node_modules'.length)}` : `web${path}`
    if (dependency && !production.includes(dependency)) problems.push(`${path}: ${dependency} is not a production dependency`)
    else if (!existsSync(join(root, file))) problems.push(`${path}: ${file} does not exist`)
    else if (!dependency && !inImage(file)) problems.push(`${path}: ${file} is not allowed into the image by .dockerignore`)
    if (!existsSync(join(root, file))) continue
    const source = path.endsWith('.js') || path.endsWith('.webmanifest') ? readFileSync(join(root, file), 'utf8') : ''
    const more = path.endsWith('.js') ? moduleImports(path, source) : path.endsWith('.webmanifest') ? manifestAssets(source) : []
    for (const next of more) if (!wanted.includes(next)) wanted.push(next)
  }
  assert.ok(wanted.length > 30, `the page graph was walked (${wanted.length} files)`)
  assert.deepEqual(problems, [])
})
