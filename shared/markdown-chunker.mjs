// Pure structure-aware Markdown splitter and skeleton verifier.
// Ported from MarkView MarkView/Models/Workspace/MarkdownDocumentChunker.swift
// at commit 1f99a29956f132d3f1acf76708c2b69495e5ac4f (MIT License, Copyright (c) 2026 Boris).
// Preserves exact text and separators for lossless reassembly without cutting through
// YAML front matter, fenced code blocks, GFM tables, lists, or block quotes.

function fenceMarker (line) {
  const text = line.trim()
  const first = text[0]
  if (first !== '`' && first !== '~') return null
  let length = 0
  while (length < text.length && text[length] === first) length++
  return length >= 3 ? { char: first, count: length } : null
}

function isBlank (line) { return line.trim().length === 0 }
function isHeading (line) { return /^#{1,6}\s/.test(line.trim()) }
function isListItem (line) { return /^\s{0,3}(?:[-*+]|\d+[.)])\s/.test(line) }
function isQuote (line) { return line.trim().startsWith('>') }
function isIndented (line) { return line.startsWith('  ') || line.startsWith('\t') }

function isTableDelimiter (line) {
  const text = line.trim()
  if (!text.includes('-') || !text.includes('|')) return false
  return /^[|\-: ]+$/.test(text)
}

function isTableStart (lines, i) {
  return lines[i].includes('|') && i + 1 < lines.length && isTableDelimiter(lines[i + 1])
}

function startsNewBlock (lines, i) {
  return fenceMarker(lines[i]) !== null || isHeading(lines[i]) || isListItem(lines[i]) || isQuote(lines[i]) || isTableStart(lines, i)
}

function computeBlockRanges (lines) {
  const count = lines.length
  const ranges = []
  let i = 0

  if (count > 1 && lines[0].trim() === '---') {
    let closing = 1
    while (closing < count && lines[closing].trim() !== '---') closing++
    if (closing < count) {
      ranges.push({ start: 0, end: closing + 1, translatable: false, kind: 'frontmatter' })
      i = closing + 1
    }
  }

  while (i < count) {
    if (isBlank(lines[i])) { i++; continue }
    const fence = fenceMarker(lines[i])
    if (fence) {
      let j = i + 1
      while (j < count) {
        const close = fenceMarker(lines[j])
        if (close && close.char === fence.char && close.count >= fence.count) break
        j++
      }
      const end = j < count ? j + 1 : j
      ranges.push({ start: i, end, translatable: false, kind: 'fence' })
      i = end
      continue
    }
    let end
    let kind = 'paragraph'
    if (isTableStart(lines, i)) {
      kind = 'table'
      end = i + 2
      while (end < count && !isBlank(lines[end]) && lines[end].includes('|')) end++
    } else if (isQuote(lines[i])) {
      kind = 'quote'
      end = i + 1
      while (end < count) {
        if (isBlank(lines[end])) {
          let next = end
          while (next < count && isBlank(lines[next])) next++
          if (next < count && isQuote(lines[next])) end = next
          else break
        } else if (isQuote(lines[end]) || !startsNewBlock(lines, end)) {
          end++
        } else {
          break
        }
      }
    } else if (isListItem(lines[i])) {
      kind = 'list'
      end = i + 1
      while (end < count) {
        if (isBlank(lines[end])) {
          let next = end
          while (next < count && isBlank(lines[next])) next++
          if (next < count && (isListItem(lines[next]) || isIndented(lines[next]))) {
            end = next
          } else {
            break
          }
        } else if (isListItem(lines[end]) || isIndented(lines[end]) || !startsNewBlock(lines, end)) {
          end++
        } else {
          break
        }
      }
    } else if (isHeading(lines[i])) {
      kind = 'heading'
      end = i + 1
    } else {
      end = i + 1
      while (end < count && !isBlank(lines[end]) && !startsNewBlock(lines, end)) end++
    }
    ranges.push({ start: i, end, translatable: true, kind })
    i = end
  }
  return ranges
}

/** Break Markdown into atomic blocks; YAML front matter and fenced code blocks are non-translatable. */
export function tokenizeMarkdown (markdown) {
  const source = String(markdown ?? '')
  const lines = source.split('\n')
  const ranges = computeBlockRanges(lines)
  if (!ranges.length) return { prefix: source, blocks: [] }

  const pieces = lines.map((line, i) => (i < lines.length - 1 ? `${line}\n` : line))
  const prefix = pieces.slice(0, ranges[0].start).join('')
  const blocks = ranges.map((range, idx) => {
    let text = pieces.slice(range.start, range.end).join('')
    let separator = ''
    if (text.endsWith('\r\n')) {
      text = text.slice(0, -2)
      separator = '\r\n'
    } else if (text.endsWith('\n')) {
      text = text.slice(0, -1)
      separator = '\n'
    }
    const nextStart = idx + 1 < ranges.length ? ranges[idx + 1].start : pieces.length
    separator += pieces.slice(range.end, nextStart).join('')
    return { text, separator, isTranslatable: range.translatable, kind: range.kind, startLine: range.start + 1, endLine: range.end }
  })
  return { prefix, blocks }
}

/** Split Markdown into bounded chunks without cutting through tables, lists, quotes, or fenced blocks. */
export function splitMarkdown (markdown, maxChars = 4000) {
  const { prefix, blocks } = tokenizeMarkdown(markdown)
  const chunks = []
  let current = []

  const flush = () => {
    if (!current.length) return
    let text = ''
    for (let i = 0; i < current.length; i++) {
      text += current[i].text
      if (i < current.length - 1) text += current[i].separator
    }
    chunks.push({ text, separator: current.at(-1).separator, isTranslatable: true })
    current = []
  }

  for (const block of blocks) {
    if (!block.isTranslatable) {
      flush()
      chunks.push({ text: block.text, separator: block.separator, isTranslatable: false })
      continue
    }
    const currentLength = current.reduce((n, b) => n + b.text.length + b.separator.length, 0)
    if (current.length && currentLength + block.text.length > maxChars) flush()
    current.push(block)
  }
  flush()
  return { prefix, chunks }
}

/** Losslessly reassemble prefix + chunks back into the exact original Markdown string. */
export function reassembleMarkdown ({ prefix, chunks }) {
  return (prefix ?? '') + (chunks ?? []).map(c => c.text + c.separator).join('')
}

/** Compute the structural skeleton fingerprint of a Markdown fragment. */
export function markdownSkeleton (text) {
  const result = { headingLevels: [], tableRows: 0, listItems: 0, fences: 0, quoteLines: 0 }
  let insideFence = false
  for (const rawLine of String(text ?? '').split('\n')) {
    const line = rawLine.trim()
    if (line.startsWith('```') || line.startsWith('~~~')) {
      result.fences++
      insideFence = !insideFence
      continue
    }
    if (insideFence || !line) continue
    const heading = /^(#{1,6})(?=\s)/.exec(line)
    if (heading) result.headingLevels.push(heading[1].length)
    else if (line.startsWith('>')) result.quoteLines++
    else if (line.includes('|')) result.tableRows++
    else if (/^\s{0,3}(?:[-*+]|\d+[.)])\s/.test(rawLine)) result.listItems++
  }
  return result
}
