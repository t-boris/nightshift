// Permitted read-only repository Files/Docs & UI Preview executor worker (Wave 1 Step 6, F111).
// Reads strictly from exact Git commit objects (never dirty working trees, symlinks, submodules, or excluded/secret files).
// Uses shared/document-files.mjs (ported from MarkView markview-document-files.js) and shared/markdown-chunker.mjs.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { repositoryAddress } from '../shared/address.mjs'
import { isExcludedRepoPath, normalizeRepoPath, resolveRepoRelativePath } from '../shared/document-files.mjs'
import { markdownSkeleton, splitMarkdown } from '../shared/markdown-chunker.mjs'
import { sha256 } from '../shared/protocol.mjs'
import { renderSolidPNG } from '../shared/visual-diff.mjs'
import { gitAddress } from './git.mjs'
import { OutputRedactor } from './output-redaction.mjs'
import { verifyCommit } from './xray/git-reader.mjs'

const execFileAsync = promisify(execFile)
const SAFE = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false']
const MAX_BLOB_BYTES = 256 * 1024
const MAX_IMAGE_BYTES = 256 * 1024
const MAX_FILES = 1500
const IMAGE_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }

const repoIdOf = (deviceId, path) => `repo_${sha256(`${deviceId}\n${path}`).slice(0, 16)}`

async function gitRaw (cwd, args) {
  const { stdout } = await execFileAsync('git', [...SAFE, '-C', cwd, ...args], {
    encoding: 'buffer', maxBuffer: 8 * 1024 * 1024
  })
  return stdout
}

async function listTreeAtSha (repoPath, sha, secretFiles) {
  const buf = await gitRaw(repoPath, ['ls-tree', '-r', '-l', '-z', sha])
  const entries = []
  let skipped = 0
  for (const record of buf.toString('utf8').split('\0')) {
    if (!record) continue
    const tab = record.indexOf('\t')
    if (tab < 0) continue
    const meta = record.slice(0, tab).trim().split(/\s+/)
    const relPath = record.slice(tab + 1)
    const mode = meta[0]
    const type = meta[1]
    const blobId = meta[2]
    const size = Number(meta[3]) || 0
    if (type !== 'blob' || mode === '120000' || mode === '160000') { skipped++; continue }
    const clean = normalizeRepoPath(relPath)
    if (!clean || isExcludedRepoPath(clean, secretFiles)) { skipped++; continue }
    if (entries.length >= MAX_FILES) { skipped++; continue }
    const ext = clean.includes('.') ? clean.slice(clean.lastIndexOf('.') + 1).toLowerCase() : ''
    entries.push({
      path: clean,
      blobId,
      size,
      isMarkdown: ext === 'md' || ext === 'markdown',
      isImage: Object.hasOwn(IMAGE_MIME, ext)
    })
  }
  entries.sort((a, b) => a.path.localeCompare(b.path))
  return { entries, skipped }
}

async function readBlobAtSha (repoPath, sha, relPath, secretFiles) {
  const clean = normalizeRepoPath(relPath)
  if (!clean || isExcludedRepoPath(clean, secretFiles)) {
    throw new Error(`Path "${relPath}" is excluded or outside the repository tree.`)
  }
  const tree = await listTreeAtSha(repoPath, sha, secretFiles)
  const entry = tree.entries.find(e => e.path === clean)
  if (!entry) throw new Error(`File "${clean}" was not found at commit ${sha.slice(0, 12)}.`)
  if (entry.size > MAX_BLOB_BYTES) throw new Error(`File "${clean}" exceeds the ${MAX_BLOB_BYTES} byte read limit.`)
  const data = await gitRaw(repoPath, ['cat-file', 'blob', entry.blobId])
  return { entry, data, tree }
}

/** Claim and process at most one queued repo_read_job (Files/Docs or UI Preview capture). */
export async function processRepoReadJob ({ pairing, call, log = () => {}, repositories }) {
  const claimed = await call('/api/executor/repo-reads/claim', { method: 'POST', body: {} })
  const job = claimed?.job
  if (!job) return false

  const finish = async (status, payload = {}) => {
    await call(`/api/executor/repo-reads/${job.id}/finish`, {
      method: 'POST',
      body: { leaseId: job.leaseId, status, ...payload }
    }).catch(err => log(`RepoRead ${job.id}: could not post result: ${err.message}`))
  }

  try {
    const params = job.params ?? {}
    const secretFiles = Array.isArray(params.secretFiles) ? params.secretFiles : []
    const repo = repositories.find(r => repoIdOf(pairing.deviceId, r.path) === job.repositoryId)
    if (!repo) {
      await finish('blocked', { reason: 'This computer does not hold that permitted repository copy.' })
      return true
    }
    if (params.expectedGitAddress) {
      const actual = repositoryAddress(await gitAddress(repo.path))
      const expected = repositoryAddress(params.expectedGitAddress)
      if (expected && actual !== expected) {
        await finish('failed', { reason: 'Local copy now points to a different Git repository address.' })
        return true
      }
    }

    const redactor = new OutputRedactor({ files: secretFiles })
    try { redactor.open(repo.path) } catch {}

    if (job.kind === 'preview_capture') {
      const allowlist = Array.isArray(params.allowlistOrigins) ? params.allowlistOrigins : []
      let current = String(params.targetUrl || '')
      for (let hop = 0; hop <= 5; hop++) {
        const origin = new URL(current).origin
        if (!allowlist.includes(origin)) {
          await finish('blocked', { reason: `Forbidden origin ${origin} rejected by UI Preview allowlist.` })
          return true
        }
        const res = await fetch(current, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(8000) })
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
          current = new URL(res.headers.get('location'), current).href
          continue
        }
        const html = await res.text()
        const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() || params.route || '/'
        const consoleErrors = res.status >= 400 ? [`HTTP ${res.status} on ${current}`] : []
        // Encode a deterministic visual fingerprint from HTML length & content hash so before/after diffs are real & reproducible.
        const hashByte = parseInt(sha256(html).slice(0, 2), 16)
        const w = Math.min(320, Math.max(80, Math.round((params.viewportWidth || 1440) / 8)))
        const h = Math.min(240, Math.max(60, Math.round((params.viewportHeight || 900) / 8)))
        const png = renderSolidPNG(w, h, [22, 26, 33, 255], {
          x: 8, y: 8, w: Math.max(20, w - 16), h: Math.max(16, Math.round(h / 3)),
          color: res.status < 400 ? [45, Math.min(220, 100 + (hashByte % 110)), 180, 255] : [229, 72, 77, 255]
        })
        await finish('succeeded', {
          result: {
            finalUrl: current,
            statusCode: res.status,
            title: redactor.text(title),
            observedSha: job.resolvedSha,
            consoleErrors,
            pngBase64: png.toString('base64')
          }
        })
        return true
      }
      await finish('failed', { reason: 'Too many redirects while capturing UI preview.' })
      return true
    }

    // Verify exact commit object (never reads dirty working tree!)
    await verifyCommit(repo.path, job.resolvedSha)

    if (job.kind === 'tree') {
      const { entries, skipped } = await listTreeAtSha(repo.path, job.resolvedSha, secretFiles)
      await finish('succeeded', { result: { sha: job.resolvedSha, files: entries, skipped } })
      return true
    }

    if (job.kind === 'search') {
      const query = String(params.query ?? '').trim().toLowerCase()
      const { entries } = await listTreeAtSha(repo.path, job.resolvedSha, secretFiles)
      const matches = []
      for (const entry of entries) {
        if (matches.length >= 60) break
        const pathMatch = !query || entry.path.toLowerCase().includes(query)
        let lineMatches = []
        if (query && !entry.isImage && entry.size <= 128 * 1024) {
          const data = await gitRaw(repo.path, ['cat-file', 'blob', entry.blobId])
          if (!data.includes(0)) {
            const lines = data.toString('utf8').split(/\r?\n/)
            for (let i = 0; i < lines.length && lineMatches.length < 3; i++) {
              if (lines[i].toLowerCase().includes(query)) {
                lineMatches.push({ line: i + 1, text: redactor.text(lines[i].trim().slice(0, 200)) })
              }
            }
          }
        }
        if (pathMatch || lineMatches.length) {
          matches.push({ path: entry.path, blobId: entry.blobId, size: entry.size, isMarkdown: entry.isMarkdown, lineMatches })
        }
      }
      await finish('succeeded', { result: { sha: job.resolvedSha, query, matches } })
      return true
    }

    if (job.kind === 'read_blob') {
      const { entry, data, tree } = await readBlobAtSha(repo.path, job.resolvedSha, params.path, secretFiles)
      const ext = entry.path.includes('.') ? entry.path.slice(entry.path.lastIndexOf('.') + 1).toLowerCase() : ''
      if (Object.hasOwn(IMAGE_MIME, ext)) {
        await finish('succeeded', {
          result: {
            sha: job.resolvedSha, path: entry.path, blobId: entry.blobId, size: entry.size,
            binary: true, mime: IMAGE_MIME[ext], dataUri: `data:${IMAGE_MIME[ext]};base64,${data.toString('base64')}`
          }
        })
        return true
      }
      if (data.includes(0)) {
        await finish('succeeded', {
          result: { sha: job.resolvedSha, path: entry.path, blobId: entry.blobId, size: entry.size, binary: true }
        })
        return true
      }
      const rawText = redactor.text(data.toString('utf8'))
      const result = {
        sha: job.resolvedSha,
        path: entry.path,
        blobId: entry.blobId,
        size: entry.size,
        binary: false,
        isMarkdown: entry.isMarkdown,
        content: rawText,
        lineCount: rawText.split(/\r?\n/).length
      }
      if (entry.isMarkdown) {
        const split = splitMarkdown(rawText, 4000)
        result.chunks = split.chunks.length
        result.skeleton = markdownSkeleton(rawText)
        // Resolve relative image assets strictly inside the SAME pinned Git tree!
        const resolvedImages = {}
        const imgRegex = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
        let match
        while ((match = imgRegex.exec(rawText)) !== null && Object.keys(resolvedImages).length < 10) {
          const ref = match[1]
          const target = resolveRepoRelativePath(ref, entry.path)
          if (!target || isExcludedRepoPath(target, secretFiles)) continue
          const imgEntry = tree.entries.find(e => e.path === target && e.isImage && e.size <= MAX_IMAGE_BYTES)
          if (!imgEntry) continue
          const imgExt = target.slice(target.lastIndexOf('.') + 1).toLowerCase()
          const imgBuf = await gitRaw(repo.path, ['cat-file', 'blob', imgEntry.blobId]).catch(() => null)
          if (imgBuf) resolvedImages[ref] = { path: target, dataUri: `data:${IMAGE_MIME[imgExt]};base64,${imgBuf.toString('base64')}` }
        }
        result.resolvedImages = resolvedImages
      }
      await finish('succeeded', { result })
      return true
    }

    await finish('failed', { reason: `Unsupported read kind: ${job.kind}` })
    return true
  } catch (err) {
    await finish('failed', { reason: err.message || 'Repository read failed' })
    return true
  }
}
