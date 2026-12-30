// The folder of a call on this computer, and what the assistant of the call leaves in it. Pictures, pages and notes
// (see shared/call-files.mjs) are sent to the call on the site; everything else stays here.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { extensionOf, FILE_LIMIT, FILE_NAME, MIME } from '../shared/call-files.mjs'
import { projectFolderOf } from '../shared/address.mjs'
import { readJson, writeJson } from './state.mjs'
import { projectDirectory } from './workspace.mjs'

const registryFile = home => join(home, 'call-folders.json')
/** A folder is looked at for a week after the assistant last worked there. */
const WEEK_MS = 7 * 24 * 3600 * 1000
/** A file that changed a moment ago may still be written. */
const SETTLE_MS = 1500

/** The folder an assistant of a call works in: `calls/<call>` inside the project's folder, or inside the concierge's own. */
export function callDirectory (home, call, conciergeFolder) {
  const base = call.folder ? projectDirectory(home, call.folder) : conciergeFolder
  const directory = join(base, 'calls', `${projectFolderOf(call.title, 'call')}-${String(call.id).replace(/[^A-Za-z0-9]/g, '').slice(-6)}`)
  mkdirSync(directory, { recursive: true })
  const registry = readJson(registryFile(home), {})
  writeJson(registryFile(home), { ...registry, [call.id]: { ...registry[call.id], directory, at: new Date().toISOString() } })
  return directory
}

/** What there is to send from a folder: its own files of the kept kinds that changed since they were sent. */
function pending (directory, uploaded) {
  const now = Date.now()
  return readdirSync(directory, { withFileTypes: true }).filter(entry => entry.isFile() && FILE_NAME.test(entry.name) && MIME[extensionOf(entry.name)])
    .map(entry => ({ name: entry.name, stat: statSync(join(directory, entry.name)) }))
    .filter(({ name, stat }) => stat.size > 0 && stat.size <= FILE_LIMIT && now - stat.mtimeMs >= SETTLE_MS && uploaded?.[name] !== `${stat.mtimeMs}:${stat.size}`)
}

/** Send what the assistants of the calls on this computer have made. A failure is tried again at the next look. */
export async function syncCallFiles (home, call, { log }) {
  const registry = readJson(registryFile(home), {})
  let changed = false
  for (const [id, entry] of Object.entries(registry)) {
    if (!existsSync(entry.directory) || Date.now() - Date.parse(entry.at) > WEEK_MS) { delete registry[id]; changed = true; continue }
    for (const { name, stat } of pending(entry.directory, entry.uploaded)) {
      const signature = `${stat.mtimeMs}:${stat.size}`
      try {
        await call(`/api/executor/calls/${id}/files`, { body: { name, base64: readFileSync(join(entry.directory, name)).toString('base64') }, timeoutMs: 20000 })
      } catch (error) {
        // The call is gone: nothing more is sent for it. A file the service refuses is not sent again until it changes.
        if (error.status === 404) { delete registry[id]; changed = true; break }
        if (error.status !== 400 && error.status !== 409) { log(`A file of a call could not be sent: ${error.message}`); continue }
        log(`A file of a call was refused: ${error.message}`)
      }
      entry.uploaded = { ...entry.uploaded, [name]: signature }
      changed = true
    }
  }
  if (changed) writeJson(registryFile(home), registry)
}
