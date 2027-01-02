// Deterministic Static Code X-Ray Index, Logical Component Clustering & Code Audit Engine.
// Ported from MarkView @1f99a29956f132d3f1acf76708c2b69495e5ac4f:
//   SourceCodeIndex.swift, SourceImportIndex.swift, SourceIndexRelations.swift,
//   SourceIndexGroups.swift, SourceCommunities.swift, CodeAudit.swift
//   (MIT License, Copyright (c) 2026 Boris).
// Pure static analysis — zero model/provider calls, zero working-tree mutation.
import { posix } from 'node:path'
import { normalizeLines, sha256Text } from './git-reader.mjs'
import {
  extractImports, extractSymbols, extractUsageSites,
  isConfigurationPath, isTestPath, LANGUAGE_DISPLAY, languageForPath
} from './lexer.mjs'

export const ANALYZER_NAME = 'nightshift-xray-static'
export const ANALYZER_VERSION = '1.0.0'
export const SCHEMA_VERSION = 1

export const AUDIT_THRESHOLDS = {
  complexity: { warning: 10, high: 25 },
  functionLength: { warning: 50, high: 100 },
  parameters: { warning: 5, high: 8 },
  fileLines: { warning: 500, high: 1000 },
  typeLines: { warning: 300, high: 600 }
}

const SCRIPT_EXTS = ['.mjs', '.js', '.cjs', '.ts', '.tsx', '.mts', '.cts', '.jsx']

function dirname (p) {
  const idx = p.lastIndexOf('/')
  return idx < 0 ? '' : p.slice(0, idx)
}

function basename (p) {
  const idx = p.lastIndexOf('/')
  return idx < 0 ? p : p.slice(idx + 1)
}

function stem (p) {
  const base = basename(p)
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(0, dot) : base
}

/** Build import resolution index from project files and explicit configuration manifests. */
function buildImportIndex (filePaths, configurations) {
  const fileSet = new Set(filePaths)
  const byDir = new Map()
  const goModules = []
  const tsAliases = []
  const packages = new Map()

  for (const p of [...fileSet].sort()) {
    const dir = dirname(p)
    const list = byDir.get(dir) ?? []
    list.push(p)
    byDir.set(dir, list)
  }

  for (const [cfgPath, text] of Object.entries(configurations).sort(([a], [b]) => a.localeCompare(b))) {
    const base = basename(cfgPath)
    const folder = dirname(cfgPath)
    if (base === 'go.mod') {
      const lines = normalizeLines(text)
      for (let i = 0; i < lines.length; i++) {
        const m = /^module\s+([^\s"]+)/.exec(lines[i].trim())
        if (m) { goModules.push({ name: m[1], folder, path: cfgPath, line: i + 1 }); break }
      }
    } else if (base === 'package.json') {
      try {
        const parsed = JSON.parse(text)
        if (typeof parsed.name === 'string') packages.set(parsed.name, { folder, path: cfgPath, parsed })
      } catch {}
    } else if (base === 'tsconfig.json' || base === 'jsconfig.json') {
      try {
        const parsed = JSON.parse(text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''))
        const paths = parsed?.compilerOptions?.paths ?? {}
        const baseUrl = parsed?.compilerOptions?.baseUrl ?? '.'
        for (const [pattern, targets] of Object.entries(paths)) {
          if (!Array.isArray(targets) || !targets.length) continue
          tsAliases.push({ folder, baseUrl, pattern, target: targets[0] })
        }
      } catch {}
    }
  }
  goModules.sort((a, b) => b.name.length - a.name.length)

  const resolveScriptPath = (fromDir, spec) => {
    let raw = null
    if (spec.startsWith('./') || spec.startsWith('../')) {
      raw = posix.normalize(fromDir ? `${fromDir}/${spec}` : spec)
    } else {
      for (const alias of tsAliases) {
        const prefix = alias.pattern.replace(/\*$/, '')
        if (spec.startsWith(prefix)) {
          const rest = spec.slice(prefix.length)
          const target = alias.target.replace(/\*$/, '') + rest
          raw = posix.normalize([alias.folder, alias.baseUrl, target].filter(Boolean).join('/'))
          break
        }
      }
      if (!raw) {
        const pkg = packages.get(spec)
        if (pkg?.parsed?.main) {
          raw = posix.normalize([pkg.folder, pkg.parsed.main].filter(Boolean).join('/'))
        }
      }
    }
    if (!raw) return { external: true, resolved: null }
    if (raw.startsWith('../') || raw.startsWith('/')) return { external: false, resolved: null }
    const candidates = [raw]
    for (const ext of SCRIPT_EXTS) candidates.push(raw + ext)
    for (const ext of SCRIPT_EXTS) candidates.push(`${raw}/index${ext}`)
    for (const c of candidates) {
      if (fileSet.has(c)) return { external: false, resolved: c }
    }
    return { external: false, resolved: null }
  }

  return { fileSet, byDir, goModules, packages, resolveScriptPath }
}

/** Extract explicit build and deployment contracts from manifests and workflows. */
function extractBuildContracts (configurations, fileSet, blobs, repoId, sha) {
  const contracts = []
  for (const [cfgPath, text] of Object.entries(configurations).sort(([a], [b]) => a.localeCompare(b))) {
    const base = basename(cfgPath)
    const folder = dirname(cfgPath)
    const blobId = blobs[cfgPath]?.blobId ?? null
    const lines = normalizeLines(text)

    if (base === 'package.json') {
      try {
        const pkg = JSON.parse(text)
        const entries = []
        if (typeof pkg.main === 'string') entries.push({ field: 'main', target: pkg.main })
        if (typeof pkg.bin === 'string') entries.push({ field: 'bin', target: pkg.bin })
        else if (pkg.bin && typeof pkg.bin === 'object') {
          for (const [k, v] of Object.entries(pkg.bin)) entries.push({ field: `bin.${k}`, target: v })
        }
        if (pkg.scripts && typeof pkg.scripts === 'object') {
          for (const [name, cmd] of Object.entries(pkg.scripts)) {
            for (const m of String(cmd).matchAll(/\bnode\s+([A-Za-z0-9._/-]+\.(?:mjs|js|cjs))\b/g)) {
              entries.push({ field: `scripts.${name}`, target: m[1] })
            }
          }
        }
        for (const item of entries) {
          const resolved = posix.normalize(folder ? `${folder}/${item.target}` : item.target)
          if (!fileSet.has(resolved)) continue
          const lineIdx = lines.findIndex(l => l.includes(item.target))
          const lineNo = lineIdx >= 0 ? lineIdx + 1 : 1
          contracts.push({
            kind: 'build_contract',
            sourcePath: cfgPath,
            targetPath: resolved,
            name: item.field,
            evidence: { repoId, sha, path: cfgPath, blobId, startLine: lineNo, endLine: lineNo, symbol: item.field, rule: 'manifest.package_json' }
          })
        }
      } catch {}
    } else if (/^\.github\/workflows\/.+\.ya?ml$/i.test(cfgPath)) {
      for (let i = 0; i < lines.length; i++) {
        for (const m of lines[i].matchAll(/\b(?:node|bash|sh)\s+([A-Za-z0-9._/-]+\.(?:mjs|js|sh))\b/g)) {
          const target = posix.normalize(m[1])
          if (fileSet.has(target)) {
            contracts.push({
              kind: 'deploy_contract',
              sourcePath: cfgPath,
              targetPath: target,
              name: `workflow:${basename(cfgPath)}`,
              evidence: { repoId, sha, path: cfgPath, blobId, startLine: i + 1, endLine: i + 1, symbol: basename(cfgPath), rule: 'ci.workflow_script' }
            })
          }
        }
      }
    } else if (base === 'tauri.conf.json') {
      for (let i = 0; i < lines.length; i++) {
        for (const m of lines[i].matchAll(/\bnode\s+([A-Za-z0-9._/-]+\.(?:mjs|js))\b/g)) {
          const target = posix.normalize(folder ? `${folder}/${m[1]}` : m[1])
          if (fileSet.has(target)) {
            contracts.push({
              kind: 'build_contract',
              sourcePath: cfgPath,
              targetPath: target,
              name: 'tauri.beforeBuild',
              evidence: { repoId, sha, path: cfgPath, blobId, startLine: i + 1, endLine: i + 1, symbol: 'tauri.conf.json', rule: 'manifest.tauri' }
            })
          }
        }
      }
    }
  }
  return contracts
}

/**
 * Measure per-file and per-function Clean Code metrics (ported from MarkView CodeAudit.swift).
 */
function measureCodeAudit (path, text, stripped, codeLines, symbols, language, blobId) {
  const lines = normalizeLines(text).length
  const test = isTestPath(path)
  const hasFunctionReader = ['javascript', 'typescript', 'swift', 'go', 'python', 'rust'].includes(language)
  const functions = []
  const types = []
  const problems = []

  const codeLineCount = (start, end) => {
    let count = 0
    for (let i = Math.max(0, start - 1); i < Math.min(end, codeLines.length); i++) {
      if (codeLines[i].trim().length > 0) count++
    }
    return count
  }

  const decisionCount = (start, end) => {
    let count = 0
    for (let i = Math.max(0, start - 1); i < Math.min(end, stripped.length); i++) {
      const l = stripped[i]
      const kws = l.match(/\b(?:if|elif|else\s+if|for|while|case|catch|guard|match)\b/g)
      if (kws) count += kws.length
      const ops = l.match(/&&|\|\||\?\?|\?/g)
      if (ops) count += ops.length
    }
    return count
  }

  const paramCount = sym => {
    const sig = stripped.slice(sym.startLine - 1, Math.min(sym.endLine, sym.startLine + 3)).join(' ')
    const open = sig.indexOf('(')
    if (open < 0) return 0
    let depth = 0
    let close = -1
    for (let i = open; i < sig.length; i++) {
      if (sig[i] === '(') depth++
      else if (sig[i] === ')') { depth--; if (depth === 0) { close = i; break } }
    }
    if (close <= open + 1) return 0
    const inner = sig.slice(open + 1, close).trim()
    if (!inner) return 0
    let commas = 0
    let d = 0
    for (const ch of inner) {
      if (ch === '(' || ch === '{' || ch === '[' || ch === '<') d++
      else if (ch === ')' || ch === '}' || ch === ']' || ch === '>') d = Math.max(0, d - 1)
      else if (ch === ',' && d === 0) commas++
    }
    return commas + 1
  }

  if (hasFunctionReader) {
    let coveredUntil = 0
    const sorted = [...symbols].sort((a, b) => a.startLine - b.startLine || b.endLine - a.endLine)
    for (const sym of sorted) {
      if (sym.kind === 'type') {
        const len = codeLineCount(sym.startLine, sym.endLine)
        types.push({ path, name: sym.qualifiedName, line: sym.startLine, endLine: sym.endLine, length: len })
        if (len > AUDIT_THRESHOLDS.typeLines.warning) {
          problems.push({
            id: `audit:type:${path}:${sym.startLine}:${sym.qualifiedName}`,
            rule: 'type_length',
            severity: len > AUDIT_THRESHOLDS.typeLines.high ? 'high' : 'warning',
            path, blobId, startLine: sym.startLine, endLine: sym.endLine, symbol: sym.qualifiedName,
            value: len, threshold: len > AUDIT_THRESHOLDS.typeLines.high ? AUDIT_THRESHOLDS.typeLines.high : AUDIT_THRESHOLDS.typeLines.warning,
            message: `Type ${sym.qualifiedName} has ${len} code lines`
          })
        }
        continue
      }
      if (!['function', 'method'].includes(sym.kind)) continue
      if (sym.endLine <= coveredUntil) continue
      coveredUntil = sym.endLine
      const length = codeLineCount(sym.startLine, sym.endLine)
      const complexity = 1 + decisionCount(sym.startLine, sym.endLine)
      const parameters = paramCount(sym)
      functions.push({ path, name: sym.qualifiedName, line: sym.startLine, endLine: sym.endLine, length, complexity, parameters })

      if (complexity > AUDIT_THRESHOLDS.complexity.warning) {
        const high = complexity > AUDIT_THRESHOLDS.complexity.high
        problems.push({
          id: `audit:complexity:${path}:${sym.startLine}:${sym.qualifiedName}`,
          rule: 'cyclomatic_complexity',
          severity: high ? 'high' : 'warning',
          path, blobId, startLine: sym.startLine, endLine: sym.endLine, symbol: sym.qualifiedName,
          value: complexity, threshold: high ? AUDIT_THRESHOLDS.complexity.high : AUDIT_THRESHOLDS.complexity.warning,
          message: `Function ${sym.qualifiedName} has cyclomatic complexity ${complexity}`
        })
      }
      if (length > AUDIT_THRESHOLDS.functionLength.warning) {
        const high = length > AUDIT_THRESHOLDS.functionLength.high
        problems.push({
          id: `audit:length:${path}:${sym.startLine}:${sym.qualifiedName}`,
          rule: 'function_length',
          severity: high ? 'high' : 'warning',
          path, blobId, startLine: sym.startLine, endLine: sym.endLine, symbol: sym.qualifiedName,
          value: length, threshold: high ? AUDIT_THRESHOLDS.functionLength.high : AUDIT_THRESHOLDS.functionLength.warning,
          message: `Function ${sym.qualifiedName} is ${length} code lines long`
        })
      }
      if (parameters > AUDIT_THRESHOLDS.parameters.warning) {
        const high = parameters > AUDIT_THRESHOLDS.parameters.high
        problems.push({
          id: `audit:params:${path}:${sym.startLine}:${sym.qualifiedName}`,
          rule: 'parameter_count',
          severity: high ? 'high' : 'warning',
          path, blobId, startLine: sym.startLine, endLine: sym.endLine, symbol: sym.qualifiedName,
          value: parameters, threshold: high ? AUDIT_THRESHOLDS.parameters.high : AUDIT_THRESHOLDS.parameters.warning,
          message: `Function ${sym.qualifiedName} takes ${parameters} parameters`
        })
      }
    }
  }

  if (lines > AUDIT_THRESHOLDS.fileLines.warning && language !== 'other') {
    const high = lines > AUDIT_THRESHOLDS.fileLines.high
    problems.push({
      id: `audit:file:${path}`,
      rule: 'file_length',
      severity: high ? 'high' : 'warning',
      path, blobId, startLine: 1, endLine: Math.min(lines, 20), symbol: basename(path),
      value: lines, threshold: high ? AUDIT_THRESHOLDS.fileLines.high : AUDIT_THRESHOLDS.fileLines.warning,
      message: `File ${path} has ${lines} lines`
    })
  }

  return {
    file: {
      path, blobId, language: LANGUAGE_DISPLAY[language] ?? 'Other', lines, isTest: test,
      hasFunctionReader, functions: functions.length,
      complexity: functions.reduce((s, f) => s + f.complexity, 0)
    },
    functions,
    types,
    problems
  }
}

/**
 * Deterministic modularity-style community detection on weighted undirected edges.
 * Ported from MarkView SourceCommunities.swift (no folder-name bias).
 */
function detectCommunities (count, edges) {
  const labels = Array.from({ length: count }, (_, i) => i)
  const adj = Array.from({ length: count }, () => new Map())
  for (const [u, v, w] of edges) {
    if (u === v) continue
    adj[u].set(v, (adj[u].get(v) ?? 0) + w)
    adj[v].set(u, (adj[v].get(u) ?? 0) + w)
  }
  for (let pass = 0; pass < 20; pass++) {
    let changed = false
    for (let u = 0; u < count; u++) {
      if (!adj[u].size) continue
      const scores = new Map()
      for (const [v, w] of adj[u]) {
        const lbl = labels[v]
        scores.set(lbl, (scores.get(lbl) ?? 0) + w)
      }
      let bestLabel = labels[u]
      let bestScore = scores.get(bestLabel) ?? 0
      for (const [lbl, sc] of scores) {
        if (sc > bestScore || (sc === bestScore && lbl < bestLabel)) {
          bestScore = sc
          bestLabel = lbl
        }
      }
      if (bestLabel !== labels[u]) {
        labels[u] = bestLabel
        changed = true
      }
    }
    if (!changed) break
  }
  return labels
}

/** Build a human-friendly component title derived purely from declarations/stem (never folder names). */
function componentTitle (anchorPath, fileFact) {
  const firstType = fileFact?.symbols?.find(s => s.kind === 'type')?.name
  const raw = firstType || stem(anchorPath)
  const cleaned = raw
    .replace(/(?:Service|Store|Controller|Manager|Repository|Client|Handler|Helper|Model|View|Screen|Router|Index)$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim()
  const base = cleaned || raw
  return base.charAt(0).toUpperCase() + base.slice(1)
}

/** Classify a logical component into an architectural layer based strictly on code/contract evidence. */
function inferLayer (groupPaths, fileMap, relations) {
  const hasTests = groupPaths.every(p => fileMap.get(p)?.isTest)
  if (hasTests) return { layer: 'tests', evidence: null }

  const hasSql = groupPaths.some(p => fileMap.get(p)?.language === 'sql')
  const hasSqlRefs = relations.some(r => groupPaths.includes(r.sourcePath) && r.rule === 'sql.table_reference')
  const hasRoutes = groupPaths.some(p => fileMap.get(p)?.symbols.some(s => s.kind === 'route'))
  const hasMainEntry = groupPaths.some(p => fileMap.get(p)?.symbols.some(s => s.name === 'main' && s.kind === 'function'))
  const hasDom = groupPaths.some(p => /\b(?:document|window|HTMLElement|render)\b/.test(fileMap.get(p)?.text ?? ''))
  const hasClientApi = relations.some(r => groupPaths.includes(r.sourcePath) && r.rule === 'http.route_call')

  if (hasDom || hasClientApi) {
    const p = groupPaths.find(f => /\b(?:document|window|render)\b/.test(fileMap.get(f)?.text ?? '')) ?? groupPaths[0]
    return { layer: 'presentation', evidence: { path: p, line: 1 } }
  }
  if (hasMainEntry || hasRoutes) {
    const p = groupPaths.find(f => fileMap.get(f)?.symbols.some(s => s.name === 'main' || s.kind === 'route')) ?? groupPaths[0]
    const sym = fileMap.get(p)?.symbols.find(s => s.name === 'main' || s.kind === 'route')
    return { layer: 'application', evidence: { path: p, line: sym?.startLine ?? 1 } }
  }
  if (hasSql || hasSqlRefs) {
    const p = groupPaths.find(f => fileMap.get(f)?.language === 'sql') ?? groupPaths[0]
    return { layer: 'data', evidence: { path: p, line: 1 } }
  }
  return { layer: 'domain', evidence: null }
}

/**
 * Derive logical components strictly from code relations & build contracts (never folder names).
 * Ported from MarkView SourceIndexGroups.swift.
 */
function buildLogicalGroups (fileMap, relations, contracts, repoId, sha, blobs) {
  const paths = [...fileMap.keys()].filter(p => fileMap.get(p).language !== 'sql').sort()
  const idx = new Map(paths.map((p, i) => [p, i]))
  const users = new Map() // node -> Set(caller)
  const needs = new Map() // node -> Set(callee)
  const edgeWeight = new Map()

  const addPair = (fromPath, toPath, w) => {
    const u = idx.get(fromPath)
    const v = idx.get(toPath)
    if (u === undefined || v === undefined || u === v) return
    if (!users.has(v)) users.set(v, new Set())
    users.get(v).add(u)
    if (!needs.has(u)) needs.set(u, new Set())
    needs.get(u).add(v)
    const lo = Math.min(u, v)
    const hi = Math.max(u, v)
    const k = `${lo}:${hi}`
    edgeWeight.set(k, Math.min(25, (edgeWeight.get(k) ?? 0) + w))
  }

  for (const r of relations) {
    addPair(r.sourcePath, r.targetPath, r.kind === 'calls' ? 3 : 1)
  }
  for (const c of contracts) {
    addPair(c.sourcePath, c.targetPath, 2)
  }

  const isTest = u => fileMap.get(paths[u])?.isTest === true
  const isEntry = u => {
    const f = fileMap.get(paths[u])
    return Boolean(f?.symbols.some(s => s.name === 'main' && s.kind === 'function'))
  }

  // Identify common/shared utility files used by many unrelated callers without gluing callers together.
  const common = new Set()
  for (let u = 0; u < paths.length; u++) {
    if (isTest(u)) continue
    const callers = [...(users.get(u) ?? [])].filter(c => !isTest(c))
    const deps = [...(needs.get(u) ?? [])].filter(d => !isTest(d))
    if (callers.length >= 4 && deps.length === 0) common.add(u)
  }

  const rawEdges = []
  for (const [k, w] of edgeWeight) {
    const [u, v] = k.split(':').map(Number)
    rawEdges.push([u, v, w])
  }

  // Iterative community separation (matches MarkView SourceIndexGroups.make)
  let members = new Map()
  for (let iter = 0; iter < 5; iter++) {
    const filteredEdges = rawEdges.filter(([u, v]) => !common.has(u) && !common.has(v) && !isTest(u) && !isTest(v))
    const labels = detectCommunities(paths.length, filteredEdges)
    const sizes = new Map()
    for (let u = 0; u < paths.length; u++) {
      if (common.has(u) || isTest(u)) continue
      sizes.set(labels[u], (sizes.get(labels[u]) ?? 0) + 1)
    }

    const home = new Map()
    for (let u = 0; u < paths.length; u++) {
      if (common.has(u)) home.set(u, 'common')
      else if (!isTest(u) && ((sizes.get(labels[u]) ?? 0) > 1 || isEntry(u))) home.set(u, `part:${labels[u]}`)
    }

    // Attach tests to what they test
    for (let u = 0; u < paths.length; u++) {
      if (!isTest(u) || home.has(u)) continue
      const targets = [...(needs.get(u) ?? [])].filter(t => !isTest(t) && home.has(t))
      if (targets.length) {
        targets.sort((a, b) => (users.get(a)?.size ?? 0) - (users.get(b)?.size ?? 0) || a - b)
        home.set(u, home.get(targets[0]))
      }
    }

    // Check if any part node is actually shared across >1 distinct non-test parts without depending on them
    const newlyCommon = new Set()
    for (const [u, h] of home) {
      if (!h.startsWith('part:')) continue
      const callers = [...(users.get(u) ?? [])].filter(c => !isTest(c) && home.get(c)?.startsWith('part:'))
      const callerParts = new Set(callers.map(c => home.get(c)))
      if (callerParts.size > 1 && (needs.get(u)?.size ?? 0) === 0) newlyCommon.add(u)
    }

    members = new Map()
    for (const [u, h] of home) {
      const list = members.get(h) ?? []
      list.push(u)
      members.set(h, list)
    }
    if (!newlyCommon.size) break
    for (const u of newlyCommon) common.add(u)
  }

  const groups = []
  for (const [key, nodeIndices] of members) {
    const groupPaths = nodeIndices.map(u => paths[u]).sort()
    const inside = new Set(groupPaths)
    // Anchor on the most referenced file (deterministic tie-break by filename stem, then path)
    const anchor = [...groupPaths].sort((a, b) => {
      const ua = users.get(idx.get(a))?.size ?? 0
      const ub = users.get(idx.get(b))?.size ?? 0
      return ub - ua || a.localeCompare(b)
    })[0]
    const anchorFact = fileMap.get(anchor)
    const name = key === 'common' ? 'Shared code' : componentTitle(anchor, anchorFact)
    const { layer, evidence: layerEv } = inferLayer(groupPaths, fileMap, relations)
    const internalEv = relations
      .filter(r => inside.has(r.sourcePath) && inside.has(r.targetPath) && r.sourcePath !== r.targetPath)
      .slice(0, 6)
      .map(r => r.evidence)
    if (!internalEv.length) {
      const firstSym = anchorFact?.symbols[0]
      internalEv.push({
        repoId, sha, path: anchor, blobId: blobs[anchor]?.blobId ?? null,
        startLine: firstSym?.startLine ?? 1, endLine: firstSym?.endLine ?? 1,
        symbol: firstSym?.qualifiedName ?? basename(anchor), rule: 'component.anchor'
      })
    }
    groups.push({
      id: key === 'common' ? 'common:shared' : `system:${anchor}`,
      name,
      paths: groupPaths,
      layer,
      layerEvidence: layerEv ? [{ repoId, sha, path: layerEv.path, blobId: blobs[layerEv.path]?.blobId ?? null, startLine: layerEv.line, endLine: layerEv.line, symbol: name, rule: 'layer.inferred' }] : [],
      evidence: internalEv,
      isFixed: key === 'common'
    })
  }

  // SQL schema group if present
  const sqlPaths = [...fileMap.keys()].filter(p => fileMap.get(p).language === 'sql').sort()
  if (sqlPaths.length) {
    groups.push({
      id: 'schema:sql',
      name: 'Database schema',
      paths: sqlPaths,
      layer: 'data',
      layerEvidence: [{ repoId, sha, path: sqlPaths[0], blobId: blobs[sqlPaths[0]]?.blobId ?? null, startLine: 1, endLine: 1, symbol: basename(sqlPaths[0]), rule: 'layer.sql' }],
      evidence: sqlPaths.slice(0, 6).map(p => ({ repoId, sha, path: p, blobId: blobs[p]?.blobId ?? null, startLine: 1, endLine: 1, symbol: basename(p), rule: 'schema.sql' })),
      isFixed: true
    })
  }

  // Deterministic ordering by name then id
  groups.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  return groups
}

/**
 * Analyze an immutable snapshot of file texts and configurations.
 * Pure, deterministic, zero network / zero model invocations.
 */
export function analyzeSnapshot ({
  texts = {},
  configurations = {},
  blobs = {},
  skipped = [],
  repoId = 'repo',
  sha = '0'.repeat(40)
}) {
  const allTexts = { ...texts }
  const allConfigs = { ...configurations }
  for (const [p, t] of Object.entries(allTexts)) {
    if (isConfigurationPath(p) && !(p in allConfigs)) allConfigs[p] = t
  }

  const sourcePaths = Object.keys(allTexts).filter(p => !isConfigurationPath(p)).sort()
  const allPaths = [...new Set([...sourcePaths, ...Object.keys(allConfigs)])].sort()
  const importIndex = buildImportIndex(allPaths, allConfigs)

  // Phase 1: Parse every source file
  const fileMap = new Map()
  const auditFiles = []
  const auditFunctions = []
  const auditTypes = []
  const auditProblems = []

  for (const p of sourcePaths) {
    const text = allTexts[p]
    const language = languageForPath(p)
    const { symbols, stripped, codeLines, rawLines, packageName } = extractSymbols(p, text, language)
    const { imports, dynamicImports } = extractImports(p, text, language)
    const usage = extractUsageSites(p, stripped, codeLines, symbols, language)
    const blobId = blobs[p]?.blobId ?? null
    const fact = {
      path: p, blobId, language, isTest: isTestPath(p), text, lines: rawLines.length,
      symbols, stripped, codeLines, packageName, imports, dynamicImports, ...usage
    }
    fileMap.set(p, fact)

    const measured = measureCodeAudit(p, text, stripped, codeLines, symbols, language, blobId)
    auditFiles.push(measured.file)
    auditFunctions.push(...measured.functions)
    auditTypes.push(...measured.types)
    auditProblems.push(...measured.problems)
  }

  // Phase 2: Build global lookup tables for cross-file resolution
  const typeDecls = new Map() // typeName -> StaticSymbol[]
  const memberDecls = new Map() // Container.member -> StaticSymbol[]
  const goPkgFuncs = new Map() // dir -> Map<fnName, StaticSymbol[]>
  const sqlTables = new Map() // tableName -> StaticSymbol
  const routeDecls = [] // { method, pattern, regex, symbol }

  for (const p of sourcePaths) {
    const f = fileMap.get(p)
    for (const sym of f.symbols) {
      if (sym.kind === 'type') {
        const arr = typeDecls.get(sym.name) ?? []
        arr.push(sym)
        typeDecls.set(sym.name, arr)
      }
      if (sym.kind === 'method' && sym.container) {
        const k = `${sym.container}.${sym.name}`
        const arr = memberDecls.get(k) ?? []
        arr.push(sym)
        memberDecls.set(k, arr)
      }
      if (f.language === 'go' && f.packageName && !f.isTest && sym.kind === 'function' && !sym.container) {
        const dir = dirname(p)
        const map = goPkgFuncs.get(dir) ?? new Map()
        const arr = map.get(sym.name) ?? []
        arr.push(sym)
        map.set(sym.name, arr)
        goPkgFuncs.set(dir, map)
      }
      if (sym.kind === 'table' && !sqlTables.has(sym.name)) {
        sqlTables.set(sym.name, sym)
      }
      if (sym.kind === 'route') {
        const [, routePath] = sym.name.split(' ')
        const rx = new RegExp('^' + routePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:[\w]+/g, '[^/]+') + '$')
        routeDecls.push({ routePath, regex: rx, symbol: sym })
      }
    }
  }

  // Phase 3: Resolve imports, references, calls, SQL tables, routes, and record unresolved sites
  const relationMap = new Map()
  const unresolved = []
  const resolvedImportsByFile = new Map()

  const addRelation = rel => {
    const key = `${rel.kind}|${rel.sourcePath}|${rel.evidence.startLine}|${rel.targetPath}|${rel.name}|${rel.rule}`
    if (!relationMap.has(key)) relationMap.set(key, rel)
  }

  for (const p of sourcePaths) {
    const f = fileMap.get(p)
    const fromDir = dirname(p)
    const blobId = f.blobId
    const resolvedImps = []

    // Dynamic imports -> explicitly unresolved
    for (const dyn of f.dynamicImports) {
      unresolved.push({
        id: `unres:imp:${p}:${dyn.line}`,
        kind: 'imports',
        reason: dyn.reason === 'dynamic_require' ? 'Dynamic require() target cannot be resolved statically' : 'Dynamic import() target cannot be resolved statically',
        path: p, blobId, startLine: dyn.line, endLine: dyn.line,
        expression: dyn.expression, symbol: null, rule: 'import.dynamic'
      })
    }

    // Dynamic calls -> explicitly unresolved
    for (const dyn of f.dynamicCalls) {
      unresolved.push({
        id: `unres:call:${p}:${dyn.line}:${dyn.expression}`,
        kind: 'calls',
        reason: 'Dynamic bracket dispatch cannot be resolved statically',
        path: p, blobId, startLine: dyn.line, endLine: dyn.line,
        expression: dyn.expression, symbol: dyn.caller, rule: 'call.dynamic'
      })
    }

    // Static imports
    for (const imp of f.imports) {
      let target = null
      let targetFolder = null
      let external = false

      if (f.language === 'javascript' || f.language === 'typescript') {
        const res = importIndex.resolveScriptPath(fromDir, imp.specifier)
        external = res.external
        target = res.resolved
      } else if (f.language === 'go') {
        const mod = importIndex.goModules.find(m => imp.specifier === m.name || imp.specifier.startsWith(m.name + '/'))
        if (mod) {
          const suffix = imp.specifier.slice(mod.name.length).replace(/^\//, '')
          const folder = [mod.folder, suffix].filter(Boolean).join('/')
          const filesInFolder = (importIndex.byDir.get(folder) ?? []).filter(fp => fp.endsWith('.go') && !fp.endsWith('_test.go'))
          if (filesInFolder.length) {
            target = filesInFolder[0]
            targetFolder = folder
          }
        } else {
          external = true
        }
      } else if (f.language === 'python') {
        const rel = imp.specifier.startsWith('.')
          ? posix.normalize(fromDir + '/' + imp.specifier.replace(/^\.+/, m => '../'.repeat(Math.max(0, m.length - 1))).replace(/\./g, '/'))
          : imp.specifier.replace(/\./g, '/')
        const cands = [`${rel}.py`, `${rel}/__init__.py`]
        target = cands.find(c => importIndex.fileSet.has(c)) ?? null
        if (!target && !imp.specifier.startsWith('.')) external = true
      } else if (f.language === 'rust') {
        if (imp.specifier.startsWith('mod::')) {
          const modName = imp.specifier.slice(5)
          const cands = [
            fromDir ? `${fromDir}/${modName}.rs` : `${modName}.rs`,
            fromDir ? `${fromDir}/${modName}/mod.rs` : `${modName}/mod.rs`
          ]
          target = cands.find(c => importIndex.fileSet.has(c)) ?? null
        } else {
          external = true
        }
      } else if (f.language === 'swift') {
        external = true
      }

      if (target && target !== p) {
        resolvedImps.push({ ...imp, target, targetFolder })
        addRelation({
          kind: 'imports',
          sourcePath: p,
          sourceDeclaration: null,
          targetPath: target,
          targetDeclaration: null,
          name: imp.specifier,
          rule: 'import.static',
          evidence: { repoId, sha, path: p, blobId, startLine: imp.line, endLine: imp.line, symbol: imp.specifier, rule: 'import.static' }
        })
      } else if (!external && !target) {
        unresolved.push({
          id: `unres:missing_import:${p}:${imp.line}:${imp.specifier}`,
          kind: 'imports',
          reason: `Import target "${imp.specifier}" does not exist at commit ${sha.slice(0, 12)}`,
          path: p, blobId, startLine: imp.line, endLine: imp.line,
          expression: imp.specifier, symbol: null, rule: 'import.missing_target'
        })
      }
    }
    resolvedImportsByFile.set(p, resolvedImps)
  }

  // Resolve calls, type references, SQL tables, and route contracts
  for (const p of sourcePaths) {
    const f = fileMap.get(p)
    const blobId = f.blobId
    const resolvedImps = resolvedImportsByFile.get(p) ?? []

    // Build imported binding map for script/python/go calls
    const importedBindings = new Map()
    const goPkgAliases = new Map()
    for (const imp of resolvedImps) {
      if (imp.targetFolder) {
        const pkgName = fileMap.get(imp.target)?.packageName
        const alias = imp.binding || pkgName || basename(imp.targetFolder)
        if (alias && alias !== '_' && alias !== '.') goPkgAliases.set(alias, imp.targetFolder)
      }
      for (const [localName, exportedName] of Object.entries(imp.names ?? {})) {
        importedBindings.set(localName, { file: imp.target, name: exportedName })
      }
    }

    const localFuncs = new Map()
    for (const sym of f.symbols) {
      if (sym.kind === 'function' || sym.kind === 'method') {
        const arr = localFuncs.get(sym.name) ?? []
        arr.push(sym)
        localFuncs.set(sym.name, arr)
      }
    }

    // Script target search including barrel re-exports (ported from SourceIndexRelations.scriptTargets)
    const searchScriptTarget = (binding, call) => {
      const searchIn = targetPath => {
        const targetFile = fileMap.get(targetPath)
        if (!targetFile) return []
        const callables = targetFile.symbols.filter(s => s.kind !== 'type')
        if (call.receiver) {
          const named = callables.filter(s => s.name === call.name)
          const members = named.filter(s => s.container === binding.name)
          return members.length ? members : named
        }
        if (binding.name === '') {
          const def = callables.filter(s => s.isDefaultExport)
          return def.length ? def : callables.filter(s => !s.container && s.name === call.name)
        }
        return callables.filter(s => !s.container && s.name === binding.name)
      }
      const direct = searchIn(binding.file)
      if (direct.length) return direct
      const passedOn = (resolvedImportsByFile.get(binding.file) ?? []).filter(i => i.isReexport).map(i => i.target)
      return [...new Set(passedOn)].sort().flatMap(searchIn)
    }

    // Calls
    for (const call of f.calls) {
      let targets = []
      const binding = importedBindings.get(call.receiver ?? call.name)
      if (binding && (call.receiver || !localFuncs.has(call.name))) {
        targets = searchScriptTarget(binding, call)
      } else if (call.receiver) {
        if (goPkgAliases.has(call.receiver)) {
          targets = goPkgFuncs.get(goPkgAliases.get(call.receiver))?.get(call.name) ?? []
        } else {
          const owner = (call.receiver === 'self' || call.receiver === 'this') ? call.callerContainer : call.receiver
          targets = (localFuncs.get(call.name) ?? []).filter(s => s.container && s.container === owner)
          if (!targets.length && owner) targets = memberDecls.get(`${owner}.${call.name}`) ?? []
        }
      } else {
        targets = (localFuncs.get(call.name) ?? []).filter(s => !s.container || s.container === call.callerContainer)
        if (!targets.length && call.callerContainer) targets = memberDecls.get(`${call.callerContainer}.${call.name}`) ?? []
        if (!targets.length && f.language === 'go' && f.packageName) {
          targets = goPkgFuncs.get(dirname(p))?.get(call.name) ?? []
        }
      }

      if (targets.length === 1) {
        const target = targets[0]
        if (target.path !== p || target.id !== call.caller) {
          addRelation({
            kind: 'calls',
            sourcePath: p,
            sourceDeclaration: call.caller,
            targetPath: target.path,
            targetDeclaration: target.id,
            name: call.name,
            rule: 'call.static',
            evidence: {
              repoId, sha, path: p, blobId, startLine: call.line, endLine: call.line,
              symbol: target.qualifiedName, rule: 'call.static'
            }
          })
        }
      } else if (targets.length > 1) {
        unresolved.push({
          id: `unres:ambig:${p}:${call.line}:${call.expression}`,
          kind: 'calls',
          reason: `Ambiguous target for ${call.expression}: matched ${targets.length} declarations`,
          path: p, blobId, startLine: call.line, endLine: call.line,
          expression: call.expression, symbol: call.caller, rule: 'call.ambiguous'
        })
      }
    }

    // Type references across files (Swift/TS/Go/Rust/Python)
    for (const ref of f.typeRefs) {
      const candidates = (typeDecls.get(ref.name) ?? []).filter(s => s.path !== p)
      if (candidates.length === 1) {
        const target = candidates[0]
        addRelation({
          kind: 'references',
          sourcePath: p,
          sourceDeclaration: ref.caller,
          targetPath: target.path,
          targetDeclaration: target.id,
          name: ref.name,
          rule: 'type.reference',
          evidence: {
            repoId, sha, path: p, blobId, startLine: ref.line, endLine: ref.line,
            symbol: target.qualifiedName, rule: 'type.reference'
          }
        })
      }
    }

    // SQL table references
    for (const use of f.tableUses) {
      const tableSym = sqlTables.get(use.table)
      if (tableSym && tableSym.path !== p) {
        addRelation({
          kind: 'references',
          sourcePath: p,
          sourceDeclaration: use.caller,
          targetPath: tableSym.path,
          targetDeclaration: tableSym.id,
          name: use.table,
          rule: 'sql.table_reference',
          evidence: {
            repoId, sha, path: p, blobId, startLine: use.line, endLine: use.line,
            symbol: use.table, rule: 'sql.table_reference'
          }
        })
      }
    }

    // Client-to-server HTTP API route contract links
    for (const call of f.routeCalls) {
      const matched = routeDecls.filter(r => r.regex.test(call.path) && r.symbol.path !== p)
      if (matched.length >= 1) {
        for (const hit of matched.slice(0, 3)) {
          addRelation({
            kind: 'contracts',
            sourcePath: p,
            sourceDeclaration: call.caller,
            targetPath: hit.symbol.path,
            targetDeclaration: hit.symbol.id,
            name: hit.routePath,
            rule: 'http.route_call',
            evidence: {
              repoId, sha, path: p, blobId, startLine: call.line, endLine: call.line,
              symbol: hit.symbol.name, rule: 'http.route_call'
            }
          })
        }
      }
    }
  }

  // Explicit build / deployment contracts
  const contracts = extractBuildContracts(allConfigs, importIndex.fileSet, blobs, repoId, sha)
  for (const c of contracts) {
    addRelation({
      kind: c.kind,
      sourcePath: c.sourcePath,
      sourceDeclaration: null,
      targetPath: c.targetPath,
      targetDeclaration: null,
      name: c.name,
      rule: c.evidence.rule,
      evidence: c.evidence
    })
  }

  const relations = [...relationMap.values()].sort((a, b) =>
    a.sourcePath.localeCompare(b.sourcePath) ||
    a.evidence.startLine - b.evidence.startLine ||
    a.targetPath.localeCompare(b.targetPath) ||
    a.kind.localeCompare(b.kind) ||
    a.name.localeCompare(b.name)
  )

  unresolved.sort((a, b) => a.path.localeCompare(b.path) || a.startLine - b.startLine || a.id.localeCompare(b.id))
  for (const u of unresolved) {
    auditProblems.push({
      id: u.id, rule: u.rule, severity: 'warning',
      path: u.path, blobId: u.blobId, startLine: u.startLine, endLine: u.endLine,
      symbol: u.symbol || u.expression, value: 1, threshold: 0, message: u.reason
    })
  }
  auditProblems.sort((a, b) =>
    ({ high: 0, warning: 1, info: 2 }[a.severity] ?? 9) - ({ high: 0, warning: 1, info: 2 }[b.severity] ?? 9) ||
    a.path.localeCompare(b.path) || a.startLine - b.startLine || a.id.localeCompare(b.id)
  )

  // Phase 4: Build logical components (folder-independent) + Code view + Structure view
  const groups = buildLogicalGroups(fileMap, relations, contracts, repoId, sha, blobs)
  const fileToGroup = new Map()
  for (const g of groups) for (const gp of g.paths) fileToGroup.set(gp, g)

  // Code view: strictly layer -> component -> file -> entity (ZERO directory nodes!)
  const codeNodes = [{ id: 'code:', kind: 'root', name: 'Code', parent: null }]
  const layerIds = new Map()
  const ensureLayer = role => {
    const id = `code:layer:${role}`
    if (!layerIds.has(role)) {
      layerIds.set(role, id)
      const label = {
        presentation: 'Presentation', application: 'Application', domain: 'Domain',
        data: 'Data', tests: 'Tests', other: 'Unassigned'
      }[role] ?? role
      codeNodes.push({ id, parent: 'code:', kind: 'layer', role, name: label, files: 0, loc: 0 })
    }
    return id
  }

  for (const g of groups) {
    const layerId = ensureLayer(g.layer || 'domain')
    const compId = `code:c:${g.id}`
    const loc = g.paths.reduce((sum, p) => sum + (fileMap.get(p)?.lines ?? 0), 0)
    codeNodes.push({
      id: compId, parent: layerId, kind: 'component', role: g.layer || 'domain',
      name: g.name, files: g.paths.length, loc, evidence: g.evidence
    })
    const layerNode = codeNodes.find(n => n.id === layerId)
    if (layerNode) { layerNode.files += g.paths.length; layerNode.loc += loc }
    for (const p of g.paths) {
      const f = fileMap.get(p)
      const fileId = `code:f:${p}`
      codeNodes.push({
        id: fileId, parent: compId, kind: 'file', role: g.layer || 'domain',
        name: basename(p), path: p, blobId: f.blobId, language: LANGUAGE_DISPLAY[f.language] ?? 'Other',
        loc: f.lines, files: 1
      })
      for (const sym of f.symbols.slice(0, 60)) {
        codeNodes.push({
          id: `code:d:${sym.id}`, parent: fileId, kind: 'entity', role: g.layer || 'domain',
          name: sym.qualifiedName, path: p, blobId: f.blobId, line: sym.startLine, endLine: sym.endLine
        })
      }
    }
  }

  // Unassigned files (no relations yet) go under "other" layer without fabricating folder components
  const unassigned = sourcePaths.filter(p => !fileToGroup.has(p))
  if (unassigned.length) {
    const otherLayer = ensureLayer('other')
    for (const p of unassigned) {
      const f = fileMap.get(p)
      const fileId = `code:f:${p}`
      codeNodes.push({
        id: fileId, parent: otherLayer, kind: 'file', role: 'other',
        name: basename(p), path: p, blobId: f.blobId, language: LANGUAGE_DISPLAY[f.language] ?? 'Other',
        loc: f.lines, files: 1
      })
      const layerNode = codeNodes.find(n => n.id === otherLayer)
      if (layerNode) { layerNode.files += 1; layerNode.loc += f.lines }
    }
  }

  // Logical view (for PR view & MarkView projection compatibility)
  const logicalNodes = [{ id: 'l:', kind: 'root', name: 'Logical', parent: null }]
  const assignments = {}
  for (const g of groups) {
    const cid = `l:c:${g.id}`
    logicalNodes.push({
      id: cid, parent: 'l:', kind: 'component', role: g.layer || 'domain',
      name: g.name, files: g.paths.length,
      loc: g.paths.reduce((s, p) => s + (fileMap.get(p)?.lines ?? 0), 0)
    })
    for (const p of g.paths) {
      assignments[p] = { component: g.id }
      const f = fileMap.get(p)
      logicalNodes.push({
        id: `l:f:${p}`, parent: cid, kind: 'file', role: g.layer || 'domain',
        name: basename(p), path: p, blobId: f.blobId, loc: f.lines, files: 1
      })
    }
  }
  if (unassigned.length) {
    logicalNodes.push({ id: 'l:c:_other', parent: 'l:', kind: 'component', role: 'other', name: 'Unassigned', files: unassigned.length, loc: unassigned.reduce((s, p) => s + (fileMap.get(p)?.lines ?? 0), 0) })
    for (const p of unassigned) {
      const f = fileMap.get(p)
      logicalNodes.push({ id: `l:f:${p}`, parent: 'l:c:_other', kind: 'file', role: 'other', name: basename(p), path: p, blobId: f.blobId, loc: f.lines, files: 1 })
    }
  }

  // Structure view (modules): ONLY view using directory tree hierarchy
  const structNodes = [{ id: 'm:', kind: 'root', name: 'Structure', parent: null }]
  const dirNodes = new Map()
  const ensureDir = dir => {
    if (!dir) return 'm:'
    if (dirNodes.has(dir)) return dirNodes.get(dir).id
    const parent = ensureDir(dirname(dir))
    const node = { id: `m:${dir}`, parent, kind: 'dir', name: basename(dir), path: dir, files: 0, loc: 0 }
    dirNodes.set(dir, node)
    structNodes.push(node)
    return node.id
  }
  for (const p of allPaths) {
    const dir = dirname(p)
    const parentId = ensureDir(dir)
    const f = fileMap.get(p)
    const loc = f ? f.lines : normalizeLines(allConfigs[p] ?? '').length
    structNodes.push({
      id: `m:${p}`, parent: parentId, kind: 'file', name: basename(p), path: p,
      blobId: blobs[p]?.blobId ?? null, language: f ? (LANGUAGE_DISPLAY[f.language] ?? 'Other') : 'Config',
      loc, files: 1, component: fileToGroup.get(p)?.id ?? null
    })
    for (let cur = dir; cur; cur = dirname(cur)) {
      const dn = dirNodes.get(cur)
      if (dn) { dn.files += 1; dn.loc += loc }
    }
  }

  // Map relations onto each view's edges with full evidence
  const codeNodeIds = new Set(codeNodes.map(n => n.id))
  const logicalNodeIds = new Set(logicalNodes.map(n => n.id))
  const structNodeIds = new Set(structNodes.map(n => n.id))

  const codeEdges = []
  const logicalEdges = []
  const structEdges = []

  for (const r of relations) {
    const cSrc = `code:f:${r.sourcePath}`
    const cTgt = `code:f:${r.targetPath}`
    if (codeNodeIds.has(cSrc) && codeNodeIds.has(cTgt)) {
      codeEdges.push({ source: cSrc, target: cTgt, kind: r.kind, weight: 1, label: r.name, rule: r.rule, evidence: r.evidence })
    }
    const lSrc = `l:f:${r.sourcePath}`
    const lTgt = `l:f:${r.targetPath}`
    if (logicalNodeIds.has(lSrc) && logicalNodeIds.has(lTgt)) {
      logicalEdges.push({ source: lSrc, target: lTgt, kind: r.kind, weight: 1, label: r.name, rule: r.rule, evidence: r.evidence })
    }
    const sSrc = `m:${r.sourcePath}`
    const sTgt = `m:${r.targetPath}`
    if (structNodeIds.has(sSrc) && structNodeIds.has(sTgt)) {
      structEdges.push({ source: sSrc, target: sTgt, kind: r.kind, weight: 1, label: r.name, rule: r.rule, evidence: r.evidence })
    }
  }

  // Build bounded verified evidence excerpts for every cited file+line (so evidence opens instantaneously after auth recheck)
  const fileIndex = {}
  for (const p of allPaths) {
    const text = allTexts[p] ?? allConfigs[p] ?? ''
    const lines = normalizeLines(text)
    fileIndex[p] = {
      path: p,
      blobId: blobs[p]?.blobId ?? null,
      sha256: blobs[p]?.sha256 ?? sha256Text(lines.join('\n')),
      linesCount: lines.length,
      language: fileMap.has(p) ? (LANGUAGE_DISPLAY[fileMap.get(p).language] ?? 'Other') : 'Config',
      symbols: (fileMap.get(p)?.symbols ?? []).map(({ id, name, qualifiedName, kind, startLine, endLine }) => ({
        id, name, qualifiedName, kind, startLine, endLine
      }))
    }
  }

  // Store bounded snippets for cited lines (±4 context lines) so exact SHA evidence opens without re-reading disk
  const excerpts = {}
  let excerptCount = 0
  const MAX_EXCERPTS = 800
  const addExcerpt = (path, startLine, endLine, context = 4) => {
    if (excerptCount >= MAX_EXCERPTS) return
    const key = `${path}:${startLine}:${endLine}`
    if (excerpts[key]) return
    const text = allTexts[path] ?? allConfigs[path]
    if (text === undefined) return
    const lines = normalizeLines(text)
    if (!lines.length) return
    const from = Math.max(1, startLine - context)
    const to = Math.min(lines.length, Math.max(endLine, startLine) + context)
    excerpts[key] = {
      path,
      blobId: blobs[path]?.blobId ?? null,
      sha256: fileIndex[path]?.sha256 ?? null,
      startLine,
      endLine: Math.max(startLine, endLine),
      contextStart: from,
      contextEnd: to,
      lines: lines.slice(from - 1, to).map((content, idx) => ({ line: from + idx, text: content.slice(0, 400) }))
    }
    excerptCount++
  }
  for (const r of relations) addExcerpt(r.evidence.path, r.evidence.startLine, r.evidence.endLine)
  for (const u of unresolved) addExcerpt(u.path, u.startLine, u.endLine)
  for (const pr of auditProblems) addExcerpt(pr.path, pr.startLine, pr.endLine)
  for (const g of groups) for (const ev of g.evidence) addExcerpt(ev.path, ev.startLine, ev.endLine)
  // Also index every file's top lines & symbol definitions so clicking any file/symbol opens exact-SHA code
  for (const p of allPaths) {
    const meta = fileIndex[p]
    addExcerpt(p, 1, Math.min(meta?.linesCount ?? 1, 16), 0)
    for (const sym of (meta?.symbols ?? []).slice(0, 20)) {
      addExcerpt(p, sym.startLine, Math.min(sym.endLine, sym.startLine + 8), 2)
    }
  }

  const deterministicCore = {
    repoId,
    sha,
    analyzer: { name: ANALYZER_NAME, version: ANALYZER_VERSION, schemaVersion: SCHEMA_VERSION },
    groups,
    relations,
    unresolved,
    audit: {
      summary: {
        files: auditFiles.length,
        functions: auditFunctions.length,
        types: auditTypes.length,
        problems: auditProblems.length,
        high: auditProblems.filter(p => p.severity === 'high').length,
        warning: auditProblems.filter(p => p.severity === 'warning').length,
        unresolved: unresolved.length
      },
      files: auditFiles,
      functions: auditFunctions,
      types: auditTypes,
      problems: auditProblems
    }
  }

  const snapshotHash = sha256Text(JSON.stringify({
    analyzer: deterministicCore.analyzer,
    relations: relations.map(r => [r.kind, r.sourcePath, r.evidence.startLine, r.targetPath, r.name, r.rule]),
    groups: groups.map(g => [g.id, g.name, g.layer, g.paths]),
    unresolved: unresolved.map(u => [u.path, u.startLine, u.kind, u.rule, u.expression])
  }))

  return {
    ...deterministicCore,
    snapshotHash,
    assignments,
    files: fileIndex,
    excerpts,
    skipped: [...skipped].sort((a, b) => a.path.localeCompare(b.path)),
    views: [
      { id: 'code', nodes: codeNodes, edges: codeEdges },
      { id: 'logical', nodes: logicalNodes, edges: logicalEdges },
      { id: 'modules', nodes: structNodes, edges: structEdges }
    ],
    counts: {
      files: sourcePaths.length,
      configs: Object.keys(allConfigs).length,
      components: groups.length,
      relations: relations.length,
      unresolved: unresolved.length,
      auditProblems: auditProblems.length,
      skipped: skipped.length
    },
    providerCalls: 0,
    tokensUsed: 0
  }
}
