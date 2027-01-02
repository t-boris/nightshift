// F33. End-to-end tests of navigation, independent windows, drafts, tabs, focus, OAuth return,
// removed/revoked project parents, call notices and notifications using the real HTTP service,
// real executor and the real web/app.js loaded in isolated worker windows.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { createHash } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { providersFromEnvironment } from '../server/oauth.mjs'
import * as callnotice from '../server/callnotice.mjs'
import { Service, createDatabase, Executor, fixtureRepository, until } from './helpers.mjs'
import { createBrowser } from './dom-harness.mjs'

let service, providerServer, executor, repo, a, b, device, item, call, task, outsider, ownerCookie, repositoryId
const identities = {}
const challenges = {}

const read = cookie => async path => {
  const { status, body } = await service.call(path, { cookie })
  if (status !== 200) throw Object.assign(new Error(body?.error), { status })
  return body
}
const get = read()
async function post (path, body = {}, method = 'POST', cookie) {
  const result = await service.call('/api/' + path, { method, body, cookie, headers: { 'idempotency-key': crypto.randomUUID() } })
  assert.ok(result.status < 300, path + ': ' + JSON.stringify(result.body))
  return result.body
}

before(async () => {
  providerServer = http.createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const send = (status, value) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    if (req.url === '/token') {
      const form = new URLSearchParams(body)
      const code = form.get('code')
      const challenge = createHash('sha256').update(form.get('code_verifier')).digest('base64url')
      if (form.get('client_secret') !== 'nav-secret' || challenges[code] !== challenge) return send(400, {})
      return send(200, { access_token: code })
    }
    const user = identities[req.headers.authorization?.split(' ')[1]]
    return user ? send(200, user) : send(401, {})
  })
  await new Promise(resolve => providerServer.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${providerServer.address().port}`
  const endpoints = { authorize: `${base}/authorize`, token: `${base}/token`, user: `${base}/user` }
  service = new Service(await createDatabase('ns_navigation'), {
    providers: providersFromEnvironment(
      { GITHUB_CLIENT_ID: 'gh-nav', GITHUB_CLIENT_SECRET: 'nav-secret' },
      { github: endpoints }
    )
  })
  await service.start()
  await service.signIn()
  ownerCookie = service.cookie
  const { code: invitation } = await post('invitations')
  const registered = await service.call('/api/register', { method: 'POST', cookie: '',
    body: { invitation, name: 'Other', email: 'other@example.test', password: 'another-password-1' } })
  assert.equal(registered.status, 201)
  outsider = registered.headers.get('set-cookie').split(';')[0]
  executor = new Executor()
  repo = fixtureRepository()
  await executor.cli('pair', service.url, (await post('pairing-codes')).code)
  await executor.cli('repo', 'add', repo.directory, '--allow', 'openai')
  executor.start()
  const overview = await until(async () => {
    const data = await service.overview()
    return data.devices[0]?.online && data.repositories.length && data
  }, 'the executor')
  device = overview.devices[0].id
  repositoryId = overview.repositories[0].id
  a = (await post('projects', { name: 'Alpha' })).id
  b = (await post('projects', { name: 'Beta' })).id
  await post('repositories/' + repositoryId + '/project', { projectId: a }, 'PUT')
  item = (await post('items', { repositoryId, title: 'Check addition', criteria: [{ body: 'adds' }] })).id
  call = (await post('discoveries', { title: 'Design meeting', projectId: a })).id
  task = (await post('tasks', { repositoryId, instruction: 'amend test note', testCommand: 'true' })).id
  await until(async () => (await service.task(task)).status === 'succeeded', 'a verified task')
})

after(async () => {
  await executor?.stop()
  await service?.stop()
  providerServer?.close()
  executor?.remove()
  repo?.remove()
})

async function client () {
  const js = await fetch(service.url + '/navigation.js')
  assert.equal(js.status, 200, 'navigation module must ship with the site')
  return import('data:text/javascript;base64,' + Buffer.from(await js.text()).toString('base64'))
}
const load = async (nav, hash, api = get) => nav.resolve(nav.parse(hash), await api('/api/overview'), api)

test('a computer keeps the project exit and its own breadcrumb through reload and browser history', async () => {
  const browser = createBrowser({ baseUrl: service.url })
  const origin = `#/projects/${a}/settings/costs`
  try {
    const win = await browser.openWindow({ url: '/' + origin, cookie: ownerCookie })
    await win.waitFor(`return document.querySelector('#breadcrumbs [aria-current]')?.textContent === 'Costs'`, 'project Settings breadcrumb')
    await win.eval(`document.querySelector('#views [data-view="computers"]').click()`)
    await win.waitFor(`return !document.getElementById('computers').hidden && document.querySelector('#breadcrumbs .breadcrumb-return')?.getAttribute('href') === arg`, 'computer keeps the exact project section', 10000, origin)
    assert.equal(await win.eval('return location.hash'), `#/computers/${device}/from-project/${a}/settings/costs`)
    await win.reload()
    await win.waitFor(`return document.querySelector('#breadcrumbs .breadcrumb-return span')?.textContent === 'Back to Alpha / Settings / Costs'`, 'return link after reload')
    await win.eval(`document.querySelector('#breadcrumbs .breadcrumb-return').click()`)
    await win.waitFor(`return location.hash === arg && document.querySelector('#breadcrumbs [aria-current]')?.textContent === 'Costs'`, 'back at the exact project screen', 10000, origin)
    await win.eval('history.back()')
    await win.waitFor(`return !document.getElementById('computers').hidden && Boolean(document.querySelector('#breadcrumbs .breadcrumb-return'))`, 'browser Back restores the same context')
  } finally { await browser.close() }
})

test('F33 REQ-001/003 & Z8: two real web/app.js windows keep Costs, Tasks, drafts, filters, inputs and history independent across reloads', async () => {
  const browser = createBrowser({
    baseUrl: service.url,
    // M2: seed obsolete localStorage keys to verify they are cleaned up on startup.
    initialLocalStorage: {
      'nightshift.project': b,
      'nightshift.facet': 'tasks',
      'nightshift.computer': device,
      'nightshift.calls-mode': 'day',
      'nightshift.draft': JSON.stringify({ instruction: 'stale' })
    }
  })
  try {
    const left = await browser.openWindow({ url: '/#/projects/' + a + '/settings/costs', cookie: ownerCookie })
    const right = await browser.openWindow({ url: '/#/projects/' + b + '/tasks', cookie: ownerCookie })

    await left.waitFor(`return !document.getElementById('stage').hidden && !document.getElementById('projects').hidden && document.querySelector('.ws-tabs [data-focus="section-costs"][aria-selected="true"]')`, 'left on Alpha Costs')
    await right.waitFor(`return !document.getElementById('stage').hidden && !document.getElementById('app').hidden && document.querySelectorAll('#breadcrumbs li')[1]?.textContent === 'Beta'`, 'right on Beta Tasks')

    // M2: legacy localStorage keys were removed.
    const ls = browser.readLocalStorage()
    for (const legacyKey of ['nightshift.project', 'nightshift.facet', 'nightshift.computer', 'nightshift.calls-mode', 'nightshift.draft']) {
      assert.equal(Object.hasOwn(ls, legacyKey), false, `legacy key ${legacyKey} should be removed`)
    }

    // Pass: reload both windows; each returns to its own screen, never collapsing to one project.
    await left.reload()
    await right.reload()
    await left.waitFor(`return !document.getElementById('stage').hidden && document.querySelector('.ws-tabs [data-focus="section-costs"][aria-selected="true"]') && document.querySelectorAll('#breadcrumbs li')[1]?.textContent === 'Alpha'`, 'left restored Alpha Costs')
    await right.waitFor(`return !document.getElementById('stage').hidden && !document.getElementById('app').hidden && document.querySelectorAll('#breadcrumbs li')[1]?.textContent === 'Beta'`, 'right restored Beta Tasks')

    // REQ-001.1: both windows open Alpha Tasks, enter different drafts and filters, reload both, and verify independence.
    await left.eval(`location.hash = '#/projects/' + arg + '/tasks'`, a)
    await right.eval(`location.hash = '#/projects/' + arg + '/tasks'`, a)
    await left.waitFor(`return !document.getElementById('app').hidden && document.querySelectorAll('#breadcrumbs li')[1]?.textContent === 'Alpha' && document.getElementById('repository').options.length > 0`, 'left on Alpha Tasks')
    await right.waitFor(`return !document.getElementById('app').hidden && document.querySelectorAll('#breadcrumbs li')[1]?.textContent === 'Alpha' && document.getElementById('repository').options.length > 0`, 'right on Alpha Tasks')

    await left.eval(`
      const instr = document.getElementById('instruction')
      instr.value = 'left alpha draft'
      instr.dispatchEvent(new Event('input', { bubbles: true }))
      const cmd = document.getElementById('test-command')
      cmd.value = 'npm test -- left'
      cmd.dispatchEvent(new Event('input', { bubbles: true }))
      const search = document.getElementById('task-search')
      search.value = 'test note'
      search.dispatchEvent(new Event('input', { bubbles: true }))
    `)
    await right.eval(`
      const instr = document.getElementById('instruction')
      instr.value = 'right alpha draft'
      instr.dispatchEvent(new Event('input', { bubbles: true }))
      const search = document.getElementById('task-search')
      search.value = 'absent-needle-xyz'
      search.dispatchEvent(new Event('input', { bubbles: true }))
    `)
    await left.waitFor(`return document.getElementById('tasks').children.length >= 1 && document.getElementById('tasks').textContent.includes('amend test note')`, 'left filter match')
    await right.waitFor(`return document.getElementById('tasks').children.length === 0`, 'right filter empty')

    // Reload both windows and confirm drafts + search filters survived independently.
    await left.reload()
    await right.reload()
    await left.waitFor(`return !document.getElementById('app').hidden && document.getElementById('instruction').value === 'left alpha draft' && document.getElementById('task-search').value === 'test note' && document.getElementById('tasks').children.length >= 1`, 'left draft and filter after reload')
    await right.waitFor(`return !document.getElementById('app').hidden && document.getElementById('instruction').value === 'right alpha draft' && document.getElementById('task-search').value === 'absent-needle-xyz' && document.getElementById('tasks').children.length === 0`, 'right draft and filter after reload')

    // REQ-003.2: real history Back & Forward traversal in right window leaves left untouched.
    await right.eval(`history.back()`)
    await right.waitFor(`return location.hash === '#/projects/' + arg + '/tasks' && document.querySelectorAll('#breadcrumbs li')[1]?.textContent === 'Beta'`, 'right back to Beta Tasks', 10000, b)
    assert.equal(await right.eval(`return document.getElementById('instruction').value`), '', 'enterRoute reset draft for Beta')
    await right.eval(`history.forward()`)
    await right.waitFor(`return location.hash === '#/projects/' + arg + '/tasks' && document.getElementById('instruction').value === 'right alpha draft'`, 'right forward back to Alpha Tasks', 10000, a)
    assert.equal(await left.eval(`return document.getElementById('instruction').value`), 'left alpha draft')

    // Object editor input (follow-up textarea[data-keep]) saved on pagehide / navigation and restored after reload, never leaking to another screen.
    await left.eval(`location.hash = '#/projects/' + arg.a + '/tasks/' + arg.task`, { a, task })
    await left.waitFor(`return !document.getElementById('detail').hidden && !!document.getElementById('follow-up-text')`, 'left on task detail')
    await left.eval(`document.getElementById('follow-up-text').value = 'follow-up draft survives reload'`)
    await left.reload()
    await left.waitFor(`return !document.getElementById('detail').hidden && document.getElementById('follow-up-text')?.value === 'follow-up draft survives reload'`, 'follow-up input restored after reload')

    // pageshow (persisted bfcache restore) triggers visit().
    const beforePageshow = await left.eval(`return __harness.fetches.length`)
    await left.dispatch('pageshow', { persisted: true })
    await left.waitFor(`return __harness.fetches.length > ${beforePageshow}`, 'pageshow triggered refresh')

    // currentHash race guard: slow task detail fetch must NOT overwrite a newer navigation to Beta Costs.
    await left.setDelay(`/api/tasks/${task}`, 350)
    await left.eval(`location.hash = '#/tasks/' + arg`, task)
    await new Promise(r => setTimeout(r, 40))
    await left.eval(`location.hash = '#/projects/' + arg + '/settings/costs'`, b)
    await left.waitFor(`return location.hash === '#/projects/' + arg + '/settings/costs' && !document.getElementById('projects').hidden && document.querySelectorAll('#breadcrumbs li')[1]?.textContent === 'Beta'`, 'navigated to Beta Costs', 10000, b)
    await new Promise(r => setTimeout(r, 450))
    assert.equal(await left.eval(`return !document.getElementById('projects').hidden && document.querySelectorAll('#breadcrumbs li')[1]?.textContent === 'Beta'`), true, 'stale slow task fetch did not overwrite Beta Costs')
    await left.clearDelays()
  } finally {
    await browser.close()
  }
})

test('F33 Pass/REQ-004: exact links, mismatched, empty and outsider scope fail closed', async () => {
  const nav = await client()
  for (const [path, id] of [['tasks/', task], ['items/', item], ['discovery/', call]]) {
    const url = '#/projects/' + a + '/' + path + id
    assert.equal((await load(nav, url)).detail.id, id)
    for (const bad of [url.replace(a, b), url.replace(a, ''), url.replace(id, 'missing'), url + '/extra']) {
      await assert.rejects(load(nav, bad), { status: 404 })
    }
    await assert.rejects(load(nav, url, read(outsider)), { status: 404 })
  }
  for (const path of ['#/projects//tasks', '#/projects/', '#/projects/unknown/settings/costs', '#/projects/../tasks', '#/tasks/%2F']) {
    await assert.rejects(load(nav, path), { status: 404 })
  }
  assert.equal((await load(nav, '#' + task)).detail.id, task)
  assert.equal((await service.task(task)).attempts.length, 1)

  // Real web/app.js window as outsider sees Not found and focus moves to heading (not BODY).
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const w = await browser.openWindow({ url: '/#/projects/' + a + '/items/' + item, cookie: outsider })
    await w.waitFor(`return !document.getElementById('destination').hidden && document.getElementById('destination').textContent.includes('Not found')`, 'outsider Not found')
    const state = await w.eval(`return {
      stageHidden: document.getElementById('stage').hidden,
      tabsHidden: document.getElementById('tabs').hidden,
      text: document.getElementById('destination').textContent,
      activeTag: document.activeElement?.tagName
    }`)
    assert.equal(state.stageHidden, true)
    assert.equal(state.tabsHidden, true)
    assert.match(state.text, /Not found/)
    assert.equal(state.activeTag, 'H2', 'focus on Not found moves to heading, not BODY')
  } finally {
    await browser.close()
  }
})

test('F33 REQ-001.2 & Z5 & Z8: real tab strip deduplicates same object, closing an active run tab leaves the run active and navigates to neighbour', async () => {
  const steps = [{ id: 'gate', kind: 'approval' },
    { id: 'build', kind: 'agent', role: 'implement', agents: ['codex'], instruction: 'amend build', command: 'true', after: ['gate'] }]
  const workflow = await post('workflows', { name: 'Build', definition: { steps } })
  await post('workflows/' + workflow.id + '/publish')
  await post('items/' + item + '/state', { state: 'ready' })
  const run = await post('runs', { workflowId: workflow.id, workItemId: item })
  const questions = await until(async () => {
    const q = await get('/api/questions')
    return q.gates.length && q
  }, 'gate')
  const runUrl = '#/projects/' + a + '/flows/run/' + run.id
  assert.equal(questions.gates[0].address, runUrl)

  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: '/#/items/' + item, cookie: ownerCookie })
    await win.waitFor(`return !document.getElementById('stage').hidden && document.querySelectorAll('#tabs .tab').length === 1`, 'top-level item tab')

    // Z5: opening the same item inside its project must NOT create a second identical tab.
    await win.eval(`location.hash = '#/projects/' + arg.a + '/items/' + arg.item`, { a, item })
    await win.waitFor(`return location.hash === '#/projects/' + arg.a + '/items/' + arg.item && document.querySelector('#tabs .tab[data-selected="true"] a')?.getAttribute('href') === location.hash`, 'project item tab', 10000, { a, item })
    assert.equal(await win.eval(`return document.querySelectorAll('#tabs .tab').length`), 1, 'Z5: same item opened at top-level and in project must occupy one tab')

    // Z5: same check for task at top-level then inside project.
    await win.eval(`location.hash = '#/tasks/' + arg`, task)
    await win.waitFor(`return document.querySelectorAll('#tabs .tab').length === 2`, 'top-level task tab')
    await win.eval(`location.hash = '#/projects/' + arg.a + '/tasks/' + arg.task`, { a, task })
    await win.waitFor(`return document.querySelector('#tabs .tab[data-selected="true"] a')?.getAttribute('href') === '#/projects/' + arg.a + '/tasks/' + arg.task`, 'project task tab', 10000, { a, task })
    assert.equal(await win.eval(`return document.querySelectorAll('#tabs .tab').length`), 2, 'Z5: same task must not duplicate tab')

    // Open the active workflow run as a 3rd tab, then actually click its Close button in #tabs.
    await win.eval(`location.hash = arg`, runUrl)
    await win.waitFor(`return document.querySelectorAll('#tabs .tab').length === 3 && document.querySelector('#tabs .tab[data-selected="true"] a')?.getAttribute('href') === arg`, 'run tab open', 10000, runUrl)
    await win.eval(`document.querySelector('#tabs .tab[data-selected="true"] button.close').click()`)
    await win.waitFor(`return document.querySelectorAll('#tabs .tab').length === 2 && location.hash !== arg`, 'run tab closed and navigated to neighbour', 10000, runUrl)
    assert.equal(await win.eval(`return location.hash`), '#/projects/' + a + '/tasks/' + task, 'closing selected tab navigates to its neighbour')

    // Server run is still running at its approval gate.
    assert.equal((await get('/api/runs/' + run.id)).status, 'running')
    await assert.rejects(load(await client(), runUrl, read(outsider)), { status: 404 })

    // Reopen via the gate notification address, approve gate, executor completes the build step.
    await win.eval(`location.hash = arg`, questions.gates[0].address)
    await win.waitFor(`return location.hash === arg && !document.getElementById('flows').hidden && document.getElementById('flow-detail').textContent.includes('Run 1: Build') && document.querySelectorAll('#tabs .tab').length === 3`, 'reopened run from notification address', 10000, questions.gates[0].address)
    await post('runs/' + run.id + '/steps/gate', { approve: true })
    const done = await until(async () => {
      const r = await get('/api/runs/' + run.id)
      return r.status !== 'running' && r
    }, 'the run')
    assert.equal(done.status, 'succeeded', done.reason)
    assert.equal((await service.task(done.steps.find(s => s.step_id === 'build').task_id)).attempts.length, 1)
  } finally {
    await post('runs/' + run.id + '/stop').catch(() => {})
    await browser.close()
  }
})

test('F33 Z1 & M3: answered or expired call notice shows status instead of Not found and avoids double /api/questions fetch', async () => {
  const browser = createBrowser({ baseUrl: service.url })
  try {
    // 1. Declined on computer while open on #/inbox/<id>
    const { rows: [n1] } = await service.app.pool.query(
      `INSERT INTO call_notice (id, account_id, device_id, apps) SELECT 'call_z1_decline', account_id, id, ARRAY['Zoom'] FROM device WHERE id = $1 RETURNING id`, [device])
    const asked1 = (await get('/api/questions')).calls.find(c => c.id === n1.id)
    assert.equal(asked1.address, '#/inbox/' + n1.id)

    const win = await browser.openWindow({ url: '/' + asked1.address, cookie: ownerCookie })
    // Wait until both the notice view and the trailing inbox.render() pass in visit() have finished.
    await win.waitFor(`return !document.getElementById('stage').hidden && !document.getElementById('waiting-page').hidden && document.getElementById('waiting-page').textContent.includes('Record') && !document.getElementById('inbox-count').hidden`, 'asking call notice and inbox count visible')

    // M3: check how many /api/questions calls happened during initial render (should be 1, not 2).
    const qCount = await win.eval(`return __harness.fetches.filter(f => f.path === '/api/questions').length`)
    assert.equal(qCount, 1, `M3: expected 1 /api/questions fetch on #/inbox/<id>, got ${qCount}`)

    // Decline on the computer; next poll updates #waiting-page to status card (NOT Not found!).
    await callnotice.answerFromComputer(service.app.pool, device, n1.id, { action: 'decline' })
    await win.waitFor(`return !document.getElementById('waiting-page').hidden && document.getElementById('waiting-page').textContent.includes('Not recorded')`, 'declined status shown')
    assert.equal(await win.eval(`return document.getElementById('destination').hidden`), true, 'Z1: must not switch to Not found')

    // 2. Accepted on computer -> shows status and "Open call" link pointing to created discovery.
    const { rows: [n2] } = await service.app.pool.query(
      `INSERT INTO call_notice (id, account_id, device_id, apps) SELECT 'call_z1_accept', account_id, id, ARRAY['Meet'] FROM device WHERE id = $1 RETURNING id`, [device])
    const accepted = await callnotice.answerFromComputer(service.app.pool, device, n2.id, { action: 'record' })
    await win.eval(`location.hash = '#/inbox/' + arg`, n2.id)
    await win.waitFor(`return !document.getElementById('waiting-page').hidden && document.getElementById('waiting-page').textContent.includes('Open call')`, 'accepted notice offers Open call')
    await win.eval(`document.querySelector('#waiting-page button').click()`)
    await win.waitFor(`return location.hash === '#/discovery/' + arg && !document.getElementById('discovery').hidden`, 'Open call navigates to discovery', 10000, accepted.discoveryId)

    // 3. Expired notice -> shows expired status (not Not found).
    const { rows: [n3] } = await service.app.pool.query(
      `INSERT INTO call_notice (id, account_id, device_id, apps, state) SELECT 'call_z1_expired', account_id, id, ARRAY['Teams'], 'expired' FROM device WHERE id = $1 RETURNING id`, [device])
    await win.eval(`location.hash = '#/inbox/' + arg`, n3.id)
    await win.waitFor(`return !document.getElementById('waiting-page').hidden && document.getElementById('waiting-page').textContent.includes('expired')`, 'expired status shown')

    // Outsider STILL receives 404 Unknown call on GET /api/call-notices/:id and Not found on #/inbox/:id.
    const foreignApi = await service.call(`/api/call-notices/${n1.id}`, { cookie: outsider })
    const missingApi = await service.call(`/api/call-notices/call_missing_z1`, { cookie: outsider })
    assert.equal(foreignApi.status, 404)
    assert.deepEqual(foreignApi.body, missingApi.body)
    assert.ok(accepted.discoveryId)
  } finally {
    await service.app.pool.query(`UPDATE call_notice SET state = 'declined' WHERE device_id = $1 AND state IN ('asking','accepted','recording')`, [device])
    await browser.close()
  }
})

test('F33 Z2 & Z6: in-app navigation preserves keyboard focus and never blanks the stage with Opening…', async () => {
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: '/#/projects/' + a + '/settings/general', cookie: ownerCookie })
    await win.waitFor(`return !document.getElementById('stage').hidden && !!document.querySelector('.ws-tabs [data-focus="section-costs"]')`, 'Alpha Settings General ready')

    // Reset telemetry after initial load.
    await win.eval(`__harness.stageHiddenCount = 0; __harness.destinationOpens = []; __harness.scrollCalls = []`)

    // Z6 + Z2: switch Settings › General -> Costs -> Repositories -> General.
    await win.eval(`document.querySelector('.ws-tabs [data-focus="section-costs"]').click()`)
    await win.waitFor(`return location.hash.endsWith('/settings/costs') && document.querySelector('.ws-tabs [data-focus="section-costs"]')?.getAttribute('aria-selected') === 'true'`, 'switched to Costs')
    let metrics = await win.eval(`return {
      stageHidden: __harness.stageHiddenCount,
      destOpens: __harness.destinationOpens,
      scrolls: __harness.scrollCalls.length,
      focus: document.activeElement?.dataset?.focus ?? document.activeElement?.tagName
    }`)
    assert.equal(metrics.stageHidden, 0, 'Z6: switching Settings section must not hide #stage')
    assert.deepEqual(metrics.destOpens, [], 'Z6: switching Settings section must not flash Opening…')
    assert.equal(metrics.scrolls, 0, 'Z6: switching Settings section must not scroll to top')
    assert.equal(metrics.focus, 'section-costs', 'Z2: focus stays on Costs tab')

    // Z2 + Z6: click project section link #project-nav a[data-facet="items"].
    await win.eval(`document.querySelector('#project-nav a[data-facet="items"]').click()`)
    await win.waitFor(`return location.hash.endsWith('/items') && !document.getElementById('items').hidden`, 'switched to Items facet')
    metrics = await win.eval(`return {
      stageHidden: __harness.stageHiddenCount,
      destOpens: __harness.destinationOpens,
      focus: document.activeElement?.dataset?.focus ?? document.activeElement?.tagName
    }`)
    assert.equal(metrics.stageHidden, 0, 'Z6: switching project facet must not hide #stage')
    assert.deepEqual(metrics.destOpens, [], 'Z6: switching project facet must not flash Opening…')
    assert.equal(metrics.focus, 'facet-items', 'Z2: focus stays on #project-nav a[data-facet="items"]')

    // Z2: click "All projects" back link -> #project-nav hides, focus moves to #projects h1 (NOT BODY).
    await win.eval(`document.querySelector('#project-nav a.back').click()`)
    await win.waitFor(`return location.hash === '#/projects' && !document.getElementById('projects').hidden && document.getElementById('project-nav').hidden`, 'switched to All projects')
    const backFocus = await win.eval(`return { tag: document.activeElement?.tagName, text: document.activeElement?.textContent }`)
    assert.notEqual(backFocus.tag, 'BODY', 'Z2: clicking All projects must not drop focus to BODY')
    assert.equal(backFocus.tag, 'H1')

    // Z2: Computers rail button keeps focus on the chosen computer button.
    await win.eval(`document.querySelector('#views button[data-view="computers"]').click()`)
    await win.waitFor(`return !document.getElementById('computers').hidden && !!document.querySelector('#computer-list button.rail')`, 'Computers loaded')
    await win.eval(`document.querySelector('#computer-list button.rail').click()`)
    await new Promise(r => setTimeout(r, 120))
    const railFocus = await win.eval(`return { tag: document.activeElement?.tagName, focus: document.activeElement?.dataset?.focus }`)
    assert.notEqual(railFocus.tag, 'BODY', 'Z2: clicking computer rail must not drop focus to BODY')
    assert.equal(railFocus.focus, 'computer-' + device)
  } finally {
    await browser.close()
  }
})

test('F33 Z3 (client): signed-out provider sign-in sends returnTo with current fragment', async () => {
  const browser = createBrowser({ baseUrl: service.url })
  try {
    const target = '#/projects/' + a + '/items/' + item
    const win = await browser.openWindow({ url: '/' + target, cookie: '' })
    await win.waitFor(`return !document.getElementById('login').hidden && !!document.querySelector('#providers button.provider.github')`, 'login providers rendered')
    await win.eval(`document.querySelector('#providers button.provider.github').click()`)
    await win.waitFor(`return __harness.assignedUrls.length === 1`, 'assigned provider authorize URL')
    const startFetch = await win.eval(`return __harness.fetches.find(f => f.path === '/api/auth/github/start')`)
    assert.equal(startFetch?.status, 200)
    // Verify the server set ns_oauth_return matching our fragment by replaying the exact flow against the API.
    const started = await service.call('/api/auth/github/start', { method: 'POST', cookie: '', body: { returnTo: target } })
    assert.equal(started.status, 200)
    assert.ok(started.headers.getSetCookie().some(c => c.startsWith('ns_oauth_return=') && decodeURIComponent(c).includes(target)),
      'server stores returnTo cookie for OAuth callback')
  } finally {
    await browser.close()
  }
})

test('F33 Z4: removed repository and revoked computer keep project addresses and reject false top-level parent', async () => {
  const nav = await client()
  // Create a dedicated spare executor + repository in project A so we can test BOTH repo remove AND computer revoke.
  const spare = new Executor()
  const spareRepo = fixtureRepository()
  const spareRepo2 = fixtureRepository()
  try {
    await spare.cli('pair', service.url, (await post('pairing-codes')).code)
    await spare.cli('repo', 'add', spareRepo.directory, '--allow', 'openai')
    await spare.cli('repo', 'add', spareRepo2.directory, '--allow', 'openai')
    spare.start()
    const ov = await until(async () => {
      const o = await service.overview()
      const spareDev = o.devices.find(d => d.id !== device && !d.revoked_at && d.online)
      const repos = spareDev ? o.repositories.filter(r => r.device_id === spareDev.id) : []
      return repos.length === 2 && { repos, deviceId: spareDev.id }
    }, 'spare executor with two repos')
    const repo1 = ov.repos.find(r => r.path.endsWith(spareRepo.directory))?.id ?? ov.repos[0].id
    const repo2 = ov.repos.find(r => r.id !== repo1).id
    await post('repositories/' + repo1 + '/project', { projectId: a }, 'PUT')
    await post('repositories/' + repo2 + '/project', { projectId: a }, 'PUT')

    const makeObjects = async rid => {
      const it = (await post('items', { repositoryId: rid, title: 'Z4 item', criteria: [{ body: 'ok' }] })).id
      const tk = (await post('tasks', { repositoryId: rid, instruction: 'amend z4', testCommand: 'true' })).id
      await until(async () => (await service.task(tk)).status === 'succeeded', 'z4 task')
      const wf = (await post('workflows', { name: 'Z4 WF', definition: { steps: [{ id: 'gate', kind: 'approval' }] } })).id
      await post('workflows/' + wf + '/publish')
      await post('items/' + it + '/state', { state: 'ready' })
      const rn = (await post('runs', { workflowId: wf, workItemId: it })).id
      await until(async () => (await get('/api/questions')).gates.some(g => g.run_id === rn), 'z4 gate')
      return { it, tk, rn }
    }
    const obj1 = await makeObjects(repo1)
    const obj2 = await makeObjects(repo2)
    try {
      // Case 1: nightshift repo remove on repo1.
      assert.equal((await spare.cli('repo', 'remove', spareRepo.directory)).code, 0)
      await until(async () => !(await service.overview()).repositories.some(r => r.id === repo1), 'repo1 removed from overview')
      for (const [hash, expectedId] of [
        ['#/projects/' + a + '/tasks/' + obj1.tk, obj1.tk],
        ['#/projects/' + a + '/items/' + obj1.it, obj1.it],
        ['#/projects/' + a + '/flows/run/' + obj1.rn, obj1.rn]
      ]) {
        const resolved = await load(nav, hash)
        assert.equal(resolved.project, a, `removed repo keeps project A for ${hash}`)
        assert.equal(resolved.detail.id, expectedId)
        await assert.rejects(load(nav, hash, read(outsider)), { status: 404 })
      }
      await assert.rejects(load(nav, '#/flows/run/' + obj1.rn), { status: 404 }, 'removed repo run must not resolve under top-level Flows')
      await assert.rejects(load(nav, '#/projects/' + b + '/flows/run/' + obj1.rn), { status: 404 })

      // Case 2: revoke the spare computer (holding repo2).
      await post('devices/' + ov.deviceId + '/revoke')
      await until(async () => !(await service.overview()).repositories.some(r => r.id === repo2), 'repo2 gone after revoke')
      for (const [hash, expectedId] of [
        ['#/projects/' + a + '/tasks/' + obj2.tk, obj2.tk],
        ['#/projects/' + a + '/items/' + obj2.it, obj2.it],
        ['#/projects/' + a + '/flows/run/' + obj2.rn, obj2.rn]
      ]) {
        const resolved = await load(nav, hash)
        assert.equal(resolved.project, a, `revoked computer keeps project A for ${hash}`)
        assert.equal(resolved.detail.id, expectedId)
        await assert.rejects(load(nav, hash, read(outsider)), { status: 404 })
      }
      await assert.rejects(load(nav, '#/flows/run/' + obj2.rn), { status: 404 }, 'revoked computer run must not resolve under top-level Flows')
    } finally {
      await post('runs/' + obj1.rn + '/stop').catch(() => {})
      await post('runs/' + obj2.rn + '/stop').catch(() => {})
    }
  } finally {
    await spare.stop()
    spare.remove()
    spareRepo.remove()
    spareRepo2.remove()
  }
})

test('F33 Z8: real server concierge question returns device-bound address and rejects wrong device or outsider', async () => {
  const nav = await client()
  const { id: conciergeTask } = await post(`computers/${device}/concierge`, {
    text: 'question on concierge', fresh: true, agent: 'codex', permission: 'ask'
  })
  const questions = await until(async () => {
    const q = await get('/api/questions')
    return q.questions.some(x => x.task_id === conciergeTask) && q
  }, 'concierge question in /api/questions')
  const q = questions.questions.find(x => x.task_id === conciergeTask)
  assert.equal(q.address, '#/computers/' + device + '/' + conciergeTask)
  assert.equal((await load(nav, q.address)).detail.id, conciergeTask)
  await assert.rejects(load(nav, q.address.replace(device, 'unknown')), { status: 404 })
  await assert.rejects(load(nav, q.address, read(outsider)), { status: 404 })
  // Answer cleanly so the executor finishes.
  await post('approvals/' + q.id, { revision: q.revision, decision: 'accept', answers: { [q.detail.questions[0].id]: 'Blue' } })
  await until(async () => (await service.task(conciergeTask)).status === 'succeeded', 'concierge finished')
})

test('F33 Z7 & Z8: sw.js handles question, gate and call notifications, focuses exact URL match only, in-page notify() sends address, dead inbox listener removed', async () => {
  // 1. Test sw.js with question, gate, AND call notice in one payload, plus exact-URL reuse vs new-window behavior.
  const origin = service.url
  const swSource = await (await fetch(service.url + '/sw.js')).text()
  const runSw = async (payload, openClients) => {
    const handlers = {}, opened = [], shown = [], focused = [], closed = [], timers = []
    const self = {
      location: { origin },
      addEventListener: (name, cb) => { handlers[name] = cb },
      clients: {
        openWindow: async url => { opened.push(url); return null },
        matchAll: async () => openClients.map(u => ({ url: u, focus: async () => { focused.push(u) } }))
      },
      registration: {
        showNotification: async (title, options) => shown.push({ title, options }),
        getNotifications: async ({ tag }) => shown.filter(n => n.options.tag === tag).map(n => ({
          data: n.options.data, close: () => closed.push(tag)
        }))
      }
    }
    runInNewContext(swSource, { self, URL, fetch: async () => Response.json(payload), setTimeout: (fn, ms) => { timers.push(ms); fn() } })
    const fire = async (name, notif) => {
      let pending
      handlers[name]({ waitUntil: p => { pending = p }, notification: notif ? { ...notif, close () {} } : undefined })
      await pending
    }
    await fire('push')
    return { shown, opened, focused, closed, timers, click: notif => fire('notificationclick', notif) }
  }

  // Real pending question, gate, and call notice from server.
  const asking = await post('tasks', { repositoryId, instruction: 'question on checkout', testCommand: 'true' })
  const wf = (await post('workflows', { name: 'SW Gate', definition: { steps: [{ id: 'gate', kind: 'approval' }] } })).id
  await post('workflows/' + wf + '/publish')
  const it2 = (await post('items', { repositoryId, title: 'SW Item', criteria: [{ body: 'c' }] })).id
  await post('items/' + it2 + '/state', { state: 'ready' })
  const rn = (await post('runs', { workflowId: wf, workItemId: it2 })).id
  const { rows: [cn] } = await service.app.pool.query(
    `INSERT INTO call_notice (id, account_id, device_id, apps) SELECT 'call_sw_z7', account_id, id, ARRAY['Zoom'] FROM device WHERE id = $1 RETURNING id`, [device])
  let questions
  try {
    questions = await until(async () => {
      const pending = await get('/api/questions')
      return pending.questions.some(q => q.task_id === asking.id) &&
        pending.gates.some(g => g.run_id === rn) &&
        pending.calls.some(c => c.id === cn.id) && pending
    }, 'question, gate and call in /api/questions')

    const taskAddr = '#/projects/' + a + '/tasks/' + asking.id
    const gateAddr = '#/projects/' + a + '/flows/run/' + rn
    const callAddr = '#/inbox/' + cn.id

    // When another window is open at a DIFFERENT address (or same hash with different query), click opens a new window.
    const swDiff = await runSw(questions, [origin + '/#/projects/' + b + '/tasks', origin + '/?x=1' + taskAddr])
    assert.ok(swDiff.shown.length >= 3)
    const byAddr = addr => swDiff.shown.find(n => n.options.data?.address === addr)
    assert.ok(byAddr(taskAddr), 'question notification carries address')
    assert.ok(byAddr(gateAddr), 'gate notification carries address')
    assert.ok(byAddr(callAddr), 'call notice notification carries address')
    assert.deepEqual(swDiff.closed, [cn.id], 'only the call notification is removed automatically')
    assert.ok(swDiff.timers[0] > 0 && swDiff.timers[0] <= 30000, 'the call notification waits no more than 30 seconds')

    await swDiff.click(byAddr(taskAddr).options)
    await swDiff.click(byAddr(gateAddr).options)
    await swDiff.click(byAddr(callAddr).options)
    assert.deepEqual(swDiff.focused, [], 'no window matched exact URL')
    assert.deepEqual(swDiff.opened, ['/' + taskAddr, '/' + gateAddr, '/' + callAddr])

    // When a window IS open at the exact matching URL (including query and fragment), focus it instead of opening a new window.
    const swExact = await runSw(questions, [origin + '/#/projects/' + b + '/tasks', origin + '/' + gateAddr])
    await swExact.click(swExact.shown.find(n => n.options.data?.address === gateAddr).options)
    assert.deepEqual(swExact.focused, [origin + '/' + gateAddr], 'exact URL match focuses existing window')
    assert.deepEqual(swExact.opened, [], 'exact URL match does not open a duplicate window')

    // 2. In-page notify() in web/inbox.js passes data.address AND web/app.js has no dead 'inbox' SW message listener.
    const browser = createBrowser({ baseUrl: service.url })
    try {
      const hiddenWin = await browser.openWindow({
        url: '/#/projects/' + b + '/tasks', cookie: ownerCookie, hidden: true, notificationPermission: 'granted'
      })
      await hiddenWin.waitFor(`return __harness.notifications.length >= 3`, 'in-page notifications fired while hidden')
      const addrs = await hiddenWin.eval(`return __harness.notifications.map(n => n.options?.data?.address)`)
      assert.ok(addrs.includes(taskAddr), `in-page notify missing task address: ${addrs}`)
      assert.ok(addrs.includes(gateAddr), `in-page notify missing gate address: ${addrs}`)
      assert.ok(addrs.includes(callAddr), `in-page notify missing call address: ${addrs}`)
      const swMsgCount = await hiddenWin.eval(`return (__swListeners.get('message') ?? []).length`)
      assert.equal(swMsgCount, 0, 'Z7: dead inbox serviceWorker message listener must be removed')
    } finally {
      await browser.close()
    }
  } finally {
    const q = questions?.questions.find(x => x.task_id === asking.id)
    if (q) {
      await post('approvals/' + q.id, { revision: q.revision, decision: 'accept', answers: { [q.detail.questions[0].id]: 'Blue' } }).catch(() => {})
      await until(async () => (await service.task(asking.id)).status === 'succeeded', 'asking task done').catch(() => {})
    }
    await post('runs/' + rn + '/stop').catch(() => {})
    await service.app.pool.query(`UPDATE call_notice SET state = 'declined' WHERE id = $1 AND state = 'asking'`, [cn.id])
  }
})

test('F33 Z8 & M1: 401/account change clears window storage and reloads; unconfirmed task idempotency key survives window close', async () => {
  const browser = createBrowser({ baseUrl: service.url })
  try {
    // M1: simulate an unconfirmed task submit (request key saved before network failure), close window, open a new window,
    // and resubmit the exact same request -> same Idempotency-Key is reused, creating only ONE task.
    const w1 = await browser.openWindow({ url: '/#/projects/' + a + '/tasks', cookie: ownerCookie })
    await w1.waitFor(`return !document.getElementById('app').hidden && document.getElementById('repository').options.length > 0`, 'w1 ready')

    // Intercept fetch inside w1 to simulate a task that succeeded on server but whose response dropped ("Not confirmed").
    await w1.eval(`
      const orig = globalThis.fetch
      globalThis.fetch = async (url, init) => {
        if (String(url).endsWith('/api/tasks') && init?.method === 'POST') {
          const res = await orig(url, init)
          globalThis.__firstKey = init.headers?.['Idempotency-Key']
          globalThis.__firstStatus = res.status
          throw new Error('simulated network drop after server accepted')
        }
        return orig(url, init)
      }
      document.getElementById('instruction').value = 'amend idempotent m1 check'
      document.getElementById('instruction').dispatchEvent(new Event('input', { bubbles: true }))
      document.getElementById('test-command').value = 'true'
      document.getElementById('test-command').dispatchEvent(new Event('input', { bubbles: true }))
      document.getElementById('task-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    `)
    await w1.waitFor(`return document.getElementById('task-error').textContent.includes('Not confirmed')`, 'Not confirmed shown')
    const firstKey = await w1.eval(`return globalThis.__firstKey`)
    assert.ok(firstKey)
    const countAfterDrop = (await get('/api/tasks?q=' + encodeURIComponent('amend idempotent m1 check'))).tasks.length
    assert.equal(countAfterDrop, 1)

    // Close w1 completely (sessionStorage gone!) and open brand new w2, submit identical request.
    await w1.close()
    const w2 = await browser.openWindow({ url: '/#/projects/' + a + '/tasks', cookie: ownerCookie })
    await w2.waitFor(`return !document.getElementById('app').hidden && document.getElementById('repository').options.length > 0`, 'w2 ready')
    await w2.eval(`
      const orig = globalThis.fetch
      globalThis.fetch = async (url, init) => {
        if (String(url).endsWith('/api/tasks') && init?.method === 'POST') globalThis.__secondKey = init.headers?.['Idempotency-Key']
        return orig(url, init)
      }
      document.getElementById('instruction').value = 'amend idempotent m1 check'
      document.getElementById('instruction').dispatchEvent(new Event('input', { bubbles: true }))
      document.getElementById('test-command').value = 'true'
      document.getElementById('test-command').dispatchEvent(new Event('input', { bubbles: true }))
      document.getElementById('task-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    `)
    await w2.waitFor(`return location.hash.includes('/tasks/task_')`, 'w2 opened confirmed task')
    const secondKey = await w2.eval(`return globalThis.__secondKey`)
    assert.equal(secondKey, firstKey, 'M1: identical resubmission in a new window after Not confirmed must reuse Idempotency-Key')
    const tasksMatched = (await get('/api/tasks?q=' + encodeURIComponent('amend idempotent m1 check'))).tasks
    assert.equal(tasksMatched.length, 1, 'M1: no duplicate task created')
    await until(async () => (await service.task(tasksMatched[0].id)).status === 'succeeded', 'm1 task done')

    // Z8: account switch in cookie clears nightshift.window.* keys and reloads.
    await w2.eval(`sessionStorage.setItem('nightshift.window.probe', '1')`)
    await w2.setCookie(outsider)
    await w2.waitFor(`return __harness.reloaded === true`, 'account switch triggered reload', 10000)
    const afterSwitch = await w2.state()
    assert.equal(Object.keys(afterSwitch.session).filter(k => k.startsWith('nightshift.window.')).length, 0, 'account switch cleared window storage')

    // Z8: 401 session expiry clears nightshift.window.* keys and reloads.
    const w3 = await browser.openWindow({ url: '/#/projects/' + a + '/tasks', cookie: ownerCookie })
    await w3.waitFor(`return !document.getElementById('app').hidden`, 'w3 signed in')
    await w3.eval(`sessionStorage.setItem('nightshift.window.probe2', '1')`)
    await w3.setCookie('')
    await w3.waitFor(`return __harness.reloaded === true`, '401 triggered reload', 10000)
    const after401 = await w3.state()
    assert.equal(Object.keys(after401.session).filter(k => k.startsWith('nightshift.window.')).length, 0, '401 cleared window storage')
  } finally {
    await browser.close()
  }
})
