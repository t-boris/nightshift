// Relative document asset/link resolution inside a pinned Git tree.
// Ported from MarkView MarkView/Resources/Editor/js/markview-document-files.js
// at commit 1f99a29956f132d3f1acf76708c2b69495e5ac4f (MIT License, Copyright (c) 2026 Boris).
// Adapted for NightShift: resolves strictly within the pinned repository tree (never local file:// paths),
// rejecting path traversal escaping the root, protocol-relative URLs, and arbitrary schemes.

const SELF_CONTAINED = /^(?:#|[a-z][a-z0-9+.-]*:)/i
const TREE_ORIGIN = 'https://tree.invalid'

/**
 * Resolve a relative asset or document path written inside `docPath` (a repo-relative POSIX path like
 * `docs/guide/readme.md`) to a normalized repo-relative POSIX path inside the same Git tree.
 * Returns null if `ref` is external (http/https/data/blob/anchor/protocol-relative/file), empty,
 * invalid, or attempts to escape above the repository root (`..`).
 */
export function resolveRepoRelativePath (ref, docPath) {
  if (!ref || typeof ref !== 'string') return null
  const written = ref.trim()
  if (!written) return null
  if (written.startsWith('//')) return null
  if (SELF_CONTAINED.test(written)) return null
  if (written.includes('\0') || written.includes('\\')) return null

  const cleanDoc = normalizeRepoPath(docPath ?? '')
  const dir = cleanDoc && cleanDoc.includes('/') ? cleanDoc.slice(0, cleanDoc.lastIndexOf('/') + 1) : ''
  const rawPath = written.split(/[?#]/)[0]
  if (!rawPath) return null

  let decoded
  try { decoded = decodeURIComponent(rawPath) } catch { return null }
  if (decoded.includes('\0') || decoded.includes('\\')) return null

  const segments = (decoded.startsWith('/') ? decoded.slice(1) : dir + decoded).split('/')
  const out = []
  for (const seg of segments) {
    if (!seg || seg === '.') continue
    if (seg === '..') {
      if (!out.length) return null // Attempted traversal outside repository root!
      out.pop()
    } else {
      out.push(seg)
    }
  }
  return out.length ? out.join('/') : null
}

/** Normalize a repository-relative path and return null if invalid or escaping root. */
export function normalizeRepoPath (raw) {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.includes('\0') || trimmed.includes('\\') || trimmed.startsWith('/')) return null
  const out = []
  for (const part of trimmed.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') return null
    out.push(part)
  }
  return out.length ? out.join('/') : null
}

/**
 * MarkView-compatible pure URL resolver adapted to a custom URL builder `buildUrl(repoPath)`
 * (or scheme prefix). Keeps external URLs, anchors, data/blob URIs and protocol-relative URLs untouched (null).
 */
export function pictureURL (src, docPath, buildUrl) {
  const repoPath = resolveRepoRelativePath(src, docPath)
  if (!repoPath) return null
  if (typeof buildUrl === 'function') return buildUrl(repoPath)
  return `${TREE_ORIGIN}/${repoPath.split('/').map(encodeURIComponent).join('/')}`
}

/** Resolve every local candidate in a `srcset` attribute while preserving width/density descriptors. */
export function pictureSrcset (value, docPath, buildUrl) {
  if (!value || /data:/i.test(value)) return null
  let changed = false
  const candidates = String(value).split(',').map(candidate => {
    const parts = candidate.trim().split(/\s+/)
    const resolved = pictureURL(parts[0], docPath, buildUrl)
    if (!resolved) return candidate.trim()
    changed = true
    return [resolved, ...parts.slice(1)].join(' ')
  })
  return changed ? candidates.join(', ') : null
}

/** Whether a repo-relative path is excluded by NightShift's default workspace rules or secretFiles policy. */
export function isExcludedRepoPath (repoPath, secretFiles = []) {
  const clean = normalizeRepoPath(repoPath)
  if (!clean) return true
  const parts = clean.split('/')
  if (parts.some(p => p === '.git' || p === 'node_modules' || p === '.DS_Store')) return true
  const base = parts.at(-1).toLowerCase()
  if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example') || base.endsWith('.pem') || base.endsWith('.key')) {
    return true
  }
  const normalizedSecrets = (secretFiles ?? []).map(s => normalizeRepoPath(String(s))).filter(Boolean)
  for (const secret of normalizedSecrets) {
    if (clean === secret || clean.startsWith(secret + '/')) return true
  }
  return false
}
