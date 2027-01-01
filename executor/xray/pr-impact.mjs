// Deterministic PR Workflow Impact Analyzer, Citation Verifier, Myers Line Mapper & Static Dependency Tracer.
// Ported from MarkView @1f99a29956f132d3f1acf76708c2b69495e5ac4f:
//   UnifiedDiffParser.swift, LineRangeMapper.swift, PRWorkflowCitationVerifier.swift,
//   PRWorkflowDirectAnalyzer.swift, StaticDependencyTracer.swift, PRWorkflowImpactAnalyzer.swift
//   (MIT License, Copyright (c) 2026 Boris).
import { normalizeLines, sha256Text } from './git-reader.mjs'
import { extractImports, extractSymbols, extractUsageSites, languageForPath } from './lexer.mjs'
import { analyzeSnapshot } from './index.mjs'

// ---------------------------------------------------------------------------
// 1. Unified Diff Parser (UnifiedDiffParser.swift)
// ---------------------------------------------------------------------------

export function parseUnifiedDiff (diffText) {
  const lines = String(diffText ?? '').replace(/\r\n/g, '\n').split('\n')
  const files = []
  let current = null
  let hunk = null
  let oldLine = 0
  let newLine = 0

  const stripPrefix = p => p.replace(/^[ab]\//, '')

  for (const raw of lines) {
    if (raw.startsWith('diff --git ')) {
      const m = /^diff --git a\/(.+) b\/(.+)$/.exec(raw)
      current = {
        oldPath: m ? m[1] : null,
        newPath: m ? m[2] : null,
        deleted: false,
        added: false,
        hunks: [],
        changedBaseLines: new Set(),
        changedHeadLines: new Set(),
        additions: 0,
        deletions: 0
      }
      files.push(current)
      hunk = null
      continue
    }
    if (!current) continue
    if (raw.startsWith('--- ')) {
      const p = raw.slice(4).trim()
      if (p === '/dev/null') current.added = true
      else current.oldPath = stripPrefix(p)
      continue
    }
    if (raw.startsWith('+++ ')) {
      const p = raw.slice(4).trim()
      if (p === '/dev/null') current.deleted = true
      else current.newPath = stripPrefix(p)
      continue
    }
    const hm = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(raw)
    if (hm) {
      oldLine = Number(hm[1])
      newLine = Number(hm[3])
      hunk = {
        header: `@@ -${hm[1]}${hm[2] !== undefined ? ',' + hm[2] : ''} +${hm[3]}${hm[4] !== undefined ? ',' + hm[4] : ''} @@`,
        oldStart: oldLine,
        oldCount: hm[2] !== undefined ? Number(hm[2]) : 1,
        newStart: newLine,
        newCount: hm[4] !== undefined ? Number(hm[4]) : 1,
        changes: []
      }
      current.hunks.push(hunk)
      continue
    }
    if (!hunk) continue
    if (raw.startsWith('+') && !raw.startsWith('+++')) {
      current.additions++
      current.changedHeadLines.add(newLine)
      hunk.changes.push({ type: 'add', headLine: newLine, baseAnchor: Math.max(0, oldLine - 1), text: raw.slice(1) })
      newLine++
    } else if (raw.startsWith('-') && !raw.startsWith('---')) {
      current.deletions++
      current.changedBaseLines.add(oldLine)
      hunk.changes.push({ type: 'del', baseLine: oldLine, headAnchor: Math.max(0, newLine - 1), text: raw.slice(1) })
      oldLine++
    } else if (raw.startsWith(' ')) {
      oldLine++
      newLine++
    }
  }

  return files.map(f => ({
    ...f,
    path: f.deleted ? f.oldPath : (f.newPath ?? f.oldPath)
  }))
}

// ---------------------------------------------------------------------------
// 2. Deterministic Myers O(ND) Line Range Mapper (LineRangeMapper.swift)
// ---------------------------------------------------------------------------

/** Compute 1-based origin -> target line correspondence using Myers O(ND) shortest edit script. */
function myersCorrespondence (origin, target, { maxD = 2000 } = {}) {
  const n = origin.length
  const m = target.length
  if (!n || !m) return new Map()
  const max = Math.min(n + m, maxD)
  const offset = max
  const v = new Int32Array(2 * max + 1)
  const trace = []

  let foundD = -1
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice())
    for (let k = -d; k <= d; k += 2) {
      let x
      if (k === -d || (k !== d && v[k - 1 + offset] < v[k + 1 + offset])) {
        x = v[k + 1 + offset]
      } else {
        x = v[k - 1 + offset] + 1
      }
      let y = x - k
      while (x < n && y < m && origin[x] === target[y]) { x++; y++ }
      v[k + offset] = x
      if (x >= n && y >= m) { foundD = d; break }
    }
    if (foundD >= 0) break
  }
  if (foundD < 0) return null

  const map = new Map()
  let x = n
  let y = m
  for (let d = foundD; d > 0; d--) {
    const prev = trace[d]
    const k = x - y
    const prevK = (k === -d || (k !== d && prev[k - 1 + offset] < prev[k + 1 + offset])) ? k + 1 : k - 1
    const prevX = prev[prevK + offset]
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) {
      map.set(x, y)
      x--
      y--
    }
    x = prevX
    y = prevY
  }
  while (x > 0 && y > 0) {
    map.set(x, y)
    x--
    y--
  }
  return map
}

function evaluateLineEvidence (range, originLines, targetLines, correspondence, comparison) {
  const [start, end] = range
  const nonBlank = []
  const matched = []
  for (let l = start; l <= end; l++) {
    const isNonBlank = originLines[l - 1].trim().length > 0
    if (isNonBlank) nonBlank.push(l)
    const mapped = correspondence.get(l)
    if (mapped !== undefined && isNonBlank) matched.push({ origin: l, target: mapped })
  }
  if (!nonBlank.length || !matched.length) return null
  const fraction = matched.length / nonBlank.length
  if (comparison === 'ignoringIndentation' && fraction < 1.0) return null
  if (comparison === 'exact' && fraction < 0.75) return null

  const targetStart = matched[0].target
  const targetEnd = matched.at(-1).target
  if (targetEnd < targetStart) return null
  const originSpan = end - start + 1
  const targetSpan = targetEnd - targetStart + 1
  // Reject wildly scattered matches that lost structural cohesion
  if (targetSpan > Math.max(originSpan * 2 + 4, originSpan + 12)) return null

  const shift = matched[0].target - matched[0].origin
  const exactBlockMove = matched.length === nonBlank.length && matched.every(m => m.target - m.origin === shift)
  const finalStart = exactBlockMove ? Math.max(1, start + shift) : targetStart
  const finalEnd = exactBlockMove ? Math.min(targetLines.length, end + shift) : targetEnd
  if (finalStart > finalEnd) return null
  return { range: [finalStart, finalEnd], exactBlockMove, matchedFraction: fraction }
}

/** Reliably map a 1-based [start, end] line range from originLines to targetLines, or null if unreliable. */
export function mapLineRange (range, originLines, targetLines) {
  const [start, end] = range
  if (!originLines?.length || !targetLines?.length || start < 1 || end < start || end > originLines.length) return null
  if (originLines.length === targetLines.length && originLines.every((l, i) => l === targetLines[i])) {
    return { range: [start, end], exactBlockMove: true, matchedFraction: 1.0 }
  }
  const exactMap = myersCorrespondence(originLines, targetLines)
  if (exactMap) {
    const exact = evaluateLineEvidence(range, originLines, targetLines, exactMap, 'exact')
    if (exact) return exact
  }
  const trimmedOrigin = originLines.map(l => l.trim())
  const trimmedTarget = targetLines.map(l => l.trim())
  const trimmedMap = myersCorrespondence(trimmedOrigin, trimmedTarget)
  if (!trimmedMap) return null
  return evaluateLineEvidence(range, originLines, targetLines, trimmedMap, 'ignoringIndentation')
}

// ---------------------------------------------------------------------------
// 3. Revision-Verified Citation Checker (PRWorkflowCitationVerifier.swift)
// ---------------------------------------------------------------------------

export function makeRevisionFile (path, text, blobId = null) {
  const lines = normalizeLines(text)
  return { path, blobId, text, lines, sha256: sha256Text(lines.join('\n')) }
}

function matchesExact (content, hash, [start, end]) {
  return Boolean(content && content.sha256 === hash && start >= 1 && end <= content.lines.length)
}

export function verifyCitation (cited, revisions) {
  const unverified = reason => ({
    verification: 'unverified', isStale: true, evidenceNote: reason,
    baseRange: null, headRange: null, gapReason: reason, staleReason: reason
  })
  if (!revisions || (!Object.keys(revisions.base ?? {}).length && !Object.keys(revisions.head ?? {}).length)) {
    return unverified('PR base and head revisions are unavailable (patch-only diff).')
  }
  const { source, savedHash, basePath, headPath } = cited
  if (!source || source.line < 1 || source.endLine < source.line) {
    return unverified(`Saved workflow citation has an invalid line range (${source?.line}-${source?.endLine}).`)
  }
  if (!savedHash) {
    return unverified('Saved workflow citation has no source hash for verification.')
  }

  const savedRange = [source.line, source.endLine]
  const base = basePath ? revisions.base?.[basePath] : null
  const head = headPath ? revisions.head?.[headPath] : null
  const baseExact = matchesExact(base, savedHash, savedRange)
  const headExact = matchesExact(head, savedHash, savedRange)

  const mapBetween = (origin, target) => (origin && target ? mapLineRange(savedRange, origin.lines, target.lines)?.range ?? null : null)

  if (baseExact && headExact) {
    return { verification: 'verified_both', isStale: false, evidenceNote: null, baseRange: savedRange, headRange: savedRange, gapReason: null, staleReason: null }
  }
  if (baseExact && !headExact) {
    const note = !head ? 'Verified against PR base; file deleted in PR head.' : 'Verified against PR base; file changed in PR head.'
    const isStale = !head || head.sha256 !== savedHash
    return {
      verification: 'verified_base', isStale, evidenceNote: note,
      baseRange: savedRange, headRange: mapBetween(base, head), gapReason: null, staleReason: isStale ? note : null
    }
  }
  if (!baseExact && headExact) {
    return {
      verification: 'verified_head', isStale: false, evidenceNote: null,
      baseRange: mapBetween(head, base), headRange: savedRange, gapReason: null, staleReason: null
    }
  }

  // Neither base nor head matches saved hash verbatim: check originByPathAndHash
  let origin = null
  for (const p of [source.path, basePath, headPath].filter(Boolean)) {
    const cand = revisions.originByPathAndHash?.[p]?.[savedHash]
    if (matchesExact(cand, savedHash, savedRange)) { origin = cand; break }
  }
  if (!origin) {
    return unverified('Saved source file hash does not match PR base or head and original revision is unavailable.')
  }

  const mappedBase = mapBetween(origin, base)
  const mappedHead = mapBetween(origin, head)
  if (mappedBase) {
    const note = 'Stale source evidence: reliably mapped from saved revision to PR base across line movement.'
    return { verification: 'mapped_base', isStale: true, evidenceNote: note, baseRange: mappedBase, headRange: mappedHead, gapReason: null, staleReason: note }
  }
  if (mappedHead) {
    const note = 'Stale source evidence: reliably mapped from saved revision to PR head across line movement.'
    return { verification: 'mapped_head', isStale: true, evidenceNote: note, baseRange: null, headRange: mappedHead, gapReason: null, staleReason: note }
  }
  return unverified('Saved source range could not be reliably mapped to PR base or head after code changes.')
}

// ---------------------------------------------------------------------------
// 4. Direct Overlap Analyzer (PRWorkflowDirectAnalyzer.swift)
// ---------------------------------------------------------------------------

function directDiffOverlap (diffFile, verification) {
  if (!diffFile) return null
  const headRange = verification.headRange
  const baseRange = verification.baseRange
  const inRange = (line, range) => Boolean(range && line >= range[0] && line <= range[1])

  // Check additions in headRange or deletions in baseRange or interior deletions inside headRange
  for (const hunk of diffFile.hunks) {
    const addedInRange = []
    const deletedInBase = []
    const interiorDel = []
    for (const ch of hunk.changes) {
      if (ch.type === 'add' && inRange(ch.headLine, headRange)) addedInRange.push(ch.headLine)
      if (ch.type === 'del') {
        if (inRange(ch.baseLine, baseRange)) deletedInBase.push(ch)
        else if (headRange && ch.headAnchor >= headRange[0] && ch.headAnchor < headRange[1]) {
          interiorDel.push(ch)
        }
      }
    }
    if (addedInRange.length) {
      const first = addedInRange[0]
      const last = addedInRange.at(-1)
      return {
        path: diffFile.path, line: first, endLine: last,
        baseLine: baseRange ? baseRange[0] : null, baseEndLine: baseRange ? baseRange[1] : null,
        hunkHeader: hunk.header, deleted: diffFile.deleted
      }
    }
    if (deletedInBase.length) {
      const first = deletedInBase[0]
      const last = deletedInBase.at(-1)
      const headLine = headRange ? Math.min(headRange[1], Math.max(headRange[0], first.headAnchor || headRange[0])) : first.baseLine
      return {
        path: diffFile.path,
        line: diffFile.deleted ? first.baseLine : headLine,
        endLine: diffFile.deleted ? last.baseLine : headLine,
        baseLine: first.baseLine,
        baseEndLine: last.baseLine,
        hunkHeader: hunk.header,
        deleted: diffFile.deleted
      }
    }
    if (interiorDel.length) {
      const first = interiorDel[0]
      const last = interiorDel.at(-1)
      return {
        path: diffFile.path,
        line: first.headAnchor,
        endLine: first.headAnchor,
        baseLine: first.baseLine,
        baseEndLine: last.baseLine,
        hunkHeader: hunk.header,
        deleted: diffFile.deleted
      }
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// 5. Static Dependency Tracer for Indirect Chains (StaticDependencyTracer.swift)
// ---------------------------------------------------------------------------

function buildRevisionSymbolGraph (revisionFiles) {
  const files = new Map()
  const byName = new Map()
  const byQualified = new Map()
  const allPaths = Object.keys(revisionFiles ?? {}).sort()

  for (const path of allPaths) {
    const content = revisionFiles[path]
    const language = languageForPath(path)
    const parsed = extractSymbols(path, content.text, language)
    const { imports } = extractImports(path, content.text, language)
    const usage = extractUsageSites(path, parsed.stripped, parsed.codeLines, parsed.symbols, language)
    files.set(path, { ...parsed, language, imports, ...usage, blobId: content.blobId ?? null })
    for (const sym of parsed.symbols) {
      const nList = byName.get(sym.name) ?? []
      nList.push(sym)
      byName.set(sym.name, nList)
      const qList = byQualified.get(sym.qualifiedName) ?? []
      qList.push(sym)
      byQualified.set(sym.qualifiedName, qList)
    }
  }

  // Resolve import file paths within this revision
  const fileSet = new Set(allPaths)
  const resolveImport = (fromPath, specifier, language) => {
    const dir = fromPath.includes('/') ? fromPath.slice(0, fromPath.lastIndexOf('/')) : ''
    if (language === 'javascript' || language === 'typescript') {
      if (!specifier.startsWith('./') && !specifier.startsWith('../')) return null
      const parts = (dir ? `${dir}/${specifier}` : specifier).split('/')
      const norm = []
      for (const p of parts) {
        if (!p || p === '.') continue
        if (p === '..') norm.pop()
        else norm.push(p)
      }
      const base = norm.join('/')
      for (const c of [base, ...['.ts', '.tsx', '.js', '.mjs', '.cjs'].flatMap(ext => [base + ext, `${base}/index${ext}`])]) {
        if (fileSet.has(c)) return c
      }
      return null
    }
    if (language === 'python') {
      const rel = specifier.replace(/\./g, '/')
      for (const c of [`${rel}.py`, `${rel}/__init__.py`]) {
        if (fileSet.has(c)) return c
      }
      return null
    }
    return null
  }

  // Build outgoing edges from a line range in `path`
  const edgesFromRange = (path, range, callerSym) => {
    const f = files.get(path)
    if (!f) return []
    const [low, high] = range
    const imported = new Map()
    for (const imp of f.imports) {
      const target = resolveImport(path, imp.specifier, f.language)
      if (!target) continue
      for (const [local, exported] of Object.entries(imp.names ?? {})) {
        imported.set(local, { file: target, name: exported })
      }
    }

    const out = []
    const seenEdge = new Set()
    const pushTarget = (target, line, kind, expression) => {
      const k = `${target.id}|${line}|${kind}`
      if (seenEdge.has(k)) return
      seenEdge.add(k)
      out.push({
        fromSymbol: callerSym?.qualifiedName ?? f.symbols.find(s => line >= s.startLine && line <= s.endLine)?.qualifiedName ?? path,
        fromPath: path,
        fromLine: line,
        toSymbol: target.qualifiedName,
        toPath: target.path,
        toLine: target.startLine,
        toEndLine: target.endLine,
        kind,
        expression,
        target
      })
    }

    // Calls inside range
    for (const c of f.calls) {
      if (c.line < low || c.line > high) continue
      let targets = []
      const binding = imported.get(c.receiver ?? c.name)
      if (binding) {
        const tf = files.get(binding.file)
        if (tf) {
          const want = c.receiver ? c.name : (binding.name || c.name)
          targets = tf.symbols.filter(s => s.name === want)
        }
      } else if (c.receiver) {
        const owner = (c.receiver === 'self' || c.receiver === 'this') ? (callerSym?.container ?? c.callerContainer) : c.receiver
        if (owner) targets = byQualified.get(`${owner}.${c.name}`) ?? []
      } else {
        // Same-file or same-container first, then unambiguous global symbol
        const sameFile = f.symbols.filter(s => s.name === c.name && (!s.container || s.container === (callerSym?.container ?? c.callerContainer)))
        if (sameFile.length) targets = sameFile
        else if (callerSym?.container) targets = byQualified.get(`${callerSym.container}.${c.name}`) ?? []
        if (!targets.length) targets = byName.get(c.name) ?? []
      }
      // Ambiguous target (>1) MUST NOT emit an unverified indirect hop!
      if (targets.length === 1 && targets[0].id !== callerSym?.id) {
        pushTarget(targets[0], c.line, 'call', c.expression)
      }
    }

    // Qualified & imported property/constant references inside range
    for (const ref of f.typeRefs) {
      if (ref.line < low || ref.line > high) continue
      let targets = []
      if (ref.member) {
        targets = byQualified.get(`${ref.name}.${ref.member}`) ?? []
      } else if (imported.has(ref.name)) {
        const b = imported.get(ref.name)
        const tf = files.get(b.file)
        if (tf) targets = tf.symbols.filter(s => s.name === (b.name || ref.name))
      }
      if (targets.length === 1 && targets[0].id !== callerSym?.id) {
        pushTarget(targets[0], ref.line, 'reference', ref.expression)
      }
    }

    // Also inspect lines for uppercase/imported identifiers like `SERVICE_FEE`
    for (let l = low; l <= Math.min(high, f.stripped.length); l++) {
      for (const m of f.stripped[l - 1].matchAll(/\b([A-Za-z_]\w*)\b/g)) {
        const ident = m[1]
        if (!imported.has(ident)) continue
        const b = imported.get(ident)
        const tf = files.get(b.file)
        if (!tf) continue
        const targets = tf.symbols.filter(s => s.name === (b.name || ident) && s.kind === 'property')
        if (targets.length === 1 && targets[0].id !== callerSym?.id) {
          pushTarget(targets[0], l, 'reference', ident)
        }
      }
    }

    return out
  }

  return { files, edgesFromRange }
}

function symbolDiffHit (symbol, diffByPath, side) {
  const df = diffByPath.get(symbol.path)
  if (!df) return null
  const changedSet = side === 'head' ? df.changedHeadLines : df.changedBaseLines
  const matchedLines = []
  for (let l = symbol.startLine; l <= symbol.endLine; l++) {
    if (changedSet.has(l)) matchedLines.push(l)
  }
  if (!matchedLines.length) return null
  const first = matchedLines[0]
  const last = matchedLines.at(-1)
  const hunk = df.hunks.find(h => h.changes.some(c =>
    side === 'head' ? (c.headLine >= first && c.headLine <= last) : (c.baseLine >= first && c.baseLine <= last)
  ))
  return {
    path: df.path,
    line: first,
    endLine: last,
    baseLine: side === 'base' ? first : (hunk ? first : null),
    baseEndLine: side === 'base' ? last : (hunk ? last : null),
    hunkHeader: hunk?.header ?? '',
    deleted: df.deleted
  }
}

export function traceIndirectHits ({ verifiedRanges, parsedDiff, revisions, directHits, maxDepth = 6 }) {
  if (!verifiedRanges.length || !parsedDiff.length) return []
  const depth = Math.max(1, maxDepth)
  const directKeys = new Set(directHits.map(h => `${h.workflowId}|${h.stepId}|${h.diff.path}|${h.diff.line}`))
  const diffByPath = new Map(parsedDiff.map(f => [f.path, f]))

  const headGraph = Object.keys(revisions.head ?? {}).length ? buildRevisionSymbolGraph(revisions.head) : null
  const baseGraph = Object.keys(revisions.base ?? {}).length ? buildRevisionSymbolGraph(revisions.base) : null

  const found = []
  const foundKey = new Set()

  const bfs = (graph, side, verified, startPath, startRange) => {
    const startFile = graph.files.get(startPath)
    if (!startFile) return
    const startSym = startFile.symbols.find(s => s.startLine <= startRange[0] && s.endLine >= startRange[0]) ??
      startFile.symbols.find(s => s.startLine >= startRange[0] && s.startLine <= startRange[1]) ?? null
    const visited = new Set([startSym ? startSym.id : `${startPath}:${startRange[0]}-${startRange[1]}`])
    const queue = [{ path: startPath, range: startRange, sym: startSym, chain: [] }]

    while (queue.length) {
      const node = queue.shift()
      if (node.chain.length >= depth) continue
      const edges = graph.edgesFromRange(node.path, node.range, node.sym)
      for (const edge of edges) {
        const nextChain = [...node.chain, {
          fromSymbol: edge.fromSymbol,
          fromPath: edge.fromPath,
          fromLine: edge.fromLine,
          toSymbol: edge.toSymbol,
          toPath: edge.toPath,
          toLine: edge.toLine,
          kind: edge.kind,
          expression: edge.expression
        }]
        const hitDiff = symbolDiffHit(edge.target, diffByPath, side)
        if (hitDiff) {
          const dk = `${verified.workflowId}|${verified.stepId}|${hitDiff.path}|${hitDiff.line}`
          const fk = `${verified.workflowId}|${verified.stepId}|${hitDiff.path}|${edge.target.qualifiedName}`
          if (!directKeys.has(dk) && !foundKey.has(fk)) {
            foundKey.add(fk)
            found.push({
              kind: 'indirect',
              workflowId: verified.workflowId,
              workflowTitle: verified.workflowTitle,
              stepId: verified.stepId,
              stepTitle: verified.stepTitle,
              verification: verified.verification,
              isStale: verified.isStale,
              citedPath: verified.citedPath,
              citedLine: verified.citedLine,
              citedEndLine: verified.citedEndLine,
              diff: hitDiff,
              chain: nextChain
            })
          }
        }
        if (!visited.has(edge.target.id)) {
          visited.add(edge.target.id)
          queue.push({
            path: edge.target.path,
            range: [edge.target.startLine, edge.target.endLine],
            sym: edge.target,
            chain: nextChain
          })
        }
      }
    }
  }

  for (const v of verifiedRanges) {
    if (v.verification === 'unverified') continue
    if (headGraph && v.headPath && v.headRange) bfs(headGraph, 'head', v, v.headPath, v.headRange)
    if (baseGraph && v.basePath && v.baseRange) bfs(baseGraph, 'base', v, v.basePath, v.baseRange)
  }

  return found.sort((a, b) =>
    a.workflowId.localeCompare(b.workflowId) ||
    a.stepId.localeCompare(b.stepId) ||
    a.chain.length - b.chain.length ||
    a.diff.path.localeCompare(b.diff.path) ||
    a.diff.line - b.diff.line
  )
}

// ---------------------------------------------------------------------------
// 6. Unified PR Workflow Impact & Change Analysis (PRWorkflowImpactAnalyzer.swift)
// ---------------------------------------------------------------------------

function resolveQALink (hit, qaLinks, qaScenariosById) {
  const link = (qaLinks ?? []).find(l => l.workflowId === hit.workflowId && l.stepId === hit.stepId)
  if (!link) return { state: 'noLink', scenarioId: null, scenarioTitle: null }
  const live = qaScenariosById.get(link.scenarioId)
  if (live) return { state: 'linked', scenarioId: live.id, scenarioTitle: live.title }
  return { state: 'deleted', scenarioId: link.scenarioId, scenarioTitle: link.scenarioTitle ?? null }
}

/**
 * Full deterministic PR impact analysis combining:
 * - revision-verified direct workflow citation overlap
 * - bounded indirect static call/reference chain tracing (depth 6)
 * - explicit QA scenario link resolution (linked / noLink / deleted)
 * - added/removed file dependency diff between base and head
 */
export function analyzePRWorkflowImpact ({
  diffText,
  scenarios = [],
  revisions = { base: {}, head: {}, originByPathAndHash: {} },
  qa = { links: [], scenarios: [] },
  maxIndirectDepth = 6,
  repoId = 'repo',
  baseSha = null,
  headSha = null
}) {
  const parsedDiff = parseUnifiedDiff(diffText)
  const diffByPath = new Map(parsedDiff.map(f => [f.path, f]))

  const directHits = []
  const verifiedStepRanges = []
  const incompleteWorkflows = []
  const staleEvidence = []

  const sortedScenarios = [...scenarios].sort((a, b) => (a.title ?? a.id).localeCompare(b.title ?? b.id))

  for (const scenario of sortedScenarios) {
    const wfId = scenario.id
    const wfTitle = scenario.title ?? scenario.id
    const sourceHashes = scenario.sourceHashes ?? {}
    const nodes = scenario.nodes ?? []
    let workflowGap = null

    if (!nodes.length || nodes.every(n => !(n.sources?.length))) {
      workflowGap = 'Workflow has no saved source citations.'
    }

    for (const node of nodes) {
      const sources = node.sources ?? []
      if (!sources.length) {
        workflowGap ??= `Step "${node.title || node.id}" has no saved source citation.`
        continue
      }
      for (const source of sources) {
        const savedHash = source.sha256 ?? sourceHashes[source.path] ?? null
        const check = verifyCitation({
          source, savedHash, basePath: source.path, headPath: source.path
        }, revisions)

        if (check.isStale) {
          staleEvidence.push({
            workflowId: wfId, workflowTitle: wfTitle, stepId: node.id, stepTitle: node.title || node.id,
            path: source.path, line: source.line, endLine: source.endLine,
            verification: check.verification, reason: check.staleReason || check.evidenceNote
          })
        }

        if (check.verification === 'unverified') {
          workflowGap ??= check.gapReason
          continue
        }

        verifiedStepRanges.push({
          workflowId: wfId, workflowTitle: wfTitle, stepId: node.id, stepTitle: node.title || node.id,
          verification: check.verification, isStale: check.isStale,
          citedPath: source.path, citedLine: source.line, citedEndLine: source.endLine,
          basePath: source.path, headPath: source.path,
          baseRange: check.baseRange, headRange: check.headRange
        })

        const overlap = directDiffOverlap(diffByPath.get(source.path), check)
        if (overlap) {
          directHits.push({
            kind: 'direct',
            workflowId: wfId, workflowTitle: wfTitle, stepId: node.id, stepTitle: node.title || node.id,
            verification: check.verification, isStale: check.isStale,
            citedPath: source.path, citedLine: source.line, citedEndLine: source.endLine,
            diff: overlap,
            chain: []
          })
        }
      }
    }

    if (workflowGap) {
      incompleteWorkflows.push({ workflowId: wfId, workflowTitle: wfTitle, reason: workflowGap })
    }
  }

  const indirectHits = traceIndirectHits({
    verifiedRanges: verifiedStepRanges,
    parsedDiff,
    revisions,
    directHits,
    maxDepth: maxIndirectDepth
  })

  const qaMap = new Map((qa.scenarios ?? []).map(s => [s.id, s]))
  const withQA = list => list.map(hit => ({ ...hit, qaScenario: resolveQALink(hit, qa.links, qaMap) }))

  // Compute added & removed dependency edges between base and head snapshots (for PR X-Ray overlay)
  let dependencies = []
  let headAnalysis = null
  const baseTexts = Object.fromEntries(Object.entries(revisions.base ?? {}).map(([p, f]) => [p, f.text]))
  const headTexts = Object.fromEntries(Object.entries(revisions.head ?? {}).map(([p, f]) => [p, f.text]))
  const headBlobs = Object.fromEntries(Object.entries(revisions.head ?? {}).map(([p, f]) => [p, { blobId: f.blobId, sha256: f.sha256 }]))
  if (Object.keys(headTexts).length) {
    headAnalysis = analyzeSnapshot({ texts: headTexts, blobs: headBlobs, repoId, sha: headSha ?? '0'.repeat(40) })
  }
  if (Object.keys(baseTexts).length && headAnalysis) {
    const baseBlobs = Object.fromEntries(Object.entries(revisions.base ?? {}).map(([p, f]) => [p, { blobId: f.blobId, sha256: f.sha256 }]))
    const baseAnalysis = analyzeSnapshot({ texts: baseTexts, blobs: baseBlobs, repoId, sha: baseSha ?? '0'.repeat(40) })
    const edgeKey = r => `${r.sourcePath}->${r.targetPath}|${r.kind}|${r.name}`
    const baseSet = new Map(baseAnalysis.relations.map(r => [edgeKey(r), r]))
    const headSet = new Map(headAnalysis.relations.map(r => [edgeKey(r), r]))
    for (const [k, r] of headSet) {
      if (!baseSet.has(k)) dependencies.push({ source: r.sourcePath, target: r.targetPath, kind: r.kind, name: r.name, change: 'added', evidence: r.evidence })
    }
    for (const [k, r] of baseSet) {
      if (!headSet.has(k)) dependencies.push({ source: r.sourcePath, target: r.targetPath, kind: r.kind, name: r.name, change: 'removed', evidence: r.evidence })
    }
    dependencies.sort((a, b) => a.source.localeCompare(b.source) || a.target.localeCompare(b.target) || a.change.localeCompare(b.change))
  }

  const finalDirect = withQA(directHits)
  const finalIndirect = withQA(indirectHits)
  const coverageComplete = incompleteWorkflows.length === 0
  const emptyStateMessage = (coverageComplete && !finalDirect.length && !finalIndirect.length)
    ? 'No affected workflows found for this change.'
    : null

  return {
    baseSha,
    headSha,
    coverage: {
      isComplete: coverageComplete,
      evaluatedWorkflowCount: sortedScenarios.length
    },
    emptyStateMessage,
    hits: {
      direct: finalDirect,
      indirect: finalIndirect
    },
    incompleteWorkflows,
    staleEvidence,
    files: parsedDiff.map(f => ({
      path: f.path,
      oldPath: f.oldPath,
      newPath: f.newPath,
      added: f.added,
      deleted: f.deleted,
      additions: f.additions,
      deletions: f.deletions,
      hunks: f.hunks
    })),
    dependencies,
    diffText,
    snapshot: headAnalysis
  }
}
