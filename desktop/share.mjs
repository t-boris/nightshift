// The app looks like the site and runs the same shared project workspace modules.
// Files are copied from `web/` (and marked ESM for Markdown) before every build.
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const web = fileURLToPath(new URL('../web/', import.meta.url))
const shared = fileURLToPath(new URL('ui/shared/', import.meta.url))
const uiMarked = fileURLToPath(new URL('ui/node_modules/marked/lib/marked.esm.js', import.meta.url))

const SHARED_FILES = [
  'style.css', 'appearance.js', 'themes.js', 'icons.js', 'backdrops', 'icons/app-192.png', 'NOTICES.txt',
  'navigation.js', 'project-scope.js', 'workspace.js', 'projects.js', 'work.js', 'flow.js', 'usage.js',
  'spend.js', 'discovery.js', 'calendar.js', 'health.js', 'outage.js', 'roles.js', 'worker-settings.js',
  'markdown.js', 'xray.js', 'xray-projections.js', 'cockpit.js', 'qa.js', 'discussions.js',
  'files.js', 'deployments.js'
]

rmSync(shared, { recursive: true, force: true })
for (const name of SHARED_FILES) {
  cpSync(web + name, shared + name, { recursive: true })
}

mkdirSync(dirname(uiMarked), { recursive: true })
cpSync(`${root}node_modules/marked/lib/marked.esm.js`, uiMarked)
