// Workflows as templates: the library at the top, a copy for each project, taking one out of use or away, and sharing
// one as a file. A workflow that needs no agent (one approval step) is enough here: these tests are not about running.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createDatabase, Service } from './helpers.mjs'

let service
before(async () => {
  service = new Service(await createDatabase('ns_library'))
  await service.start()
  await service.signIn()
})
after(async () => { await service.stop() })

const call = (path, method = 'GET', body, headers) => service.call(`/api/${path}`, { method, body, headers })
const APPROVAL = { steps: [{ id: 'approve', name: 'Approve', kind: 'approval', after: [] }] }
const TWO = { steps: [...APPROVAL.steps, { id: 'again', name: 'Approve again', kind: 'approval', after: ['approve'] }] }
const make = async (name, definition = APPROVAL, publish = false) => {
  const { body: { id } } = await call('workflows', 'POST', { name, definition })
  if (publish) assert.equal((await call(`workflows/${id}/publish`, 'POST')).status, 200)
  return id
}
const library = async () => (await call('workflows')).body.workflows
const ofProject = async id => (await call(`workflows?project=${id}`)).body.workflows
const project = async name => (await call('projects', 'POST', { name })).body.id

test('a workflow that is unpublished cannot start a run, and publishing it again brings it back', async () => {
  const id = await make('Take out of use', APPROVAL, true)
  assert.equal((await call(`workflows/${await make('Never published')}/unpublish`, 'POST')).status, 409, 'a draft was never published')
  // A work item of the owner that is not ready: a run that gets past the workflow stops there. The rows are made directly.
  const pool = service.app.pool
  const { rows: [account] } = await pool.query('SELECT id FROM account ORDER BY created_at LIMIT 1')
  await pool.query(`INSERT INTO device (id, name, platform, credential_hash, account_id) VALUES ('dev_library_unpublish', 'Test Mac', 'darwin', 'hash-library-unpublish', $1)`, [account.id])
  await pool.query(`INSERT INTO repository (id, device_id, name, path, default_branch) VALUES ('repo_library_unpublish', 'dev_library_unpublish', 'r', '/tmp/r', 'main')`)
  await pool.query(`INSERT INTO work_item (id, account_id, repository_id, kind, title) VALUES ('item_library_unpublish', $1, 'repo_library_unpublish', 'feature', 'T')`, [account.id])
  const start = key => call('runs', 'POST', { workflowId: id, workItemId: 'item_library_unpublish' }, { 'Idempotency-Key': key })
  const reached = await start('unpublish-key-0001')
  assert.equal(reached.status, 409)
  assert.match(reached.body.error, /ready first/, 'a published workflow gets as far as looking at the work item')

  assert.equal((await call(`workflows/${id}/unpublish`, 'POST')).status, 200)
  assert.equal((await library()).find(w => w.id === id).unpublished, true)
  assert.equal((await call(`workflows/${id}`)).body.unpublished, true)
  const refused = await start('unpublish-key-0002')
  assert.equal(refused.status, 409)
  assert.match(refused.body.error, /unpublished/)

  assert.equal((await call(`workflows/${id}/publish`, 'POST')).status, 200)
  assert.equal((await library()).find(w => w.id === id).unpublished, false)
  assert.match((await start('unpublish-key-0003')).body.error, /ready first/)
})

test('a removed workflow leaves the lists and cannot be read, changed or run', async () => {
  const id = await make('Remove me', APPROVAL, true)
  assert.equal((await call(`workflows/${id}`, 'DELETE')).status, 200)
  assert.ok(!(await library()).some(w => w.id === id))
  assert.equal((await call(`workflows/${id}`)).status, 404)
  assert.equal((await call(`workflows/${id}`, 'PUT', { definition: TWO })).status, 404)
  assert.equal((await call(`workflows/${id}/publish`, 'POST')).status, 404)
  assert.equal((await call('runs', 'POST', { workflowId: id, workItemId: 'item_none' }, { 'Idempotency-Key': 'remove-key-00001' })).status, 404)
  assert.equal((await call(`workflows/${id}`, 'DELETE')).status, 404, 'it is not removed twice')
})

test('a run that is going keeps its workflow from being removed', async () => {
  const id = await make('Has a run', APPROVAL, true)
  const pool = service.app.pool
  const { rows: [account] } = await pool.query('SELECT id FROM account ORDER BY created_at LIMIT 1')
  const { rows: [version] } = await pool.query('SELECT id FROM workflow_version WHERE workflow_id = $1', [id])
  // A run needs a work item on a repository of a computer; the rows are made directly, as the question is only the check.
  await pool.query(`INSERT INTO device (id, name, platform, credential_hash, account_id) VALUES ('dev_library_test', 'Test Mac', 'darwin', 'hash-library', $1)`, [account.id])
  await pool.query(`INSERT INTO repository (id, device_id, name, path, default_branch) VALUES ('repo_library_test', 'dev_library_test', 'r', '/tmp/r', 'main')`)
  await pool.query(`INSERT INTO work_item (id, account_id, repository_id, kind, title, description, state) VALUES ('item_library_test', $1, 'repo_library_test', 'feature', 'T', '', 'implementing')`, [account.id])
  await pool.query(`INSERT INTO run (id, account_id, request_key, version_id, work_item_id, repository_id, status) VALUES ('run_library_test', $1, 'library-run-key-1', $2, 'item_library_test', 'repo_library_test', 'running')`, [account.id, version.id])
  const refused = await call(`workflows/${id}`, 'DELETE')
  assert.equal(refused.status, 409)
  assert.match(refused.body.error, /Stop the run/)
  await pool.query(`UPDATE run SET status = 'stopped' WHERE id = 'run_library_test'`)
  assert.equal((await call(`workflows/${id}`, 'DELETE')).status, 200)
  // The finished run can still be read with the name of the workflow that was removed.
  assert.equal((await call('runs/run_library_test')).body.name, 'Has a run')
})

test('a library workflow is added to a project as its own copy, runnable at once when it was published', async () => {
  const shop = await project('Shop')
  const published = await make('Release', APPROVAL, true)
  const draft = await make('Idea', APPROVAL)
  const copy = (await call(`workflows/${published}/copy`, 'POST', { projectId: shop })).body.id
  const copyOfDraft = (await call(`workflows/${draft}/copy`, 'POST', { projectId: shop })).body.id

  const inShop = await ofProject(shop)
  assert.deepEqual(inShop.map(w => w.name).sort(), ['Idea', 'Release'])
  assert.equal(inShop.find(w => w.id === copy).version, 1, 'what was published comes as version 1')
  assert.equal(inShop.find(w => w.id === copyOfDraft).version, null)
  assert.ok(inShop.every(w => w.project_id === shop))
  const names = (await library()).map(w => w.name)
  assert.ok(names.includes('Release') && names.includes('Idea'))
  assert.ok(!(await library()).some(w => w.id === copy || w.id === copyOfDraft), 'a copy is not in the library')

  // The copy is its own: editing it leaves the library one as it was.
  await call(`workflows/${copy}`, 'PUT', { definition: TWO })
  assert.equal((await call(`workflows/${published}`)).body.draft.steps.length, 1)
  assert.equal((await call(`workflows/${copy}`)).body.draft.steps.length, 2)
  assert.equal((await call(`workflows/${copy}`)).body.sourceId, published)

  // The same one added twice gets a free name. A copy cannot be added again, and a project must be named.
  const again = (await call(`workflows/${published}/copy`, 'POST', { projectId: shop })).body.id
  assert.equal((await ofProject(shop)).find(w => w.id === again).name, 'Release (2)')
  assert.equal((await call(`workflows/${copy}/copy`, 'POST', { projectId: shop })).status, 409)
  assert.equal((await call(`workflows/${published}/copy`, 'POST', {})).status, 400)
  assert.equal((await call(`workflows/${published}/copy`, 'POST', { projectId: 'prj_nowhere' })).status, 404)
})

test('a copy says how it differs from the library workflow, and can take the library version over', async () => {
  const shop = await project('Difference')
  const source = await make('Source', APPROVAL, true)
  const copy = (await call(`workflows/${source}/copy`, 'POST', { projectId: shop })).body.id
  assert.deepEqual((await call(`workflows/${copy}`)).body.difference, { library: 'Source', added: [], removed: [], changed: [] })

  await call(`workflows/${source}`, 'PUT', { definition: TWO })
  await call(`workflows/${copy}`, 'PUT', { definition: { steps: [{ ...APPROVAL.steps[0], name: 'Renamed' }] } })
  const { difference } = (await call(`workflows/${copy}`)).body
  assert.deepEqual([difference.added, difference.removed, difference.changed], [['Approve again'], [], ['Approve']])

  assert.equal((await call(`workflows/${copy}/library`, 'POST')).status, 200)
  const taken = (await call(`workflows/${copy}`)).body
  assert.equal(taken.draft.steps.length, 2)
  assert.deepEqual(taken.difference.added.concat(taken.difference.removed, taken.difference.changed), [])
  assert.equal(taken.versions.length, 1, 'taking it over publishes nothing')
  assert.equal((await call(`workflows/${source}/library`, 'POST')).status, 409, 'a library workflow has no library')
})

test('deleting a project takes its copies with it and does not turn them into library workflows', async () => {
  const gone = await project('Short lived')
  const source = await make('Stays in the library', APPROVAL, true)
  const copy = (await call(`workflows/${source}/copy`, 'POST', { projectId: gone })).body.id
  assert.equal((await call(`projects/${gone}`, 'DELETE')).status, 200)
  assert.equal((await call(`workflows/${copy}`)).status, 404)
  assert.ok(!(await library()).some(w => w.id === copy))
  assert.ok((await library()).some(w => w.id === source))
})

test('a workflow is exported as a file without ids and imported as a draft with a free name', async () => {
  const id = await make('Shared one', TWO, true)
  const exported = await call(`workflows/${id}/export`)
  assert.equal(exported.status, 200)
  assert.match(exported.headers.get('content-disposition'), /Shared-one\.nightshift-workflow\.json/)
  assert.deepEqual(Object.keys(exported.body).sort(), ['definition', 'format', 'name', 'version'])
  assert.equal(exported.body.format, 'nightshift-workflow')
  assert.equal(exported.body.version, 2)
  const text = JSON.stringify(exported.body)
  assert.ok(!text.includes(id) && !text.includes('account') && !text.includes('wfv_'), 'nothing of this account is in the file')

  const imported = await call('workflows/import', 'POST', { document: exported.body })
  assert.equal(imported.status, 201)
  const found = (await library()).find(w => w.id === imported.body.id)
  assert.equal(found.name, 'Shared one (2)')
  assert.equal(found.version, null, 'an imported workflow is a draft')
  assert.deepEqual((await call(`workflows/${imported.body.id}`)).body.draft, (await call(`workflows/${id}`)).body.draft)

  const shop = await project('Imports')
  const into = await call('workflows/import', 'POST', { document: exported.body, projectId: shop })
  assert.equal((await ofProject(shop))[0].name, 'Shared one', 'the name is free inside another place')
  assert.equal((await ofProject(shop))[0].id, into.body.id)
})

test('a file that is not a workflow, is too new, or has nothing in it is refused and nothing is made', async () => {
  const before = (await library()).length
  const refuse = async (document, status, message) => {
    const result = await call('workflows/import', 'POST', { document })
    assert.equal(result.status, status, JSON.stringify(document))
    assert.match(result.body.error, message)
  }
  await refuse({ steps: [] }, 400, /not a NightShift workflow file/)
  await refuse({ format: 'other', version: 1, name: 'x', definition: APPROVAL }, 400, /not a NightShift workflow file/)
  await refuse({ format: 'nightshift-workflow', name: 'x', definition: APPROVAL }, 400, /format version/)
  await refuse({ format: 'nightshift-workflow', version: 3, name: 'x', definition: APPROVAL }, 422, /format 3.*update it/)
  await refuse({ format: 'nightshift-workflow', version: 1, name: 'x', definition: { steps: [] } }, 400, /no steps/)
  await refuse({ format: 'nightshift-workflow', version: 1, name: 'x', definition: { steps: Array.from({ length: 31 }, (_, n) => ({ id: `s${n}`, kind: 'approval' })) } }, 400, /1 to 30 steps/)
  assert.equal((await call('workflows/import', 'POST', { document: { format: 'nightshift-workflow', version: 1, name: 'x', definition: APPROVAL }, projectId: 'prj_nowhere' })).status, 404)
  assert.equal((await library()).length, before)
})

test('another account cannot read, copy, export, unpublish or remove a workflow of this one', async () => {
  const id = await make('Private', APPROVAL, true)
  const shop = await project('Mine')
  const invitation = (await call('invitations', 'POST')).body.code
  const registered = await service.call('/api/register', {
    method: 'POST', cookie: '', body: { name: 'Eve', email: 'eve-library@example.test', password: 'eve-password-1', invitation }
  })
  const eve = registered.headers.get('set-cookie').split(';')[0]
  const as = (path, method = 'GET', body) => service.call(`/api/${path}`, { method, body, cookie: eve })
  assert.deepEqual((await as('workflows')).body.workflows, [])
  const foreign = await as(`workflows?project=${shop}`)
  assert.deepEqual([foreign.status, foreign.body], [404, { error: 'Unknown project' }])
  for (const [path, method, body] of [
    [`workflows/${id}`, 'GET'], [`workflows/${id}/export`, 'GET'], [`workflows/${id}/unpublish`, 'POST'],
    [`workflows/${id}/copy`, 'POST', { projectId: shop }], [`workflows/${id}`, 'DELETE']
  ]) assert.equal((await as(path, method, body)).status, 404, `${method} ${path}`)
  const hers = (await as('workflows', 'POST', { name: 'Hers', definition: APPROVAL })).body.id
  assert.equal((await as(`workflows/${hers}/copy`, 'POST', { projectId: shop })).status, 404, 'a project that is not hers')
  assert.equal((await call(`workflows/${id}`)).status, 200)
})
