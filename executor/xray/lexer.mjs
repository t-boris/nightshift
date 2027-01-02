// Static lexical stripper, symbol extractor, import parser, and call/reference extractor.
// Ported from MarkView @1f99a29956f132d3f1acf76708c2b69495e5ac4f:
//   StaticLexicalStripper.swift, StaticSymbolExtractor.swift, StaticImportParser*.swift,
//   StaticLineCandidates.swift, SourceSQL.swift, CodeAudit.swift (MIT License, Copyright (c) 2026 Boris).
import { normalizeLines } from './git-reader.mjs'

const EXT_LANG = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  swift: 'swift',
  go: 'go',
  py: 'python', pyi: 'python',
  rs: 'rust',
  sql: 'sql',
  json: 'config', toml: 'config', yml: 'config', yaml: 'config', mod: 'config'
}

export const LANGUAGE_DISPLAY = {
  javascript: 'JavaScript', typescript: 'TypeScript', swift: 'Swift',
  go: 'Go', python: 'Python', rust: 'Rust', sql: 'SQL', config: 'Config', other: 'Other'
}

export function languageForPath (path) {
  const base = path.split('/').at(-1)
  if (base === 'Dockerfile' || base.startsWith('Dockerfile.')) return 'config'
  if (base === 'go.mod' || base === 'Cargo.toml' || base === 'package.json') return 'config'
  const dot = base.lastIndexOf('.')
  if (dot < 0) return 'other'
  return EXT_LANG[base.slice(dot + 1).toLowerCase()] ?? 'other'
}

export function isTestPath (path) {
  const lower = path.toLowerCase()
  const base = lower.split('/').at(-1)
  return lower.startsWith('test/') || lower.startsWith('tests/') || lower.includes('/test/') || lower.includes('/tests/') ||
    lower.includes('__tests__/') || base.includes('.test.') || base.includes('.spec.') ||
    base.endsWith('_test.go') || base.endsWith('tests.swift') || base.endsWith('test.swift') ||
    base.startsWith('test_') && base.endsWith('.py')
}

export function isConfigurationPath (path) {
  const base = path.split('/').at(-1)
  return ['package.json', 'go.mod', 'Cargo.toml', 'Package.swift', 'tsconfig.json', 'jsconfig.json', 'vercel.json', 'tauri.conf.json'].includes(base) ||
    base === 'Dockerfile' || base.startsWith('Dockerfile.') ||
    /^\.github\/workflows\/.+\.ya?ml$/i.test(path)
}

/**
 * Replace comments (and optionally string/template literals) with ASCII spaces while preserving
 * every `\n` 1-to-1 so line numbers match the original file exactly.
 * Ported from MarkView StaticLexicalStripper.swift.
 */
export function stripCommentsAndStrings (text, language, { stripStrings = true } = {}) {
  const src = String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const out = []
  const n = src.length
  const hashComments = language === 'python' || language === 'config'
  const sqlComments = language === 'sql'
  const cStyle = ['javascript', 'typescript', 'swift', 'go', 'rust'].includes(language)

  let i = 0
  let inBlockComment = false
  let blockDepth = 0
  let inLineComment = false
  let quote = null // "'", '"', '`', "'''", '"""'

  while (i < n) {
    const ch = src[i]
    const next = i + 1 < n ? src[i + 1] : ''

    if (ch === '\n') {
      inLineComment = false
      if (quote === "'" || quote === '"') quote = null
      out.push('\n')
      i++
      continue
    }

    if (inLineComment) {
      out.push(' ')
      i++
      continue
    }

    if (inBlockComment) {
      if (language === 'swift' && ch === '/' && next === '*') {
        blockDepth++
        out.push(' ', ' ')
        i += 2
        continue
      }
      if (ch === '*' && next === '/') {
        blockDepth--
        if (blockDepth <= 0) inBlockComment = false
        out.push(' ', ' ')
        i += 2
        continue
      }
      out.push(' ')
      i++
      continue
    }

    if (quote) {
      if (quote.length === 3) {
        if (src.slice(i, i + 3) === quote) {
          out.push(stripStrings ? '   ' : quote)
          quote = null
          i += 3
          continue
        }
        out.push(stripStrings ? ' ' : ch)
        i++
        continue
      }
      if (ch === '\\' && quote !== '`') {
        out.push(stripStrings ? '  ' : src.slice(i, i + 2))
        i += 2
        continue
      }
      if (ch === '\\' && quote === '`') {
        out.push(stripStrings ? '  ' : src.slice(i, i + 2))
        i += 2
        continue
      }
      if (ch === quote) {
        out.push(stripStrings ? ' ' : ch)
        quote = null
        i++
        continue
      }
      out.push(stripStrings ? ' ' : ch)
      i++
      continue
    }

    // Comment starts
    if (cStyle && ch === '/' && next === '/') {
      inLineComment = true
      out.push(' ', ' ')
      i += 2
      continue
    }
    if (cStyle && ch === '/' && next === '*') {
      inBlockComment = true
      blockDepth = 1
      out.push(' ', ' ')
      i += 2
      continue
    }
    if (sqlComments && ch === '-' && next === '-') {
      inLineComment = true
      out.push(' ', ' ')
      i += 2
      continue
    }
    if (sqlComments && ch === '/' && next === '*') {
      inBlockComment = true
      blockDepth = 1
      out.push(' ', ' ')
      i += 2
      continue
    }
    if (hashComments && ch === '#') {
      inLineComment = true
      out.push(' ')
      i++
      continue
    }

    // String starts
    if (language === 'python' && (src.slice(i, i + 3) === '"""' || src.slice(i, i + 3) === "'''")) {
      quote = src.slice(i, i + 3)
      out.push(stripStrings ? '   ' : quote)
      i += 3
      continue
    }
    if (ch === '"' || ch === "'" || (ch === '`' && ['javascript', 'typescript', 'go'].includes(language))) {
      // Avoid treating Rust lifetime 'a as string literal
      if (language === 'rust' && ch === "'" && /[a-zA-Z_]/.test(next) && src[i + 2] !== "'") {
        out.push(ch)
        i++
        continue
      }
      quote = ch
      out.push(stripStrings ? ' ' : ch)
      i++
      continue
    }

    out.push(ch)
    i++
  }

  return normalizeLines(out.join(''))
}

function findBraceEnd (lines, startIdx) {
  let depth = 0
  let opened = false
  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i]
    for (let j = 0; j < line.length; j++) {
      if (line[j] === '{') { depth++; opened = true }
      else if (line[j] === '}') {
        depth--
        if (opened && depth <= 0) return i + 1
      }
    }
  }
  return opened ? lines.length : startIdx + 1
}

function findPythonBlockEnd (lines, startIdx) {
  const indentOf = s => s.length - s.trimStart().length
  const baseIndent = indentOf(lines[startIdx])
  let lastCode = startIdx + 1
  for (let i = startIdx + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (!trimmed) continue
    if (indentOf(lines[i]) <= baseIndent) break
    lastCode = i + 1
  }
  return lastCode
}

const SKIP_KEYWORDS = new Set([
  'if', 'else', 'for', 'while', 'switch', 'case', 'catch', 'try', 'finally', 'return',
  'throw', 'new', 'typeof', 'instanceof', 'void', 'delete', 'await', 'yield', 'super',
  'this', 'self', 'import', 'export', 'from', 'as', 'default', 'function', 'class',
  'const', 'let', 'var', 'async', 'static', 'public', 'private', 'protected', 'internal',
  'fileprivate', 'open', 'override', 'final', 'struct', 'enum', 'protocol', 'extension',
  'func', 'def', 'fn', 'impl', 'trait', 'pub', 'type', 'interface', 'package', 'guard',
  'defer', 'do', 'repeat', 'where', 'in', 'of', 'match', 'loop', 'with', 'assert', 'print',
  'console', 'Math', 'Object', 'Array', 'Map', 'Set', 'Promise', 'Number', 'String',
  'Boolean', 'Date', 'Error', 'JSON', 'RegExp', 'Buffer', 'URL', 'URLSearchParams', 'Symbol'
])

/**
 * Extract symbols (types, functions, methods, properties, SQL tables, HTTP routes) with exact 1-based line ranges.
 */
export function extractSymbols (path, text, language) {
  const rawLines = normalizeLines(text)
  const stripped = stripCommentsAndStrings(text, language, { stripStrings: true })
  const codeLines = stripCommentsAndStrings(text, language, { stripStrings: false })
  const symbols = []
  let pkg = null

  const pushSym = ({ name, kind, container = null, startLine, endLine, signatureEndLine = startLine, isDefaultExport = false, isExported = false }) => {
    const qualifiedName = container ? `${container}.${name}` : name
    const id = `${path}:${startLine}:${kind}:${qualifiedName}`
    symbols.push({
      id, path, name, qualifiedName, kind, container,
      startLine, endLine: Math.max(startLine, endLine),
      signatureEndLine: Math.max(startLine, signatureEndLine),
      isDefaultExport, isExported
    })
  }

  if (language === 'sql') {
    for (let i = 0; i < codeLines.length; i++) {
      const m = /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:"([^"]+)"|([a-zA-Z_][\w$]*))/i.exec(codeLines[i])
      if (m) {
        const name = (m[1] || m[2]).toLowerCase()
        let end = i + 1
        for (let j = i; j < codeLines.length; j++) {
          if (codeLines[j].includes(';')) { end = j + 1; break }
        }
        pushSym({ name, kind: 'table', startLine: i + 1, endLine: end, isExported: true })
      }
    }
    return { symbols, stripped, codeLines, rawLines, packageName: null }
  }

  if (language === 'python') {
    const containers = []
    for (let i = 0; i < stripped.length; i++) {
      const line = stripped[i]
      const trimmed = line.trim()
      if (!trimmed) continue
      const indent = line.length - trimmed.length
      while (containers.length && containers.at(-1).indent >= indent) containers.pop()
      const cls = /^class\s+([A-Za-z_]\w*)/.exec(trimmed)
      if (cls) {
        const endLine = findPythonBlockEnd(stripped, i)
        pushSym({ name: cls[1], kind: 'type', startLine: i + 1, endLine, isExported: !cls[1].startsWith('_') })
        containers.push({ name: cls[1], indent, endLine })
        continue
      }
      const fn = /^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/.exec(trimmed)
      if (fn) {
        const container = containers.at(-1)?.name ?? null
        const endLine = findPythonBlockEnd(stripped, i)
        pushSym({
          name: fn[1], kind: container ? 'method' : 'function', container,
          startLine: i + 1, endLine, isExported: !fn[1].startsWith('_')
        })
      }
    }
    return { symbols, stripped, codeLines, rawLines, packageName: null }
  }

  // Brace-scoped languages: JS/TS, Swift, Go, Rust
  const scopeStack = [] // { name, depth }
  let braceDepth = 0

  for (let i = 0; i < stripped.length; i++) {
    const line = stripped[i]
    const codeLine = codeLines[i] ?? ''
    const trimmed = line.trim()
    const lineNo = i + 1

    const activeContainer = scopeStack.length ? scopeStack.at(-1).name : null

    if (language === 'go') {
      const pm = /^package\s+([A-Za-z_]\w*)/.exec(trimmed)
      if (pm && !pkg) pkg = pm[1]
      const tm = /^type\s+([A-Za-z_]\w*)\s+(?:struct|interface)\b/.exec(trimmed)
      if (tm) {
        const endLine = line.includes('{') ? findBraceEnd(stripped, i) : lineNo
        pushSym({ name: tm[1], kind: 'type', startLine: lineNo, endLine, isExported: /^[A-Z]/.test(tm[1]) })
      }
      const fm = /^func\s+(?:\(\s*\w+\s+\*?([A-Za-z_]\w*)\s*\)\s+)?([A-Za-z_]\w*)\s*\(/.exec(trimmed)
      if (fm) {
        const container = fm[1] || null
        const endLine = findBraceEnd(stripped, i)
        pushSym({
          name: fm[2], kind: container ? 'method' : 'function', container,
          startLine: lineNo, endLine, isExported: /^[A-Z]/.test(fm[2])
        })
      }
    } else if (language === 'swift') {
      const tm = /^(?:(?:public|internal|private|fileprivate|open|final|indirect|actor)\s+)*(class|struct|enum|protocol|extension)\s+([A-Za-z_]\w*)/.exec(trimmed)
      if (tm) {
        const endLine = findBraceEnd(stripped, i)
        if (tm[1] !== 'extension') {
          pushSym({ name: tm[2], kind: 'type', startLine: lineNo, endLine, isExported: /\b(?:public|open)\b/.test(trimmed) })
        }
        scopeStack.push({ name: tm[2], depth: braceDepth + 1 })
      }
      const fm = /^(?:(?:@\w+(?:\([^)]*\))?\s+)*(?:public|internal|private|fileprivate|open|static|class|override|mutating|nonmutating|nonisolated|final|async)\s+)*func\s+([A-Za-z_]\w*)\s*(?:<[^>]*>)?\s*\(/.exec(trimmed)
      if (fm) {
        const endLine = line.includes('{') ? findBraceEnd(stripped, i) : lineNo
        pushSym({
          name: fm[1], kind: activeContainer ? 'method' : 'function', container: activeContainer,
          startLine: lineNo, endLine, isExported: /\b(?:public|open)\b/.test(trimmed)
        })
      }
      const prop = /^(?:(?:public|internal|private|fileprivate|open|static|class)\s+)*(?:let|var)\s+([A-Za-z_]\w*)\b/.exec(trimmed)
      if (prop && !fm && (activeContainer || braceDepth === 0)) {
        const endLine = line.includes('{') && !line.includes('=') ? findBraceEnd(stripped, i) : lineNo
        pushSym({
          name: prop[1], kind: 'property', container: activeContainer,
          startLine: lineNo, endLine, isExported: /\b(?:public|open)\b/.test(trimmed)
        })
      }
    } else if (language === 'rust') {
      const tm = /^(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait)\s+([A-Za-z_]\w*)/.exec(trimmed)
      if (tm) {
        const endLine = line.includes('{') ? findBraceEnd(stripped, i) : lineNo
        pushSym({ name: tm[1], kind: 'type', startLine: lineNo, endLine, isExported: /^pub\b/.test(trimmed) })
        if (line.includes('{')) scopeStack.push({ name: tm[1], depth: braceDepth + 1 })
      }
      const im = /^impl(?:<[^>]*>)?\s+(?:[A-Za-z_]\w*\s+for\s+)?([A-Za-z_]\w*)/.exec(trimmed)
      if (im && line.includes('{')) {
        scopeStack.push({ name: im[1], depth: braceDepth + 1 })
      }
      const fm = /^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)\s*(?:<[^>]*>)?\s*\(/.exec(trimmed)
      if (fm) {
        const endLine = line.includes('{') ? findBraceEnd(stripped, i) : lineNo
        pushSym({
          name: fm[1], kind: activeContainer ? 'method' : 'function', container: activeContainer,
          startLine: lineNo, endLine, isExported: /^pub\b/.test(trimmed)
        })
      }
    } else if (language === 'javascript' || language === 'typescript') {
      const isExp = /^export\b/.test(trimmed)
      const isDef = /^export\s+default\b/.test(trimmed)
      const cls = /^(?:export\s+(?:default\s+)?)?(?:abstract\s+)?(?:class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/.exec(trimmed)
      if (cls) {
        const endLine = line.includes('{') ? findBraceEnd(stripped, i) : lineNo
        pushSym({ name: cls[1], kind: 'type', startLine: lineNo, endLine, isDefaultExport: isDef, isExported: isExp })
        if (line.includes('{') && /\bclass\b/.test(trimmed)) scopeStack.push({ name: cls[1], depth: braceDepth + 1 })
      }
      const fn = /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\(/.exec(trimmed)
      if (fn) {
        const endLine = findBraceEnd(stripped, i)
        pushSym({ name: fn[1], kind: 'function', startLine: lineNo, endLine, isDefaultExport: isDef, isExported: isExp })
      } else if (!cls) {
        const varFn = /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=]+)?=>|[A-Za-z_$][\w$]*\s*=>)/.exec(trimmed)
        if (varFn) {
          const hasBlock = line.includes('{')
          const endLine = hasBlock ? findBraceEnd(stripped, i) : lineNo
          pushSym({ name: varFn[1], kind: 'function', startLine: lineNo, endLine, isExported: isExp })
        } else if (braceDepth === 0) {
          const exportedConst = /^export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)\b/.exec(trimmed)
          if (exportedConst) {
            pushSym({ name: exportedConst[1], kind: 'property', startLine: lineNo, endLine: lineNo, isExported: true })
          }
        } else if (activeContainer && scopeStack.at(-1)?.depth === braceDepth) {
          const meth = /^(?:(?:public|private|protected|static|async|get|set)\s+)*(#?[A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::[^{]+)?\{/.exec(trimmed)
          if (meth && !SKIP_KEYWORDS.has(meth[1])) {
            const endLine = findBraceEnd(stripped, i)
            pushSym({ name: meth[1], kind: 'method', container: activeContainer, startLine: lineNo, endLine })
          }
        }
      }
      // Explicit HTTP route declarations (e.g. NightShift route('GET', '/api/...'))
      const routeDecl = /\broute\(\s*['"`](GET|POST|PUT|PATCH|DELETE)['"`]\s*,\s*['"`](\/api\/[^'"`]+)['"`]/.exec(codeLine)
      if (routeDecl) {
        pushSym({
          name: `${routeDecl[1]} ${routeDecl[2]}`,
          kind: 'route',
          startLine: lineNo,
          endLine: lineNo,
          isExported: true
        })
      }
    }

    for (const ch of line) {
      if (ch === '{') braceDepth++
      else if (ch === '}') {
        braceDepth = Math.max(0, braceDepth - 1)
        while (scopeStack.length && braceDepth < scopeStack.at(-1).depth) scopeStack.pop()
      }
    }
  }

  return { symbols, stripped, codeLines, rawLines, packageName: pkg }
}

/**
 * Extract static imports AND dynamic/unresolvable import sites from a file.
 */
export function extractImports (path, text, language) {
  const codeLines = stripCommentsAndStrings(text, language, { stripStrings: false })
  const imports = []
  const dynamicImports = []

  if (language === 'javascript' || language === 'typescript') {
    let joined = ''
    let startLine = 1
    let collecting = false

    const flush = (stmt, lineNo) => {
      // Static ESM import / export ... from '...'
      const fromMatch = /\bfrom\s+['"]([^'"]+)['"]/.exec(stmt)
      if (fromMatch) {
        const spec = fromMatch[1]
        const names = {}
        const beforeFrom = stmt.slice(0, fromMatch.index)
        // Named bindings: { a, b as c }
        const namedMatch = /\{([^}]*)\}/.exec(beforeFrom)
        if (namedMatch) {
          for (const part of namedMatch[1].split(',')) {
            const p = part.trim().replace(/^type\s+/, '')
            if (!p) continue
            const alias = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(p)
            if (alias) names[alias[2]] = alias[1]
            else if (/^[A-Za-z_$][\w$]*$/.test(p)) names[p] = p
          }
        }
        // Namespace binding: * as ns
        const nsMatch = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(beforeFrom)
        if (nsMatch) names[nsMatch[1]] = '*'
        // Default binding: import Foo from '...' or import Foo, { ... } from '...'
        const defMatch = /^import\s+(?:type\s+)?([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(beforeFrom.trim())
        if (defMatch && defMatch[1] !== 'from') names[defMatch[1]] = ''
        const isReexport = /^export\b/.test(stmt.trim())
        imports.push({ line: lineNo, specifier: spec, names, isReexport })
        return
      }
      const bareImport = /^import\s+['"]([^'"]+)['"]/.exec(stmt.trim())
      if (bareImport) imports.push({ line: lineNo, specifier: bareImport[1], names: {}, isReexport: false })
    }

    for (let i = 0; i < codeLines.length; i++) {
      const line = codeLines[i]
      const trimmed = line.trim()
      if (!collecting && /^(?:import|export)\b/.test(trimmed) && !/^export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|var|interface|type|enum)\b/.test(trimmed)) {
        collecting = true
        startLine = i + 1
        joined = trimmed
      } else if (collecting) {
        joined += ' ' + trimmed
      }
      if (collecting) {
        if (/\bfrom\s+['"][^'"]+['"]/.test(joined) || /^import\s+['"][^'"]+['"]/.test(joined) || joined.includes(';')) {
          flush(joined, startLine)
          collecting = false
          joined = ''
        }
      }
      // CommonJS require('...') vs dynamic require(expr)
      for (const m of line.matchAll(/\brequire\s*\(\s*([^)]+)\)/g)) {
        const arg = m[1].trim()
        const lit = /^['"]([^'"]+)['"]$/.exec(arg)
        if (lit) imports.push({ line: i + 1, specifier: lit[1], names: {}, isReexport: false })
        else dynamicImports.push({ line: i + 1, expression: m[0], reason: 'dynamic_require' })
      }
      // Dynamic import(expr)
      for (const m of line.matchAll(/\bimport\s*\(\s*([^)]+)\)/g)) {
        const arg = m[1].trim()
        const lit = /^['"]([^'"]+)['"]$/.exec(arg)
        if (lit) imports.push({ line: i + 1, specifier: lit[1], names: {}, isReexport: false })
        else dynamicImports.push({ line: i + 1, expression: m[0], reason: 'dynamic_import' })
      }
    }
  } else if (language === 'go') {
    let inBlock = false
    for (let i = 0; i < codeLines.length; i++) {
      const trimmed = codeLines[i].trim()
      if (/^import\s*\($/.test(trimmed)) { inBlock = true; continue }
      if (inBlock) {
        if (trimmed === ')') { inBlock = false; continue }
        const m = /^(?:([A-Za-z_.]\w*)\s+)?"([^"]+)"/.exec(trimmed)
        if (m) imports.push({ line: i + 1, specifier: m[2], binding: m[1] || null, names: {} })
      } else {
        const m = /^import\s+(?:([A-Za-z_.]\w*)\s+)?"([^"]+)"/.exec(trimmed)
        if (m) imports.push({ line: i + 1, specifier: m[2], binding: m[1] || null, names: {} })
      }
    }
  } else if (language === 'python') {
    for (let i = 0; i < codeLines.length; i++) {
      const trimmed = codeLines[i].trim()
      const fromM = /^from\s+([.\w]+)\s+import\s+(.+)$/.exec(trimmed)
      if (fromM) {
        const names = {}
        for (const part of fromM[2].split(',')) {
          const p = part.trim()
          const alias = /^([A-Za-z_]\w*)\s+as\s+([A-Za-z_]\w*)$/.exec(p)
          if (alias) names[alias[2]] = alias[1]
          else if (/^[A-Za-z_]\w*$/.test(p)) names[p] = p
        }
        imports.push({ line: i + 1, specifier: fromM[1], names })
        continue
      }
      const impM = /^import\s+([A-Za-z_][\w.]*)(?:\s+as\s+([A-Za-z_]\w*))?/.exec(trimmed)
      if (impM) imports.push({ line: i + 1, specifier: impM[1], binding: impM[2] || impM[1].split('.').at(-1), names: {} })
    }
  } else if (language === 'swift') {
    for (let i = 0; i < codeLines.length; i++) {
      const m = /^(?:@\w+\s+)?import\s+(?:(?:typealias|struct|class|enum|protocol|let|var|func)\s+)?([A-Za-z_]\w*)/.exec(codeLines[i].trim())
      if (m) imports.push({ line: i + 1, specifier: m[1], names: {} })
    }
  } else if (language === 'rust') {
    for (let i = 0; i < codeLines.length; i++) {
      const trimmed = codeLines[i].trim()
      const u = /^use\s+([\w:{}*, ]+);/.exec(trimmed)
      if (u) imports.push({ line: i + 1, specifier: u[1].trim(), names: {} })
      const md = /^(?:pub\s+)?mod\s+([A-Za-z_]\w*)\s*;/.exec(trimmed)
      if (md) imports.push({ line: i + 1, specifier: `mod::${md[1]}`, names: { [md[1]]: '*' } })
    }
  }

  return { imports, dynamicImports }
}

/**
 * Extract call sites, type/identifier references, SQL table uses, and client API calls within a file.
 */
export function extractUsageSites (path, stripped, codeLines, symbols, language) {
  const calls = []
  const typeRefs = []
  const tableUses = []
  const routeCalls = []
  const dynamicCalls = []

  const enclosingSymbol = lineNo => {
    let best = null
    for (const s of symbols) {
      if (lineNo >= s.startLine && lineNo <= s.endLine) {
        if (!best || (s.endLine - s.startLine) < (best.endLine - best.startLine)) best = s
      }
    }
    return best
  }

  const declLines = new Set(symbols.map(s => s.startLine))

  for (let i = 0; i < stripped.length; i++) {
    const lineNo = i + 1
    const line = stripped[i]
    const rawCode = codeLines[i] ?? ''

    // SQL table uses in query strings (e.g. FROM work_item, JOIN pull_request_delivery, INSERT INTO code_analyzer_grant)
    for (const m of rawCode.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE)\s+([a-z][a-z0-9_]{2,60})\b/gi)) {
      const table = m[1].toLowerCase()
      if (!['select', 'where', 'values', 'set', 'null', 'true', 'false', 'table', 'index', 'all', 'any', 'each'].includes(table)) {
        tableUses.push({ line: lineNo, table, caller: enclosingSymbol(lineNo)?.id ?? null })
      }
    }

    // Client API calls: fetch('/api/...') or ui.api('/api/...')
    if (language === 'javascript' || language === 'typescript') {
      for (const m of rawCode.matchAll(/\b(?:fetch|api)\s*\(\s*[`'"]([^`'"]*\/api\/[^`'"]+)[`'"]/g)) {
        const cleaned = m[1].replace(/\$\{[^}]+\}/g, ':param').split('?')[0]
        routeCalls.push({ line: lineNo, path: cleaned, caller: enclosingSymbol(lineNo)?.id ?? null })
      }
      // Dynamic bracket call: obj[expr](...)
      for (const m of line.matchAll(/\b([A-Za-z_$][\w$]*)\s*\[[^\]]+\]\s*\(/g)) {
        if (!SKIP_KEYWORDS.has(m[1])) {
          dynamicCalls.push({ line: lineNo, expression: m[0], caller: enclosingSymbol(lineNo)?.id ?? null, reason: 'dynamic_dispatch' })
        }
      }
    }

    const caller = enclosingSymbol(lineNo)
    const isDeclLine = declLines.has(lineNo)

    // Function & method calls: receiver.name( or name(
    for (const m of line.matchAll(/(?:([A-Za-z_$][\w$]*)\.)?([A-Za-z_$][\w$]*)\s*\(/g)) {
      const receiver = m[1] || null
      const name = m[2]
      if (SKIP_KEYWORDS.has(name)) continue
      // Skip function/method declaration header itself
      if (isDeclLine && caller && caller.name === name && !receiver) continue
      calls.push({
        line: lineNo,
        caller: caller?.id ?? null,
        callerContainer: caller?.container ?? null,
        receiver,
        name,
        expression: receiver ? `${receiver}.${name}()` : `${name}()`
      })
    }

    // Qualified property / constant references (e.g. DiscountTable.rate, SERVICE_FEE, Swift type names)
    for (const m of line.matchAll(/\b([A-Z][A-Za-z0-9_]*)\b(?:\.([A-Za-z_]\w*))?/g)) {
      const left = m[1]
      const member = m[2] || null
      if (SKIP_KEYWORDS.has(left)) continue
      if (isDeclLine && caller && caller.name === left && !member) continue
      typeRefs.push({
        line: lineNo,
        caller: caller?.id ?? null,
        name: left,
        member,
        expression: member ? `${left}.${member}` : left
      })
    }
  }

  return { calls, typeRefs, tableUses, routeCalls, dynamicCalls }
}
