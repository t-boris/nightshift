// F06 (reconciled from PR #92): shared project member workflow defaults, stops, and activity history,
// while keeping computer owner boundaries intact.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createDatabase, Executor, fixtureRepository, Service, until } from './helpers.mjs'

let service, executor, repo, owner, teammate, project, repository, device
const call = (cookie, path, method = 'GET', body, headers = {}) =>
  service.call('/api/' + path, { cookie, method, body, headers })

before(async () => {
  service = new Service(await createDatabase('ns_project_perms'))
  await service.start()
  await service.signIn()
  owner = service.cookie
  project = (await call(owner, 'projects', 'POST', { name: 'Shared permissions' })).body.id
  const invite = (await call(owner, `projects/${project}/invitations`, 'POST')).body.code
  const guest = await call('', 'register', 'POST', {
    name: 'Fixture teammate', email: 'fixture-teammate@example.test', password: 'fixture-password', invitation: invite
  })
  assert.equal(guest.status, 201)
  teammate = guest.headers.get('set-cookie').split(';')[0]
  executor = new Executor()
  repo = fixtureRepository()
  const pair = (await call(owner, 'pairing-codes', 'POST')).body.code
  assert.equal((await executor.cli('pair', service.url, pair)).code, 0)
  assert.equal((await executor.cli('repo', 'add', repo.directory)).code, 0)
  const overview = await service.overview()
  device = overview.devices[0].id
  repository = overview.repositories[0].id
  assert.equal((await call(owner, `repositories/${repository}/project`, 'PUT', { projectId: project })).status, 200)
})

after(async () => {
  await executor?.stop()
  await service?.stop()
  executor?.remove()
  repo?.remove()
})

test('a teammate changes the project default and stops its running task with their name recorded', async () => {
  const workflow = await call(owner, 'workflows', 'POST', {
    name: 'Project flow', definition: { steps: [{ id: 'plan', type: 'agent', mode: 'investigate' }] }
  })
  assert.equal(workflow.status, 201)
  const copy = await call(owner, `workflows/${workflow.body.id}/copy`, 'POST', { projectId: project })
  assert.equal(copy.status, 200)
  const changed = await call(teammate, `projects/${project}/default-workflow`, 'PATCH', { defaultWorkflowId: copy.body.id })
  assert.equal(changed.status, 200, JSON.stringify(changed.body))
  assert.equal((await service.overview()).projects[0].default_workflow_id, copy.body.id)
  assert.equal((await call(teammate, `projects/${project}/default-workflow`, 'PATCH', { defaultWorkflowId: workflow.body.id })).status, 404)

  const ownTask = await service.submit('f06-shared-task-on-owner-computer', {
    repositoryId: repository, instruction: 'slow project fixture', testCommand: 'true'
  })
  assert.equal(ownTask.status, 201)
  executor.start()
  await until(async () => (await service.task(ownTask.body.id)).status === 'running', 'the owner’s fixture task')
  const stop = await call(teammate, `tasks/${ownTask.body.id}/cancel`, 'POST')
  assert.equal(stop.status, 200)
  await until(async () => (await service.task(ownTask.body.id)).status === 'cancelled', 'the team task to stop')

  const activity = await call(teammate, `projects/${project}/history`)
  assert.equal(activity.status, 200)
  assert.deepEqual(activity.body.changes.filter(c => c.author === 'Fixture teammate').map(c => c.action),
    ['cancel_task', 'default_workflow', 'join_project'])
  assert.equal((await call(teammate, `devices/${device}/limits`, 'PATCH', { slots: 3 })).status, 404)
  const useOtherComputer = await call(teammate, 'tasks', 'POST', {
    repositoryId: repository, instruction: 'attempt to use another computer', testCommand: 'true',
    routing: { computer: 'named', device }, settings: { permission: 'full' }
  }, { 'idempotency-key': 'f06-private-computer-stop' })
  assert.equal(useOtherComputer.status, 404)

  const template = await call(owner, 'workflows', 'POST', {
    name: 'Two project gates',
    definition: { steps: [{ id: 'first', kind: 'approval' }, { id: 'second', kind: 'approval', after: ['first'] }] }
  })
  assert.equal(template.status, 201)
  assert.equal((await call(owner, `workflows/${template.body.id}/publish`, 'POST')).status, 200)
  const teamFlow = await call(owner, `workflows/${template.body.id}/copy`, 'POST', { projectId: project })
  assert.equal(teamFlow.status, 200)
  const item = await call(owner, 'items', 'POST', { repositoryId: repository, title: 'Project item', criteria: [{ body: 'Ready' }] })
  assert.equal(item.status, 201)
  assert.equal((await call(owner, `items/${item.body.id}/state`, 'POST', { state: 'ready' })).status, 200)
  const run = await call(owner, 'runs', 'POST', { workflowId: teamFlow.body.id, workItemId: item.body.id },
    { 'idempotency-key': 'f06-shared-workflow-run' })
  assert.equal(run.status, 201, JSON.stringify(run.body))
  const approval = await call(teammate, `runs/${run.body.id}/steps/first`, 'POST', { approve: true })
  assert.equal(approval.status, 200)
  const stopped = await call(teammate, `runs/${run.body.id}/stop`, 'POST')
  assert.equal(stopped.status, 200)
  assert.equal((await call(owner, `runs/${run.body.id}`)).body.status, 'stopped')
  const current = await call(teammate, `projects/${project}/history`)
  assert.deepEqual(current.body.changes.filter(c => c.author === 'Fixture teammate').slice(0, 2).map(c => c.action),
    ['stop_workflow_run', 'answer_workflow_gate'])
})
