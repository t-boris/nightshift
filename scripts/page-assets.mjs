// The files a page needs from its own server: what the HTML loads, what those modules import, what the manifest names.
// Only local resources count: a relative import, or a path on the same origin. Bare and remote specifiers are not followed.

const ASSET = /(?:src|href)="(\/[^"#?]+\.(?:js|css|png|svg|ico|webmanifest|woff2?))"/g
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.{1,2}\/[^'"?#]+)['"]/g

/** The licence notice is served next to the icons and themes that name it, though no page links to it. */
export const ALWAYS_SERVED = ['/NOTICES.txt']

/** Paths on this origin that the HTML loads. */
export const pageAssets = html => [...new Set([...html.matchAll(ASSET)].map(match => match[1]))]

/** Paths on this origin that the module served at `path` imports. Subfolders and parent folders are followed. */
export const moduleImports = (path, source) =>
  [...new Set([...source.matchAll(IMPORT)].map(([, specifier]) => new URL(specifier, `http://origin${path}`).pathname))]

/** Paths on this origin that a web app manifest names, its icons. */
export const manifestAssets = text =>
  (JSON.parse(text).icons ?? []).map(icon => icon.src).filter(src => typeof src === 'string' && src.startsWith('/'))
