// Unit tests ported from MarkView @1f99a29956f132d3f1acf76708c2b69495e5ac4f for the shared Wave 1 pure modules:
// - shared/document-files.mjs (markview-document-files.js / document-files.test.js)
// - shared/markdown-chunker.mjs (MarkdownDocumentChunker.swift)
// - shared/visual-diff.mjs (QAVisualDiff.swift)
// - shared/deployment-verification.mjs (DeploymentVerification.swift & SmokeChecks.swift)
// - shared/qa-exporter.mjs (QARegressionExporter.swift)
// - server/usage.mjs deduplicateAttempts (UsageLedger.swift monotonic deduplication)
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  resolveRepoRelativePath, normalizeRepoPath, pictureURL, pictureSrcset, isExcludedRepoPath
} from '../shared/document-files.mjs'
import {
  tokenizeMarkdown, splitMarkdown, reassembleMarkdown, markdownSkeleton
} from '../shared/markdown-chunker.mjs'
import {
  encodePNG, decodePNG, renderSolidPNG, comparePNG
} from '../shared/visual-diff.mjs'
import {
  isFullHexSha, shortRevision, compareRevisions, evaluateSmokeChecks, qualifiesDeploymentGate
} from '../shared/deployment-verification.mjs'
import {
  scrubUrl, scanForLeakedSecrets, exportPlaywrightRegression
} from '../shared/qa-exporter.mjs'
import { deduplicateAttempts } from '../server/usage.mjs'

test('document-files: MarkView document-files.test.js cases + traversal/secret safety', () => {
  assert.equal(normalizeRepoPath('docs/./README.md'), 'docs/README.md')
  assert.equal(normalizeRepoPath('docs/guide/spec.md'), 'docs/guide/spec.md')
  assert.equal(normalizeRepoPath('/abs/path.md'), null)
  assert.equal(normalizeRepoPath('docs\\win\\file.md'), null)
  assert.equal(normalizeRepoPath('../etc/passwd'), null)
  assert.equal(normalizeRepoPath('docs/../../secret'), null)
  assert.equal(normalizeRepoPath('docs/\0evil.md'), null)

  assert.equal(resolveRepoRelativePath('../images/flow.png', 'docs/guide/intro.md'), 'docs/images/flow.png')
  assert.equal(resolveRepoRelativePath('./shot.png#zoom', 'docs/sub/page.md'), 'docs/sub/shot.png')
  assert.equal(resolveRepoRelativePath('../../outside.png', 'docs/intro.md'), null)
  assert.equal(resolveRepoRelativePath('https://cdn.example/a.png', 'docs/intro.md'), null)
  assert.equal(resolveRepoRelativePath('data:image/png;base64,abc', 'docs/intro.md'), null)

  const url = pictureURL('../img/arch.png', 'docs/sub/page.md', p => `/blob?p=${p}`)
  assert.equal(url, '/blob?p=docs/img/arch.png')
  assert.equal(pictureURL('https://example.com/a.png', 'docs/sub/page.md', p => p), null)
  const srcset = pictureSrcset('./a.png 1x, ./b.png 2x', 'docs/page.md', p => `/b/${p}`)
  assert.equal(srcset, '/b/docs/a.png 1x, /b/docs/b.png 2x')

  assert.equal(isExcludedRepoPath('.git/config'), true)
  assert.equal(isExcludedRepoPath('node_modules/pkg/index.js'), true)
  assert.equal(isExcludedRepoPath('.env'), true)
  assert.equal(isExcludedRepoPath('.env.production'), true)
  assert.equal(isExcludedRepoPath('.env.example'), false)
  assert.equal(isExcludedRepoPath('config/prod.key'), true)
  assert.equal(isExcludedRepoPath('config/custom.secret', ['config/custom.secret']), true)
  assert.equal(isExcludedRepoPath('docs/README.md'), false)
})

test('markdown-chunker: lossless reassembly across frontmatter, fences, GFM tables, lists and blockquotes', () => {
  const sample = [
    '---',
    'title: Wave 1 Architecture',
    'status: active',
    '---',
    '',
    '# Overview',
    '',
    'Paragraph one with `inline code` and **bold**.',
    '',
    '| Tool | Source | Status |',
    '| --- | --- | --- |',
    '| X-Ray | MarkView | Ready |',
    '| QA | MarkView | Ready |',
    '',
    '```js',
    'function greet () {',
    '  // # Not a heading inside fence',
    '  return "hello"',
    '}',
    '```',
    '',
    '> Blockquote line 1',
    '> Blockquote line 2',
    '',
    '- item one',
    '- item two',
    '  - nested item',
    ''
  ].join('\n')

  const { blocks } = tokenizeMarkdown(sample)
  assert.ok(blocks.some(t => t.kind === 'frontmatter'))
  assert.ok(blocks.some(t => t.kind === 'table'))
  assert.ok(blocks.some(t => t.kind === 'fence'))
  assert.ok(blocks.some(t => t.kind === 'quote'))
  assert.ok(blocks.some(t => t.kind === 'list'))

  const split = splitMarkdown(sample, 120)
  assert.ok(split.chunks.length >= 2)
  assert.equal(reassembleMarkdown(split), sample)
  assert.deepEqual(markdownSkeleton(sample), markdownSkeleton(reassembleMarkdown(split)))
})

test('visual-diff: zero-dep PNG round-trip, identical match, pixel diff ratio and dimension mismatch', () => {
  const makeSolid = (w, h, [r, g, b, a]) => {
    const px = new Uint8Array(w * h * 4)
    for (let i = 0; i < w * h; i++) {
      px[i * 4] = r; px[i * 4 + 1] = g; px[i * 4 + 2] = b; px[i * 4 + 3] = a
    }
    return px
  }
  const beforeRgba = makeSolid(16, 16, [20, 40, 80, 255])
  const afterChangedRgba = makeSolid(16, 16, [20, 40, 80, 255])
  for (let i = 0; i < 4; i++) {
    afterChangedRgba[i * 4] = 240
    afterChangedRgba[i * 4 + 1] = 20
    afterChangedRgba[i * 4 + 2] = 20
  }

  const beforePng = encodePNG(16, 16, beforeRgba)
  const decoded = decodePNG(beforePng)
  assert.equal(decoded.width, 16)
  assert.equal(decoded.height, 16)
  assert.deepEqual(decoded.bytes, beforeRgba)

  const same = comparePNG(beforePng, renderSolidPNG(16, 16, [20, 40, 80, 255]))
  assert.equal(same.matched, true)
  assert.equal(same.diffPixels, 0)
  assert.equal(same.diffRatio, 0)

  const changed = comparePNG(encodePNG(16, 16, afterChangedRgba), beforePng, { maxDiffPixelRatio: 0.01 })
  assert.equal(changed.matched, false)
  assert.equal(changed.diffPixels, 4)
  assert.equal(changed.totalPixels, 256)
  assert.ok(changed.diffPngBase64 && changed.diffPngBase64.length > 20)
  const diffDecoded = decodePNG(Buffer.from(changed.diffPngBase64, 'base64'))
  assert.equal(diffDecoded.width, 16)
  assert.equal(diffDecoded.height, 16)

  const wider = renderSolidPNG(20, 16, [20, 40, 80, 255])
  const mismatch = comparePNG(wider, beforePng)
  assert.equal(mismatch.matched, false)
  assert.match(mismatch.reason, /dimensions differ|mismatch/i)
})

test('deployment-verification: exact full SHA matching & SmokeChecks.swift matrix (no stale masking)', () => {
  const shaA = 'a'.repeat(40)
  const shaB = 'b'.repeat(40)
  assert.equal(isFullHexSha(shaA), true)
  assert.equal(isFullHexSha('a'.repeat(7)), false)
  assert.equal(shortRevision(shaA), shaA.slice(0, 12))

  assert.equal(compareRevisions(shaA, shaA), 'matched')
  assert.equal(compareRevisions(shaA, shaB), 'mismatch')
  assert.equal(compareRevisions(shaA, shaA.slice(0, 10)), 'mismatch')
  assert.equal(compareRevisions(shaA.slice(0, 10), shaA), 'mismatch')
  assert.equal(compareRevisions('', ''), 'unknownBoth')
  assert.equal(compareRevisions('', shaA), 'unknownExpected')
  assert.equal(compareRevisions(shaA, ''), 'unknownObserved')

  assert.equal(evaluateSmokeChecks([], []).outcome, 'Unknown')
  assert.equal(evaluateSmokeChecks(['version', 'health'], [
    { id: 'version', status: 'fail' },
    { id: 'health', status: 'unknown' }
  ]).outcome, 'Failed')
  assert.equal(evaluateSmokeChecks(['version', 'health'], [
    { id: 'version', status: 'ok' },
    { id: 'health', status: 'unknown' }
  ]).outcome, 'Unknown')
  assert.equal(evaluateSmokeChecks(['version', 'health'], [
    { id: 'version', status: 'ok' },
    { id: 'health', status: 'ok' },
    { id: 'optional-metrics', status: 'fail' }
  ]).outcome, 'Pass')

  assert.equal(qualifiesDeploymentGate({ status: 'succeeded', comparison: 'matched', healthReady: true, smokeOutcome: 'Pass' }), true)
  assert.equal(qualifiesDeploymentGate({ status: 'succeeded', comparison: 'mismatch', healthReady: true, smokeOutcome: 'Pass' }), false)
  assert.equal(qualifiesDeploymentGate({ status: 'succeeded', comparison: 'matched', healthReady: false, smokeOutcome: 'Failed' }), false)
})

test('qa-exporter: standalone Playwright export, URL credential scrubbing, and secret-leak refusal', () => {
  assert.equal(scrubUrl('https://alice:topsecret@example.test/app?token=abc&ok=1'), 'https://example.test/app?token=REDACTED&ok=1')

  const clean = exportPlaywrightRegression({
    scenario: {
      id: 'qasc_1',
      name: 'Health Check & Dashboard',
      kind: 'api',
      version: 2,
      targetUrl: 'http://127.0.0.1:4317',
      steps: [
        { type: 'http_request', label: 'Version endpoint', method: 'GET', path: '/api/version', expectStatus: 200 },
        { type: 'http_request', label: 'Health endpoint', method: 'GET', path: '/api/health', expectStatus: 200, expectJson: { ready: true } }
      ]
    },
    run: { id: 'qarun_1', status: 'passed', targetUrl: 'http://127.0.0.1:4317', expectedSha: 'c'.repeat(40), observedSha: 'c'.repeat(40) }
  })
  assert.ok(clean.files.some(f => f.relativePath.endsWith('.spec.mjs')))
  assert.ok(clean.files.some(f => f.relativePath === 'playwright.config.mjs'))
  assert.ok(clean.files.some(f => f.relativePath === 'README.md'))

  assert.throws(() => exportPlaywrightRegression({
    scenario: {
      id: 'qasc_2',
      name: 'Leaked Secret Scenario',
      kind: 'api',
      version: 1,
      targetUrl: 'http://127.0.0.1:4317',
      steps: [{ type: 'http_request', label: 'Bearer ghp_1234567890abcdefghijklmnop1234567890', method: 'GET', path: '/api/health' }]
    },
    run: { id: 'qarun_2', status: 'passed', targetUrl: 'http://127.0.0.1:4317' }
  }), err => err.code === 'SECRET_LEAK')
  assert.ok(scanForLeakedSecrets([{ relativePath: 't.mjs', content: 'sk-proj-1234567890abcdefghijklmnop', encoding: 'utf8' }]).length > 0)
})

test('usage deduplicateAttempts: monotonic high-water deduplication prevents double counting on reconnect/replay', () => {
  const rows = [
    { attempt_id: 'att_1', seconds: 10, usage: { totalTokens: 170, input: 100, cacheRead: 20, output: 50 }, cost: { usd: 0.01 } },
    { attempt_id: 'att_1', seconds: 8, usage: { totalTokens: 130, input: 80, cacheRead: 10, output: 40 }, cost: { usd: 0.005 } },
    { attempt_id: 'att_1', seconds: 14, usage: { totalTokens: 240, input: 140, cacheRead: 30, output: 70 }, cost: { usd: 0.02 } },
    { attempt_id: 'att_2', seconds: 5, usage: { totalTokens: 75, input: 50, cacheRead: 0, output: 25 }, cost: { usd: 0.004 } }
  ]
  const deduped = deduplicateAttempts(rows)
  assert.equal(deduped.length, 2)
  const a1 = deduped.find(r => r.attempt_id === 'att_1')
  assert.equal(a1.seconds, 14)
  assert.equal(a1.usage.totalTokens, 240)
  assert.equal(a1.usage.input, 140)
  assert.equal(a1.usage.cacheRead, 30)
  assert.equal(a1.usage.output, 70)
  assert.equal(a1.cost.usd, 0.02)
})
