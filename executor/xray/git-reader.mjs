// Safe, object-level Git reader for static X-Ray analysis (F49, F06/F23).
// Reads strictly from the Git object database at an exact commit SHA without touching the working tree,
// following symlinks or submodules, or executing repository hooks, filters or scripts.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { promisify } from 'node:util'

const run = promisify(execFile)
const SAFE = [
  '-c', 'core.hooksPath=/dev/null',
  '-c', 'core.fsmonitor=false',
  '-c', 'commit.gpgsign=false',
  '-c', 'core.quotepath=false',
  '-c', 'filter.lfs.smudge=',
  '-c', 'filter.lfs.process='
]

const SHA_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i
const NOISE_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'target', '.next', '.nuxt', '.svelte-kit',
  'vendor', '.venv', 'venv', '__pycache__', '.gradle', 'Pods', 'DerivedData', '.build', 'coverage'
])
const BINARY_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'icns', 'bmp', 'tiff', 'svgz',
  'pdf', 'zip', 'tar', 'gz', 'bz2', 'xz', '7z', 'jar', 'war', 'wasm',
  'mp3', 'mp4', 'mov', 'avi', 'wav', 'flac', 'ogg', 'webm', 'm4a',
  'ttf', 'otf', 'woff', 'woff2', 'eot', 'exe', 'dll', 'so', 'dylib', 'a', 'o', 'pyc', 'class', 'sqlite', 'db'
])
const LOCK_NAMES = new Set([
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'Cargo.lock', 'Package.resolved', 'Gemfile.lock', 'poetry.lock', 'go.sum'
])

export const DEFAULT_LIMITS = {
  maxFiles: 2000,
  maxFileBytes: 512 * 1024,
  maxTotalBytes: 24 * 1024 * 1024
}

export function sha256Text (text) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

export function normalizeLines (text) {
  const normalized = String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (!normalized) return []
  const lines = normalized.split('\n')
  if (lines.length > 1 && lines.at(-1) === '') lines.pop()
  return lines
}

async function gitRaw (cwd, args, { encoding = 'utf8', maxBuffer = 64 * 1024 * 1024 } = {}) {
  const { stdout } = await run('git', [...SAFE, '-C', cwd, ...args], { encoding, maxBuffer })
  return stdout
}

/** Reject any malformed or escaping relative path from a tree listing. */
export function isSafeTreePath (relPath) {
  if (typeof relPath !== 'string' || !relPath || relPath.startsWith('/') || relPath.includes('\0') || relPath.includes('\\')) {
    return false
  }
  const parts = relPath.split('/')
  return !parts.some(p => !p || p === '.' || p === '..')
}

function matchesSecret (relPath, secretFiles) {
  if (!secretFiles?.length) return false
  const norm = relPath.replace(/^\.?\//, '')
  for (const raw of secretFiles) {
    const rule = String(raw ?? '').trim().replace(/^\.?\//, '').replace(/\/+$/, '')
    if (!rule) continue
    if (norm === rule || norm.startsWith(rule + '/')) return true
  }
  return false
}

function isIgnoredTreePath (relPath) {
  const parts = relPath.split('/')
  for (let i = 0; i < parts.length - 1; i++) {
    if (NOISE_DIRS.has(parts[i])) return 'excluded_dir'
  }
  const base = parts.at(-1)
  if (LOCK_NAMES.has(base)) return 'lockfile'
  const dot = base.lastIndexOf('.')
  if (dot > 0 && BINARY_EXTS.has(base.slice(dot + 1).toLowerCase())) return 'binary_ext'
  return null
}

/** Verify that `sha` is an exact existing commit object in `repoPath`. */
export async function verifyCommit (repoPath, sha) {
  if (typeof sha !== 'string' || !SHA_RE.test(sha)) {
    throw new Error(`Invalid commit SHA: ${sha}`)
  }
  const kind = (await gitRaw(repoPath, ['cat-file', '-t', '--', sha]).catch(() => '')).trim()
  if (kind !== 'commit') {
    throw new Error(`Commit ${sha.slice(0, 12)} is not available in this local copy`)
  }
  return sha.toLowerCase()
}

/**
 * List and read bounded tracked blobs directly by Git object ID from commit `sha`.
 * Never touches the working tree, never follows symlinks (120000) or submodules (160000).
 */
export async function readTreeBlobs (repoPath, sha, {
  maxFiles = DEFAULT_LIMITS.maxFiles,
  maxFileBytes = DEFAULT_LIMITS.maxFileBytes,
  maxTotalBytes = DEFAULT_LIMITS.maxTotalBytes,
  secretFiles = []
} = {}) {
  const verifiedSha = await verifyCommit(repoPath, sha)
  const rawList = await gitRaw(repoPath, ['ls-tree', '-r', '-l', '-z', verifiedSha])
  const entries = rawList.split('\0').filter(Boolean)

  const files = new Map()
  const skipped = []
  let totalBytes = 0

  for (const entry of entries) {
    const tab = entry.indexOf('\t')
    if (tab < 0) continue
    const meta = entry.slice(0, tab).trim().split(/\s+/)
    const relPath = entry.slice(tab + 1)
    const mode = meta[0]
    const type = meta[1]
    const blobId = meta[2]
    const size = meta[3] === '-' ? 0 : Number(meta[3])

    if (!isSafeTreePath(relPath)) {
      skipped.push({ path: relPath.slice(0, 200), reason: 'unsafe_path' })
      continue
    }
    if (mode === '120000') {
      skipped.push({ path: relPath, reason: 'symlink' })
      continue
    }
    if (mode === '160000' || type === 'commit') {
      skipped.push({ path: relPath, reason: 'submodule' })
      continue
    }
    if (type !== 'blob') continue
    if (matchesSecret(relPath, secretFiles)) {
      skipped.push({ path: relPath, reason: 'secret_file' })
      continue
    }
    const ignored = isIgnoredTreePath(relPath)
    if (ignored) {
      skipped.push({ path: relPath, reason: ignored })
      continue
    }
    if (files.size >= maxFiles) {
      skipped.push({ path: relPath, reason: 'file_limit' })
      continue
    }
    if (size > maxFileBytes) {
      skipped.push({ path: relPath, reason: 'too_large', bytes: size })
      continue
    }
    if (totalBytes + size > maxTotalBytes) {
      skipped.push({ path: relPath, reason: 'total_size_limit', bytes: size })
      continue
    }

    const buf = await gitRaw(repoPath, ['cat-file', 'blob', blobId], { encoding: 'buffer' })
    // Reject binary payloads containing NUL bytes in the leading 8 KiB.
    if (buf.subarray(0, 8192).includes(0)) {
      skipped.push({ path: relPath, reason: 'binary_content' })
      continue
    }
    const text = buf.toString('utf8')
    const lines = normalizeLines(text)
    totalBytes += buf.length
    files.set(relPath, {
      path: relPath,
      blobId,
      bytes: buf.length,
      sha256: sha256Text(lines.join('\n')),
      text,
      lines
    })
  }

  return { sha: verifiedSha, files, skipped, totalBytes }
}

/** Read a single tracked blob at an exact commit SHA by object ID, checking tree path safety and secretFiles. */
export async function readBlobAtCommit (repoPath, sha, relPath, { secretFiles = [], maxFileBytes = DEFAULT_LIMITS.maxFileBytes } = {}) {
  const verifiedSha = await verifyCommit(repoPath, sha)
  if (!isSafeTreePath(relPath)) throw new Error('Invalid file path')
  if (matchesSecret(relPath, secretFiles)) throw new Error('File is excluded by project output policy')
  const listed = (await gitRaw(repoPath, ['ls-tree', '-l', '-z', verifiedSha, '--', relPath])).split('\0').filter(Boolean)[0]
  if (!listed) return null
  const tab = listed.indexOf('\t')
  const meta = listed.slice(0, tab).trim().split(/\s+/)
  const [mode, type, blobId, sizeStr] = meta
  if (mode === '120000' || mode === '160000' || type !== 'blob') return null
  const size = Number(sizeStr)
  if (size > maxFileBytes) return null
  const buf = await gitRaw(repoPath, ['cat-file', 'blob', blobId], { encoding: 'buffer' })
  if (buf.subarray(0, 8192).includes(0)) return null
  const text = buf.toString('utf8')
  const lines = normalizeLines(text)
  return { path: relPath, sha: verifiedSha, blobId, sha256: sha256Text(lines.join('\n')), text, lines }
}

/** Compute an exact object-level unified diff between two verified commit SHAs without touching the working tree. */
export async function readCommitDiff (repoPath, baseSha, headSha, { maxDiffBytes = 800 * 1024 } = {}) {
  const base = await verifyCommit(repoPath, baseSha)
  const head = await verifyCommit(repoPath, headSha)
  const range = `${base}..${head}`
  const [rawNames, rawDiff] = await Promise.all([
    gitRaw(repoPath, ['diff', '--name-status', '--no-renames', '--ignore-submodules=all', range]),
    gitRaw(repoPath, ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=all', '-U3', range])
  ])
  const files = rawNames.split('\n').filter(Boolean).map(line => {
    const [status, ...rest] = line.split('\t')
    return { status, path: rest.join('\t') }
  })
  return {
    baseSha: base,
    headSha: head,
    files,
    diffText: rawDiff.slice(0, maxDiffBytes),
    truncated: rawDiff.length > maxDiffBytes
  }
}
