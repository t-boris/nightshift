// The Mac app is built from desktop/ui. Tauri refuses a node_modules folder there (BUG-018), and the shared modules
// must find every file they import in the layout that desktop/share.mjs makes. Neither needs Rust to be seen, so
// both are checked here instead of only by `tauri build`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const ui = join(root, 'desktop/ui')

function share () {
  const result = spawnSync(process.execPath, ['desktop/share.mjs'], { cwd: root, encoding: 'utf8' })
  assert.equal(result.status, 0, `desktop/share.mjs failed:\n${result.stdout}${result.stderr}`)
}

/** Every file under a directory, and every directory's path, as paths relative to it. */
function walk (directory) {
  const files = []
  const directories = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      directories.push(path)
      const inner = walk(path)
      files.push(...inner.files)
      directories.push(...inner.directories)
    } else files.push(path)
  }
  return { files, directories }
}

const digest = files => Object.fromEntries(files.map(file =>
  [relative(ui, file), createHash('sha256').update(readFileSync(file)).digest('hex')]))

test('a node_modules folder left by an earlier build is removed and none is made again', () => {
  const stale = join(ui, 'node_modules/marked/lib')
  mkdirSync(stale, { recursive: true })
  writeFileSync(join(stale, 'marked.esm.js'), '// left by the revision that copied marked here\n')
  share()
  const named = walk(ui).directories.filter(path => path.split('/').includes('node_modules'))
  assert.deepEqual(named.map(path => relative(ui, path)), [], 'Tauri fails the build on a node_modules folder in frontendDist')
})

test('every relative import of the app resolves to a file inside desktop/ui', () => {
  share()
  const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.{1,2}\/[^'"]+)['"]/g
  const missing = []
  const scripts = walk(ui).files.filter(file => file.endsWith('.js'))
  assert.ok(scripts.length > 20, 'the shared modules were copied next to the app scripts')
  for (const file of scripts) {
    for (const [, specifier] of readFileSync(file, 'utf8').matchAll(SPECIFIER)) {
      const target = resolve(dirname(file), specifier)
      if (!target.startsWith(`${ui}/`)) missing.push(`${relative(ui, file)} imports ${specifier}, outside desktop/ui`)
      else if (!existsSync(target)) missing.push(`${relative(ui, file)} imports ${specifier}, which is not there`)
    }
  }
  assert.deepEqual(missing, [])
})

test('the app shows Markdown through the marked it carries', async () => {
  share()
  const { markdown } = await import(pathToFileURL(join(ui, 'shared/markdown.js')).href)
  const el = (tag, props = {}, ...children) => ({ tag, props, children: children.flat(Infinity) })
  const tags = nodes => [nodes].flat(Infinity).flatMap(node =>
    typeof node === 'object' && node ? [node.tag, ...tags(node.children)] : [])
  const nodes = markdown(el, '# Title\n\n**bold** and `code`\n\n- one\n- two\n\n[site](https://example.com)')
  assert.deepEqual([...new Set(tags(nodes))].sort(), ['a', 'code', 'h1', 'li', 'p', 'strong', 'ul'])
  const link = JSON.stringify(nodes).match(/"href":"([^"]+)"/)
  assert.equal(link?.[1], 'https://example.com/')
})

test('building again gives the same files', () => {
  share()
  const first = digest(walk(ui).files)
  share()
  assert.deepEqual(digest(walk(ui).files), first)
})
