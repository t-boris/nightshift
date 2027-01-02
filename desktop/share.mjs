// The app looks like the site and runs the same shared project workspace modules.
// Files are copied from `web/` (and marked ESM for Markdown) before every build, and by the tests that need them.
//
// Any number of these can run at once (two shards of tests, a build while a test runs). The folder ui/shared is never
// removed, a file that did not change is never written again, and a file that did is put in place by a rename, so a
// reader sees the old file or the new one, never a missing or half written one.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const web = fileURLToPath(new URL('../web/', import.meta.url))
const desktop = fileURLToPath(new URL('./', import.meta.url))
const ui = `${desktop}ui/`
const shared = `${ui}shared/`

const SHARED_FILES = [
  'style.css', 'appearance.js', 'themes.js', 'icons.js', 'backdrops', 'icons/app-192.png', 'NOTICES.txt',
  'layout.js', 'navigation.js', 'project-scope.js', 'workspace.js', 'projects.js', 'work.js', 'flow.js', 'usage.js',
  'spend.js', 'discovery.js', 'calendar.js', 'health.js', 'outage.js', 'pace.js', 'roles.js', 'worker-settings.js',
  'xray.js', 'xray-projections.js', 'cockpit.js', 'qa.js', 'discussions.js',
  'files.js', 'deployments.js'
]

// On the site, markdown.js reaches marked through the server's /node_modules route. Tauri refuses a node_modules
// folder inside frontendDist, so the app carries marked as a vendor file and gets markdown.js with this one import
// pointing at it.
const SITE_MARKED = "'../node_modules/marked/lib/marked.esm.js'"
const APP_MARKED = "'./vendor/marked.esm.js'"

/** Every file that belongs in ui/shared, as its path inside the folder and its bytes. */
function wanted () {
  const files = new Map()
  const add = (from, name) => {
    if (statSync(from).isDirectory()) {
      for (const entry of readdirSync(from)) add(`${from}/${entry}`, `${name}/${entry}`)
    } else files.set(name, readFileSync(from))
  }
  for (const name of SHARED_FILES) add(web + name, name)

  const markdown = readFileSync(`${web}markdown.js`, 'utf8')
  if (markdown.split(SITE_MARKED).length !== 2) {
    throw new Error(`web/markdown.js must import marked exactly once, as ${SITE_MARKED}. Update desktop/share.mjs with it.`)
  }
  files.set('markdown.js', Buffer.from(markdown.replace(SITE_MARKED, APP_MARKED)))
  files.set('vendor/marked.esm.js', readFileSync(`${root}node_modules/marked/lib/marked.esm.js`))
  return files
}

/**
 * Removes what is in the folder and is not wanted. A folder that holds a wanted file, or will, is never removed, even
 * while it is still empty, because another build may be about to put a file in it.
 */
function prune (directory, names, folders, prefix = '') {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`
    const name = `${prefix}${entry.name}`
    if (entry.isDirectory()) {
      if (folders.has(name)) prune(path, names, folders, `${name}/`)
      else rmSync(path, { recursive: true, force: true })
    } else if (!names.has(name)) rmSync(path, { force: true })
  }
}

// An earlier revision generated ui/node_modules. A checkout that has built once keeps it, and it alone fails the build.
rmSync(`${ui}node_modules`, { recursive: true, force: true })

const files = wanted()
mkdirSync(shared, { recursive: true })
// New files are made next to the app, not inside it: a crash leaves nothing in ui that Tauri would bundle.
const staging = mkdtempSync(`${desktop}.share-`)
try {
  let count = 0
  for (const [name, bytes] of files) {
    const target = shared + name
    if (existsSync(target) && readFileSync(target).equals(bytes)) continue
    mkdirSync(dirname(target), { recursive: true })
    const made = `${staging}/${count++}`
    writeFileSync(made, bytes)
    renameSync(made, target)
  }
  const names = new Set(files.keys())
  const folders = new Set([...names].flatMap(name => name.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'))))
  prune(shared, names, folders)
} finally {
  rmSync(staging, { recursive: true, force: true })
}
