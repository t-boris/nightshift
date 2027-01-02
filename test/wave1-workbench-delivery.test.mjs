// Wave 1 Step 3: Project readiness, compact workbench, F38 idempotent GitHub issue import
// and F92 verified PR/branch/SHA/review/CI/merge delivery with real service, executor and web UI.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBrowser } from './dom-harness.mjs'
import { createDatabase, Executor, fixtureRepository, Service, until } from './helpers.mjs'

let service, owner, guest, githubServer, executor, repo, projectId, logicalRepoId, localRepoId, deviceId
const ghState = {
  issues: new Map(),
  pulls: new Map(),
  reviews: new Map(),
  checkRuns: new Map(),
  statuses: new Map()
}

const api = (cookie, path, method = 'GET', body, headers = {}) =>
  service.call('/api/' + path, { cookie, method, body, headers })

before(async () => {
  githubServer = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    const json = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    const p = url.pathname
    // List issues: /repos/:owner/:repo/issues
    const listMatch = /^\/repos\/([^/]+\/[^/]+)\/issues$/.exec(p)
    if (listMatch) {
      const slug = listMatch[1].toLowerCase()
      const state = url.searchParams.get('state') || 'open'
      const items = [...ghState.issues.values()].filter(i => i._slug === slug && (state === 'all' || i.state === state))
      return json(200, items)
    }
    // Single issue: /repos/:owner/:repo/issues/:num
    const issueMatch = /^\/repos\/([^/]+\/[^/]+)\/issues\/(\d+)$/.exec(p)
    if (issueMatch) {
      const found = ghState.issues.get(`${issueMatch[1].toLowerCase()}#${issueMatch[2]}`)
      return found ? json(200, found) : json(404, { message: 'Not Found' })
    }
    // Pull request: /repos/:owner/:repo/pulls/:num
    const prMatch = /^\/repos\/([^/]+\/[^/]+)\/pulls\/(\d+)$/.exec(p)
    if (prMatch) {
      const found = ghState.pulls.get(`${prMatch[1].toLowerCase()}#${prMatch[2]}`)
      return found ? json(200, found) : json(404, { message: 'Not Found' })
    }
    // PR reviews
    const revMatch = /^\/repos\/([^/]+\/[^/]+)\/pulls\/(\d+)\/reviews$/.exec(p)
    if (revMatch) {
      return json(200, ghState.reviews.get(`${revMatch[1].toLowerCase()}#${revMatch[2]}`) ?? [])
    }
    // Commit check-runs
    const checksMatch = /^\/repos\/([^/]+\/[^/]+)\/commits\/([0-9a-f]+)\/check-runs$/.exec(p)
    if (checksMatch) {
      const entry = ghState.checkRuns.get(`${checksMatch[1].toLowerCase()}@${checksMatch[2]}`)
      if (entry?.errorStatus) return json(entry.errorStatus, { message: entry.message || 'Forbidden' })
      return json(200, { check_runs: entry ?? [] })
    }
    // Commit statuses
    const statusMatch = /^\/repos\/([^/]+\/[^/]+)\/commits\/([0-9a-f]+)\/status$/.exec(p)
    if (statusMatch) {
      return json(200, { statuses: ghState.statuses.get(`${statusMatch[1].toLowerCase()}@${statusMatch[2]}`) ?? [] })
    }
    return json(404, { message: 'Not Found' })
  })
  await new Promise(resolve => githubServer.listen(0, '127.0.0.1', resolve))

  service = new Service(await createDatabase('ns_wave1_wb'), {
    githubApp: { api: `http://127.0.0.1:${githubServer.address().port}` }
  })
  await service.start()
  await service.signIn()
  owner = service.cookie

  projectId = (await api(owner, 'projects', 'POST', { name: 'NightShift Dogfood' })).body.id
  const invite = (await api(owner, `projects/${projectId}/invitations`, 'POST')).body.code
  const reg = await api('', 'register', 'POST', {
    name: 'Teammate', email: 'teammate-w1@example.test', password: 'fixture-password-1', invitation: invite
  })
  assert.equal(reg.status, 201)
  guest = reg.headers.get('set-cookie').split(';')[0]

  executor = new Executor()
  repo = fixtureRepository()
  repo.git('remote', 'add', 'origin', 'https://github.com/example-fixture/team.git')
  const pairCode = (await api(owner, 'pairing-codes', 'POST')).body.code
  assert.equal((await executor.cli('pair', service.url, pairCode)).code, 0)
  const workspaceDir = realpathSync(mkdtempSync(join(tmpdir(), 'ns-w1-ws-')))
  assert.equal((await executor.cli('workspace', 'set', workspaceDir)).code, 0)
  assert.equal((await executor.cli('repo', 'add', repo.directory)).code, 0)
  assert.equal((await executor.cli('repo', 'push', repo.directory, 'origin')).code, 0)
  assert.equal((await executor.cli('repo', 'ci', repo.directory, 'NightShift CI', '--repo', 'example-fixture/team')).code, 0)

  executor.start()
  const ov = await until(async () => {
    const data = (await api(owner, 'overview')).body
    return data.devices[0]?.online && data.repositories.length && data
  }, 'executor online with repo')
  deviceId = ov.devices[0].id
  localRepoId = ov.repositories.find(r => r.path === realpathSync(repo.directory)).id
  assert.equal((await api(owner, `repositories/${localRepoId}/project`, 'PUT', { projectId })).status, 200)
  logicalRepoId = (await api(owner, 'overview')).body.repositories.find(r => r.id === localRepoId).project_repository_id
  writeFileSync(join(executor.home, 'executor.log'), '12:00:00  Executor started\n12:00:01  Connected to site\n')
})

after(async () => {
  await executor?.stop()
  await service?.stop()
  githubServer?.close()
  executor?.remove()
  repo?.remove()
})

test('F38: selected GitHub issue import extracts criteria/labels/source, rejects wrong repo & PR links, and deduplicates concurrent/repeat imports across accounts', async () => {
  ghState.issues.set('example-fixture/team#12', {
    _slug: 'example-fixture/team',
    number: 12,
    title: 'Fix calculator addition and verify end-to-end delivery with a deliberately long descriptive title for layout checks',
    body: [
      'Implement addition in sum.mjs.',
      '',
      '```md',
      '- [ ] Ignored checklist line inside fenced code block',
      '```',
      '',
      '- [ ] sum(2, 2) returns 4',
      '* [x] Unit test passes on checked commit'
    ].join('\n'),
    state: 'open',
    html_url: 'https://github.com/example-fixture/team/issues/12',
    user: { login: 'issue-reporter' },
    labels: [{ name: 'bug' }, { name: 'wave-1' }],
    updated_at: '2027-01-01T18:00:00Z'
  })
  // Also place a pull request in issues list response to confirm listIssues filters PRs out.
  ghState.issues.set('example-fixture/team#99', {
    _slug: 'example-fixture/team',
    number: 99,
    title: 'Some PR',
    body: '',
    state: 'open',
    pull_request: { url: 'https://api.github.com/repos/example-fixture/team/pulls/99' },
    html_url: 'https://github.com/example-fixture/team/pull/99',
    user: { login: 'pr-user' },
    labels: []
  })

  // Existing manual work item compatibility
  const manual = await api(owner, 'items', 'POST', {
    repositoryId: localRepoId, title: 'Existing manual work item', description: 'Created without GitHub source',
    criteria: [{ body: 'Manual criterion' }]
  })
  assert.equal(manual.status, 201)

  // List issues filters out PRs
  const listed = await api(owner, `projects/${projectId}/github-issues`)
  assert.equal(listed.status, 200, JSON.stringify(listed.body))
  assert.deepEqual(listed.body.issues.map(i => i.number), [12])
  assert.equal(listed.body.issues[0].checklistCount, 2)
  assert.equal(listed.body.issues[0].imported, null)

  // Preview extracts title, description, 2 real checklist criteria (ignoring fenced code), labels, source
  const preview = await api(owner, `projects/${projectId}/github-issues/preview`, 'POST', {
    url: 'https://github.com/example-fixture/team/issues/12'
  })
  assert.equal(preview.status, 200, JSON.stringify(preview.body))
  assert.equal(preview.body.existing, null)
  assert.equal(preview.body.preview.kind, 'bug')
  assert.deepEqual(preview.body.preview.labels, ['bug', 'wave-1'])
  assert.deepEqual(preview.body.preview.criteria.map(c => c.body), [
    'sum(2, 2) returns 4',
    'Unit test passes on checked commit'
  ])
  assert.equal(preview.body.preview.sourceUrl, 'https://github.com/example-fixture/team/issues/12')

  // Reject foreign repository URL and pull request URL with clear errors
  const wrongRepo = await api(owner, `projects/${projectId}/github-issues/import`, 'POST', {
    url: 'https://github.com/stranger/other-repo/issues/5'
  })
  assert.equal(wrongRepo.status, 409)
  assert.match(wrongRepo.body.error, /stranger\/other-repo is not bound to this project/)

  const prUrl = await api(owner, `projects/${projectId}/github-issues/import`, 'POST', {
    url: 'https://github.com/example-fixture/team/pull/99'
  })
  assert.equal(prUrl.status, 400)
  assert.match(prUrl.body.error, /pull request, not a GitHub issue/i)

  const prByNum = await api(owner, `projects/${projectId}/github-issues/import`, 'POST', {
    repositoryId: logicalRepoId, number: 99
  })
  assert.equal(prByNum.status, 400)
  assert.match(prByNum.body.error, /pull request, not an issue/i)

  // Concurrent import from two different project members produces ONE work item and ONE binding
  const [r1, r2] = await Promise.all([
    api(owner, `projects/${projectId}/github-issues/import`, 'POST', { url: 'https://github.com/example-fixture/team/issues/12' }),
    api(guest, `projects/${projectId}/github-issues/import`, 'POST', { repositoryId: logicalRepoId, number: 12 })
  ])
  assert.deepEqual([r1.status, r2.status].sort(), [200, 201], JSON.stringify([r1.body, r2.body]))
  assert.equal(r1.body.id, r2.body.id)
  assert.deepEqual([r1.body.existing, r2.body.existing].sort(), [false, true])

  const itemId = r1.body.id
  const { rows: srcRows } = await service.app.pool.query(
    'SELECT * FROM work_item_source WHERE project_id = $1 AND issue_number = 12', [projectId])
  assert.equal(srcRows.length, 1)

  // Local edits are preserved while source-owned metadata refreshes on repeat import
  const itemOwnerCookie = r1.status === 201 ? owner : guest
  assert.equal((await api(itemOwnerCookie, `items/${itemId}`, 'PATCH', { title: 'Locally refined title for #12' })).status, 200)
  ghState.issues.get('example-fixture/team#12').title = 'Remote title changed on GitHub'
  ghState.issues.get('example-fixture/team#12').labels = [{ name: 'bug' }, { name: 'wave-1' }, { name: 'priority:high' }]

  const repeat = await api(owner, `projects/${projectId}/github-issues/import`, 'POST', {
    url: 'https://github.com/example-fixture/team/issues/12'
  })
  assert.equal(repeat.status, 200)
  assert.equal(repeat.body.id, itemId)
  assert.equal(repeat.body.existing, true)
  assert.equal(repeat.body.titleChanged, true)

  const detail = (await api(owner, `items/${itemId}`)).body
  assert.equal(detail.title, 'Locally refined title for #12', 'local title edit preserved')
  assert.deepEqual(detail.labels, ['bug', 'wave-1', 'priority:high'], 'source labels refreshed')
  assert.equal(detail.criteria.length, 2, 'criteria preserved without duplicates')
  assert.equal(detail.github_issue.number, 12)
  assert.equal(detail.github_issue.url, 'https://github.com/example-fixture/team/issues/12')
})

test('F38 (BUG-035): numbered acceptance criteria of a real issue body are previewed and imported in order, an empty section is flagged, and repeat or concurrent imports do not duplicate', async () => {
  const issue = (number, title, body) => ghState.issues.set(`example-fixture/team#${number}`, {
    _slug: 'example-fixture/team',
    number,
    title,
    body,
    state: 'open',
    html_url: `https://github.com/example-fixture/team/issues/${number}`,
    user: { login: 'issue-reporter' },
    labels: [],
    updated_at: '2027-01-02T04:00:00Z'
  })
  // The body of t-boris/nightshift#103 as GitHub returned it: eight numbered criteria under "## Acceptance criteria".
  issue(103, 'Show the build revision in the packaged Mac app and its bundled CLI',
    readFileSync(new URL('./fixtures/github-issue-103.md', import.meta.url), 'utf8'))
  issue(104, 'Criteria written as prose', '## Acceptance criteria\n\nIt should just work.\n\n- and it should be fast')
  issue(105, 'Numbered lists that are not criteria', '## Steps to reproduce\n\n1. Open the page\n2. Press the button\n\n## How to verify\n\n1. Build it')

  try {
    const counts = Object.fromEntries((await api(owner, `projects/${projectId}/github-issues`)).body.issues.map(i => [i.number, i.checklistCount]))
    assert.equal(counts[103], 8, 'the list counts the numbered criteria')
    assert.equal(counts[104], 0)
    assert.equal(counts[105], 0)

    const previewOf = async number => {
      const res = await api(owner, `projects/${projectId}/github-issues/preview`, 'POST', { repositoryId: logicalRepoId, number })
      assert.equal(res.status, 200, JSON.stringify(res.body))
      return res.body.preview
    }
    const p103 = await previewOf(103)
    assert.equal(p103.criteria.length, 8)
    assert.ok(p103.criteria.every(c => c.checked === false))
    assert.match(p103.criteria[0].body, /^The app window shows the 40-character commit/)
    assert.match(p103.criteria[7].body, /^The revision fits in the narrowest supported app window/)
    assert.deepEqual(p103.limits, [], 'a section that yields criteria shows no note')

    // A section that yields nothing is said so in the preview, and a body without such a section is not blamed.
    const p104 = await previewOf(104)
    assert.deepEqual(p104.criteria, [])
    assert.equal(p104.limits.length, 1)
    assert.match(p104.limits[0], /"Acceptance criteria" section, but no criteria could be read from it/)
    const p105 = await previewOf(105)
    assert.deepEqual(p105.criteria, [])
    assert.deepEqual(p105.limits, [])

    // The same previews on the real page: the numbered criteria are listed, and an empty section is a visible note.
    const browser = createBrowser({ baseUrl: service.url })
    try {
      const win = await browser.openWindow({ url: `/#/projects/${projectId}/overview`, cookie: owner })
      await win.waitFor(`return !!document.querySelector('[data-focus="wb-cmd-import"]')`, 'workbench with the import command')
      await win.eval(`document.querySelector('[data-focus="wb-cmd-import"]').click()`)
      await win.waitFor(`return !!document.querySelector('.gh-import-url input[name="url"]')`, 'import panel opened')
      const previewOnPage = async number => {
        await win.eval(`
          document.querySelector('.gh-import-url input[name="url"]').value = arg
          document.querySelector('.gh-import-url button[type="submit"]').click()
        `, `https://github.com/example-fixture/team/issues/${number}`)
        await win.waitFor(`return document.querySelector('.import-preview h3')?.textContent.startsWith('Preview: #' + arg + ' ')`, `preview of #${number} drawn`, 10000, String(number))
        return win.eval(`
          const card = document.querySelector('.import-preview')
          return {
            text: card.textContent,
            criteria: [...card.querySelectorAll('ul:not(.import-warning) li')].map(li => li.textContent),
            warnings: [...card.querySelectorAll('.import-warning li')].map(li => li.textContent)
          }
        `)
      }
      const page103 = await previewOnPage(103)
      assert.match(page103.text, /Criteria \(8\)/)
      assert.equal(page103.criteria.length, 8)
      assert.match(page103.criteria[0], /^The app window shows the 40-character commit/)
      assert.deepEqual(page103.warnings, [])
      const page104 = await previewOnPage(104)
      assert.doesNotMatch(page104.text, /Criteria \(/)
      assert.equal(page104.warnings.length, 1)
      assert.match(page104.warnings[0], /"Acceptance criteria" section, but no criteria could be read from it/)
    } finally {
      await browser.close()
    }

    // Import from two accounts at once: one work item, eight criteria, in the order written, unchecked.
    const [a, b] = await Promise.all([
      api(owner, `projects/${projectId}/github-issues/import`, 'POST', { url: 'https://github.com/example-fixture/team/issues/103' }),
      api(guest, `projects/${projectId}/github-issues/import`, 'POST', { repositoryId: logicalRepoId, number: 103 })
    ])
    assert.deepEqual([a.status, b.status].sort(), [200, 201], JSON.stringify([a.body, b.body]))
    assert.equal(a.body.id, b.body.id)
    const again = await api(owner, `projects/${projectId}/github-issues/import`, 'POST', { url: 'https://github.com/example-fixture/team/issues/103' })
    assert.equal(again.status, 200)
    assert.equal(again.body.id, a.body.id)
    const { rows: sources } = await service.app.pool.query(
      'SELECT 1 FROM work_item_source WHERE project_id = $1 AND issue_number = 103', [projectId])
    assert.equal(sources.length, 1)
    const detail = (await api(owner, `items/${a.body.id}`)).body
    assert.equal(detail.criteria.length, 8, JSON.stringify(detail.criteria))
    assert.deepEqual(detail.criteria.map(c => c.body), p103.criteria.map(c => c.body), 'the criteria are the ones previewed, in order')
    assert.equal(detail.github_issue.number, 103)
  } finally {
    for (const number of [103, 104, 105]) ghState.issues.delete(`example-fixture/team#${number}`)
  }
})

test('F92 + Mac CLI + Workbench UI: verifies PR/branch/SHA, red CI, 4 identities, 2nd-member confirmation, merge reconciliation, readiness strip, narrow-screen return and F33 navigation', async () => {
  // Ensure we have an owner-created imported item for issue #21 to run a task against
  ghState.issues.set('example-fixture/team#21', {
    _slug: 'example-fixture/team',
    number: 21,
    title: 'Deliver sum fix via verified PR with red-to-green CI and second-participant confirmation',
    body: 'Fix `sum.mjs`.\n- [ ] `node --test` passes',
    state: 'open',
    html_url: 'https://github.com/example-fixture/team/issues/21',
    user: { login: 'issue-author-gh' },
    labels: [{ name: 'wave-1' }],
    updated_at: '2027-01-01T18:30:00Z'
  })
  const imported = await api(owner, `projects/${projectId}/github-issues/import`, 'POST', {
    url: 'https://github.com/example-fixture/team/issues/21'
  })
  assert.equal(imported.status, 201)
  const itemId = imported.body.id
  assert.equal((await api(owner, `items/${itemId}/state`, 'POST', { state: 'ready' })).status, 200)

  // Start and complete an implementation task on the fixture executor
  const impl = await api(owner, `items/${itemId}/implement`, 'POST',
    { testCommand: 'node --test', instruction: 'make sum add' },
    { 'idempotency-key': 'wave1-f92-impl-1' })
  assert.equal(impl.status, 200, JSON.stringify(impl.body))
  const taskId = impl.body.id

  const task = await until(async () => {
    const t = (await api(owner, `tasks/${taskId}`)).body
    const pending = t.approvals?.find(a => a.status === 'pending')
    if (pending) await api(owner, `approvals/${pending.id}`, 'POST', { decision: 'accept', revision: pending.revision })
    return t.status === 'succeeded' && t.change?.head && t
  }, 'implementation task to succeed', 30000)

  const head = task.change.head
  const branch = task.attempts.at(-1).branch
  assert.ok(branch.startsWith('nightshift/task-'))

  // Verify Mac executor CLI status & logs surfaces
  const cliStatus = await executor.cli('status', '--json')
  assert.equal(cliStatus.code, 0, cliStatus.output)
  const parsedStatus = JSON.parse(cliStatus.output)
  assert.equal(parsedStatus.repositories.find(r => r.path === realpathSync(repo.directory))?.github, 'example-fixture/team')
  assert.equal(parsedStatus.worktrees.find(w => w.branch === branch)?.headCommit, head)
  assert.ok(parsedStatus.logPath.endsWith('executor.log'))
  const cliLogs = await executor.cli('logs', '--lines', '20')
  assert.equal(cliLogs.code, 0)
  assert.match(cliLogs.output, /Executor started/)

  const prUrl = 'https://github.com/example-fixture/team/pull/77'
  const prKey = 'example-fixture/team#77'

  // Reject mismatches: wrong repo, wrong base branch, wrong head repo, wrong branch, wrong SHA
  const wrongTarget = await api(owner, `tasks/${taskId}/pull-request`, 'POST', { url: 'https://github.com/other/repo/pull/77' })
  assert.equal(wrongTarget.status, 409)

  for (const [label, badPr, pattern] of [
    ['wrong base branch', {
      state: 'open', head: { ref: branch, sha: head, repo: { full_name: 'example-fixture/team', fork: false } },
      base: { ref: 'develop', repo: { full_name: 'example-fixture/team' } }, user: { login: 'gh-author-one' }
    }, /base branch/i],
    ['wrong head repo', {
      state: 'open', head: { ref: branch, sha: head, repo: { full_name: 'evil/unrelated', name: 'unrelated', fork: false } },
      base: { ref: 'main', repo: { full_name: 'example-fixture/team' } }, user: { login: 'gh-author-one' }
    }, /head repository/i],
    ['wrong branch', {
      state: 'open', head: { ref: 'feat/other', sha: head, repo: { full_name: 'example-fixture/team', fork: false } },
      base: { ref: 'main', repo: { full_name: 'example-fixture/team' } }, user: { login: 'gh-author-one' }
    }, /branch/i],
    ['wrong SHA', {
      state: 'open', head: { ref: branch, sha: 'deadbeef'.repeat(5), repo: { full_name: 'example-fixture/team', fork: false } },
      base: { ref: 'main', repo: { full_name: 'example-fixture/team' } }, user: { login: 'gh-author-one' }
    }, /head commit/i]
  ]) {
    ghState.pulls.set(prKey, badPr)
    const refused = await api(owner, `tasks/${taskId}/pull-request`, 'POST', { url: prUrl })
    assert.equal(refused.status, 409, `${label}: expected 409, got ${refused.status}`)
    assert.match(refused.body.error, pattern, label)
  }

  // Attach verified PR while NightShift CI is RED (failure)
  ghState.pulls.set(prKey, {
    state: 'open', draft: false, merged: false,
    body: 'Implements fix.\n\nCloses #21',
    user: { login: 'gh-author-one' },
    head: { ref: branch, sha: head, repo: { full_name: 'example-fixture/team', fork: false } },
    base: { ref: 'main', repo: { full_name: 'example-fixture/team' } }
  })
  ghState.checkRuns.set(`example-fixture/team@${head}`, [
    { id: 501, name: 'NightShift CI', status: 'completed', conclusion: 'failure', html_url: 'https://github.com/example-fixture/team/runs/501' }
  ])
  ghState.reviews.set(prKey, [
    { user: { login: 'teammate-gh' }, state: 'CHANGES_REQUESTED', commit_id: head, submitted_at: '2027-01-01T19:00:00Z', body: 'Fix failing CI' }
  ])

  const attached = await api(owner, `tasks/${taskId}/pull-request`, 'POST', { url: prUrl })
  assert.equal(attached.status, 200, JSON.stringify(attached.body))

  // Red CI is reflected, work item remains open, and second-participant confirmation is blocked
  const redDetail = (await api(owner, `tasks/${taskId}`)).body
  assert.equal(redDetail.delivery.ciState, 'failed')
  assert.equal(redDetail.delivery.ciChecks[0].rawState, 'failure')
  assert.equal(redDetail.delivery.githubAuthor, 'gh-author-one')
  assert.equal(redDetail.started_by, 'Owner')
  assert.equal(redDetail.agent, 'codex')
  assert.equal((await api(owner, `items/${itemId}`)).body.state, 'implementing')

  // Initiator cannot self-confirm; teammate cannot confirm while CI is red
  assert.equal((await api(owner, `tasks/${taskId}/confirm-merge`, 'POST', { headCommit: head })).status, 403)
  const blockedRed = await api(guest, `tasks/${taskId}/confirm-merge`, 'POST', { headCommit: head })
  assert.equal(blockedRed.status, 409)
  assert.match(blockedRed.body.error, /failed/)

  // Skipped/neutral conclusions do NOT count as green for F92 pilot gate
  for (const conclusion of ['skipped', 'neutral']) {
    ghState.checkRuns.set(`example-fixture/team@${head}`, [
      { id: 502, name: 'NightShift CI', status: 'completed', conclusion, html_url: 'https://github.com/example-fixture/team/runs/502' }
    ])
    const synced = await api(guest, `tasks/${taskId}/pull-request/sync`, 'POST')
    assert.equal(synced.status, 200)
    assert.equal(synced.body.ciState, conclusion)
    assert.equal((await api(guest, `tasks/${taskId}/confirm-merge`, 'POST', { headCommit: head })).status, 409)
  }

  // Test the REAL web/app.js Workbench UI right now while CI is red (set back to failure first)
  ghState.checkRuns.set(`example-fixture/team@${head}`, [
    { id: 503, name: 'NightShift CI', status: 'completed', conclusion: 'failure', html_url: 'https://github.com/example-fixture/team/runs/503' }
  ])
  await api(owner, `tasks/${taskId}/pull-request/sync`, 'POST')

  const browser = createBrowser({ baseUrl: service.url })
  try {
    const win = await browser.openWindow({ url: `/#/projects/${projectId}/overview`, cookie: owner })
    await win.waitFor(`return !!document.querySelector('.ws-readiness') && document.querySelectorAll('.wb-table tbody tr').length >= 3`, 'project workbench rendered with readiness strip and rows')

    const uiCheck = await win.eval(`
      const readinessText = document.querySelector('.ws-readiness')?.textContent || ''
      const headers = [...document.querySelectorAll('.wb-table thead th')].map(th => th.textContent.trim())
      const rows = [...document.querySelectorAll('.wb-table tbody tr')].map(tr => tr.textContent)
      const iconBtns = [...document.querySelectorAll('.ws-cmd-bar .ib, .wb-row-actions .ib')]
      const missingA11y = iconBtns.filter(b => !b.getAttribute('aria-label') || !b.getAttribute('title')).length
      return { readinessText, headers, rowCount: rows.length, hasRedCi: rows.some(r => r.includes('Red CI')), hasManual: rows.some(r => r.includes('Existing manual work item')), missingA11y }
    `)
    assert.match(uiCheck.readinessText, /example-fixture\/team/)
    assert.deepEqual(uiCheck.headers, ['Issue', 'Title', 'State', 'Person', 'Computer', 'CI / PR', 'Actions'])
    assert.equal(uiCheck.hasRedCi, true, 'Red CI visible in workbench row')
    assert.equal(uiCheck.hasManual, true, 'Existing manual work item compatible in workbench')
    assert.equal(uiCheck.missingA11y, 0, 'Every workbench icon button has both aria-label and title')

    // Open readiness log panel
    await win.eval(`document.querySelector('[data-focus="wb-cmd-log"]').click()`)
    await win.waitFor(`return !!document.querySelector('.ws-readiness-log')`, 'readiness log opened')

    // Select the #21 row and verify distinct identities + full title + inline Log tab
    const rowId = `item-${itemId}`
    await win.eval(`document.querySelector('[data-row-id="' + arg + '"]').click()`, rowId)
    await win.waitFor(`return document.querySelector('.wb-detail')?.textContent.includes('@gh-author-one')`, 'detail pane shows distinct GitHub PR author')
    const detailText = await win.eval(`return document.querySelector('.wb-detail').textContent`)
    assert.match(detailText, /Deliver sum fix via verified PR/)
    assert.match(detailText, /Owner/)
    assert.match(detailText, /Codex/)
    assert.match(detailText, /@gh-author-one/)
    assert.match(detailText, /Red CI/)

    // Switch to inline Log tab and confirm task execution log loads
    await win.eval(`document.querySelector('.wb-detail-tabs button[data-tab="log"]').click()`)
    await win.waitFor(`return !!document.querySelector('.wb-log') && document.querySelector('.wb-log').textContent.includes('started')`, 'inline task log rendered')

    // Narrow-screen Back to queue restores focus to the exact selected row button
    await win.eval(`document.querySelector('.wb-back-btn').click()`)
    await win.waitFor(`return !document.querySelector('.ws-workbench')?.classList.contains('narrow-detail') && document.activeElement?.dataset?.rowId === arg`, 'focus returned to selected row', 10000, rowId)

    // F38 inline import error display for foreign repository URL
    await win.eval(`document.querySelector('[data-focus="wb-cmd-import"]').click()`)
    await win.waitFor(`return !!document.querySelector('.gh-import-url input[name="url"]')`, 'import panel opened')
    await win.eval(`
      const input = document.querySelector('.gh-import-url input[name="url"]')
      input.value = 'https://github.com/foreign/other/issues/1'
      document.querySelector('.gh-import-url button[type="submit"]').click()
    `)
    await win.waitFor(`return document.querySelector('.gh-import [role="alert"]')?.textContent.includes('foreign/other is not bound')`, 'wrong repo error clearly displayed')

    // F33 navigation preservation from workbench to Computer and back to exact project Overview
    await win.eval(`document.querySelector('[data-row-id="' + arg + '"]').click()`, rowId)
    await win.waitFor(`return !!document.querySelector('.wb-inline-link')`, 'computer link in detail')
    await win.eval(`document.querySelector('.wb-inline-link').click()`)
    await win.waitFor(`return !document.getElementById('computers').hidden && document.querySelector('#breadcrumbs .breadcrumb-return')?.getAttribute('href') === arg`, 'computer return breadcrumb preserved', 10000, `#/projects/${projectId}/overview`)
    await win.eval(`document.querySelector('#breadcrumbs .breadcrumb-return').click()`)
    await win.waitFor(`return location.hash === arg && !!document.querySelector('.ws-workbench')`, 'returned to project overview workbench', 10000, `#/projects/${projectId}/overview`)
  } finally {
    await browser.close()
  }

  // Green NightShift CI + second-participant confirmation + head drift invalidation + observed GitHub merge
  ghState.checkRuns.set(`example-fixture/team@${head}`, [
    { id: 504, name: 'NightShift CI', status: 'completed', conclusion: 'success', html_url: 'https://github.com/example-fixture/team/runs/504' }
  ])
  ghState.reviews.set(prKey, [
    { user: { login: 'teammate-gh' }, state: 'APPROVED', commit_id: head, submitted_at: '2027-01-01T19:10:00Z', body: 'Looks good' }
  ])
  const green = await api(guest, `tasks/${taskId}/pull-request/sync`, 'POST')
  assert.equal(green.status, 200)
  assert.equal(green.body.ciState, 'passed')
  assert.equal(green.body.reviews[0].state, 'APPROVED')
  assert.equal(green.body.reviews[0].stale, false)

  // Second participant confirms merge bound to exact head SHA
  const confirmed = await api(guest, `tasks/${taskId}/confirm-merge`, 'POST', { headCommit: head, note: 'Verified green CI' })
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body))
  assert.equal(confirmed.body.secondReviewer.name, 'Teammate')
  assert.equal(confirmed.body.secondReviewer.headSha, head)

  // Head SHA drift invalidates second-participant confirmation and flags mismatch
  ghState.pulls.get(prKey).head.sha = '11112222'.repeat(5)
  const drifted = await api(guest, `tasks/${taskId}/pull-request/sync`, 'POST')
  assert.equal(drifted.status, 200)
  assert.match(drifted.body.mismatchReason, /head commit/i)
  assert.equal(drifted.body.secondReviewer, null)

  // Restore exact head SHA, confirm again, then observe GitHub merge with merge_commit_sha
  ghState.pulls.get(prKey).head.sha = head
  await api(guest, `tasks/${taskId}/pull-request/sync`, 'POST')
  assert.equal((await api(guest, `tasks/${taskId}/confirm-merge`, 'POST', { headCommit: head })).status, 200)

  const mergeSha = 'abcdef0123456789abcdef0123456789abcdef01'
  Object.assign(ghState.pulls.get(prKey), {
    state: 'closed', merged: true, merged_at: '2027-01-01T19:20:00Z',
    merge_commit_sha: mergeSha, merged_by: { login: 'teammate-gh' }
  })
  const merged = await api(guest, `tasks/${taskId}/pull-request/sync`, 'POST')
  assert.equal(merged.status, 200)
  assert.equal(merged.body.state, 'merged')
  assert.equal(merged.body.mergeCommitSha, mergeSha)
  assert.equal(merged.body.issueClosed, false, 'still-open GitHub issue remains visibly flagged')

  const afterMergeTask = (await api(owner, `tasks/${taskId}`)).body
  assert.equal(afterMergeTask.integrated_commit, mergeSha)
  const afterMergeItem = (await api(owner, `items/${itemId}`)).body
  assert.equal(afterMergeItem.state, 'done')

  // Close issue on GitHub and sync again: idempotent reconciliation, issueClosed becomes true
  const eventsBefore = afterMergeItem.events.length
  ghState.issues.get('example-fixture/team#21').state = 'closed'
  const closedSync = await api(owner, `tasks/${taskId}/pull-request/sync`, 'POST')
  assert.equal(closedSync.status, 200)
  assert.equal(closedSync.body.issueClosed, true)
  const afterSecondSyncItem = (await api(owner, `items/${itemId}`)).body
  assert.equal(afterSecondSyncItem.events.length, eventsBefore, 'merge reconciliation runs once')

  // BUG-028: When all project repository copies are ready and an agent is ready, nextAction MUST be "ready" (Import GitHub issue) even with no working folder set
  await service.app.pool.query(
    `UPDATE device SET workspace_settings = '{}'::jsonb, stats = coalesce(stats, '{}'::jsonb) - 'workspace' WHERE id = $1`,
    [deviceId])
  const wbNoFolder = (await api(owner, `projects/${projectId}/workbench`)).body
  assert.equal(wbNoFolder.readiness.nextAction.code, 'ready', JSON.stringify(wbNoFolder.readiness.nextAction))
  assert.equal(wbNoFolder.readiness.nextAction.label, 'Import GitHub issue')
})
