// Static X-Ray Engine, PR Workflow Impact, Citation Verifier, Dependency Tracer, Code Audit & JS Projections tests.
// Transferred from MarkView @1f99a29956f132d3f1acf76708c2b69495e5ac4f:
//   SourceCodeIndexTests.swift, XRayLogicalViewHostTests.swift, PRWorkflowImpactAnalyzerTests.swift,
//   PRWorkflowStaleCitationTests.swift, StaticDependencyTracerChainTests.swift, tools/tests/xray-projections.test.js
//   (MIT License, Copyright (c) 2026 Boris).
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { analyzeSnapshot } from '../executor/xray/index.mjs'
import { analyzePRWorkflowImpact, makeRevisionFile, mapLineRange } from '../executor/xray/pr-impact.mjs'
import { readTreeBlobs } from '../executor/xray/git-reader.mjs'
import { createXRayProjection } from '../web/xray-projections.js'

test('SourceCodeIndex equivalence: logical components follow code links across folders, keep shared code separate, and preserve identity across folder rename', () => {
  const files = {
    'one/Cart.swift': 'struct Cart { let prices: PriceBook }',
    'two/PriceBook.swift': 'struct PriceBook {}',
    'one/Mail.swift': 'struct Mail { let queue: Outbox }',
    'two/Outbox.swift': 'struct Outbox {}',
    'one/Lonely.swift': 'struct Lonely {}'
  }
  const snap = analyzeSnapshot({ texts: files, repoId: 'repo1', sha: '1'.repeat(40) })
  assert.deepEqual(snap.groups.map(g => g.paths).sort((a, b) => a[0].localeCompare(b[0])), [
    ['one/Cart.swift', 'two/PriceBook.swift'],
    ['one/Mail.swift', 'two/Outbox.swift']
  ])
  assert.equal(snap.providerCalls, 0)
  assert.equal(snap.tokensUsed, 0)
  // Code & Logical views contain ZERO directory nodes; ONLY Structure (modules) uses folders.
  assert.equal(snap.views.find(v => v.id === 'code').nodes.some(n => n.kind === 'dir'), false)
  assert.equal(snap.views.find(v => v.id === 'logical').nodes.some(n => n.kind === 'dir'), false)
  assert.equal(snap.views.find(v => v.id === 'modules').nodes.some(n => n.kind === 'dir'), true)

  // Shared Log used across many files stays separate and does not glue Cart and Mail together.
  const withShared = { ...files, 'shared/Log.swift': 'struct Log {}' }
  withShared['one/Cart.swift'] += '\nstruct Extra0 { let log: Log }'
  withShared['one/Mail.swift'] += '\nstruct Extra1 { let log: Log }'
  for (let i = 0; i < 6; i++) withShared[`use/User${i}.swift`] = `struct User${i} { let log: Log }`
  const sharedSnap = analyzeSnapshot({ texts: withShared, repoId: 'repo1', sha: '1'.repeat(40) })
  assert.ok(sharedSnap.groups.some(g => g.paths.includes('one/Cart.swift') && !g.paths.includes('one/Mail.swift')))
  assert.equal(sharedSnap.groups.filter(g => g.paths.includes('shared/Log.swift')).length, 1)

  // Renaming folders keeps the same logical components with new paths!
  const renamed = {
    'alpha/Cart.swift': files['one/Cart.swift'],
    'beta/PriceBook.swift': files['two/PriceBook.swift'],
    'alpha/Mail.swift': files['one/Mail.swift'],
    'beta/Outbox.swift': files['two/Outbox.swift'],
    'alpha/Lonely.swift': files['one/Lonely.swift']
  }
  const renamedSnap = analyzeSnapshot({ texts: renamed, repoId: 'repo1', sha: '2'.repeat(40) })
  assert.deepEqual(renamedSnap.groups.map(g => g.name), snap.groups.map(g => g.name))
  assert.deepEqual(renamedSnap.groups.map(g => g.paths).sort((a, b) => a[0].localeCompare(b[0])), [
    ['alpha/Cart.swift', 'beta/PriceBook.swift'],
    ['alpha/Mail.swift', 'beta/Outbox.swift']
  ])
})

test('SourceIndexRelations equivalence: Go packages/aliases, Swift extensions, JS/MJS imports, unresolved dynamic calls, and explicit build contracts', () => {
  const goSnap = analyzeSnapshot({
    texts: {
      'cmd/unrelated/main.go': 'package main\nimport calc "example.com/project/packages/go/internal"\nfunc main() { calc.Margin() }',
      'packages/go/internal/first.go': 'package optionsmath\nfunc Other() {}',
      'packages/go/internal/calculate.go': 'package optionsmath\nfunc Margin() {}'
    },
    configurations: { 'go.mod': 'module example.com/project\n' },
    repoId: 'repo-go', sha: 'a'.repeat(40)
  })
  const marginCall = goSnap.relations.find(r => r.kind === 'calls' && r.name === 'Margin')
  assert.ok(marginCall, 'aliased cross-package Go call resolved')
  assert.equal(marginCall.sourcePath, 'cmd/unrelated/main.go')
  assert.equal(marginCall.targetPath, 'packages/go/internal/calculate.go')

  // Swift extension + Go same-package calls
  const callSnap = analyzeSnapshot({
    texts: {
      'a/one.go': 'package orders\nfunc Run() { check() }',
      'a/two.go': 'package orders\nfunc check() {}',
      'b/Store.swift': 'final class Store {\n  func save() { flush() }\n}',
      'c/Store+Disk.swift': 'extension Store {\n  func flush() {}\n}'
    },
    repoId: 'repo-ext', sha: 'b'.repeat(40)
  })
  const callPairs = callSnap.relations.filter(r => r.kind === 'calls').map(r => `${r.sourcePath} > ${r.targetPath}`)
  assert.deepEqual(callPairs, ['a/one.go > a/two.go', 'b/Store.swift > c/Store+Disk.swift'])

  // JS/MJS with removed import target, dynamic import, dynamic dispatch, SQL table, HTTP route, and build contract
  const jsSnap = analyzeSnapshot({
    texts: {
      'web/ui.js': [
        'import { missingFn } from "./deleted.mjs"',
        'export async function load(name) {',
        '  const mod = await import(name)',
        '  mod[name]()',
        '  return fetch("/api/projects/p1/xray")',
        '}'
      ].join('\n'),
      'server/app.mjs': [
        'import { listRuns } from "./xray.mjs"',
        'route("GET", "/api/projects/:project/xray", {}, () => listRuns())'
      ].join('\n'),
      'server/xray.mjs': 'export function listRuns () { return db.query("SELECT * FROM xray_run") }',
      'db/039.sql': 'CREATE TABLE xray_run (id text PRIMARY KEY);'
    },
    configurations: {
      'package.json': JSON.stringify({ name: 'demo', scripts: { start: 'node server/app.mjs' } })
    },
    repoId: 'repo-js', sha: 'c'.repeat(40)
  })
  assert.ok(jsSnap.relations.some(r => r.rule === 'http.route_call' && r.sourcePath === 'web/ui.js' && r.targetPath === 'server/app.mjs'))
  assert.ok(jsSnap.relations.some(r => r.rule === 'call.static' && r.sourcePath === 'server/app.mjs' && r.targetPath === 'server/xray.mjs'))
  assert.ok(jsSnap.relations.some(r => r.rule === 'sql.table_reference' && r.sourcePath === 'server/xray.mjs' && r.targetPath === 'db/039.sql'))
  assert.ok(jsSnap.relations.some(r => r.kind === 'build_contract' && r.sourcePath === 'package.json' && r.targetPath === 'server/app.mjs'))
  assert.ok(jsSnap.unresolved.some(u => u.rule === 'import.missing_target' && u.expression === './deleted.mjs'))
  assert.ok(jsSnap.unresolved.some(u => u.rule === 'import.dynamic'))
  assert.ok(jsSnap.unresolved.some(u => u.rule === 'call.dynamic'))
})

test('PRWorkflowImpactAnalyzer, CitationVerifier, LineRangeMapper & StaticDependencyTracer equivalence', () => {
  // 1. Direct + Indirect (TS `as` alias 2-hop) + Unrelated file + QA states (linked / deleted / noLink)
  const baseCheckout = makeRevisionFile('src/checkout.ts', [
    'import { calcFee as computeFee } from "./helper"',
    'export function renderCheckout(amount: number) {',
    '  const ok = validateAmount(amount)',
    '  return ok ? computeFee(amount) : 0',
    '}',
    'export function validateAmount(amount: number) {',
    '  return amount > 0',
    '}',
    'export function renderReceipt() {',
    '  return "receipt"',
    '}'
  ].join('\n'))
  const headCheckout = makeRevisionFile('src/checkout.ts', [
    'import { calcFee as computeFee } from "./helper"',
    'export function renderCheckout(amount: number) {',
    '  const ok = validateAmount(amount)',
    '  return ok ? computeFee(amount) : 0',
    '}',
    'export function validateAmount(amount: number) {',
    '  return amount >= 1',
    '}',
    'export function renderReceipt() {',
    '  return "receipt"',
    '}'
  ].join('\n'))
  const baseHelper = makeRevisionFile('src/helper.ts', [
    'import { SERVICE_FEE } from "./rates"',
    'export function calcFee(n: number) {',
    '  return n + SERVICE_FEE',
    '}'
  ].join('\n'))
  const baseRates = makeRevisionFile('src/rates.ts', 'export const SERVICE_FEE = 2\n')
  const headRates = makeRevisionFile('src/rates.ts', 'export const SERVICE_FEE = 5\n')

  const diffText = [
    'diff --git a/src/checkout.ts b/src/checkout.ts',
    '--- a/src/checkout.ts',
    '+++ b/src/checkout.ts',
    '@@ -6,3 +6,3 @@',
    ' export function validateAmount(amount: number) {',
    '-  return amount > 0',
    '+  return amount >= 1',
    ' }',
    'diff --git a/src/rates.ts b/src/rates.ts',
    '--- a/src/rates.ts',
    '+++ b/src/rates.ts',
    '@@ -1 +1 @@',
    '-export const SERVICE_FEE = 2',
    '+export const SERVICE_FEE = 5'
  ].join('\n')

  const workflow = {
    id: 'wf-checkout',
    title: 'Checkout Flow',
    sourceHashes: { 'src/checkout.ts': baseCheckout.sha256 },
    nodes: [
      { id: 'step-render', title: 'Render checkout', sources: [{ path: 'src/checkout.ts', line: 2, endLine: 5 }] },
      { id: 'step-validate', title: 'Validate amount', sources: [{ path: 'src/checkout.ts', line: 6, endLine: 8 }] },
      { id: 'step-receipt', title: 'Render receipt', sources: [{ path: 'src/checkout.ts', line: 9, endLine: 11 }] }
    ]
  }
  const report = analyzePRWorkflowImpact({
    diffText,
    scenarios: [workflow],
    revisions: {
      base: { 'src/checkout.ts': baseCheckout, 'src/helper.ts': baseHelper, 'src/rates.ts': baseRates },
      head: { 'src/checkout.ts': headCheckout, 'src/helper.ts': baseHelper, 'src/rates.ts': headRates }
    },
    qa: {
      links: [
        { workflowId: 'wf-checkout', stepId: 'step-validate', scenarioId: 'qa-happy', scenarioTitle: 'Checkout happy' },
        { workflowId: 'wf-checkout', stepId: 'step-render', scenarioId: 'qa-old', scenarioTitle: 'Deleted fee scenario' }
      ],
      scenarios: [{ id: 'qa-happy', title: 'Checkout happy' }]
    }
  })
  assert.equal(report.coverage.isComplete, true)
  assert.equal(report.hits.direct.length, 1)
  assert.equal(report.hits.direct[0].stepId, 'step-validate')
  assert.equal(report.hits.direct[0].qaScenario.state, 'linked')
  assert.equal(report.hits.direct.some(h => h.stepId === 'step-receipt'), false)

  const rateHit = report.hits.indirect.find(h => h.stepId === 'step-render' && h.diff.path === 'src/rates.ts')
  assert.ok(rateHit, '2-hop indirect hit through TS alias to changed constant')
  assert.equal(rateHit.chain.length, 2)
  assert.deepEqual(rateHit.chain.map(c => c.toSymbol), ['calcFee', 'SERVICE_FEE'])
  assert.equal(rateHit.qaScenario.state, 'deleted')

  // 2. Reliably mapped stale citation across +15 line shift hits shifted range and ignores unshifted line!
  const originLines = Array.from({ length: 25 }, (_, i) => `pay_${i + 1}()`)
  const prepended = Array.from({ length: 15 }, (_, i) => `prepended_helper_${i + 1}()`)
  const baseLines = [...prepended, ...originLines]
  const originFile = makeRevisionFile('Sources/Payments.swift', originLines.join('\n'))
  const baseFile = makeRevisionFile('Sources/Payments.swift', baseLines.join('\n'))

  const mapped = mapLineRange([5, 9], originFile.lines, baseFile.lines)
  assert.deepEqual(mapped?.range, [20, 24])
  assert.equal(mapped?.exactBlockMove, true)

  const headShifted = [...baseLines]
  headShifted[21] = 'pay_7_updated_in_pr()'
  const shiftedDiff = [
    'diff --git a/Sources/Payments.swift b/Sources/Payments.swift',
    '--- a/Sources/Payments.swift',
    '+++ b/Sources/Payments.swift',
    '@@ -21,3 +21,3 @@',
    ' pay_6()',
    '-pay_7()',
    '+pay_7_updated_in_pr()',
    ' pay_8()'
  ].join('\n')
  const staleScenario = {
    id: 'wf-pay', title: 'Payment Capture',
    sourceHashes: { 'Sources/Payments.swift': originFile.sha256 },
    nodes: [{ id: 'step-cap', title: 'Capture', sources: [{ path: 'Sources/Payments.swift', line: 5, endLine: 9 }] }]
  }
  const mappedReport = analyzePRWorkflowImpact({
    diffText: shiftedDiff,
    scenarios: [staleScenario],
    revisions: {
      base: { 'Sources/Payments.swift': baseFile },
      head: { 'Sources/Payments.swift': makeRevisionFile('Sources/Payments.swift', headShifted.join('\n')) },
      originByPathAndHash: { 'Sources/Payments.swift': { [originFile.sha256]: originFile } }
    }
  })
  assert.equal(mappedReport.coverage.isComplete, true)
  assert.equal(mappedReport.hits.direct.length, 1)
  assert.equal(mappedReport.hits.direct[0].verification, 'mapped_base')
  assert.equal(mappedReport.hits.direct[0].isStale, true)
  assert.equal(mappedReport.hits.direct[0].diff.line, 22)

  // Editing original unshifted line 7 MUST NOT produce a false direct hit!
  const unshiftedDiff = [
    'diff --git a/Sources/Payments.swift b/Sources/Payments.swift',
    '--- a/Sources/Payments.swift',
    '+++ b/Sources/Payments.swift',
    '@@ -6,3 +6,3 @@',
    ' prepended_helper_6()',
    '-prepended_helper_7()',
    '+prepended_helper_7_modified()',
    ' prepended_helper_8()'
  ].join('\n')
  const unshiftedHead = [...baseLines]
  unshiftedHead[6] = 'prepended_helper_7_modified()'
  const noFalseHit = analyzePRWorkflowImpact({
    diffText: unshiftedDiff,
    scenarios: [staleScenario],
    revisions: {
      base: { 'Sources/Payments.swift': baseFile },
      head: { 'Sources/Payments.swift': makeRevisionFile('Sources/Payments.swift', unshiftedHead.join('\n')) },
      originByPathAndHash: { 'Sources/Payments.swift': { [originFile.sha256]: originFile } }
    }
  })
  assert.equal(noFalseHit.hits.direct.length, 0)

  // 3. Unverified stale citation omits raw line overlap and suppresses emptyStateMessage!
  const unverifiedReport = analyzePRWorkflowImpact({
    diffText: unshiftedDiff,
    scenarios: [staleScenario],
    revisions: {
      base: { 'Sources/Payments.swift': baseFile },
      head: { 'Sources/Payments.swift': makeRevisionFile('Sources/Payments.swift', unshiftedHead.join('\n')) },
      originByPathAndHash: {}
    }
  })
  assert.equal(unverifiedReport.hits.direct.length, 0)
  assert.equal(unverifiedReport.coverage.isComplete, false)
  assert.equal(unverifiedReport.emptyStateMessage, null)
  assert.deepEqual(unverifiedReport.incompleteWorkflows.map(w => w.workflowId), ['wf-pay'])

  // 4. Cyclic calls terminate cleanly & deletion on base revision finds indirect hit
  const cycleFile = makeRevisionFile('Sources/Cycle.swift', [
    'enum Cycle {',
    '  static func entry() { a() }',
    '  static func a() { b() }',
    '  static func b() { a(); leaf() }',
    '  static func leaf() { return 1 }',
    '}'
  ].join('\n'))
  const cycleHead = makeRevisionFile('Sources/Cycle.swift', cycleFile.text.replace('return 1', 'return 2'))
  const cycleDiff = [
    'diff --git a/Sources/Cycle.swift b/Sources/Cycle.swift',
    '--- a/Sources/Cycle.swift',
    '+++ b/Sources/Cycle.swift',
    '@@ -4,3 +4,3 @@',
    '   static func b() { a(); leaf() }',
    '-  static func leaf() { return 1 }',
    '+  static func leaf() { return 2 }',
    ' }'
  ].join('\n')
  const cycleReport = analyzePRWorkflowImpact({
    diffText: cycleDiff,
    scenarios: [{
      id: 'wf-cycle', title: 'Cycle',
      sourceHashes: { 'Sources/Cycle.swift': cycleFile.sha256 },
      nodes: [{ id: 's1', title: 'Entry', sources: [{ path: 'Sources/Cycle.swift', line: 2, endLine: 2 }] }]
    }],
    revisions: { base: { 'Sources/Cycle.swift': cycleFile }, head: { 'Sources/Cycle.swift': cycleHead } }
  })
  assert.equal(cycleReport.hits.indirect.length, 1)
  assert.deepEqual(cycleReport.hits.indirect[0].chain.map(c => c.toSymbol), ['Cycle.a', 'Cycle.b', 'Cycle.leaf'])

  // Deletion on base revision
  const callerBase = makeRevisionFile('Sources/Caller.swift', 'enum Caller {\n  static func submit() {\n    LegacyHelper.run()\n  }\n}')
  const legacyBase = makeRevisionFile('Sources/LegacyHelper.swift', 'enum LegacyHelper {\n  static func run() {\n    let x = 1\n  }\n}')
  const delDiff = [
    'diff --git a/Sources/LegacyHelper.swift b/Sources/LegacyHelper.swift',
    '--- a/Sources/LegacyHelper.swift',
    '+++ /dev/null',
    '@@ -1,5 +0,0 @@',
    '-enum LegacyHelper {',
    '-  static func run() {',
    '-    let x = 1',
    '-  }',
    '-}'
  ].join('\n')
  const delReport = analyzePRWorkflowImpact({
    diffText: delDiff,
    scenarios: [{
      id: 'wf-del', title: 'Checkout',
      sourceHashes: { 'Sources/Caller.swift': callerBase.sha256 },
      nodes: [{ id: 's1', title: 'Submit', sources: [{ path: 'Sources/Caller.swift', line: 2, endLine: 4 }] }]
    }],
    revisions: {
      base: { 'Sources/Caller.swift': callerBase, 'Sources/LegacyHelper.swift': legacyBase },
      head: { 'Sources/Caller.swift': callerBase }
    }
  })
  assert.equal(delReport.hits.indirect.length, 1)
  assert.equal(delReport.hits.indirect[0].diff.deleted, true)
  assert.equal(delReport.hits.indirect[0].chain[0].toSymbol, 'LegacyHelper.run')
})

test('MarkView xray-projections.test.js equivalence on web/xray-projections.js', () => {
  const A = createXRayProjection({ viewport: { width: () => 1200, height: () => 780 } })
  const code = { id: 'code', nodes: [{ id: 'code:', kind: 'root' }], edges: [] }
  for (const role of ['Order routing', 'Market data', 'indexed']) {
    const parent = 'code:layer:' + role
    code.nodes.push({ id: parent, name: role, role, parent: 'code:', kind: 'layer' })
    for (let i = 0; i < (role === 'indexed' ? 400 : 2); i++) {
      const id = role + i
      code.nodes.push({ id, parent, kind: 'component', name: id }, { id: id + ':file', parent: id, kind: 'file' })
    }
  }
  const functional = {
    id: 'functional',
    nodes: [
      { id: 'root', kind: 'root' },
      { id: 'trade', parent: 'root', kind: 'layer', role: 'Trading' },
      { id: 'order', parent: 'trade', kind: 'component' },
      { id: 'create', parent: 'order', kind: 'component' },
      { id: 'validate', parent: 'create', kind: 'reference', reference: 'risk' },
      { id: 'risk', parent: 'root', kind: 'component' }
    ],
    edges: [{ source: 'create', target: 'risk', weight: 3 }, { source: 'order', target: 'risk', weight: 8 }]
  }
  A.ui.payload = { snapshot: { views: [code, { id: 'logical', nodes: [], edges: [] }, functional] } }
  const nodes = () => new Map(A.buildElements().filter(e => e.group === 'nodes').map(e => [e.data.id, e.data]))
  const overview = nodes()
  assert.ok(overview.has('Order routing0') && overview.has('Market data0'))
  assert.notEqual(overview.get('Order routing0').fill, overview.get('Market data0').fill)
  assert.ok(overview.size < 50)
  A.ui.expanded.code = new Set(['code:layer:Order routing', 'Order routing0', 'code:layer:Market data', 'Market data1'])
  assert.ok(nodes().has('Market data1:file') && nodes().has('Order routing0:file'))

  A.ui.view = 'logical'
  assert.equal(A.currentView(), functional)
  assert.equal(nodes().get('order').parent, 'trade')
  assert.equal(A.buildElements().find(e => e.group === 'edges').data.weight, 11)

  A.ui.expanded.logical = new Set(['trade', 'order', 'create'])
  A.ui.drill.logical = 'order'
  assert.deepEqual([...nodes().keys()], ['order', 'create', 'validate'])
  assert.equal(A.indexView(functional).byId.get('validate').reference, 'risk')

  const file = { id: 'code:f:order.ts', kind: 'file', path: 'order.ts', parent: 'Order routing0' }
  code.nodes.push(file, { id: 'declaration', path: file.path, kind: 'entity', parent: file.id })
  functional.nodes.find(n => n.id === 'risk').implementations = ['declaration']
  functional.nodes.find(n => n.id === 'create').implementations = ['declaration']
  A.beginSnapshot()
  assert.deepEqual(A.representedFiles('trade', A.indexView(functional)), [file])

  // BUG-169: Code overview keeps all root layers alongside standalone root components
  A.ui.view = 'code'
  A.ui.drill.code = null
  A.ui.expanded.code.clear()
  code.nodes.push(
    { id: 'code:layer:application', name: 'Application', role: 'application', parent: 'code:', kind: 'layer' },
    { id: 'code:layer:data', name: 'Data', role: 'data', parent: 'code:', kind: 'layer' },
    { id: 'app0', parent: 'code:layer:application', kind: 'component', name: 'App' },
    { id: 'data0', parent: 'code:layer:data', kind: 'component', name: 'Store' },
    { id: 'prior0', parent: 'code:', kind: 'component', name: 'Previous analysis' }
  )
  A.beginSnapshot()
  const layeredOverview = nodes()
  assert.ok(layeredOverview.has('code:layer:application') && layeredOverview.has('code:layer:data') &&
    layeredOverview.has('code:layer:Order routing') && layeredOverview.has('prior0'))
})

test('git-reader: reads exact commit blobs only, ignores dirty checkout, skips symlinks and secretFiles', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ns-xray-git-'))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()
  try {
    git('init', '-b', 'main')
    git('config', 'user.name', 'Test')
    git('config', 'user.email', 'test@example.test')
    writeFileSync(join(dir, 'app.mjs'), 'export function run () { return 1 }\n')
    writeFileSync(join(dir, '.env'), 'API_SECRET=super-secret-value\n')
    symlinkSync('/etc/hosts', join(dir, 'escape-link'))
    git('add', '-A')
    git('commit', '-m', 'init')
    const sha = git('rev-parse', 'HEAD')

    // Dirty the working checkout — object-level reader MUST ignore uncommitted edits!
    writeFileSync(join(dir, 'app.mjs'), 'export function run () { return 999 }\n')
    writeFileSync(join(dir, 'untracked.mjs'), 'export const dirty = true\n')

    const tree = await readTreeBlobs(dir, sha, { secretFiles: ['.env'] })
    assert.equal(tree.sha, sha)
    assert.equal(tree.files.get('app.mjs')?.text, 'export function run () { return 1 }\n')
    assert.equal(tree.files.has('untracked.mjs'), false)
    assert.equal(tree.files.has('.env'), false)
    assert.equal(tree.files.has('escape-link'), false)
    assert.ok(tree.skipped.some(s => s.path === '.env' && s.reason === 'secret_file'))
    assert.ok(tree.skipped.some(s => s.path === 'escape-link' && s.reason === 'symlink'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
