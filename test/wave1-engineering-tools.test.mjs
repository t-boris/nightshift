// Wave 1 Step 5: Full end-to-end verification of all remaining Wave 1 engineering surfaces
// on BOTH the website (`web/app.js`) AND the embedded Mac Tauri Project Workspace (`desktop/ui/workspace-host.js`
// over native IPC `executor/site-session.mjs`), using real PostgreSQL, real HTTP Service, real Executor with test agents:
// 1. Copilot Cockpit (editable sequential plan, launch preview, concurrency=1 pilot queue, pause/resume,
//    controlled failure + selective retry without duplicates, nested versioned workflow + durable feature worktrees).
// 2. Discussions (project & item threads, decisions/open questions, atomic idempotent conversion, membership revocation).
// 3. End-to-End QA F111 (browser default off, allowlist + redirect guard, redacted HTTP report, SHA mismatch guard,
//    linked bug in run's own project, replay after fix, secret-scanned Playwright regression export).
// 4. Files/Docs by SHA, Safe HTML Prototype & UI Preview with Visual Diff F111 (ignores dirty checkout, resolves
//    relative Markdown images, refuses traversal/secrets/borrowed X-Ray Mac, sandboxed iframe, before/after PNG diff).
// 5. Deployments & Environments F110 (exact full SHA verification, healthy wrong SHA vs matched Pass vs unreachable
//    without stale masking, bounded redacted logs, workbench row context).
// 6. AI Usage (global & project-scoped slices by task/initiator/Mac/agent/model/workType, member read, 0-token X-Ray).
// 7. Real Web UI AND Mac Tauri Workspace (strict IPC-only CSP boundary, pairing-alone 401, explicit browser sign-in,
//    every Wave 1 surface rendered and verified on both platforms).
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { cpSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBrowser } from './dom-harness.mjs'
import { createDatabase, Executor, Service, until } from './helpers.mjs'
import { decodePNG, encodePNG } from '../shared/visual-diff.mjs'
import { capturePage, findBrowserBinary } from '../executor/browser-capture.mjs'
import { siteApi, siteAuthPoll, siteAuthStart, siteSignOut, siteStatus } from '../executor/site-session.mjs'

// BUG-020: an absent optional element must draw nothing. A browser turns null, undefined and false that are passed to
// append/replaceChildren into text, and only el() skips them, so a stray word is the mark of a missed filter.
const STRAY_TEXT = `
  const stray = []
  const walk = node => {
    for (const child of node._children ?? []) {
      if (child.nodeType === 3) {
        if (['null', 'undefined', 'false', 'NaN'].includes(child.textContent.trim())) {
          stray.push(child.textContent.trim() + ' in <' + child.parentElement.tagName.toLowerCase() + ' class="' + (child.parentElement.getAttribute('class') ?? '') + '">')
        }
      } else walk(child)
    }
  }
  walk(document.body)
  return stray`

let service, alice, bob, outsider, projectId, otherProjectId
let execA, execB, deviceA, deviceB, localRepoA, localRepoB, logicalRepoId
let repoDirA, repoDirB, shaV1, tempDir
let targetServer, targetPort, rogueServer, roguePort

const targetState = {
  versionCommit: '',
  healthReady: true,
  healthStatus: 200,
  flakyStatus: 500,
  pageVariant: 'before',
  pageComment: 'c1',
  pageConsoleError: ''
}

const api = (cookie, path, method = 'GET', body, headers = {}) =>
  service.call('/api/' + path, { cookie, method, body, headers })

function makeSolidPng (w, h, [r, g, b, a]) {
  const rgba = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = r; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = b; rgba[i * 4 + 3] = a
  }
  return encodePNG(w, h, rgba)
}

function makeGitRepo (remoteUrl) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ns-w1-eng-')))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()
  git('init', '-b', 'main')
  git('config', 'user.name', 'NightShift Fixture')
  git('config', 'user.email', 'fixture@example.test')
  git('remote', 'add', 'origin', remoteUrl)
  execFileSync('mkdir', ['-p', join(dir, 'docs'), join(dir, 'src')])
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'wave1-fixture', version: '1.0.0' }) + '\n')
  writeFileSync(join(dir, 'sum.mjs'), 'export const sum = (a, b) => a + b\n')
  writeFileSync(join(dir, 'src/app.mjs'), 'export function main () { return "committed-v1" }\n')
  writeFileSync(join(dir, 'docs/diagram.png'), makeSolidPng(8, 8, [30, 120, 220, 255]))
  writeFileSync(join(dir, 'docs/guide.md'), [
    '# Wave 1 Engineering Guide',
    '',
    '| Surface | Status |',
    '| --- | --- |',
    '| Files | Pinned SHA |',
    '',
    '```js',
    'export const pinned = true',
    '```',
    '',
    '![Architecture](./diagram.png)',
    ''
  ].join('\n'))
  git('add', '-A')
  git('commit', '-m', 'initial wave1 fixture')
  return { dir, git, sha: () => git('rev-parse', 'HEAD') }
}

before(async () => {
  tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'ns-w1-eng-tmp-')))

  // Controllable local target server for QA, Deployments, and UI Preview.
  targetServer = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    if (url.pathname === '/api/version') {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ commit: targetState.versionCommit, revision: targetState.versionCommit.slice(0, 7) }))
    }
    if (url.pathname === '/api/health') {
      res.writeHead(targetState.healthStatus, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ ready: targetState.healthReady }))
    }
    if (url.pathname === '/secret-echo') {
      res.writeHead(200, {
        'content-type': 'application/json',
        'set-cookie': 'session=super-secret-cookie-value; HttpOnly',
        'x-api-key': 'sk-live-secret-token-value'
      })
      return res.end(JSON.stringify({ ok: true, authorization: 'Bearer ghp_secret123456789012345678901234567890' }))
    }
    if (url.pathname === '/redirect-evil') {
      res.writeHead(302, { location: `http://127.0.0.1:${roguePort}/stolen` })
      return res.end()
    }
    if (url.pathname === '/flaky') {
      res.writeHead(targetState.flakyStatus, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ ok: targetState.flakyStatus === 200 }))
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    const bg = targetState.pageVariant === 'after' ? '#132a13' : '#161b22'
    const accent = targetState.pageVariant === 'after' ? '#e5484d' : '#58a6ff'
    const errScript = targetState.pageConsoleError
      ? `<script>console.error(${JSON.stringify(targetState.pageConsoleError)})</script>`
      : ''
    res.end(`<!doctype html><html><head><title>Preview ${targetState.pageVariant}</title><style>body{margin:0;padding:24px;background:${bg};color:#fff;font:20px sans-serif}.box{width:220px;height:80px;background:${accent}}</style></head><body><!-- ${targetState.pageComment} --><h1>Wave 1 Preview (${targetState.pageVariant})</h1><div id="hero" class="box"></div>${errScript}</body></html>`)
  })
  await new Promise(resolve => targetServer.listen(0, '127.0.0.1', resolve))
  targetPort = targetServer.address().port

  rogueServer = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end('off-allowlist-target')
  })
  await new Promise(resolve => rogueServer.listen(0, '127.0.0.1', resolve))
  roguePort = rogueServer.address().port

  service = new Service(await createDatabase('ns_wave1_eng_tools'))
  await service.start()
  await service.signIn()
  alice = service.cookie

  projectId = (await api(alice, 'projects', 'POST', { name: 'Wave 1 Pilot Project' })).body.id
  otherProjectId = (await api(alice, 'projects', 'POST', { name: 'Other Project' })).body.id

  const inviteBob = (await api(alice, `projects/${projectId}/invitations`, 'POST')).body.code
  const regBob = await api('', 'register', 'POST', {
    name: 'Bob Member', email: 'bob-w1-eng@example.test', password: 'fixture-password-1', invitation: inviteBob
  })
  assert.equal(regBob.status, 201)
  bob = regBob.headers.get('set-cookie').split(';')[0]

  const inviteOut = (await api(alice, 'invitations', 'POST')).body.code
  const regOut = await api('', 'register', 'POST', {
    name: 'Outsider', email: 'outsider-w1-eng@example.test', password: 'fixture-password-2', invitation: inviteOut
  })
  assert.equal(regOut.status, 201)
  outsider = regOut.headers.get('set-cookie').split(';')[0]

  const repo = makeGitRepo('https://github.com/example-w1/pilot-app.git')
  repoDirA = repo.dir
  shaV1 = repo.sha()
  targetState.versionCommit = shaV1

  // Clone identical repo for Mac B (Bob's Mac)
  repoDirB = realpathSync(mkdtempSync(join(tmpdir(), 'ns-w1-eng-b-')))
  rmSync(repoDirB, { recursive: true, force: true })
  cpSync(repoDirA, repoDirB, { recursive: true })

  // Dirty uncommitted edits + untracked secret file on Mac A (must NEVER leak through SHA-pinned Files/Docs!)
  writeFileSync(join(repoDirA, 'src/app.mjs'), 'export function main () { return "DIRTY-UNCOMMITTED" }\n')
  writeFileSync(join(repoDirA, '.env'), 'DATABASE_URL=postgres://secret:secret@localhost/prod\n')

  // Pair Mac A (Alice) with fake Codex
  execA = new Executor()
  const pairA = (await api(alice, 'pairing-codes', 'POST')).body.code
  assert.equal((await execA.cli('pair', service.url, pairA, '--name', 'Mac-Alice')).code, 0)
  assert.equal((await execA.cli('repo', 'add', repoDirA)).code, 0)
  assert.equal((await execA.cli('repo', 'allow', repoDirA, 'openai')).code, 0)

  // Pair Mac B (Bob) with repo B
  execB = new Executor()
  const pairB = (await api(bob, 'pairing-codes', 'POST')).body.code
  assert.equal((await execB.cli('pair', service.url, pairB, '--name', 'Mac-Bob')).code, 0)
  assert.equal((await execB.cli('repo', 'add', repoDirB)).code, 0)

  execA.start()
  execB.start()

  const ovA = await until(async () => {
    const o = (await api(alice, 'overview')).body
    return o.devices[0]?.online && o.devices[0]?.agents?.find(a => a.id === 'codex')?.available && o.repositories.length >= 1 && o
  }, 'Mac A online with codex ready', 25000)
  const ovB = await until(async () => {
    const o = (await api(bob, 'overview')).body
    return o.devices[0]?.online && o.repositories.length >= 1 && o
  }, 'Mac B online', 25000)

  deviceA = ovA.devices[0].id
  deviceB = ovB.devices[0].id
  localRepoA = ovA.repositories.find(r => r.path === repoDirA).id
  localRepoB = ovB.repositories.find(r => r.path === repoDirB).id
  assert.equal((await api(alice, `repositories/${localRepoA}/project`, 'PUT', { projectId })).status, 200)
  assert.equal((await api(bob, `repositories/${localRepoB}/project`, 'PUT', { projectId })).status, 200)

  const ovA2 = (await api(alice, 'overview')).body
  logicalRepoId = ovA2.projectRepositories.find(r => r.project_id === projectId).id

  // Grant Alice a narrow code.analyze.read grant on Bob's Mac B so we can prove lent Macs are refused by Cockpit/QA/Files/Deployments!
  const aliceAccount = (await api(alice, 'account')).body.id
  const grantRes = await api(bob, `projects/${projectId}/xray/grants`, 'POST', {
    deviceId: deviceB, projectRepositoryId: logicalRepoId, repositoryId: localRepoB, grantee: aliceAccount
  })
  assert.equal(grantRes.status, 201, JSON.stringify(grantRes.body))
})

after(async () => {
  await execA?.stop()
  await execB?.stop()
  await service?.stop()
  execA?.remove()
  execB?.remove()
  for (const dir of [repoDirA, repoDirB, tempDir]) {
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
  await new Promise(resolve => targetServer?.close(resolve))
  await new Promise(resolve => rogueServer?.close(resolve))
})

test('1. Copilot Cockpit: editable plan, launch preview, concurrency=1 pilot queue, controlled failure + selective retry, nested workflow & feature worktrees', async () => {
  // Create 3 ready work items in the project
  const makeItem = async title => {
    const res = await api(alice, 'items', 'POST', {
      repositoryId: localRepoA, title, description: `Spec for ${title}`, criteria: [{ body: `${title} passes` }]
    })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    assert.equal((await api(alice, `items/${res.body.id}/state`, 'POST', { state: 'ready' })).status, 200)
    return res.body.id
  }
  const itemA = await makeItem('Pilot Item A')
  const itemB = await makeItem('Pilot Item B')
  const itemC = await makeItem('Pilot Item C (depends on B)')

  // Reject invalid plan (dependency cycle)
  const cyclic = await api(alice, `projects/${projectId}/cockpit/plans`, 'POST', {
    name: 'Invalid Cycle Plan',
    steps: [
      { key: 'a', workItemId: itemA, prerequisiteKeys: ['b'] },
      { key: 'b', workItemId: itemB, prerequisiteKeys: ['a'] }
    ]
  })
  assert.equal(cyclic.status, 400)

  // Marker file controls Item B's testCommand: fails initially, passes once flipped for selective retry!
  const markerB = join(tempDir, 'item-b-fixed.flag')
  const checkB = `test -f '${markerB}'`

  // Save editable sequential plan
  const saved = await api(alice, `projects/${projectId}/cockpit/plans`, 'POST', {
    name: 'Wave 1 Pilot Plan',
    description: 'Sequential pilot queue with controlled failure and retry',
    budgetUsd: 5,
    steps: [
      { key: 'step-a', title: 'Implement Item A', workItemId: itemA, stepType: 'task', instruction: 'amend step A [usage 600]', testCommand: 'true' },
      { key: 'step-b', title: 'Implement Item B', workItemId: itemB, stepType: 'task', instruction: 'amend step B [usage 700]', testCommand: checkB, prerequisiteKeys: ['step-a'] },
      { key: 'step-c', title: 'Implement Item C', workItemId: itemC, stepType: 'task', instruction: 'amend step C [usage 500]', testCommand: 'true', prerequisiteKeys: ['step-b'] }
    ]
  })
  assert.equal(saved.status, 201, JSON.stringify(saved.body))
  const planId = saved.body.id

  // Launch preview on Bob's lent Mac B MUST be refused (lent X-Ray grant cannot execute Cockpit!)
  const badMac = await api(alice, `projects/${projectId}/cockpit/preview`, 'POST', {
    planId, deviceId: deviceB, agent: 'codex'
  })
  assert.ok([403, 404].includes(badMac.status), `expected 403/404 for lent Mac, got ${badMac.status}`)

  // Launch preview on Alice's own Mac A shows account, Mac, agent, budget, concurrency=1 and step list
  const preview = await api(alice, `projects/${projectId}/cockpit/preview`, 'POST', {
    planId, deviceId: deviceA, agent: 'codex', budgetUsd: 5
  })
  assert.equal(preview.status, 200, JSON.stringify(preview.body))
  assert.equal(preview.body.concurrency, 1)
  assert.equal(preview.body.computer.id, deviceA)
  assert.equal(preview.body.agent.id, 'codex')
  assert.equal(preview.body.budgetUsd, 5)
  assert.equal(preview.body.steps.length, 3)

  // BUG-024: Simultaneous requests with the same Idempotency-Key MUST return the single batch (one 201 + three 200, zero 503)
  const idem = 'cockpit-pilot-batch-1'
  const [start1, ...startDups] = await Promise.all([0, 1, 2, 3].map(() =>
    api(alice, `projects/${projectId}/cockpit/batches`, 'POST', {
      planId, deviceId: deviceA, agent: 'codex', budgetUsd: 5
    }, { 'idempotency-key': idem })))
  const startStatuses = [start1, ...startDups].map(r => r.status).sort((a, b) => a - b)
  assert.deepEqual(startStatuses, [200, 200, 200, 201], JSON.stringify([start1, ...startDups].map(r => [r.status, r.body])))
  for (const r of startDups) assert.equal(r.body.id, start1.body.id)

  const batchId = start1.body.id

  // Wait for batch to fail at step B while step A succeeded and step C stays blocked
  const failedBatch = await until(async () => {
    const b = (await api(alice, `cockpit/batches/${batchId}`)).body
    return b.status === 'failed' && b
  }, 'pilot batch to fail on step B', 45000)

  const stepA1 = failedBatch.steps.find(s => s.stepKey === 'step-a')
  const stepB1 = failedBatch.steps.find(s => s.stepKey === 'step-b')
  const stepC1 = failedBatch.steps.find(s => s.stepKey === 'step-c')
  assert.equal(stepA1.status, 'succeeded')
  assert.equal(stepB1.status, 'failed')
  assert.ok(stepB1.reason, 'failed step must explain failure reason')
  assert.equal(stepC1.status, 'blocked')

  // BUG-029: Retrying a blocked step MUST return 409 and NOT insert an empty blocked iteration
  const retryBlocked = await api(alice, `cockpit/batches/${batchId}/retry`, 'POST', { stepKey: 'step-c' })
  assert.equal(retryBlocked.status, 409, JSON.stringify(retryBlocked.body))
  assert.match(retryBlocked.body.error, /blocked by a failed step/i)
  const stepCRowsBefore = (await service.app.pool.query(
    'SELECT count(*)::int AS n FROM cockpit_batch_step WHERE batch_id = $1 AND plan_step_key = $2',
    [batchId, 'step-c'])).rows[0].n
  assert.equal(stepCRowsBefore, 1, 'retrying a blocked step must not insert an extra row')

  // Verify pause & resume on batch cleanly toggles state even before retry or on an active batch
  writeFileSync(markerB, 'fixed\n')
  const retried = await api(alice, `cockpit/batches/${batchId}/retry`, 'POST', { stepKey: 'step-b' })
  assert.equal(retried.status, 200, JSON.stringify(retried.body))

  // Immediately pause & resume to verify controls work cleanly
  const paused = await api(alice, `cockpit/batches/${batchId}/pause`, 'POST')
  assert.equal(paused.status, 200)
  assert.equal(paused.body.status, 'paused')
  const resumed = await api(alice, `cockpit/batches/${batchId}/resume`, 'POST')
  assert.equal(resumed.status, 200)
  assert.equal(resumed.body.status, 'running')

  // Wait for selective retry of B and automatic unblocking of C to complete
  const doneBatch = await until(async () => {
    const b = (await api(alice, `cockpit/batches/${batchId}`)).body
    return (b.status === 'succeeded' || b.status === 'failed' || b.status === 'stopped') && b
  }, 'retried batch to finish', 45000)
  assert.equal(doneBatch.status, 'succeeded', JSON.stringify(doneBatch))

  // Verify Step A ran ONLY ONCE (no duplicate run), Step B ran twice (iteration 1 + retry 2), Step C dispatched ONCE after B succeeded (iteration 1 was blocked with null task_id)
  const allSteps = (await service.app.pool.query(
    'SELECT plan_step_key, iteration, status, task_id, feature_workspace_id FROM cockpit_batch_step WHERE batch_id = $1 ORDER BY ordinal, iteration',
    [batchId])).rows
  assert.equal(allSteps.filter(s => s.plan_step_key === 'step-a').length, 1, 'step A must not be duplicated')
  assert.equal(allSteps.filter(s => s.plan_step_key === 'step-b' && s.task_id).length, 2, 'step B must have 1 original + 1 retry task')
  assert.equal(allSteps.filter(s => s.plan_step_key === 'step-c' && s.task_id).length, 1, 'step C must dispatch a task exactly once after B succeeds')
  assert.equal(allSteps.find(s => s.plan_step_key === 'step-c' && s.iteration === 1).status, 'blocked')
  assert.equal(allSteps.find(s => s.plan_step_key === 'step-c' && s.iteration === 1).task_id, null)
  assert.equal(doneBatch.steps.filter(s => s.current).every(s => s.status === 'succeeded'), true)

  // Nested published workflow (write-code -> code-review [read-only] -> test with repair loop) + separate feature workspaces
  const wfItem1 = await makeItem('Nested Workflow Feature 1')
  const wfItem2 = await makeItem('Nested Workflow Feature 2')
  const repairMarker = join(tempDir, 'nested-repair.flag')
  // First execution of test command fails once and creates the marker; repair iteration passes!
  const selfHealingCheck = `if test -f '${repairMarker}'; then exit 0; else touch '${repairMarker}'; exit 1; fi`

  const wfCreated = await api(alice, 'workflows', 'POST', {
    name: 'Wave 1 Standard Flow',
    projectId,
    definition: {
      steps: [
        { id: 'write', name: 'Write code', kind: 'agent', role: 'implement', agents: ['codex'], instruction: 'amend nested write', command: 'true' },
        { id: 'review', name: 'Code review', kind: 'agent', role: 'review', agents: ['codex'], instruction: '[review] code review check', after: [{ step: 'write', on: 'passed' }] },
        { id: 'verify', name: 'Run tests', kind: 'check', command: selfHealingCheck, after: [{ step: 'review', on: 'passed' }], retry: { step: 'write', max: 2 } }
      ]
    }
  })
  assert.equal(wfCreated.status, 201, JSON.stringify(wfCreated.body))
  const wfPub = await api(alice, `workflows/${wfCreated.body.id}/publish`, 'POST')
  assert.equal(wfPub.status, 200, JSON.stringify(wfPub.body))

  // Verify unbounded repair (> 5) is rejected when publishing a workflow
  const badRepairWf = await api(alice, 'workflows', 'POST', {
    name: 'Unbounded Repair',
    projectId,
    definition: {
      steps: [
        { id: 'write', name: 'Write', kind: 'agent', role: 'implement', agents: ['codex'], instruction: 'amend x', command: 'true' },
        { id: 'verify', name: 'Verify', kind: 'check', command: 'true', after: [{ step: 'write', on: 'passed' }], retry: { step: 'write', max: 99 } }
      ]
    }
  })
  assert.equal(badRepairWf.status, 201)
  const badPub = await api(alice, `workflows/${badRepairWf.body.id}/publish`, 'POST')
  assert.equal(badPub.status, 409)

  const wfBatch = await api(alice, `projects/${projectId}/cockpit/batches`, 'POST', {
    deviceId: deviceA,
    agent: 'codex',
    stepType: 'workflow',
    workflowId: wfCreated.body.id,
    workItemIds: [wfItem1, wfItem2]
  }, { 'idempotency-key': 'cockpit-nested-wf-1' })
  assert.equal(wfBatch.status, 201, JSON.stringify(wfBatch.body))

  const doneWfBatch = await until(async () => {
    const ov = (await api(alice, 'overview')).body
    for (const active of ov.active ?? []) {
      for (const appr of active.approvals ?? []) {
        await api(alice, `approvals/${appr.id}`, 'POST', { decision: 'accept', revision: appr.revision })
      }
    }
    const b = (await api(alice, `cockpit/batches/${wfBatch.body.id}`)).body
    return (b.status === 'succeeded' || b.status === 'failed') && b
  }, 'nested workflow cockpit batch to finish', 45000)
  assert.equal(doneWfBatch.status, 'succeeded', JSON.stringify(doneWfBatch))
  assert.equal(doneWfBatch.steps.length, 2)
  assert.ok(doneWfBatch.steps[0].childRun?.id && doneWfBatch.steps[1].childRun?.id)
  assert.notEqual(doneWfBatch.steps[0].featureWorkspace?.id, doneWfBatch.steps[1].featureWorkspace?.id,
    'each feature item must get its own isolated durable feature workspace')
  // Prove the bounded repair loop ran on Feature 1: write ran twice (iteration 1 + repair 2), verify failed once then passed!
  const f1Steps = doneWfBatch.steps[0].childRun.steps
  assert.ok(f1Steps.some(s => s.step_id === 'verify' && s.iteration === 1 && s.status === 'failed'), JSON.stringify(f1Steps))
  assert.ok(f1Steps.some(s => s.step_id === 'verify' && s.iteration === 2 && s.status === 'passed'), JSON.stringify(f1Steps))
  assert.ok(f1Steps.some(s => s.step_id === 'write' && s.iteration === 2 && s.status === 'passed'), JSON.stringify(f1Steps))
  assert.ok(f1Steps.some(s => s.step_id === 'review' && s.status === 'passed'), JSON.stringify(f1Steps))
})

test('2. Discussions: project & item threads, decisions/questions without Git writes, atomic idempotent conversion & membership revocation', async () => {
  const itemRes = await api(alice, 'items', 'POST', { repositoryId: localRepoA, title: 'Discussion Target Item' })
  assert.equal(itemRes.status, 201)
  const itemId = itemRes.body.id
  const tasksBefore = (await service.app.pool.query('SELECT count(*)::int AS n FROM task')).rows[0].n

  // Project-level thread + item-level thread
  const projThread = await api(alice, `projects/${projectId}/discussions`, 'POST', {
    title: 'Architecture & rollout decisions',
    body: 'We should ship Wave 1 with test executors first.'
  })
  assert.equal(projThread.status, 201, JSON.stringify(projThread.body))

  const itemThread = await api(alice, `projects/${projectId}/discussions`, 'POST', {
    workItemId: itemId,
    title: 'Item edge cases',
    body: 'Confirm how timeout errors surface in the log panel.'
  })
  assert.equal(itemThread.status, 201)

  // Project member Bob reads & posts
  const bobList = await api(bob, `projects/${projectId}/discussions`)
  assert.equal(bobList.status, 200)
  assert.ok(bobList.body.threads.length >= 2)

  const bobMsg = await api(bob, `discussions/${projThread.body.id}/messages`, 'POST', {
    body: 'Add a dedicated retry banner for transient network timeouts.'
  })
  assert.equal(bobMsg.status, 201)

  // Record a decision (resolved) and an open question
  const dec = await api(alice, `discussions/${projThread.body.id}/items`, 'POST', {
    kind: 'decision', messageId: bobMsg.body.id, body: 'Show retry banner on transient timeout', resolution: 'Agreed by Alice and Bob', resolved: true
  })
  assert.equal(dec.status, 201)
  const q = await api(bob, `discussions/${projThread.body.id}/items`, 'POST', {
    kind: 'question', body: 'Should retry timeout default to 15s or 30s?'
  })
  assert.equal(q.status, 201)
  assert.equal(q.body.status, 'open')

  // Verify discussion actions did NOT queue any Git tasks
  const tasksAfter = (await service.app.pool.query('SELECT count(*)::int AS n FROM task')).rows[0].n
  assert.equal(tasksAfter, tasksBefore, 'discussions must stay separate from Git publication')

  // Concurrent double conversion of the same message creates EXACTLY ONE work item with backlink
  const [conv1, conv2] = await Promise.all([
    api(alice, `discussion-messages/${bobMsg.body.id}/convert`, 'POST', { kind: 'feature', title: 'Retry banner for timeouts' }),
    api(bob, `discussion-messages/${bobMsg.body.id}/convert`, 'POST', { kind: 'feature', title: 'Retry banner for timeouts' })
  ])
  assert.ok([200, 201].includes(conv1.status))
  assert.ok([200, 201].includes(conv2.status))
  assert.equal(conv1.body.workItemId, conv2.body.workItemId, 'concurrent convert must produce exactly one work item')

  const threadDetail = (await api(alice, `discussions/${projThread.body.id}`)).body
  const convertedMsg = threadDetail.messages.find(m => m.id === bobMsg.body.id)
  assert.equal(convertedMsg.convertedWorkItemId, conv1.body.workItemId)

  // Outsider receives 404 with zero leakage
  const outRes = await api(outsider, `discussions/${projThread.body.id}`)
  assert.equal(outRes.status, 404)
  assert.ok(!JSON.stringify(outRes.body).includes('Architecture & rollout decisions'))
})

test('3. End-to-End QA (F111): browser default off, allowlist + redirect guard, redacted HTTP report, SHA mismatch, own-project bug, replay & Playwright export', async () => {
  const baseUrl = `http://127.0.0.1:${targetPort}`

  // Web scenario fails closed when browserEnabled is false (default off)
  const webSc = await api(alice, `projects/${projectId}/qa/scenarios`, 'POST', {
    name: 'Browser Opt-In Guard',
    kind: 'web',
    targetUrl: baseUrl,
    allowlistOrigins: [baseUrl],
    browserEnabled: false,
    steps: [{ type: 'navigate', path: '/' }]
  })
  assert.equal(webSc.status, 201)
  const blockedWebRun = await api(alice, `projects/${projectId}/qa/runs`, 'POST', {
    scenarioId: webSc.body.id, deviceId: deviceA, browserEnabled: false
  }, { 'idempotency-key': 'qa-web-blocked-1' })
  assert.equal(blockedWebRun.status, 400, 'web QA run without opt-in browserEnabled must be refused')

  // Off-allowlist redirect MUST fail during execution
  const redirSc = await api(alice, `projects/${projectId}/qa/scenarios`, 'POST', {
    name: 'Redirect Allowlist Guard',
    kind: 'api',
    targetUrl: baseUrl,
    allowlistOrigins: [baseUrl],
    steps: [{ type: 'http_request', label: 'Evil redirect', method: 'GET', path: '/redirect-evil', expectStatus: 200 }]
  })
  assert.equal(redirSc.status, 201)
  const redirRun = await api(alice, `projects/${projectId}/qa/runs`, 'POST', {
    scenarioId: redirSc.body.id, deviceId: deviceA
  }, { 'idempotency-key': 'qa-redir-1' })
  assert.equal(redirRun.status, 201)
  const redirDone = await until(async () => {
    const r = (await api(alice, `qa/runs/${redirRun.body.id}`)).body
    return !['queued', 'running'].includes(r.status) && r
  }, 'redirect guard QA run', 20000)
  assert.equal(redirDone.status, 'failed')
  assert.match(JSON.stringify(redirDone.stepResults), /allowlist/i)

  // Save API scenario covering /api/version, /api/health, /secret-echo (redaction), and /flaky (fails first, passes on replay)
  targetState.versionCommit = shaV1
  targetState.flakyStatus = 500
  const apiSc = await api(alice, `projects/${projectId}/qa/scenarios`, 'POST', {
    name: 'Wave 1 API Smoke & Flaky Replay',
    kind: 'api',
    targetUrl: baseUrl,
    allowlistOrigins: [baseUrl],
    steps: [
      { kind: 'api', title: 'Version check', method: 'GET', path: '/api/version', expectStatus: 200 },
      { kind: 'api', title: 'Health check', method: 'GET', path: '/api/health', expectStatus: 200, expectJsonPath: 'ready', expectEquals: true },
      { kind: 'api', title: 'Secret redaction check', method: 'GET', path: '/secret-echo', expectStatus: 200 },
      { kind: 'api', title: 'Flaky endpoint', method: 'GET', path: '/flaky', expectStatus: 200, expectJsonPath: 'ok', expectEquals: true }
    ]
  })
  assert.equal(apiSc.status, 201)

  // Expected SHA mismatch MUST block passing even when endpoints succeed
  targetState.flakyStatus = 200
  const wrongShaRun = await api(alice, `projects/${projectId}/qa/runs`, 'POST', {
    scenarioId: apiSc.body.id, deviceId: deviceA, expectedSha: 'f'.repeat(40)
  }, { 'idempotency-key': 'qa-wrong-sha-1' })
  assert.equal(wrongShaRun.status, 201)
  const wrongShaDone = await until(async () => {
    const r = (await api(alice, `qa/runs/${wrongShaRun.body.id}`)).body
    return !['queued', 'running'].includes(r.status) && r
  }, 'wrong-sha QA run', 20000)
  assert.equal(wrongShaDone.status, 'failed')
  assert.match(wrongShaDone.reason, /does not match expected SHA|revision mismatch/i)

  // Run with matching expectedSha while /flaky returns 500 -> fails with redacted HTTP report
  targetState.flakyStatus = 500
  const failRun = await api(alice, `projects/${projectId}/qa/runs`, 'POST', {
    scenarioId: apiSc.body.id, deviceId: deviceA, expectedSha: shaV1
  }, { 'idempotency-key': 'qa-fail-1' })
  assert.equal(failRun.status, 201)
  const failDone = await until(async () => {
    const r = (await api(alice, `qa/runs/${failRun.body.id}`)).body
    return !['queued', 'running'].includes(r.status) && r
  }, 'failing QA run', 20000)
  assert.equal(failDone.status, 'failed')
  assert.equal(failDone.observedSha, shaV1)
  const reportText = JSON.stringify(failDone.stepResults)
  assert.ok(!reportText.includes('super-secret-cookie-value'), 'Set-Cookie value must be redacted')
  assert.ok(!reportText.includes('sk-live-secret-token-value'), 'API key header must be redacted')
  assert.ok(!reportText.includes('ghp_secret123456789012345678901234567890'), 'Bearer token in body must be redacted')

  // Filing linked bug into another project MUST be rejected; filing into run's own project succeeds idempotently
  const wrongProjBug = await api(alice, `qa/runs/${failRun.body.id}/bug`, 'POST', { expectedProjectId: otherProjectId })
  assert.equal(wrongProjBug.status, 409)

  const bug1 = await api(alice, `qa/runs/${failRun.body.id}/bug`, 'POST', { expectedProjectId: projectId })
  assert.equal(bug1.status, 201, JSON.stringify(bug1.body))
  const bug2 = await api(alice, `qa/runs/${failRun.body.id}/bug`, 'POST', { expectedProjectId: projectId })
  assert.equal(bug2.status, 200)
  assert.equal(bug2.body.bugItemId, bug1.body.bugItemId)

  // Fix /flaky and replay -> passes & exports clean standalone Playwright regression bundle
  targetState.flakyStatus = 200
  // BUG-024: Simultaneous QA run starts with the same Idempotency-Key return the same run (one 201 + three 200, zero 503)
  const qaConcurrent = await Promise.all([0, 1, 2, 3].map(() =>
    api(alice, `projects/${projectId}/qa/runs`, 'POST', {
      scenarioId: apiSc.body.id, deviceId: deviceA, expectedSha: shaV1
    }, { 'idempotency-key': 'qa-pass-1' })))
  assert.deepEqual(qaConcurrent.map(r => r.status).sort((a, b) => a - b), [200, 200, 200, 201],
    JSON.stringify(qaConcurrent.map(r => [r.status, r.body])))
  const passRun = qaConcurrent[0]
  for (const r of qaConcurrent) assert.equal(r.body.id, passRun.body.id)
  const passDone = await until(async () => {
    const r = (await api(alice, `qa/runs/${passRun.body.id}`)).body
    return !['queued', 'running'].includes(r.status) && r
  }, 'passing replay QA run', 20000)
  assert.equal(passDone.status, 'passed')

  const exported = await api(alice, `qa/runs/${passRun.body.id}/export-playwright`)
  assert.equal(exported.status, 200, JSON.stringify(exported.body))
  assert.ok(exported.body.files.some(f => f.relativePath.endsWith('.spec.mjs')))
  assert.ok(exported.body.files.some(f => f.relativePath === 'playwright.config.mjs'))
})

test('4. Files/Docs by SHA, Safe HTML Prototype & UI Preview with Visual Diff (F111)', async () => {
  // Borrowed X-Ray Mac B MUST be refused for Files/Docs (access.mjs member action keeps device owner-only)
  const lentRead = await api(alice, `projects/${projectId}/files/read`, 'POST', {
    kind: 'tree', projectRepositoryId: logicalRepoId, deviceId: deviceB, resolvedSha: shaV1
  })
  assert.ok([403, 404].includes(lentRead.status), `expected 403/404 for lent Mac in Files, got ${lentRead.status}`)

  // Browse tree at shaV1: must NOT include untracked .env secret file
  const tree = await api(alice, `projects/${projectId}/files/read`, 'POST', {
    kind: 'tree', projectRepositoryId: logicalRepoId, deviceId: deviceA, resolvedSha: shaV1
  })
  assert.equal(tree.status, 200, JSON.stringify(tree.body))
  assert.equal(tree.body.status, 'succeeded')
  assert.ok(tree.body.result.files.some(f => f.path === 'docs/guide.md'))
  assert.ok(!tree.body.result.files.some(f => f.path === '.env'))

  // Read src/app.mjs at shaV1: ignores dirty working tree edit!
  const appBlob = await api(alice, `projects/${projectId}/files/read`, 'POST', {
    kind: 'read_blob', projectRepositoryId: logicalRepoId, deviceId: deviceA, resolvedSha: shaV1, path: 'src/app.mjs'
  })
  assert.equal(appBlob.body.status, 'succeeded')
  assert.match(appBlob.body.result.content, /committed-v1/)
  assert.doesNotMatch(appBlob.body.result.content, /DIRTY-UNCOMMITTED/)

  // Read docs/guide.md at shaV1: Markdown chunking + relative image resolved from the same pinned tree!
  const docBlob = await api(alice, `projects/${projectId}/files/read`, 'POST', {
    kind: 'read_blob', projectRepositoryId: logicalRepoId, deviceId: deviceA, resolvedSha: shaV1, path: 'docs/guide.md'
  })
  assert.equal(docBlob.body.status, 'succeeded')
  assert.equal(docBlob.body.result.isMarkdown, true)
  assert.ok(docBlob.body.result.chunks >= 3)
  assert.ok(docBlob.body.result.resolvedImages['./diagram.png']?.dataUri?.startsWith('data:image/png;base64,'))

  // Search at shaV1 finds committed content
  const search = await api(alice, `projects/${projectId}/files/read`, 'POST', {
    kind: 'search', projectRepositoryId: logicalRepoId, deviceId: deviceA, resolvedSha: shaV1, query: 'committed-v1'
  })
  assert.equal(search.body.status, 'succeeded')
  assert.ok(search.body.result.matches.some(m => m.path === 'src/app.mjs'))

  // Traversal and secret file reads MUST be refused!
  for (const badPath of ['../etc/passwd', '.env', '.git/config']) {
    const denied = await api(alice, `projects/${projectId}/files/read`, 'POST', {
      kind: 'read_blob', projectRepositoryId: logicalRepoId, deviceId: deviceA, resolvedSha: shaV1, path: badPath
    })
    assert.ok(denied.status >= 400 || denied.body.status !== 'succeeded', `path ${badPath} must be refused`)
  }

  // Attach safe HTML prototype and verify strict sandboxed frame headers
  const proto = await api(alice, `projects/${projectId}/prototypes`, 'POST', {
    title: 'Wave 1 Safe Prototype',
    revisionSha: shaV1,
    htmlBundle: '<h1>Prototype UI</h1><script>document.body.dataset.ran = "1"</script>',
    seedData: { Items: [{ id: '1', title: 'Test' }] },
    roles: ['Member']
  })
  assert.equal(proto.status, 201, JSON.stringify(proto.body))
  assert.ok(proto.body.sandboxedHtml.includes('Prototype UI'))

  const frameRes = await fetch(`${service.url}/api/prototypes/${proto.body.id}/frame`, { headers: { cookie: alice } })
  assert.equal(frameRes.status, 200)
  const csp = frameRes.headers.get('content-security-policy') || ''
  assert.match(csp, /sandbox allow-scripts/i)
  assert.doesNotMatch(csp, /allow-same-origin/i)

  // BUG-027: Missing local browser MUST fail closed (never emit a fake colour-block PNG)
  const baseUrl = `http://127.0.0.1:${targetPort}`
  const prevBrowserBin = process.env.NIGHTSHIFT_BROWSER_BIN
  try {
    process.env.NIGHTSHIFT_BROWSER_BIN = 'none'
    await assert.rejects(
      () => capturePage({ targetUrl: baseUrl, allowlistOrigins: [baseUrl], viewportWidth: 640, viewportHeight: 400 }),
      err => err.code === 'NO_BROWSER' && /Chrome|Chromium/i.test(err.message)
    )
  } finally {
    if (prevBrowserBin === undefined) delete process.env.NIGHTSHIFT_BROWSER_BIN
    else process.env.NIGHTSHIFT_BROWSER_BIN = prevBrowserBin
  }

  // UI Preview capture on allowlisted test server vs forbidden origin + before/after visual diff
  const forbiddenCapture = await api(alice, `projects/${projectId}/files/read`, 'POST', {
    kind: 'preview_capture', projectRepositoryId: logicalRepoId, deviceId: deviceA, resolvedSha: shaV1,
    targetUrl: `http://127.0.0.1:${roguePort}`, allowlistOrigins: [baseUrl], route: '/', label: 'forbidden'
  })
  assert.ok(forbiddenCapture.status >= 400 || forbiddenCapture.body.status !== 'succeeded', 'forbidden origin must be refused')

  if (findBrowserBinary()) {
    // Off-allowlist redirect during real CDP capture MUST be blocked by CDP Fetch allowlist
    const redirCapture = await api(alice, `projects/${projectId}/files/read`, 'POST', {
      kind: 'preview_capture', projectRepositoryId: logicalRepoId, deviceId: deviceA, resolvedSha: shaV1,
      targetUrl: `${baseUrl}/redirect-evil`, allowlistOrigins: [baseUrl], route: '/redirect-evil', label: 'redir',
      viewportWidth: 640, viewportHeight: 400
    })
    assert.equal(redirCapture.body.status, 'blocked', JSON.stringify(redirCapture.body))
    assert.match(redirCapture.body.reason, /allowlist/i)

    // Real rendered screenshot at exact viewport (640x400), plus HTML-comment-only change MUST produce 0 pixel diff!
    targetState.pageVariant = 'before'
    targetState.pageComment = 'comment-one'
    targetState.pageConsoleError = ''
    const capBefore = await api(alice, `projects/${projectId}/files/read`, 'POST', {
      kind: 'preview_capture', projectRepositoryId: logicalRepoId, deviceId: deviceA, resolvedSha: shaV1,
      targetUrl: baseUrl, allowlistOrigins: [baseUrl], route: '/', label: 'before', seedKey: 'seed-a',
      viewportWidth: 640, viewportHeight: 400
    })
    assert.equal(capBefore.body.status, 'succeeded', JSON.stringify(capBefore.body))
    const decodedBefore = decodePNG(capBefore.body.result.pngBase64)
    assert.equal(decodedBefore?.width, 640, 'captured screenshot must match exact viewport width (not viewport/8)')
    assert.equal(decodedBefore?.height, 400, 'captured screenshot must match exact viewport height (not viewport/8)')

    targetState.pageComment = 'comment-two-invisible-only'
    const capSameVisual = await api(alice, `projects/${projectId}/files/read`, 'POST', {
      kind: 'preview_capture', projectRepositoryId: logicalRepoId, deviceId: deviceA, resolvedSha: shaV1,
      targetUrl: baseUrl, allowlistOrigins: [baseUrl], route: '/', label: 'before-comment-only', seedKey: 'seed-a',
      viewportWidth: 640, viewportHeight: 400
    })
    assert.equal(capSameVisual.body.status, 'succeeded', JSON.stringify(capSameVisual.body))
    const cmpComment = await api(alice, `projects/${projectId}/previews/compare`, 'POST', {
      beforeId: capBefore.body.result.snapshotId, afterId: capSameVisual.body.result.snapshotId
    })
    assert.equal(cmpComment.status, 200)
    assert.equal(cmpComment.body.diff.diffPixels, 0, 'HTML-comment-only change must NOT alter rendered pixels')
    assert.equal(cmpComment.body.diff.matched, true)

    // Visible UI change + real console.error captured in consoleErrors
    targetState.pageVariant = 'after'
    targetState.pageConsoleError = 'Preview runtime boom'
    const capAfter = await api(alice, `projects/${projectId}/files/read`, 'POST', {
      kind: 'preview_capture', projectRepositoryId: logicalRepoId, deviceId: deviceA, resolvedSha: shaV1,
      targetUrl: baseUrl, allowlistOrigins: [baseUrl], route: '/', label: 'after', seedKey: 'seed-a',
      viewportWidth: 640, viewportHeight: 400
    })
    assert.equal(capAfter.body.status, 'succeeded', JSON.stringify(capAfter.body))
    assert.ok(capAfter.body.result.consoleErrors.some(e => e.includes('Preview runtime boom')),
      `expected real console error, got ${JSON.stringify(capAfter.body.result.consoleErrors)}`)
    const cmpVisual = await api(alice, `projects/${projectId}/previews/compare`, 'POST', {
      beforeId: capBefore.body.result.snapshotId, afterId: capAfter.body.result.snapshotId
    })
    assert.equal(cmpVisual.status, 200)
    assert.ok(cmpVisual.body.diff.diffPixels > 0 && cmpVisual.body.diff.matched === false, 'real visual change must produce pixel diff')
    targetState.pageConsoleError = ''

    // Opt-in Web QA run with browserEnabled=true captures a real viewport PNG & verifies rendered DOM
    const webRealSc = await api(alice, `projects/${projectId}/qa/scenarios`, 'POST', {
      name: 'Real CDP Web Check',
      kind: 'web',
      targetUrl: baseUrl,
      allowlistOrigins: [baseUrl],
      browserEnabled: true,
      steps: [{ kind: 'web', title: 'Render hero', path: '/', expectStatus: 200, selector: '#hero', expectText: 'Wave 1 Preview (after)', captureScreenshot: true }]
    })
    assert.equal(webRealSc.status, 201)
    const webRealRun = await api(alice, `projects/${projectId}/qa/runs`, 'POST', {
      scenarioId: webRealSc.body.id, deviceId: deviceA, browserEnabled: true
    }, { 'idempotency-key': 'qa-web-real-cdp-1' })
    assert.equal(webRealRun.status, 201)
    const webRealDone = await until(async () => {
      const r = (await api(alice, `qa/runs/${webRealRun.body.id}`)).body
      return !['queued', 'running'].includes(r.status) && r
    }, 'real CDP web QA run', 25000)
    assert.equal(webRealDone.status, 'passed', JSON.stringify(webRealDone))
    const qaShot = decodePNG(webRealDone.stepResults[0]?.screenshotPngBase64)
    assert.equal(qaShot?.width, 1280)
    assert.equal(qaShot?.height, 800)
  } else {
    // Headless CI host without Chrome/Chromium MUST fail closed with clear browser-missing reason
    const noBrowserCap = await api(alice, `projects/${projectId}/files/read`, 'POST', {
      kind: 'preview_capture', projectRepositoryId: logicalRepoId, deviceId: deviceA, resolvedSha: shaV1,
      targetUrl: baseUrl, allowlistOrigins: [baseUrl], route: '/', label: 'no-browser', seedKey: 'seed-a'
    })
    assert.equal(noBrowserCap.body.status, 'failed')
    assert.match(noBrowserCap.body.reason, /Chrome|Chromium/i)
  }

  // Also test deterministic visual diff on two labeled PNG snapshots with known pixel delta
  const snap1 = await api(alice, `projects/${projectId}/previews/snapshots`, 'POST', {
    label: 'before-ui', route: '/overview', revisionSha: shaV1, seedKey: 'default',
    viewportWidth: 1440, viewportHeight: 900, pngBase64: makeSolidPng(16, 16, [20, 40, 80, 255]).toString('base64')
  })
  const snap2 = await api(alice, `projects/${projectId}/previews/snapshots`, 'POST', {
    label: 'after-ui', route: '/overview', revisionSha: shaV1, seedKey: 'default',
    viewportWidth: 1440, viewportHeight: 900, pngBase64: makeSolidPng(16, 16, [220, 40, 40, 255]).toString('base64')
  })
  assert.equal(snap1.status, 201)
  assert.equal(snap2.status, 201)

  const cmp = await api(alice, `projects/${projectId}/previews/compare`, 'POST', {
    beforeId: snap1.body.id, afterId: snap2.body.id
  })
  assert.equal(cmp.status, 200, JSON.stringify(cmp.body))
  assert.equal(cmp.body.diff.matched, false)
  assert.equal(cmp.body.diff.diffPixels, 256)
  assert.ok(cmp.body.diff.diffPngBase64)
  assert.equal(cmp.body.before.revisionSha, shaV1)
  assert.equal(cmp.body.after.revisionSha, shaV1)
})

test('5. Deployments & Environments (F110): exact full SHA verification, healthy wrong SHA vs matched Pass vs unreachable without stale masking', async () => {
  const baseUrl = `http://127.0.0.1:${targetPort}`

  // Create named environment pointing to local test server on Alice's reader Mac
  const envRes = await api(alice, `projects/${projectId}/environments`, 'POST', {
    name: 'wave1-preview',
    kind: 'preview',
    baseUrl,
    readerDeviceId: deviceA,
    projectRepositoryId: logicalRepoId,
    expectedSha: shaV1,
    requiredChecks: ['version', 'health'],
    logAllowed: true
  })
  assert.equal(envRes.status, 201, JSON.stringify(envRes.body))
  const envId = envRes.body.id

  // Case 1: Healthy service serving WRONG SHA -> mismatch & gate held
  targetState.versionCommit = '9'.repeat(40)
  targetState.healthReady = true
  targetState.healthStatus = 200
  const obsWrong = await api(alice, `environments/${envId}/observe`, 'POST', { expectedSha: shaV1, includeLogs: true })
  assert.equal(obsWrong.status, 200, JSON.stringify(obsWrong.body))
  assert.equal(obsWrong.body.comparison, 'mismatch')
  assert.equal(obsWrong.body.qualifiesGate, false)

  // Case 2: Exact full SHA + ready: true -> matched + Pass + qualifiesGate + logs
  targetState.versionCommit = shaV1
  targetState.healthReady = true
  targetState.healthStatus = 200
  const obsMatch = await api(alice, `environments/${envId}/observe`, 'POST', { expectedSha: shaV1, includeLogs: true })
  assert.equal(obsMatch.status, 200, JSON.stringify(obsMatch.body))
  assert.equal(obsMatch.body.comparison, 'matched')
  assert.equal(obsMatch.body.smokeOutcome, 'Pass')
  assert.equal(obsMatch.body.qualifiesGate, true)
  assert.equal(obsMatch.body.observedSha, shaV1)
  assert.ok(typeof obsMatch.body.logs === 'string' && obsMatch.body.logs.length > 0)

  // Case 3: Health degrades (503 / ready: false) -> new observation is Failed, NO stale-Pass masking!
  targetState.healthReady = false
  targetState.healthStatus = 503
  const obsFail = await api(alice, `environments/${envId}/observe`, 'POST', { expectedSha: shaV1 })
  assert.equal(obsFail.status, 200)
  assert.equal(obsFail.body.smokeOutcome, 'Failed')
  assert.equal(obsFail.body.qualifiesGate, false)

  // Restore healthy state for UI check
  targetState.healthReady = true
  targetState.healthStatus = 200
  await api(alice, `environments/${envId}/observe`, 'POST', { expectedSha: shaV1 })
})

test('6. AI Usage & Workbench: global & project-scoped slices, member read, 0-token X-Ray, duration & usage in workbench', async () => {
  // Run a task with measured token usage [usage 2400]
  const taskSub = await service.submit('usage-w1-step5-1', {
    repositoryId: localRepoA, instruction: '[usage 2400] measure usage', testCommand: 'true', agent: 'codex'
  })
  assert.equal(taskSub.status, 201)
  await until(async () => (await service.task(taskSub.body.id)).status === 'succeeded', 'usage task to succeed', 25000)

  // Also run a static X-Ray so staticAnalysis summary has real 0-token proof
  const xr = await api(alice, `projects/${projectId}/xray/runs`, 'POST', {
    projectRepositoryId: logicalRepoId, deviceId: deviceA, selectorKind: 'commit', selectorValue: shaV1, resolvedSha: shaV1
  }, { 'idempotency-key': 'usage-xray-0tok-1' })
  assert.equal(xr.status, 201)
  await until(async () => (await api(alice, `xray/runs/${xr.body.id}`)).body.status === 'succeeded', 'xray run', 25000)

  // Global usage + project-scoped usage as Alice AND as project member Bob
  const globalUsage = await api(alice, 'usage?group=task')
  assert.equal(globalUsage.status, 200)
  assert.ok(globalUsage.body.summary.totalTokens >= 2400)

  const aliceProjUsage = await api(alice, `usage?project=${projectId}&group=task&detail=attempts`)
  assert.equal(aliceProjUsage.status, 200, JSON.stringify(aliceProjUsage.body))
  assert.ok(aliceProjUsage.body.summary.totalTokens >= 2400)
  assert.equal(aliceProjUsage.body.staticAnalysis.providerCalls, 0)
  assert.equal(aliceProjUsage.body.staticAnalysis.tokens, 0)
  assert.ok(aliceProjUsage.body.staticAnalysis.runs >= 1)
  assert.ok(aliceProjUsage.body.attempts.some(r => r.workType && r.usage?.totalTokens >= 2400))

  const bobProjUsage = await api(bob, `usage?project=${projectId}&group=task`)
  assert.equal(bobProjUsage.status, 200, 'project member must see project-scoped AI usage')
  assert.ok(bobProjUsage.body.summary.totalTokens >= 2400)

  // Outsider gets 404 on project-scoped usage
  const outUsage = await api(outsider, `usage?project=${projectId}&group=task`)
  assert.equal(outUsage.status, 404)

  // Workbench includes environments, surface counts, task durationSeconds & measured usage
  const wb = await api(alice, `projects/${projectId}/workbench`)
  assert.equal(wb.status, 200)
  assert.ok(wb.body.environments.length >= 1)
  assert.ok(wb.body.surfaces.cockpit_batches >= 1)
  assert.ok(wb.body.surfaces.discussions >= 2)
  assert.ok(wb.body.surfaces.qa_scenarios >= 1)
  assert.ok(wb.body.surfaces.prototypes >= 1)
  const measuredRow = wb.body.rows.find(r => r.task?.id === taskSub.body.id)
  assert.ok(measuredRow, 'workbench must contain the measured task row')
  assert.ok(measuredRow.task.usage.totalTokens >= 2400)
  assert.equal(typeof measuredRow.task.durationSeconds, 'number')
})

test('7. Real Web UI AND Mac Tauri Embedded Workspace: every Wave 1 surface opens and renders over strict IPC boundary', async () => {
  const browser = createBrowser({ baseUrl: service.url })
  const surfaces = [
    ['overview', 'Overview'],
    ['cockpit', 'Wave 1 Pilot Plan'],
    ['xray', '0 model tokens'],
    ['qa', 'Wave 1 API Smoke'],
    ['discussions', 'Architecture & rollout decisions'],
    ['files', 'Pinned full SHA'],
    ['deployments', 'wave1-preview'],
    ['usage', 'AI usage']
  ]
  try {
    // Part A: Real Website (`web/app.js`)
    const webWin = await browser.openWindow({ url: `/#/projects/${projectId}/overview`, cookie: alice })
    await webWin.waitFor(`return !document.getElementById('stage').hidden && document.getElementById('projects').textContent.includes('Overview') && document.querySelectorAll('#breadcrumbs li')[1]?.textContent.includes('Wave 1 Pilot Project')`, 'web project overview')

    for (const [facet, expectedText] of surfaces) {
      await webWin.eval(`location.hash = '#/projects/${projectId}/${facet}'`)
      const containerId = facet === 'usage' ? 'usage' : 'projects'
      await webWin.waitFor(
        `return !document.getElementById('${containerId}').hidden && document.getElementById('${containerId}').textContent.includes(${JSON.stringify(expectedText)})`,
        `web surface ${facet}`
      )
      if (facet === 'files') {
        // Click HTML Prototype tab and verify sandboxed iframe attributes
        await webWin.eval(`
          const tab = [...document.querySelectorAll('#projects [role="tab"]')].find(b => b.textContent.includes('HTML Prototype'));
          tab.click();
        `)
        await webWin.waitFor(`return Boolean(document.querySelector('#projects iframe.proto-frame'))`, 'web prototype iframe')
        const sandboxAttr = await webWin.eval(`return document.querySelector('#projects iframe.proto-frame').getAttribute('sandbox')`)
        assert.equal(sandboxAttr, 'allow-scripts', 'prototype iframe must only have allow-scripts, never allow-same-origin')
      }
      assert.deepEqual(await webWin.eval(STRAY_TEXT), [], `web surface ${facet} draws a stray null, undefined or false`)
    }
    // Work items opens the F38 GitHub import card on request: nothing is previewed and no issue is loaded yet.
    await webWin.eval(`location.hash = '#/projects/${projectId}/items'`)
    await webWin.waitFor(`return !document.getElementById('items').hidden && !!document.querySelector('[data-focus="item-import"]')`, 'web work items')
    await webWin.eval(`document.querySelector('[data-focus="item-import"]').click()`)
    await webWin.waitFor(`return !!document.querySelector('#item-detail .gh-import')`, 'web work items with the GitHub import card')
    assert.deepEqual(await webWin.eval(STRAY_TEXT), [], 'the GitHub import card draws a stray null, undefined or false')
    const webErrors = await webWin.eval(`return __harness.errors`)
    assert.deepEqual(webErrors, [], `unexpected web console errors: ${webErrors}`)
    await webWin.close()

    // Part B: Native Mac Tauri session boundary (`executor/site-session.mjs`)
    // 1. Pairing alone (execA.home has pairing.json, NO desktop-session.json) MUST fail closed with 401!
    const preStatus = siteStatus(execA.home)
    assert.equal(preStatus.signedIn, false)
    assert.equal(preStatus.pairedSite, service.url)
    const refusedUnauth = await siteApi(execA.home, { method: 'GET', path: '/api/overview' })
    assert.equal(refusedUnauth.ok, false)
    assert.equal(refusedUnauth.status, 401, 'pairing alone must fail closed with 401')
    const refusedExec = await siteApi(execA.home, { method: 'GET', path: '/api/executor/workspace' })
    assert.equal(refusedExec.status, 400, 'executor paths must be refused by siteApi')

    // 2. Explicit browser approval flow creates 0600 session strictly on native side without leaking token
    const started = await siteAuthStart(execA.home, service.url)
    assert.ok(started.userCode && started.approveUrl)
    assert.equal(started.secret, undefined, 'secret must never be returned to WebView')
    const reqId = new URL(started.approveUrl).searchParams.get('desktop_auth')
    assert.ok(reqId)

    const stillPending = await siteAuthPoll(execA.home)
    assert.equal(stillPending.signedIn, false)
    assert.equal(stillPending.pending, true)

    // Alice approves in browser
    const pendingView = await api(alice, `desktop-auth/${reqId}`)
    assert.equal(pendingView.status, 200)
    assert.equal(pendingView.body.userCode, started.userCode)
    const approved = await api(alice, `desktop-auth/${reqId}/approve`, 'POST')
    assert.equal(approved.status, 200)

    const claimed = await siteAuthPoll(execA.home)
    assert.equal(claimed.signedIn, true)
    assert.equal(claimed.sessionToken, undefined, 'sessionToken must never be returned to WebView')
    const sessionMode = statSync(join(execA.home, 'desktop-session.json')).mode & 0o777
    assert.equal(sessionMode, 0o600, 'desktop-session.json must be mode 0600')

    // Part C: Real Mac Tauri Embedded Project Workspace (`desktop/ui/workspace-host.js` + `shell.js` over IPC-only CSP)
    const openedSites = []
    const macWin = await browser.openWindow({
      mode: 'desktop',
      tauriHandler: async (cmd, args) => {
        if (cmd === 'initial_page') return null
        if (cmd === 'site_auth_status') return siteStatus(execA.home)
        if (cmd === 'site_auth_start') return siteAuthStart(execA.home, args?.site)
        if (cmd === 'site_auth_poll') return siteAuthPoll(execA.home)
        if (cmd === 'site_sign_out') return siteSignOut(execA.home)
        if (cmd === 'site_api') return siteApi(execA.home, args?.request)
        if (cmd === 'open_site') { openedSites.push(args?.url); return null }
        throw new Error(`Unexpected Tauri command: ${cmd}`)
      }
    })

    // Simulate tray "Open Cockpit" event -> switches to embedded Project Workspace inside the Mac window
    await macWin.eval(`__emitTauriEvent('open-project-workspace')`)
    await macWin.waitFor(`return !document.getElementById('ws-shell').hidden && document.getElementById('projects').textContent.includes('Wave 1 Pilot Project')`, 'Mac workspace project list')

    // Open the project and verify EVERY Wave 1 surface renders inside the Mac Tauri window with ZERO direct fetch!
    await macWin.eval(`
      const card = [...document.querySelectorAll('#projects .ws-project-card')].find(c => c.textContent.includes('Wave 1 Pilot Project'));
      const btn = [...card.querySelectorAll('button')].find(b => b.textContent.trim() === 'Open');
      btn.click();
    `)
    await macWin.waitFor(`return !document.getElementById('project-nav').hidden`, 'Mac project nav visible')

    for (const [facet, expectedText] of surfaces) {
      await macWin.eval(`
        const btn = [...document.querySelectorAll('#project-nav button, #project-nav a')].find(n => {
          const href = n.getAttribute('href') || '';
          const txt = (n.getAttribute('title') || n.textContent || '').toLowerCase();
          return href.endsWith('/${facet}') || txt.includes(${JSON.stringify(facet)});
        });
        btn.click();
      `)
      const containerId = facet === 'usage' ? 'usage' : 'projects'
      await macWin.waitFor(
        `return !document.getElementById('${containerId}').hidden && document.getElementById('${containerId}').textContent.includes(${JSON.stringify(expectedText)})`,
        `Mac workspace surface ${facet}`
      )
      if (facet === 'files') {
        await macWin.eval(`
          const tab = [...document.querySelectorAll('#projects [role="tab"]')].find(b => b.textContent.includes('HTML Prototype'));
          tab.click();
        `)
        await macWin.waitFor(`return Boolean(document.querySelector('#projects iframe.proto-frame'))`, 'Mac prototype iframe')
        const sandboxAttr = await macWin.eval(`return document.querySelector('#projects iframe.proto-frame').getAttribute('sandbox')`)
        assert.equal(sandboxAttr, 'allow-scripts', 'Mac prototype iframe must stay strictly sandboxed')
      }
      assert.deepEqual(await macWin.eval(STRAY_TEXT), [], `Mac workspace surface ${facet} draws a stray null, undefined or false`)
    }

    // Sign out from Mac workspace -> revokes server session and returns to sign-in gate
    await macWin.eval(`document.getElementById('ws-sign-out').click()`)
    await macWin.waitFor(`return !document.getElementById('ws-auth-gate').hidden && document.getElementById('ws-shell').hidden`, 'Mac workspace signed out')
    assert.equal(siteStatus(execA.home).signedIn, false)
    assert.equal((await siteApi(execA.home, { method: 'GET', path: '/api/overview' })).status, 401)

    // Verify the exact CLI invocation path used by Rust Tauri (`executor/cli.mjs site status`)
    const cliSite = await execA.cli('site', 'status')
    assert.equal(cliSite.code, 0, cliSite.output)
    const cliParsed = JSON.parse(cliSite.output)
    assert.equal(cliParsed.signedIn, false)
    assert.equal(cliParsed.pairedSite, service.url)

    // Check Mac workspace errors (ignore Node's benign MODULE_TYPELESS_PACKAGE_JSON warning on stderr)
    const macErrors = (await macWin.eval(`return __harness.errors`)).filter(e => !e.includes('MODULE_TYPELESS_PACKAGE_JSON'))
    assert.deepEqual(macErrors, [], `unexpected Mac workspace console errors: ${macErrors}`)
    await macWin.close()
  } finally {
    await browser.close()
  }
})

test('8. Membership revocation closes every Wave 1 engineering surface (Discussions, Cockpit, QA, Files, Deployments, Usage) with 404 and zero text leak', async () => {
  const inviteTemp = (await api(alice, `projects/${projectId}/invitations`, 'POST')).body.code
  const regTemp = await api('', 'register', 'POST', {
    name: 'Temp Member', email: 'temp-member-w1@example.test', password: 'fixture-password-3', invitation: inviteTemp
  })
  assert.equal(regTemp.status, 201)
  const tempCookie = regTemp.headers.get('set-cookie').split(';')[0]

  // While a member, all 6 surfaces return 200
  const endpoints = [
    `projects/${projectId}/discussions`,
    `projects/${projectId}/cockpit`,
    `projects/${projectId}/qa`,
    `projects/${projectId}/files`,
    `projects/${projectId}/deployments`,
    `usage?project=${projectId}&group=task`
  ]
  for (const ep of endpoints) {
    assert.equal((await api(tempCookie, ep)).status, 200, `member should access ${ep}`)
  }

  // Revoke membership (member leaves project) -> every surface returns 404 with zero leaked text
  assert.equal((await api(tempCookie, `projects/${projectId}/membership`, 'DELETE')).status, 200)
  for (const ep of endpoints) {
    const res = await api(tempCookie, ep)
    assert.equal(res.status, 404, `revoked member must get 404 on ${ep}, got ${res.status}`)
    const raw = JSON.stringify(res.body)
    assert.ok(!raw.includes('Wave 1 Pilot'), `leaked project text on ${ep}`)
    assert.ok(!raw.includes('Architecture & rollout decisions'), `leaked discussion text on ${ep}`)
    assert.ok(!raw.includes('wave1-preview'), `leaked environment text on ${ep}`)
  }
})
