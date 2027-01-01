// The app looks like the site and runs the same shared project workspace modules.
// Files are copied from `web/` (and marked ESM for Markdown) before every build.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const web = fileURLToPath(new URL('../web/', import.meta.url))
const ui = fileURLToPath(new URL('ui/', import.meta.url))
const shared = `${ui}shared/`

const SHARED_FILES = [
  'style.css', 'appearance.js', 'themes.js', 'icons.js', 'backdrops', 'icons/app-192.png', 'NOTICES.txt',
  'navigation.js', 'project-scope.js', 'workspace.js', 'projects.js', 'work.js', 'flow.js', 'usage.js',
  'spend.js', 'discovery.js', 'calendar.js', 'health.js', 'outage.js', 'roles.js', 'worker-settings.js',
  'xray.js', 'xray-projections.js', 'cockpit.js', 'qa.js', 'discussions.js',
  'files.js', 'deployments.js'
]

// On the site, markdown.js reaches marked through the server's /node_modules route. Tauri refuses a node_modules
// folder inside frontendDist, so the app carries marked as a vendor file and gets markdown.js with this one import
// pointing at it.
const SITE_MARKED = "'../node_modules/marked/lib/marked.esm.js'"
const APP_MARKED = "'./vendor/marked.esm.js'"

rmSync(shared, { recursive: true, force: true })
// An earlier revision generated ui/node_modules. A checkout that has built once keeps it, and it alone fails the build.
rmSync(`${ui}node_modules`, { recursive: true, force: true })
for (const name of SHARED_FILES) {
  cpSync(web + name, shared + name, { recursive: true })
}

const markdown = readFileSync(`${web}markdown.js`, 'utf8')
if (markdown.split(SITE_MARKED).length !== 2) {
  throw new Error(`web/markdown.js must import marked exactly once, as ${SITE_MARKED}. Update desktop/share.mjs with it.`)
}
writeFileSync(`${shared}markdown.js`, markdown.replace(SITE_MARKED, APP_MARKED))
mkdirSync(`${shared}vendor`, { recursive: true })
cpSync(`${root}node_modules/marked/lib/marked.esm.js`, `${shared}vendor/marked.esm.js`)
