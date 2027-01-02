// Wave 1 Step 4: End-to-end real-path verification of Personal X-Ray (F49), F06/F23 narrow Code Analyzer grants,
// dual-Mac deterministic equivalence, revocation, missing-copy prepare flow, foreign-resource rejection,
// PR Impact / Audit / Review persistence, real web UI, and provably zero model token spend.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBrowser } from './dom-harness.mjs'
import { createDatabase, Executor, Service, until } from './helpers.mjs'
import { processXRayRun } from '../executor/xray/worker.mjs'
import { addToWorkspace, setWorkspace } from '../executor/workspace.mjs'
import { Runner } from '../executor/runner.mjs'

let service, alice, bob, outsider, projectId, execA, execB
let repo1DirA, repo1DirB, repo2DirA
let deviceA, deviceB, logicalRepo1, logicalRepo2, localRepo1A, localRepo1B, localRepo2A
let shaV1, shaV2

const api = (cookie, path, method = 'GET', body, headers = {}) =>
  service.call('/api/' + path, { cookie, method, body, headers })

function makeGitRepo (remoteUrl, files) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ns-xray-repo-')))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()
  git('init', '-b', 'main')
  git('config', 'user.name', 'NightShift Fixture')
  git('config', 'user.email', 'fixture@example.test')
  git('remote', 'add', 'origin', remoteUrl)
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, rel)
    execFileSync('mkdir', ['-p', full.slice(0, full.lastIndexOf('/'))])
    writeFileSync(full, content)
  }
  git('add', '-A')
  git('commit', '-m', 'initial commit')
  return { dir, git, sha: () => git('rev-parse', 'HEAD') }
}

before(async () => {
  service = new Service(await createDatabase('ns_wave1_xray'))
  await service.start()
  await service.signIn()
  alice = service.cookie

  projectId = (await api(alice, 'projects', 'POST', { name: 'XRay Pilot' })).body.id
  const inviteBob = (await api(alice, `projects/${projectId}/invitations`, 'POST')).body.code
  const regBob = await api('', 'register', 'POST', {
    name: 'Bob Member', email: 'bob-xray@example.test', password: 'fixture-password-1', invitation: inviteBob
  })
  assert.equal(regBob.status, 201)
  bob = regBob.headers.get('set-cookie').split(';')[0]

  const inviteOut = (await api(alice, 'invitations', 'POST')).body.code
  const regOut = await api('', 'register', 'POST', {
    name: 'Outsider', email: 'outsider-xray@example.test', password: 'fixture-password-2', invitation: inviteOut
  })
  assert.equal(regOut.status, 201)
  outsider = regOut.headers.get('set-cookie').split(';')[0]

  // Build Repo 1 with exact commits shaV1 and shaV2, cloned identically on Mac A (Alice) and Mac B (Bob)
  const r1 = makeGitRepo('https://github.com/example-xray/service-one.git', {
    'package.json': JSON.stringify({ name: 'service-one', scripts: { start: 'node src/server.mjs' } }),
    'src/server.mjs': [
      'import { calculateTotal } from "./billing.mjs"',
      'export function handleOrder (items) {',
      '  return calculateTotal(items)',
      '}',
      'route("POST", "/api/orders", {}, () => handleOrder([]))'
    ].join('\n'),
    'src/billing.mjs': [
      'import { TAX_RATE } from "./rates.mjs"',
      'export function calculateTotal (items) {',
      '  return items.length * (1 + TAX_RATE)',
      '}'
    ].join('\n'),
    'src/rates.mjs': 'export const TAX_RATE = 0.1\n',
    'src/dynamic.mjs': 'export async function loadPlugin (p) { return import(p) }\n',
    'db/schema.sql': 'CREATE TABLE orders (id text PRIMARY KEY);\n'
  })
  shaV1 = r1.sha()

  // Commit 2 modifies TAX_RATE and adds an audit-flagged call in billing.mjs
  writeFileSync(join(r1.dir, 'src/rates.mjs'), 'export const TAX_RATE = 0.25\n')
  writeFileSync(join(r1.dir, 'src/billing.mjs'), [
    'import { TAX_RATE } from "./rates.mjs"',
    'export function calculateTotal (items) {',
    '  const base = items.length',
    '  return base * (1 + TAX_RATE)',
    '}'
  ].join('\n'))
  r1.git('add', '-A')
  r1.git('commit', '-m', 'update tax rate and billing calculation')
  shaV2 = r1.sha()
  repo1DirA = r1.dir

  // Identical clone of Repo 1 for Mac B (Bob's Mac)
  repo1DirB = realpathSync(mkdtempSync(join(tmpdir(), 'ns-xray-repo1b-')))
  rmSync(repo1DirB, { recursive: true, force: true })
  cpSync(repo1DirA, repo1DirB, { recursive: true })

  // Repo 2 (separate repository in the same project, NOT granted on Mac B)
  const r2 = makeGitRepo('https://github.com/example-xray/service-two.git', {
    'lib/two.mjs': 'export function helperTwo () { return 42 }\n'
  })
  repo2DirA = r2.dir

  // Pair Mac A (Alice) with Repo 1 & Repo 2
  execA = new Executor()
  const pairA = (await api(alice, 'pairing-codes', 'POST')).body.code
  assert.equal((await execA.cli('pair', service.url, pairA, '--name', 'Mac-Alice')).code, 0)
  assert.equal((await execA.cli('repo', 'add', repo1DirA)).code, 0)
  assert.equal((await execA.cli('repo', 'add', repo2DirA)).code, 0)

  // Pair Mac B (Bob) with Repo 1 only
  execB = new Executor()
  const pairB = (await api(bob, 'pairing-codes', 'POST')).body.code
  assert.equal((await execB.cli('pair', service.url, pairB, '--name', 'Mac-Bob')).code, 0)
  assert.equal((await execB.cli('repo', 'add', repo1DirB)).code, 0)

  execA.start()
  execB.start()

  const ovA = await until(async () => {
    const o = (await api(alice, 'overview')).body
    return o.devices[0]?.online && o.repositories.length >= 2 && o
  }, 'Mac A online with 2 repos')
  const ovB = await until(async () => {
    const o = (await api(bob, 'overview')).body
    return o.devices[0]?.online && o.repositories.length >= 1 && o
  }, 'Mac B online with Repo 1')

  deviceA = ovA.devices[0].id
  deviceB = ovB.devices[0].id
  localRepo1A = ovA.repositories.find(r => r.path === repo1DirA).id
  localRepo2A = ovA.repositories.find(r => r.path === repo2DirA).id
  localRepo1B = ovB.repositories.find(r => r.path === repo1DirB).id

  assert.equal((await api(alice, `repositories/${localRepo1A}/project`, 'PUT', { projectId })).status, 200)
  assert.equal((await api(alice, `repositories/${localRepo2A}/project`, 'PUT', { projectId })).status, 200)
  assert.equal((await api(bob, `repositories/${localRepo1B}/project`, 'PUT', { projectId })).status, 200)

  const afterBind = (await api(alice, 'overview')).body
  logicalRepo1 = afterBind.repositories.find(r => r.id === localRepo1A).project_repository_id
  logicalRepo2 = afterBind.repositories.find(r => r.id === localRepo2A).project_repository_id
  assert.ok(logicalRepo1 && logicalRepo2 && logicalRepo1 !== logicalRepo2)
})

after(async () => {
  await execA?.stop()
  await execB?.stop()
  await service?.stop()
  execA?.remove()
  execB?.remove()
  for (const d of [repo1DirA, repo1DirB, repo2DirA]) {
    if (d) rmSync(d, { recursive: true, force: true })
  }
})

test('Dual-Mac equivalence, exact SHA evidence, personal settings/history separation, revocation, forged repo rejection, and zero token spend', async () => {
  const members = (await api(alice, `projects/${projectId}/members`)).body.members
  const aliceAccount = members.find(m => m.owner).id
  const bobAccount = members.find(m => !m.owner).id

  // Record baseline AI usage BEFORE any static X-Ray runs
  const usageBeforeAlice = (await api(alice, 'usage')).body.overall
  const usageBeforeBob = (await api(bob, 'usage')).body.overall

  // 1. Without a grant, Alice CANNOT resolve or run X-Ray on Bob's Mac B (404 from access.mjs)
  const deniedBeforeGrant = await api(alice, `projects/${projectId}/xray/resolve`, 'POST', {
    projectRepositoryId: logicalRepo1, deviceId: deviceB, selectorKind: 'commit', selectorValue: shaV1
  })
  assert.equal(deniedBeforeGrant.status, 404)

  // 2. Bob grants Alice narrow `code.analyze.read` access on Mac B for Repo 1 ONLY
  const grantRes = await api(bob, `projects/${projectId}/xray/grants`, 'POST', {
    deviceId: deviceB, projectRepositoryId: logicalRepo1, repositoryId: localRepo1B, grantee: aliceAccount
  })
  assert.equal(grantRes.status, 201, JSON.stringify(grantRes.body))
  assert.equal(grantRes.body.capability, 'code.analyze.read')
  assert.equal(grantRes.body.version, 1)
  const grantId = grantRes.body.id

  // 3. Forged request for Repo 2 on Mac B under Grant 1 MUST be rejected (403)
  const forgedRepo2 = await api(alice, `projects/${projectId}/xray/resolve`, 'POST', {
    projectRepositoryId: logicalRepo2, deviceId: deviceB, selectorKind: 'commit', selectorValue: shaV1
  })
  assert.equal(forgedRepo2.status, 403)
  assert.match(forgedRepo2.body.error, /No active Code Analyzer grant/i)

  // Also forged direct run submit for Repo 2 on Mac B MUST be rejected
  const forgedRun = await api(alice, `projects/${projectId}/xray/runs`, 'POST', {
    projectRepositoryId: logicalRepo2, deviceId: deviceB, selectorKind: 'commit', selectorValue: shaV1, resolvedSha: shaV1
  }, { 'idempotency-key': 'xray-forged-repo2-1' })
  assert.equal(forgedRun.status, 403)

  // 4. Alice runs the SAME static analysis (Repo 1 @ shaV1) on her own Mac A AND on Bob's lent Mac B!
  const selA = await api(alice, `projects/${projectId}/xray/resolve`, 'POST', {
    projectRepositoryId: logicalRepo1, deviceId: deviceA, selectorKind: 'commit', selectorValue: shaV1
  })
  assert.equal(selA.status, 200)
  assert.equal(selA.body.resolvedSha, shaV1)
  assert.equal(selA.body.device.own, true)

  const selB = await api(alice, `projects/${projectId}/xray/resolve`, 'POST', {
    projectRepositoryId: logicalRepo1, deviceId: deviceB, selectorKind: 'commit', selectorValue: shaV1
  })
  assert.equal(selB.status, 200)
  assert.equal(selB.body.resolvedSha, shaV1)
  assert.equal(selB.body.device.own, false)
  assert.equal(selB.body.grant.id, grantId)
  assert.equal(selB.body.grant.version, 1)

  // BUG-024: 4 simultaneous X-Ray starts with the same Idempotency-Key return one 201 + three 200 with the same run id (zero 503)
  const concurrentA = await Promise.all([0, 1, 2, 3].map(() =>
    api(alice, `projects/${projectId}/xray/runs`, 'POST', {
      projectRepositoryId: logicalRepo1, deviceId: deviceA, selection: selA.body.selectionId
    }, { 'idempotency-key': 'xray-dual-mac-a-1' })))
  assert.deepEqual(concurrentA.map(r => r.status).sort((a, b) => a - b), [200, 200, 200, 201],
    JSON.stringify(concurrentA.map(r => [r.status, r.body])))
  const startA = concurrentA[0]
  for (const r of concurrentA) assert.equal(r.body.id, startA.body.id)
  const conflictA = await api(alice, `projects/${projectId}/xray/runs`, 'POST', {
    projectRepositoryId: logicalRepo1, deviceId: deviceA, selectorKind: 'commit', selectorValue: shaV2, resolvedSha: shaV2
  }, { 'idempotency-key': 'xray-dual-mac-a-1' })
  assert.equal(conflictA.status, 409)

  const startB = await api(alice, `projects/${projectId}/xray/runs`, 'POST', {
    projectRepositoryId: logicalRepo1, deviceId: deviceB, selection: selB.body.selectionId
  }, { 'idempotency-key': 'xray-dual-mac-b-1' })
  assert.equal(startB.status, 201, JSON.stringify(startB.body))

  const [doneA, doneB] = await Promise.all([
    until(async () => {
      const r = (await api(alice, `xray/runs/${startA.body.id}`)).body
      return ['succeeded', 'failed', 'blocked'].includes(r.status) && r
    }, 'Mac A static X-Ray to complete', 20000),
    until(async () => {
      const r = (await api(alice, `xray/runs/${startB.body.id}`)).body
      return ['succeeded', 'failed', 'blocked'].includes(r.status) && r
    }, 'Mac B lent static X-Ray to complete', 20000)
  ])

  assert.equal(doneA.status, 'succeeded', JSON.stringify(doneA.logs))
  assert.equal(doneB.status, 'succeeded', JSON.stringify(doneB.logs))
  assert.equal(doneA.initiatorAccountId, aliceAccount)
  assert.equal(doneB.initiatorAccountId, aliceAccount)
  assert.equal(doneA.deviceOwnerId, aliceAccount)
  assert.equal(doneB.deviceOwnerId, bobAccount)
  assert.equal(doneA.providerCalls, 0)
  assert.equal(doneA.tokensUsed, 0)
  assert.equal(doneB.providerCalls, 0)
  assert.equal(doneB.tokensUsed, 0)

  // Exact deterministic equivalence across two independent Macs!
  assert.equal(doneA.result.snapshotHash, doneB.result.snapshotHash)
  assert.deepEqual(doneA.result.relations, doneB.result.relations)
  assert.deepEqual(doneA.result.groups, doneB.result.groups)
  assert.deepEqual(doneA.result.unresolved, doneB.result.unresolved)

  // Exact SHA & line-range code citation check
  const callEdge = doneA.result.relations.find(r => r.kind === 'calls' && r.name === 'calculateTotal')
  assert.ok(callEdge)
  assert.equal(callEdge.evidence.sha, shaV1)
  assert.equal(callEdge.evidence.path, 'src/server.mjs')
  assert.equal(callEdge.evidence.startLine, 3)

  const ev = await api(alice, `xray/runs/${doneA.id}/evidence?path=src/server.mjs&line=3&endLine=3`)
  assert.equal(ev.status, 200)
  assert.equal(ev.body.sha, shaV1)
  assert.ok(ev.body.excerpt.lines.some(l => l.line === 3 && l.text.includes('calculateTotal')))
  assert.match(ev.body.githubUrl, new RegExp(`blob/${shaV1}/src/server\\.mjs#L3$`))

  // 5. Privacy & Sharing: Bob owns Mac B, so he sees device-run metadata for doneB, NOT Alice's private map or logs!
  const bobWsBeforeShare = (await api(bob, `projects/${projectId}/xray`)).body
  assert.equal(bobWsBeforeShare.runs.length, 0, 'Bob has separate empty personal history')
  assert.equal(bobWsBeforeShare.sharedRuns.length, 0)
  assert.equal(bobWsBeforeShare.deviceRuns.some(r => r.id === doneB.id), true, 'Mac owner sees device-run metadata')
  assert.equal((await api(bob, `xray/runs/${doneB.id}`)).status, 404, 'Mac owner CANNOT read guest private map')
  assert.equal((await api(outsider, `xray/runs/${doneA.id}`)).status, 404, 'Outsider CANNOT read run')

  // Alice explicitly shares doneB with the project -> Bob can view the map (still with ZERO private logs!), outsider STILL gets 404
  assert.equal((await api(alice, `xray/runs/${doneB.id}/share`, 'POST', { shared: true })).status, 200)
  const bobSharedRead = await api(bob, `xray/runs/${doneB.id}`)
  assert.equal(bobSharedRead.status, 200)
  assert.equal(bobSharedRead.body.result.snapshotHash, doneB.result.snapshotHash)
  assert.deepEqual(bobSharedRead.body.logs, [], 'Initiator execution logs stay private even on shared map')
  assert.equal((await api(outsider, `xray/runs/${doneB.id}`)).status, 404, 'Outsider still denied shared map')

  // 6. Independent personal settings per user & per repository
  assert.equal((await api(alice, `projects/${projectId}/xray/preferences`, 'PUT', {
    projectRepositoryId: logicalRepo1, deviceId: deviceA, defaultView: 'code',
    revisionByRepo: { [logicalRepo1]: { selectorKind: 'commit', selectorValue: shaV1 } }
  })).status, 200)
  assert.equal((await api(bob, `projects/${projectId}/xray/preferences`, 'PUT', {
    projectRepositoryId: logicalRepo1, deviceId: deviceB, defaultView: 'structure',
    revisionByRepo: { [logicalRepo1]: { selectorKind: 'commit', selectorValue: shaV2 } }
  })).status, 200)
  assert.equal((await api(alice, `projects/${projectId}/xray`)).body.preferences.defaultView, 'code')
  assert.equal((await api(bob, `projects/${projectId}/xray`)).body.preferences.defaultView, 'structure')

  // 7. Revision change: analyzing shaV2 produces a new snapshot distinct from shaV1
  const runV2 = await api(alice, `projects/${projectId}/xray/runs`, 'POST', {
    projectRepositoryId: logicalRepo1, deviceId: deviceA, selectorKind: 'commit', selectorValue: shaV2, resolvedSha: shaV2
  }, { 'idempotency-key': 'xray-rev-change-v2' })
  assert.equal(runV2.status, 201)
  const doneV2 = await until(async () => {
    const r = (await api(alice, `xray/runs/${runV2.body.id}`)).body
    return ['succeeded', 'failed'].includes(r.status) && r
  }, 'shaV2 run')
  assert.equal(doneV2.status, 'succeeded')
  assert.equal(doneV2.resolvedSha, shaV2)
  const evV2 = (await api(alice, `xray/runs/${doneV2.id}/evidence?path=src/rates.mjs&line=1&endLine=1`)).body
  assert.ok(evV2.excerpt.lines.some(l => l.text.includes('0.25')))
  const evV1 = (await api(alice, `xray/runs/${doneA.id}/evidence?path=src/rates.mjs&line=1&endLine=1`)).body
  assert.ok(evV1.excerpt.lines.some(l => l.text.includes('0.1')))

  // 8. Revocation while queued: stop Mac B (offline), queue Alice's run on Mac B, Bob revokes grant -> blocked immediately with ZERO reads!
  await execB.stop()
  const selQueued = (await api(alice, `projects/${projectId}/xray/resolve`, 'POST', {
    projectRepositoryId: logicalRepo1, deviceId: deviceB, selectorKind: 'commit', selectorValue: shaV2
  })).body
  const queuedRun = await api(alice, `projects/${projectId}/xray/runs`, 'POST', {
    projectRepositoryId: logicalRepo1, deviceId: deviceB, selection: selQueued.selectionId
  }, { 'idempotency-key': 'xray-revoke-queued-1' })
  assert.equal(queuedRun.status, 201)
  assert.equal(queuedRun.body.status, 'queued')

  const rev = await api(bob, `xray/grants/${grantId}/revoke`, 'POST', { reason: 'Temporary pause' })
  assert.equal(rev.status, 200)
  assert.equal(rev.body.blockedRuns, 1)

  const afterRev = (await api(alice, `xray/runs/${queuedRun.body.id}`)).body
  assert.equal(afterRev.status, 'blocked')
  assert.equal(afterRev.nextAction, 'request_access')
  assert.equal(afterRev.result, null)

  // Reconnect Mac B: blocked run MUST stay blocked and never read blobs!
  execB.start()
  await until(async () => (await api(bob, 'overview')).body.devices[0]?.online, 'Mac B back online')
  await new Promise(r => setTimeout(r, 600))
  const stillBlocked = (await api(alice, `xray/runs/${queuedRun.body.id}`)).body
  assert.equal(stillBlocked.status, 'blocked')
  assert.equal(stillBlocked.result, null)

  // Re-grant (version 1 fresh grant) & explicitly retry with new request key -> succeeds!
  const reGrant = await api(bob, `projects/${projectId}/xray/grants`, 'POST', {
    deviceId: deviceB, projectRepositoryId: logicalRepo1, repositoryId: localRepo1B, grantee: aliceAccount
  })
  assert.equal(reGrant.status, 201)
  const retryRun = await api(alice, `projects/${projectId}/xray/runs`, 'POST', {
    projectRepositoryId: logicalRepo1, deviceId: deviceB, selectorKind: 'commit', selectorValue: shaV2, resolvedSha: shaV2
  }, { 'idempotency-key': 'xray-retry-after-regrant-1' })
  assert.equal(retryRun.status, 201)
  const retryDone = await until(async () => {
    const r = (await api(alice, `xray/runs/${retryRun.body.id}`)).body
    return ['succeeded', 'failed'].includes(r.status) && r
  }, 'retry after re-grant')
  assert.equal(retryDone.status, 'succeeded')

  // 9. Missing commit SHA fails cleanly without silent fallback to HEAD
  const fakeSha = 'f'.repeat(40)
  const missingShaRun = await api(alice, `projects/${projectId}/xray/runs`, 'POST', {
    projectRepositoryId: logicalRepo1, deviceId: deviceA, selectorKind: 'commit', selectorValue: fakeSha, resolvedSha: fakeSha
  }, { 'idempotency-key': 'xray-missing-sha-1' })
  assert.equal(missingShaRun.status, 201)
  const missingShaDone = await until(async () => {
    const r = (await api(alice, `xray/runs/${missingShaRun.body.id}`)).body
    return ['failed', 'blocked', 'succeeded'].includes(r.status) && r
  }, 'missing commit failure')
  assert.equal(missingShaDone.status, 'failed')
  assert.match(missingShaDone.statusReason, /not available in this local copy/i)
  assert.equal(missingShaDone.result, null)

  // 10. Missing local copy on lent Mac: grant Repo 2 without clone on Mac B -> submit refused, prepare request preserves selection (no auto-clone!)
  const grantRepo2 = await api(bob, `projects/${projectId}/xray/grants`, 'POST', {
    deviceId: deviceB, projectRepositoryId: logicalRepo2, grantee: aliceAccount
  })
  assert.equal(grantRepo2.status, 201)
  assert.equal(grantRepo2.body.repositoryId, null)
  const noCopySubmit = await api(alice, `projects/${projectId}/xray/runs`, 'POST', {
    projectRepositoryId: logicalRepo2, deviceId: deviceB, selectorKind: 'commit', selectorValue: shaV1, resolvedSha: shaV1
  }, { 'idempotency-key': 'xray-no-copy-1' })
  assert.equal(noCopySubmit.status, 409)
  assert.match(noCopySubmit.body.error, /Request preparation from Bob Member/i)

  const prepReq = await api(alice, `projects/${projectId}/xray/prepare-requests`, 'POST', {
    projectRepositoryId: logicalRepo2, deviceId: deviceB, selectorKind: 'branch', selectorValue: 'main', mode: 'code'
  })
  assert.equal(prepReq.status, 201)
  assert.equal(prepReq.body.status, 'pending')
  assert.equal(prepReq.body.selection.selectorValue, 'main')
  // Bob declines the preparation request cleanly
  const declined = await api(bob, `xray/prepare-requests/${prepReq.body.id}/answer`, 'POST', { approve: false, reason: 'Not needed now' })
  assert.equal(declined.status, 200)
  assert.equal(declined.body.status, 'declined')

  // 11. PR Impact + Audit Finding + Revision-Pinned Review Marks + Real Web UI
  const item = (await api(alice, 'items', 'POST', {
    repositoryId: localRepo1A, title: 'Review tax rate change', criteria: [{ body: 'Billing matches new tax rate' }]
  })).body
  const task = (await api(alice, 'tasks', 'POST', {
    repositoryId: localRepo1A, instruction: 'Inspect billing change', testCommand: 'true', mode: 'investigate'
  }, { 'idempotency-key': 'xray-linked-task-1' })).body
  await api(alice, `items/${item.id}/tasks`, 'POST', { taskId: task.id })

  const prImpactRun = await api(alice, `projects/${projectId}/xray/runs`, 'POST', {
    projectRepositoryId: logicalRepo1, deviceId: deviceA, kind: 'pr_impact',
    selectorKind: 'pr', selectorValue: '#42', resolvedSha: shaV2, baseSha: shaV1, headSha: shaV2,
    taskId: task.id, workItemId: item.id,
    workflows: [{
      id: 'wf-orders', title: 'Order Placement',
      sourceHashes: { 'src/server.mjs': doneA.result.files['src/server.mjs'].sha256 },
      nodes: [{ id: 'step-order', title: 'Handle order', sources: [{ path: 'src/server.mjs', line: 2, endLine: 4 }] }]
    }],
    qaLinks: [{ workflowId: 'wf-orders', stepId: 'step-order', scenarioId: 'qa-orders', scenarioTitle: 'Order API E2E' }],
    qaScenarios: [{ id: 'qa-orders', title: 'Order API E2E' }]
  }, { 'idempotency-key': 'xray-pr-impact-1' })
  assert.equal(prImpactRun.status, 201, JSON.stringify(prImpactRun.body))
  const prDone = await until(async () => {
    const r = (await api(alice, `xray/runs/${prImpactRun.body.id}`)).body
    return ['succeeded', 'failed'].includes(r.status) && r
  }, 'PR Impact static run')
  assert.equal(prDone.status, 'succeeded', JSON.stringify(prDone.logs))
  assert.equal(prDone.providerCalls, 0)
  assert.equal(prDone.tokensUsed, 0)
  assert.ok(prDone.result.prImpact.files.some(f => f.path === 'src/rates.mjs'))
  assert.ok(prDone.result.prImpact.hits.indirect.some(h => h.stepId === 'step-order' && h.qaScenario.state === 'linked'))

  // Attach cited finding to the task & work item and verify it survives reload via GET /api/tasks/:task/xray-evidence
  const finding = await api(alice, `projects/${projectId}/xray/findings`, 'POST', {
    projectRepositoryId: logicalRepo1, xrayRunId: prDone.id, taskId: task.id, workItemId: item.id,
    headSha: shaV2, kind: 'impact', severity: 'warning', rule: 'pr_impact.indirect',
    title: 'TAX_RATE change impacts Order Placement', filePath: 'src/rates.mjs', startLine: 1, endLine: 1, symbol: 'TAX_RATE'
  })
  assert.equal(finding.status, 201)
  const mark = await api(alice, `projects/${projectId}/xray/review-marks`, 'POST', {
    projectRepositoryId: logicalRepo1, taskId: task.id, workItemId: item.id,
    headSha: shaV2, filePath: 'src/rates.mjs', verdict: 'ok', note: 'Verified 0.25 rate'
  })
  assert.equal(mark.status, 200)
  const taskEvidence = (await api(alice, `tasks/${task.id}/xray-evidence`)).body
  assert.equal(taskEvidence.findings.length, 1)
  assert.equal(taskEvidence.findings[0].filePath, 'src/rates.mjs')
  assert.equal(taskEvidence.marks.length, 1)
  assert.equal(taskEvidence.marks[0].verdict, 'ok')

  // 12. Real web/app.js UI check: Code, Structure, PR Impact, Audit, Review open from project + Settings Computers grants!
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: `/#/projects/${projectId}/xray`, cookie: alice })
    await win.waitFor(`return !!document.querySelector('.xr-controls') && document.querySelectorAll('.xr-run-item').length >= 1`, 'X-Ray facet loaded')
    // Verify initiator, Mac owner, and permitted copy are displayed for Alice's lent-Mac run doneB
    await win.eval(`location.hash = '#/projects/' + arg.p + '/xray/' + arg.r`, { p: projectId, r: doneB.id })
    await win.waitFor(`return document.body.textContent.includes('Bob Member') && document.body.textContent.includes('0 model tokens')`, 'Shows Mac owner and zero-token badge')
    for (const tab of ['code', 'structure', 'pr_impact', 'audit', 'review']) {
      await win.eval(`document.querySelector('[data-focus="xr-tab-' + arg + '"]').click()`, tab)
      await win.waitFor(`return document.querySelector('[data-focus="xr-tab-' + arg + '"]')?.getAttribute('aria-selected') === 'true'`, `tab ${tab} active`, 5000, tab)
    }
    // Verify Code tab renders component/relation evidence and clicking an evidence button loads exact-SHA source code
    await win.eval(`document.querySelector('[data-focus="xr-tab-code"]').click()`)
    await win.waitFor(`return !!document.querySelector('[data-ev-path]')`, 'Code tab shows evidence links')
    await win.eval(`document.querySelector('[data-ev-path]').click()`)
    await win.waitFor(`return document.body.textContent.includes('Source evidence') && document.body.textContent.includes(arg)`, 'Source evidence inspector opened with exact SHA', 5000, shaV1.slice(0, 12))

    // Verify Audit tab renders recorded finding
    await win.eval(`document.querySelector('[data-focus="xr-tab-audit"]').click()`)
    await win.waitFor(`return document.body.textContent.includes('TAX_RATE change impacts Order Placement')`, 'Audit tab shows recorded finding')

    // Verify cross-project X-Ray URL isolation (#/projects/<other>/xray/<runId> hides stage and shows Not found)
    const otherProj = (await api(alice, 'projects', 'POST', { name: 'Other Project' })).body.id
    await win.eval(`location.hash = '#/projects/' + arg.p + '/xray/' + arg.r`, { p: otherProj, r: doneB.id })
    await win.waitFor(`return document.getElementById('stage')?.hidden === true && document.getElementById('destination')?.hidden === false && document.getElementById('destination')?.textContent.includes('Not found')`,
      'Cross-project X-Ray run URL fails closed with Not found', 5000)

    // Verify Settings -> Computers shows Code Analyzer access card (F06/F23)
    await win.eval(`location.hash = '#/projects/' + arg + '/settings/computers'`, projectId)
    await win.waitFor(`return document.body.textContent.includes('Code Analyzer access (F06 / F23)')`, 'Settings Computers shows grants')

    // Verify Settings -> Activity shows recorded grant/revoke/xray actions (PR #92)
    await win.eval(`location.hash = '#/projects/' + arg + '/settings/activity'`, projectId)
    await win.waitFor(`return document.body.textContent.includes('Project activity') && document.body.textContent.includes('Started static X-Ray analysis')`, 'Settings Activity shows actions')
  } finally {
    await browser.close()
  }

  // 13. Provably ZERO provider invocations and ZERO token delta across ALL static runs!
  const usageAfterAlice = (await api(alice, 'usage')).body.overall
  const usageAfterBob = (await api(bob, 'usage')).body.overall
  assert.deepEqual(usageAfterAlice.totalTokens, usageBeforeAlice.totalTokens)
  assert.deepEqual(usageAfterAlice.requests, usageBeforeAlice.requests)
  assert.deepEqual(usageAfterAlice.usd, usageBeforeAlice.usd)
  assert.deepEqual(usageAfterBob.totalTokens, usageBeforeBob.totalTokens)
  assert.deepEqual(usageAfterBob.requests, usageBeforeBob.requests)
  const { rows: [dbSpend] } = await service.app.pool.query(
    'SELECT sum(provider_calls)::int AS calls, sum(tokens_used)::int AS tokens FROM xray_run')
  assert.equal(dbSpend.calls, 0)
  assert.equal(dbSpend.tokens, 0)

  // 14. DB CHECK constraints enforce provider_calls = 0 and tokens_used = 0 at schema level
  await assert.rejects(
    () => service.app.pool.query('UPDATE xray_run SET tokens_used = 1 WHERE id = $1', [doneA.id]),
    err => err.code === '23514'
  )
  await assert.rejects(
    () => service.app.pool.query('UPDATE xray_run SET provider_calls = 1 WHERE id = $1', [doneA.id]),
    err => err.code === '23514'
  )
})

test('Mac owner stops guest run, mid-flight revoke rejects late output, local policy/remote guards, stale review 409, unknown runner mode, and leave-project cascade', async () => {
  const members = (await api(alice, `projects/${projectId}/members`)).body.members
  const aliceAccount = members.find(m => m.owner).id
  const bobPairing = JSON.parse(readFileSync(join(execB.home, 'pairing.json'), 'utf8'))

  // Stop Mac B so we can deterministically inspect queued runs, offline state, and raw executor API calls
  await execB.stop()

  // Offline Mac reported explicitly in resolve()
  const offlineResolve = await api(alice, `projects/${projectId}/xray/resolve`, 'POST', {
    projectRepositoryId: logicalRepo1, deviceId: deviceB, selectorKind: 'commit', selectorValue: shaV1
  })
  assert.equal(offlineResolve.status, 200)
  assert.equal(offlineResolve.body.device.online, false)

  // 1. Mac owner (Bob) stops a guest's (Alice's) queued X-Ray run on Bob's Mac B
  const guestQueued = await api(alice, `projects/${projectId}/xray/runs`, 'POST', {
    projectRepositoryId: logicalRepo1, deviceId: deviceB, selectorKind: 'commit', selectorValue: shaV1, resolvedSha: shaV1
  }, { 'idempotency-key': 'xray-owner-stop-1' })
  assert.equal(guestQueued.status, 201)
  const stoppedByOwner = await api(bob, `xray/runs/${guestQueued.body.id}/cancel`, 'POST')
  assert.equal(stoppedByOwner.status, 200)
  assert.equal(stoppedByOwner.body.status, 'cancelled')
  const afterOwnerStop = (await api(alice, `xray/runs/${guestQueued.body.id}`)).body
  assert.equal(afterOwnerStop.status, 'cancelled')
  assert.match(afterOwnerStop.statusReason, /Bob Member/)

  // 2. Mid-flight revocation: Mac B claims Alice's run, Bob revokes grant BEFORE renew/finish -> BOTH rejected, zero result written!
  const midFlight = await api(alice, `projects/${projectId}/xray/runs`, 'POST', {
    projectRepositoryId: logicalRepo1, deviceId: deviceB, selectorKind: 'commit', selectorValue: shaV1, resolvedSha: shaV1
  }, { 'idempotency-key': 'xray-midflight-revoke-1' })
  assert.equal(midFlight.status, 201)

  const callAsMacB = async (path, body) => {
    const res = await fetch(`${service.url}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${bobPairing.credential}`, 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
    return { status: res.status, body: await res.json().catch(() => ({})) }
  }
  // While Mac B is stopped (accepting_work = false), claim returns null cleanly
  assert.equal((await callAsMacB('/api/executor/xray/claim', {})).body.run, null)
  // Simulate online accepting executor claiming midFlight, then owner revokes mid-flight before renew/finish
  await service.app.pool.query('UPDATE device SET accepting_work = true WHERE id = $1', [deviceB])
  const claimed = await callAsMacB('/api/executor/xray/claim', {})
  assert.equal(claimed.status, 200)
  assert.equal(claimed.body.run.id, midFlight.body.id)

  // Find active grant for Repo 1 on Mac B and revoke it mid-flight
  const grantsNow = (await api(bob, `projects/${projectId}/xray/grants`)).body.grants
  const activeGrant1 = grantsNow.find(g => g.projectRepositoryId === logicalRepo1 && g.active)
  assert.ok(activeGrant1)
  assert.equal((await api(bob, `xray/grants/${activeGrant1.id}/revoke`, 'POST', { reason: 'Mid-flight revoke' })).status, 200)

  const lateRenew = await callAsMacB(`/api/executor/xray/${midFlight.body.id}/renew`, {
    leaseId: claimed.body.run.leaseId, generation: claimed.body.run.generation
  })
  assert.equal(lateRenew.body.ok, false)
  const lateFinish = await callAsMacB(`/api/executor/xray/${midFlight.body.id}/finish`, {
    leaseId: claimed.body.run.leaseId, generation: claimed.body.run.generation,
    status: 'succeeded', logs: [], result: { forged: true }
  })
  assert.equal(lateFinish.status, 200)
  assert.equal(lateFinish.body.accepted, false)
  const afterMidRevoke = (await api(alice, `xray/runs/${midFlight.body.id}`)).body
  assert.equal(afterMidRevoke.status, 'blocked')
  assert.equal(afterMidRevoke.result, null)

  // 3. Local Mac policy (`xray-policy.json` disabled) & wrong Git remote address guard in processXRayRun
  const fakeHome = mkdtempSync(join(tmpdir(), 'ns-xray-policy-'))
  try {
    writeFileSync(join(fakeHome, 'xray-policy.json'), JSON.stringify({ disabled: true }))
    const posted = []
    const okDisabled = await processXRayRun({
      home: fakeHome,
      pairing: { deviceId: deviceB },
      repositories: [{ name: 'repo1', path: repo1DirB }],
      call: async (url, { body }) => {
        if (url === '/api/executor/xray/claim') {
          return { run: { id: 'xrun_pol', leaseId: 'xl_1', generation: 1, repositoryId: localRepo1B, resolvedSha: shaV1, expectedGitAddress: 'https://github.com/acme/xray-repo-1.git' } }
        }
        if (url.endsWith('/renew')) return { ok: true }
        if (url.endsWith('/finish')) { posted.push(body); return { ok: true } }
        return {}
      }
    })
    assert.equal(okDisabled, true)
    assert.equal(posted[0].status, 'blocked')
    assert.match(posted[0].reason, /disabled by local policy/i)

    // Wrong Git remote address guard (no policy block, but expectedGitAddress mismatches local origin)
    writeFileSync(join(fakeHome, 'xray-policy.json'), JSON.stringify({ disabled: false }))
    const postedRemote = []
    await processXRayRun({
      home: fakeHome,
      pairing: { deviceId: deviceB },
      repositories: [{ name: 'repo1', path: repo1DirB }],
      call: async (url, { body }) => {
        if (url === '/api/executor/xray/claim') {
          return { run: { id: 'xrun_rem', leaseId: 'xl_2', generation: 1, repositoryId: localRepo1B, resolvedSha: shaV1, expectedGitAddress: 'https://github.com/other/wrong-repo.git' } }
        }
        if (url.endsWith('/renew')) return { ok: true }
        if (url.endsWith('/finish')) { postedRemote.push(body); return { ok: true } }
        return {}
      }
    })
    assert.equal(postedRemote[0].status, 'failed')
    assert.match(postedRemote[0].reason, /different Git repository address/i)
  } finally {
    rmSync(fakeHome, { recursive: true, force: true })
  }

  // 4. Stale review mark rejected with 409 when PR head moved past reviewed SHA
  const prTask = (await api(alice, 'tasks', 'POST', {
    repositoryId: localRepo1A, instruction: 'PR head drift test', testCommand: 'true', mode: 'investigate'
  }, { 'idempotency-key': 'xray-stale-review-task-1' })).body
  await service.app.pool.query(
    `INSERT INTO pull_request_delivery (task_id, project_id, project_repository_id, repository_slug, pr_number, pr_url, base_repo, base_branch, head_branch, head_sha)
     VALUES ($1, $2, $3, 'acme/xray-repo-1', 77, 'https://github.com/acme/xray-repo-1/pull/77', 'acme/xray-repo-1', 'main', 'feat/x', $4)`,
    [prTask.id, projectId, logicalRepo1, shaV2])
  const staleMark = await api(alice, `projects/${projectId}/xray/review-marks`, 'POST', {
    projectRepositoryId: logicalRepo1, taskId: prTask.id, headSha: shaV1, filePath: 'src/rates.mjs', verdict: 'ok'
  })
  assert.equal(staleMark.status, 409)
  assert.match(staleMark.body.error, /is stale/i)

  // 5. Unknown runner mode is rejected instead of falling through to 'change'
  const emitted = []
  const badRun = new Runner({
    home: execA.home,
    journal: {
      append: (_att, _gen, kind, data) => emitted.push({ kind, data }),
      update: () => {}
    },
    repository: { path: repo1DirA, name: 'repo1', branch: 'main' },
    invocation: {
      attempt: 'att_bad_mode',
      generation: 1,
      invocation: 'inv_bad_mode',
      command: { mode: 'xray', agent: 'fake', instruction: 'nope' }
    },
    authorized: () => true
  })
  await badRun.run()
  const finished = emitted.find(e => e.kind === 'finished')
  assert.ok(finished)
  assert.equal(finished.data.status, 'failed')
  assert.match(finished.data.reason, /Unsupported execution mode: xray/)

  // 6. Member leaving project revokes their grants and blocks pending runs on their Mac
  const freshGrant = await api(bob, `projects/${projectId}/xray/grants`, 'POST', {
    deviceId: deviceB, projectRepositoryId: logicalRepo1, repositoryId: localRepo1B, grantee: aliceAccount
  })
  assert.equal(freshGrant.status, 201)
  const queuedBeforeLeave = await api(alice, `projects/${projectId}/xray/runs`, 'POST', {
    projectRepositoryId: logicalRepo1, deviceId: deviceB, selectorKind: 'commit', selectorValue: shaV1, resolvedSha: shaV1
  }, { 'idempotency-key': 'xray-leave-cascade-1' })
  assert.equal(queuedBeforeLeave.status, 201)
  assert.equal((await api(bob, `projects/${projectId}/membership`, 'DELETE')).status, 200)
  const afterLeave = (await api(alice, `xray/runs/${queuedBeforeLeave.body.id}`)).body
  assert.equal(afterLeave.status, 'blocked')
  assert.match(afterLeave.statusReason, /Project membership ended/i)

  // 7. BUG-025: Failed clone reports real git error (never ReferenceError "madeParent is not defined")
  const cloneHome = realpathSync(mkdtempSync(join(tmpdir(), 'ns-w1-clone-err-')))
  const cloneWs = join(cloneHome, 'ws')
  try {
    mkdirSync(cloneWs, { recursive: true })
    setWorkspace(cloneHome, cloneWs)
    await assert.rejects(
      () => addToWorkspace(cloneHome, { kind: 'clone', url: 'https://127.0.0.1:1/example/missing.git', name: 'missing', folder: 'proj-err' }),
      err => {
        assert.doesNotMatch(err.message, /madeParent/i, `unexpected ReferenceError: ${err.message}`)
        assert.match(err.message, /unable to access|could not|failed|refused|git/i)
        return true
      }
    )
  } finally {
    rmSync(cloneHome, { recursive: true, force: true })
  }

  // 8. BUG-026: Repeating "Prepare on this computer" on own Mac returns the existing pending clone without duplicating
  // Re-add Bob briefly or test on Alice's Mac with a missing project repo: create a 3rd repo not cloned on Mac A
  await service.app.pool.query(
    `UPDATE device SET workspace_settings = jsonb_build_object('path', '/tmp/ns-prepare-dedup', 'at', now()) WHERE id = $1`,
    [deviceA])
  const missingRepoId = 'pr_missing_dedup_test'
  await service.app.pool.query(
    `INSERT INTO project_repository (id, account_id, project_id, name, git_address)
     VALUES ($1, $2, $3, 'missing-dedup', 'https://github.com/acme/missing-dedup.git')`,
    [missingRepoId, aliceAccount, projectId])
  const [prep1, prep2] = await Promise.all([
    api(alice, `projects/${projectId}/xray/prepare-requests`, 'POST', {
      projectRepositoryId: missingRepoId, deviceId: deviceA, selectorKind: 'branch', selectorValue: 'main', mode: 'code'
    }),
    api(alice, `projects/${projectId}/xray/prepare-requests`, 'POST', {
      projectRepositoryId: missingRepoId, deviceId: deviceA, selectorKind: 'branch', selectorValue: 'main', mode: 'code'
    })
  ])
  assert.deepEqual([prep1.status, prep2.status].sort((a, b) => a - b), [200, 201], JSON.stringify([prep1.body, prep2.body]))
  assert.equal(prep1.body.repositoryRequestId, prep2.body.repositoryRequestId)
  const pendingCount = (await service.app.pool.query(
    `SELECT count(*)::int AS n FROM repository_request WHERE device_id = $1 AND project_id = $2 AND url = 'https://github.com/acme/missing-dedup.git'`,
    [deviceA, projectId])).rows[0].n
  assert.equal(pendingCount, 1, 'repeated Prepare on this computer must queue exactly one clone request')
})
