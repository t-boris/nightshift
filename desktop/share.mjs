// The app looks like the site because it uses the site's own files. They are copied here before every build.
import { cpSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const web = fileURLToPath(new URL('../web/', import.meta.url))
const shared = fileURLToPath(new URL('ui/shared/', import.meta.url))

rmSync(shared, { recursive: true, force: true })
for (const name of ['style.css', 'appearance.js', 'themes.js', 'icons.js', 'backdrops', 'icons/app-192.png', 'NOTICES.txt']) {
  cpSync(web + name, shared + name, { recursive: true })
}
