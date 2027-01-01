// The Mac app is built from desktop/ui. Tauri refuses a node_modules folder there (BUG-018), and the shared modules
// must find every file they import in the layout that desktop/share.mjs makes. Neither needs Rust to be seen, so
// both are checked here instead of only by `tauri build`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { prepareDesktopUi } from './dom-harness.mjs'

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

test('builds that run at the same time never make the folder disappear or stay half made (BUG-021)', async () => {
  share()
  const reference = digest(walk(ui).files)
  const needed = ['shared/navigation.js', 'shared/workspace.js', 'shared/markdown.js', 'shared/vendor/marked.esm.js', 'shared/backdrops']
  let running = 0
  let missing = 0
  const failures = []
  const finished = Array.from({ length: 8 }, () => new Promise(resolve => {
    running++
    const child = spawn(process.execPath, ['desktop/share.mjs'], { cwd: root })
    let output = ''
    child.stdout.on('data', chunk => { output += chunk })
    child.stderr.on('data', chunk => { output += chunk })
    child.on('close', code => { running--; if (code !== 0) failures.push(output); resolve() })
  }))
  // A module that is imported while another build runs must always be there: the folder existed before they started.
  while (running > 0) {
    if (needed.some(name => !existsSync(join(ui, name)))) missing++
    await new Promise(resolve => setImmediate(resolve))
  }
  await Promise.all(finished)
  assert.deepEqual(failures, [], 'every build of the group succeeds')
  assert.equal(missing, 0, 'a file the app imports was missing while builds ran')
  assert.deepEqual(digest(walk(ui).files), reference, 'the result is the same as after one build')
})

test('a checkout that never built the app gets desktop/ui/shared from the test harness (BUG-021)', () => {
  rmSync(join(ui, 'shared'), { recursive: true, force: true })
  assert.equal(existsSync(join(ui, 'shared')), false)
  prepareDesktopUi()
  for (const name of ['shared/navigation.js', 'shared/workspace.js', 'shared/markdown.js', 'shared/vendor/marked.esm.js']) {
    assert.ok(existsSync(join(ui, name)), `${name} is there for workspace-host.js to import`)
  }
})

test('a build removes what the app no longer shares and keeps a file that did not change', () => {
  share()
  const kept = join(ui, 'shared/navigation.js')
  const before = statSync(kept).ino
  writeFileSync(join(ui, 'shared/left-by-an-older-revision.js'), '// not in the list\n')
  mkdirSync(join(ui, 'shared/left-dir'), { recursive: true })
  writeFileSync(join(ui, 'shared/left-dir/file.js'), '// not in the list\n')
  share()
  assert.equal(existsSync(join(ui, 'shared/left-by-an-older-revision.js')), false)
  assert.equal(existsSync(join(ui, 'shared/left-dir')), false)
  assert.equal(statSync(kept).ino, before, 'an unchanged file is not written again, so a reader never sees it replaced')
})
