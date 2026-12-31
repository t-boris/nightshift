import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createDatabase, Executor, fixtureRepository, root, Service, until } from './helpers.mjs'
import { createBrowser } from './dom-harness.mjs'
import { reportedLaunch } from '../server/worker-settings.mjs'
import { Runner } from '../executor/runner.mjs'
import { Journal } from '../executor/state.mjs'

let service, executor, repo, repository, device, project
let key = 0
const raw = (path, method = 'GET', body, headers = {}) =>
  service.call('/api/' + path, { method, body, headers: { 'idempotency-key': `f82-test-${++key}`, ...headers } })
const call = async (path, method = 'GET', body, status = method === 'POST' ? 201 : 200) => {
  const result = await raw(path, method, body)
  assert.equal(result.status, status, `${method} ${path}: ${JSON.stringify(result.body)}`)
  return result.body
}
const taskFor = async (instruction, settings, extra = {}) => (await call('tasks', 'POST',
  { repositoryId: repository, agent: 'claude', mode: 'investigate', instruction, settings, ...extra })).id
const settings = worker => call('projects/' + project, 'PATCH', { settings: { worker } }, 200)
const completed = id => until(async () => {
  const task = await service.task(id)
  return !['assigned', 'running', 'waiting'].includes(task.status) && task
}, 'task completion')
const waiting = (id, reason) => until(async () => {
  const task = await service.task(id)
  return task.status === 'waiting' && reason.test(task.status_reason ?? '') && task
}, String(reason), 6000)

async function start (workflow, title = 'Agent options') {
  await call(`workflows/${workflow.id}/publish`, 'POST', {}, 200)
  const item = await call('items', 'POST', { title, repositoryId: repository, criteria: [{ body: 'Reports the selected options' }] })
  await call(`items/${item.id}/state`, 'POST', { state: 'ready' }, 200)
  return call('runs', 'POST', { workflowId: workflow.id, workItemId: item.id })
}

async function runEnded (runId) {
  return until(async () => {
    const result = await call(`runs/${runId}`)
    return result.status !== 'running' && result
  }, 'run to end', 25000)
}

before(async () => {
  service = new Service(await createDatabase('ns_worker_settings'))
  await service.start()
  await service.signIn()
  executor = new Executor()
  executor.env.NIGHTSHIFT_CLAUDE_BIN = join(root, 'test/fake-claude.mjs')
  executor.env.NIGHTSHIFT_COPILOT_BIN = join(root, 'test/fake-acp.mjs')
  repo = fixtureRepository()
  repo.git('remote', 'add', 'origin', 'https://github.com/nightshift-test/worker-settings.git')
  await executor.cli('pair', service.url, (await call('pairing-codes', 'POST')).code)
  await executor.cli('repo', 'add', repo.directory, '--allow', 'openai,anthropic,github')
  assert.equal((await executor.cli('agent', 'check', 'claude')).code, 0)
  assert.equal((await executor.cli('agent', 'check', 'copilot')).code, 0)
  executor.start()
  const overview = await until(async () => {
    const report = await service.overview()
    const agents = report.devices[0]?.agents ?? []
    return agents.find(a => a.id === 'claude')?.available &&
      agents.find(a => a.id === 'codex')?.available &&
      agents.find(a => a.id === 'copilot')?.available &&
      report.repositories.length && report
  }, 'all executors advertised')
  repository = overview.repositories[0].id
  device = overview.devices[0].id
  project = (await call('projects', 'POST', { name: 'Worker defaults' })).id
  await call(`repositories/${repository}/project`, 'PUT', { projectId: project }, 200)
})

after(async () => {
  await executor?.stop()
  await service?.stop()
  executor?.remove()
  repo?.remove()
})

test('З2: ordinary tasks inherit per-agent project settings, do not leak across agents, and can partially clear or override', async () => {
  // Reject flat cross-agent model or skills on project defaults.
  assert.equal((await raw('projects/' + project, 'PATCH', { settings: { worker: { model: 'sonnet' } } })).status, 400)
  assert.equal((await raw('projects/' + project, 'PATCH', { settings: { worker: { skills: ['computer-check'] } } })).status, 400)

  // Setting manager defaults and worker defaults independently must never clobber the other.
  await call('projects/' + project, 'PATCH', { settings: { deviceId: device, agent: 'claude', model: 'opus', permission: 'auto' } }, 200)
  await settings({ permission: 'ask', agents: { claude: { model: 'sonnet', skills: ['computer-check'] } } })
  let saved = (await service.overview()).projects.find(p => p.id === project).settings
  assert.equal(saved.agent, 'claude')
  assert.equal(saved.model, 'opus')
  assert.deepEqual(saved.worker, { permission: 'ask', agents: { claude: { model: 'sonnet', skills: ['computer-check'] } } })

  // Updating manager defaults preserves worker defaults.
  await call('projects/' + project, 'PATCH', { settings: { deviceId: device, agent: 'claude', model: 'haiku', permission: 'ask' } }, 200)
  saved = (await service.overview()).projects.find(p => p.id === project).settings
  assert.equal(saved.model, 'haiku')
  assert.deepEqual(saved.worker, { permission: 'ask', agents: { claude: { model: 'sonnet', skills: ['computer-check'] } } })

  // Claude inherits claude's model + skills + shared permission.
  const inherited = await completed(await taskFor('skills'))
  assert.equal(inherited.status, 'succeeded')
  assert.equal(inherited.attempts[0].launch.model, 'sonnet')
  assert.equal(inherited.attempts[0].launch.permission, 'ask')
  assert.deepEqual(inherited.attempts[0].launch.skills, ['computer-check'])
  assert.match(inherited.attempts[0].result.summary, /Plugin skills: computer-check\. Skill tool: true/)

  // Codex task in the SAME project must NOT wait for Claude's "sonnet" or Claude's skills!
  const codexTask = await completed(await taskFor('mode', undefined, { agent: 'codex' }))
  assert.equal(codexTask.status, 'succeeded')
  assert.deepEqual(codexTask.worker_settings, { permission: 'ask' })
  assert.equal(codexTask.attempts[0].launch.model, 'gpt-5.4')
  assert.equal(codexTask.attempts[0].launch.permission, 'ask')
  assert.deepEqual(codexTask.attempts[0].launch.skills, [])
  assert.match(codexTask.attempts[0].result.summary, /Approval: untrusted\. Sandbox: workspace-write\. Model: default/)

  // Partial override: explicit permission: null clears inherited 'ask' back to computer default (full),
  // while still inheriting claude's model and skills.
  const partial = await completed(await taskFor('mode', { permission: null, skills: [] }))
  assert.equal(partial.status, 'succeeded')
  assert.deepEqual(partial.worker_settings, { model: 'sonnet' })
  assert.match(partial.attempts[0].result.summary, /Permission mode: bypassPermissions\. Model: sonnet/)
  assert.equal(partial.attempts[0].launch.permission, 'full')

  // Explicit model: null clears inherited model while keeping permission and skills.
  const clearedModel = await completed(await taskFor('mode', { model: null }))
  assert.deepEqual(clearedModel.worker_settings, { permission: 'ask', skills: ['computer-check'] })
  assert.match(clearedModel.attempts[0].result.summary, /Permission mode: default\. Model: none/)

  // Explicit full override of all fields.
  const chosen = await completed(await taskFor('mode', { model: 'haiku', permission: 'auto', skills: [] }))
  assert.match(chosen.attempts[0].result.summary, /Permission mode: auto\. Model: haiku/)
  assert.equal(chosen.attempts[0].launch.model, 'haiku')
  assert.equal(chosen.attempts[0].launch.permission, 'auto')
  assert.deepEqual(chosen.attempts[0].launch.skills, [])
})

test('З2: ACP agent inherits shared permission without being blocked by another agent model or skills', async () => {
  await settings({ permission: 'ask', agents: { claude: { model: 'sonnet', skills: ['computer-check'] } } })
  const id = await taskFor('fix the sum', undefined, { agent: 'copilot', mode: 'change', testCommand: 'node --test' })
  const approval = await until(async () => (await service.task(id)).approvals.find(a => a.status === 'pending'), 'copilot asks in ask mode')
  await call(`approvals/${approval.id}`, 'POST', { decision: 'accept', revision: approval.revision }, 200)
  const done = await completed(id)
  assert.equal(done.status, 'succeeded')
  assert.deepEqual(done.worker_settings, { permission: 'ask' })
  assert.equal(done.attempts[0].launch.model, null)
  assert.equal(done.attempts[0].launch.permission, 'ask')
  assert.deepEqual(done.attempts[0].launch.skills, [])
  assert.equal(done.attempts[0].launch.source?.permission, 'requested')
})

test('З2: workflow step with fallback agents uses per-agent settings and falls back cleanly', async () => {
  await settings({ permission: 'ask', agents: { claude: { model: 'sonnet' }, codex: { model: 'gpt-5.4-mini' } } })
  // Disallow claude on the computer so the step must fall back to codex.
  await call(`devices/${device}/limits`, 'PATCH', { allowedAgents: ['codex'] }, 200)
  try {
    const flow = await call('workflows', 'POST', {
      name: 'Fallback with per-agent models',
      definition: {
        steps: [
          {
            id: 'plan', kind: 'agent', role: 'plan', agents: ['claude', 'codex'], instruction: 'mode',
            settings: { agents: { claude: { model: 'haiku' }, codex: { model: 'gpt-5.4-mini' } } }
          }
        ]
      }
    })
    const run = await start(flow, 'Fallback per-agent')
    const ended = await runEnded(run.id)
    assert.equal(ended.status, 'succeeded', ended.reason ?? '')
    const task = await service.task(ended.steps[0].task_id)
    assert.equal(task.attempts[0].agent, 'codex')
    assert.equal(task.attempts[0].launch.model, 'gpt-5.4-mini')
    assert.equal(task.attempts[0].launch.permission, 'ask')
    assert.match(task.attempts[0].result.summary, /Model: gpt-5\.4-mini/)

    // Even a flat model on a multi-agent step applies to the primary agent and must NOT block fallback codex.
    const flatFlow = await call('workflows', 'POST', {
      name: 'Fallback with flat primary model',
      definition: {
        steps: [
          { id: 'plan', kind: 'agent', role: 'plan', agents: ['claude', 'codex'], instruction: 'mode', settings: { model: 'haiku' } }
        ]
      }
    })
    const run2 = await start(flatFlow, 'Fallback flat')
    const ended2 = await runEnded(run2.id)
    assert.equal(ended2.status, 'succeeded', ended2.reason ?? '')
    const task2 = await service.task(ended2.steps[0].task_id)
    assert.equal(task2.attempts[0].agent, 'codex')
    assert.equal(task2.attempts[0].launch.model, 'gpt-5.4-mini')
  } finally {
    await call(`devices/${device}/limits`, 'PATCH', { allowedAgents: null }, 200)
  }
})

test('З1: follow-ups preserve settings on same agent, reset incompatible fields on agent switch while keeping permission, and accept overrides', async () => {
  await settings({ permission: 'auto', agents: { codex: { model: 'gpt-5.4-mini' } } })
  const id = await taskFor('mode', { model: 'haiku', permission: 'ask', skills: ['computer-check'] })
  const first = await completed(id)
  assert.equal(first.status, 'succeeded')

  // Same agent follow-up without settings keeps { model: 'haiku', permission: 'ask', skills: ['computer-check'] }.
  await call(`tasks/${id}/follow-ups`, 'POST', { instruction: 'mode same' })
  const second = await until(async () => {
    const t = await service.task(id)
    return t.attempts.length === 2 && t.status === 'succeeded' && t
  }, 'second attempt same agent')
  assert.deepEqual(second.worker_settings, { model: 'haiku', permission: 'ask', skills: ['computer-check'] })
  assert.equal(second.attempts[1].launch.model, 'haiku')
  assert.equal(second.attempts[1].launch.permission, 'ask')

  // Switching agent to codex without settings: drops Claude's haiku & skills, inherits codex project default model,
  // and PRESERVES task permission 'ask' (never silently escalates to project 'auto' or computer 'full'!).
  await call(`tasks/${id}/follow-ups`, 'POST', { instruction: 'mode switched', agent: 'codex' })
  const third = await until(async () => {
    const t = await service.task(id)
    return t.attempts.length === 3 && t.status === 'succeeded' && t
  }, 'third attempt switched to codex')
  assert.deepEqual(third.worker_settings, { model: 'gpt-5.4-mini', permission: 'ask' })
  assert.equal(third.attempts[2].agent, 'codex')
  assert.equal(third.attempts[2].launch.model, 'gpt-5.4-mini')
  assert.equal(third.attempts[2].launch.permission, 'ask')
  assert.deepEqual(third.attempts[2].launch.skills, [])

  // Explicit settings override on follow-up (including clearing model with null and changing permission to auto).
  await call(`tasks/${id}/follow-ups`, 'POST', {
    instruction: 'mode explicit', agent: 'codex', settings: { model: null, permission: 'auto', skills: ['computer-check'] }
  })
  const fourth = await until(async () => {
    const t = await service.task(id)
    return t.attempts.length === 4 && t.status === 'succeeded' && t
  }, 'fourth attempt explicit override')
  assert.deepEqual(fourth.worker_settings, { permission: 'auto', skills: ['computer-check'] })
  assert.equal(fourth.attempts[3].launch.model, 'gpt-5.4')
  assert.equal(fourth.attempts[3].launch.permission, 'auto')
  assert.deepEqual(fourth.attempts[3].launch.skills, ['computer-check'])
})

test('З3: work item Implement and MCP submit_task inherit authorized project worker defaults, and keep empty-default behavior', async () => {
  await settings({ permission: 'ask', agents: { claude: { model: 'haiku', skills: ['computer-check'] }, codex: { model: 'gpt-5.4-mini' } } })

  // 1. Work item Implement inherits project defaults.
  const item = await call('items', 'POST', { title: 'F82 implement defaults', repositoryId: repository, criteria: [{ body: 'Inherits ask + haiku' }] })
  await call(`items/${item.id}/state`, 'POST', { state: 'ready' }, 200)
  const impl = await call(`items/${item.id}/implement`, 'POST', { instruction: 'mode', agent: 'claude', testCommand: 'true' }, 200)
  const implTask = await completed(impl.id)
  assert.equal(implTask.status, 'succeeded')
  assert.deepEqual(implTask.worker_settings, { model: 'haiku', permission: 'ask', skills: ['computer-check'] })
  assert.match(implTask.attempts[0].result.summary, /Permission mode: default\. Model: haiku/)

  // Work item Implement accepts explicit settings override too.
  const implOverride = await call(`items/${item.id}/implement`, 'POST', {
    instruction: 'mode', agent: 'claude', testCommand: 'true', settings: { model: 'sonnet', permission: 'auto', skills: [] }
  }, 200)
  const implOverrideTask = await completed(implOverride.id)
  assert.deepEqual(implOverrideTask.worker_settings, { model: 'sonnet', permission: 'auto' })
  assert.match(implOverrideTask.attempts[0].result.summary, /Permission mode: auto\. Model: sonnet/)

  // 2. MCP POST /api/executor/tasks inherits project defaults (and cannot override them).
  const pairing = JSON.parse(readFileSync(join(executor.home, 'pairing.json'), 'utf8'))
  const mcpSubmit = async (reqKey, body) => {
    const res = await fetch(`${service.url}/api/executor/tasks`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${pairing.credential}`,
        'content-type': 'application/json',
        'idempotency-key': reqKey
      },
      body: JSON.stringify(body)
    })
    return { status: res.status, body: await res.json() }
  }
  const mcp = await mcpSubmit(`mcp-f82-defaults-${Date.now()}`, {
    repositoryId: repository, agent: 'codex', mode: 'investigate', instruction: 'mode',
    settings: { permission: 'full' } // Must be stripped by router whitelist!
  })
  assert.equal(mcp.status, 201, JSON.stringify(mcp.body))
  const mcpTask = await completed(mcp.body.id)
  assert.equal(mcpTask.status, 'succeeded')
  assert.deepEqual(mcpTask.worker_settings, { model: 'gpt-5.4-mini', permission: 'ask' })
  assert.equal(mcpTask.attempts[0].launch.model, 'gpt-5.4-mini')
  assert.equal(mcpTask.attempts[0].launch.permission, 'ask')

  // 3. Empty project defaults keep legacy empty worker_settings on both Implement and MCP.
  await settings({})
  const implEmpty = await call(`items/${item.id}/implement`, 'POST', { instruction: 'mode', agent: 'claude', testCommand: 'true' }, 200)
  const implEmptyTask = await completed(implEmpty.id)
  assert.deepEqual(implEmptyTask.worker_settings, {})
  assert.match(implEmptyTask.attempts[0].result.summary, /Permission mode: bypassPermissions\. Model: none/)

  const mcpEmpty = await mcpSubmit(`mcp-f82-empty-${Date.now()}`, {
    repositoryId: repository, agent: 'claude', mode: 'investigate', instruction: 'mode'
  })
  assert.equal(mcpEmpty.status, 201)
  const mcpEmptyTask = await completed(mcpEmpty.body.id)
  assert.deepEqual(mcpEmptyTask.worker_settings, {})
  assert.match(mcpEmptyTask.attempts[0].result.summary, /Permission mode: bypassPermissions\. Model: none/)
})

test('З4: later implement steps and repair always honor their own step agents and settings, and runs snapshot project defaults', async () => {
  await settings({ permission: 'ask', agents: { claude: { model: 'sonnet' } } })
  // Later implement step without settings must use its own agent ('codex') and NOT inherit step one's claude/haiku/auto.
  const twoImpl = await call('workflows', 'POST', {
    name: 'Two implement steps',
    definition: {
      steps: [
        { id: 'one', kind: 'agent', role: 'implement', agents: ['claude'], instruction: 'mode', command: 'true', settings: { model: 'haiku', permission: 'auto' } },
        { id: 'two', kind: 'agent', role: 'implement', agents: ['codex'], instruction: 'mode', command: 'true', after: ['one'] }
      ]
    }
  })
  await settings({})
  const runBare = await start(twoImpl, 'Two impl bare')
  const endedBare = await runEnded(runBare.id)
  assert.equal(endedBare.status, 'succeeded', endedBare.reason ?? '')
  assert.equal(endedBare.steps[0].agent, 'claude')
  assert.equal(endedBare.steps[0].launch.model, 'haiku')
  assert.equal(endedBare.steps[0].launch.permission, 'auto')
  assert.equal(endedBare.steps[1].agent, 'codex')
  assert.equal(endedBare.steps[1].launch.model, 'gpt-5.4')
  assert.equal(endedBare.steps[1].launch.permission, 'full')

  // Repair restores the target implement step's own agent & settings even after a later implement step switched agents.
  const repairFlow = await call('workflows', 'POST', {
    name: 'Repair restores target step settings',
    definition: {
      steps: [
        { id: 'one', kind: 'agent', role: 'implement', agents: ['claude'], instruction: 'mode', command: 'true', settings: { model: 'haiku', permission: 'auto' } },
        { id: 'two', kind: 'agent', role: 'implement', agents: ['codex'], instruction: 'mode', command: 'true', after: ['one'], settings: { model: 'gpt-5.4-mini', permission: 'ask' } },
        { id: 'check', kind: 'check', command: 'node --test', after: ['two'], retry: { step: 'one', max: 1 } }
      ]
    }
  })
  const runRepair = await start(repairFlow, 'Repair target settings')
  try {
    // Iteration 1 of one/two leaves sum.mjs broken so check fails; repair of one asks to edit sum.mjs — approve it.
    const repairStep = await until(async () => {
      const r = await call(`runs/${runRepair.id}`)
      return r.steps.find(s => s.step_id === 'one' && s.iteration === 2)
    }, 'repair iteration 2 started', 20000)
    const approval = await until(async () =>
      (await service.task(repairStep.task_id)).approvals.find(a => a.status === 'pending'), 'repair approval', 15000)
    await call(`approvals/${approval.id}`, 'POST', { decision: 'accept', revision: approval.revision }, 200)
    const endedRepair = await runEnded(runRepair.id)
    assert.equal(endedRepair.status, 'succeeded', endedRepair.reason ?? '')
    const oneAttempts = endedRepair.steps.filter(s => s.step_id === 'one')
    assert.equal(oneAttempts.length, 2)
    assert.equal(oneAttempts[1].agent, 'claude')
    assert.equal(oneAttempts[1].launch.model, 'haiku')
    assert.equal(oneAttempts[1].launch.permission, 'auto')
  } finally {
    await raw(`runs/${runRepair.id}/stop`, 'POST', {}).catch(() => {})
  }

  // Run snapshot: changing project defaults after POST /api/runs does not alter later steps of that run.
  await settings({ permission: 'ask', agents: { claude: { model: 'haiku' } } })
  const gatedFlow = await call('workflows', 'POST', {
    name: 'Snapshot across gate',
    definition: {
      steps: [
        { id: 'gate', kind: 'approval' },
        { id: 'plan', kind: 'agent', role: 'plan', agents: ['claude'], instruction: 'mode', after: ['gate'] }
      ]
    }
  })
  const snapRun = await start(gatedFlow, 'Snapshot test')
  await until(async () => (await call(`runs/${snapRun.id}`)).steps.find(s => s.step_id === 'gate' && s.status === 'waiting'), 'gate waiting')
  // Mutate project defaults AFTER run started!
  await settings({ permission: 'auto', agents: { claude: { model: 'opus' } } })
  await call(`runs/${snapRun.id}/steps/gate`, 'POST', { approve: true }, 200)
  const snapEnded = await runEnded(snapRun.id)
  assert.equal(snapEnded.status, 'succeeded')
  const snapStep = snapEnded.steps.find(s => s.step_id === 'plan')
  assert.equal(snapStep.launch.model, 'haiku')
  assert.equal(snapStep.launch.permission, 'ask')
})

test('З5: reportedLaunch preserves valid parts and [1m] models, and adapters record observed startup values instead of request echo', async () => {
  // Unit tests for reportedLaunch partial preservation & [1m] bracket models.
  assert.deepEqual(
    reportedLaunch({ model: 'claude-opus-5-5[1m]', permission: 'full', skills: ['computer-check'], source: { model: 'agent', permission: 'agent', skills: 'agent' } }),
    { model: 'claude-opus-5-5[1m]', permission: 'full', skills: ['computer-check'], source: { model: 'agent', permission: 'agent', skills: 'agent' } }
  )
  assert.deepEqual(
    reportedLaunch({ model: 'bad model with spaces', permission: 'ask', skills: ['computer-check'] }),
    { model: null, permission: 'ask', skills: ['computer-check'] }
  )
  assert.deepEqual(
    reportedLaunch({ model: 'gpt-5.4', permission: 'bogus', skills: ['computer-check', 'bad skill!'] }),
    { model: 'gpt-5.4', permission: null, skills: ['computer-check'] }
  )
  assert.equal(reportedLaunch({ model: 'bad model', permission: 'bogus', skills: [] }), null)

  await settings({})
  // Fake Claude returns a DIFFERENT resolved model (with [1m]) and permissionMode in system/init than requested.
  const claudeId = await taskFor('mode [init-model:claude-haiku-5-5[1m]] [init-mode:default]',
    { model: 'haiku', permission: 'auto', skills: ['computer-check'] })
  const claudeDone = await completed(claudeId)
  assert.equal(claudeDone.status, 'succeeded')
  assert.equal(claudeDone.attempts[0].launch.model, 'claude-haiku-5-5[1m]')
  assert.equal(claudeDone.attempts[0].launch.permission, 'ask')
  assert.deepEqual(claudeDone.attempts[0].launch.skills, ['computer-check'])
  assert.deepEqual(claudeDone.attempts[0].launch.source, { model: 'agent', permission: 'agent', skills: 'agent' })

  // Fake Codex returns a DIFFERENT resolved model and approvalPolicy in thread/start than requested.
  const codexExec = new Executor()
  codexExec.env.NIGHTSHIFT_FAKE_CODEX_MODEL = 'gpt-5.4-resolved'
  codexExec.env.NIGHTSHIFT_FAKE_CODEX_POLICY = 'untrusted'
  const codexRepo = fixtureRepository()
  try {
    await codexExec.cli('pair', service.url, (await call('pairing-codes', 'POST')).code)
    await codexExec.cli('repo', 'add', codexRepo.directory, '--allow', 'openai')
    codexExec.start()
    const ov = await until(async () => {
      const r = await service.overview()
      const d = r.devices.find(x => x.id !== device && x.online && x.agents.find(a => a.id === 'codex')?.available)
      const rep = d && r.repositories.find(x => x.device_id === d.id)
      return rep && { device: d.id, repo: rep.id }
    }, 'codex override executor online')
    const codexId = await taskFor('mode', { model: 'gpt-5.4-mini', permission: 'auto', skills: ['computer-check'] },
      { repositoryId: ov.repo, agent: 'codex' })
    const codexDone = await completed(codexId)
    assert.equal(codexDone.status, 'succeeded')
    assert.match(codexDone.attempts[0].result.summary, /Approval: on-request\. Sandbox: workspace-write\. Model: gpt-5\.4-mini\. Skills: computer-check/)
    assert.equal(codexDone.attempts[0].launch.model, 'gpt-5.4-resolved')
    assert.equal(codexDone.attempts[0].launch.permission, 'ask')
    assert.deepEqual(codexDone.attempts[0].launch.skills, ['computer-check'])
    assert.deepEqual(codexDone.attempts[0].launch.source, { model: 'agent', permission: 'agent', skills: 'requested' })
  } finally {
    await codexExec.stop()
    codexExec.remove()
    codexRepo.remove()
  }
})

test('З6: missing model/skill waits, old executor waits on settings, launch_blocked returns task to waiting, Runner fails closed, and moveOptions filters by settings', async () => {
  await settings({})

  // Missing model & missing skill wait with 0 attempts.
  const model = await taskFor('mode', { model: 'no-such-model', permission: 'ask' })
  assert.deepEqual((await waiting(model, /model "no-such-model"/)).attempts, [])
  await call(`tasks/${model}/cancel`, 'POST', {}, 200)

  const flow = await call('workflows', 'POST', {
    name: 'Missing skill',
    definition: {
      steps: [
        { id: 'plan', kind: 'agent', role: 'plan', agents: ['claude'], instruction: 'skills', labels: ['tool:git'], settings: { skills: ['no-such-skill'] } }
      ]
    }
  })
  const run = await start(flow, 'Missing skill')
  const row = await until(async () => (await call(`runs/${run.id}`)).steps[0], 'workflow step')
  assert.deepEqual((await waiting(row.task_id, /skill "no-such-skill"/)).attempts, [])
  await call(`runs/${run.id}/stop`, 'POST', {}, 200)

  // Outdated executor (workerSettings omitted/false): explicit settings wait with "Update the executor", legacy empty task still runs.
  const { rows: [savedDev] } = await service.app.pool.query('SELECT agents FROM device WHERE id = $1', [device])
  const legacyAgents = savedDev.agents.map(a => ({ ...a, workerSettings: false }))
  await executor.stop()
  try {
    await service.app.pool.query('UPDATE device SET agents = $2, connected_until = now() + interval \'1 minute\' WHERE id = $1', [device, JSON.stringify(legacyAgents)])
    const oldWait = await taskFor('mode', { permission: 'ask' }, { routing: { computer: 'any', labels: [] } })
    const detail = await service.task(oldWait)
    assert.equal(detail.status, 'waiting')
    assert.match(detail.status_reason, /Update the executor/)
    assert.equal(detail.attempts.length, 0)
    await call(`tasks/${oldWait}/cancel`, 'POST', {}, 200)
  } finally {
    executor.start()
    await until(async () => (await service.overview()).devices.find(d => d.id === device)?.online &&
      (await service.overview()).devices.find(d => d.id === device)?.agents.find(a => a.id === 'claude')?.workerSettings === true, 'executor back online')
  }

  // launch_blocked race: server DB has stale fullAccess=true after local computer turned full-access off.
  assert.equal((await executor.cli('concierge', 'full-access', 'claude', 'off')).code, 0)
  try {
    // Wait for normal report, then artificially make server DB stale (fullAccess=true) so server dispatches!
    await until(async () => (await service.overview()).devices.find(d => d.id === device)?.agents.find(a => a.id === 'claude')?.fullAccess === false, 'fullAccess off')
    const { rows: [devRow] } = await service.app.pool.query('SELECT agents FROM device WHERE id = $1', [device])
    const stale = devRow.agents.map(a => a.id === 'claude' ? { ...a, fullAccess: true } : a)
    await service.app.pool.query('UPDATE device SET agents = $2 WHERE id = $1', [device, JSON.stringify(stale)])

    const racedId = await taskFor('mode', { permission: 'full' })
    const blockedTask = await until(async () => {
      const t = await service.task(racedId)
      return t.status === 'waiting' && t.attempts.some(a => a.result?.status === 'not started') && t
    }, 'launch_blocked returns task to waiting', 15000)
    assert.match(blockedTask.status_reason, /Full access.*not allowed/)
    assert.equal(blockedTask.attempts[0].result.status, 'not started')
    assert.equal(blockedTask.attempts[0].invocation_id ?? null, null)
    // Verify the forced capability refresh prevents the server from re-dispatching in a loop.
    await new Promise(resolve => setTimeout(resolve, 400))
    const settled = await service.task(racedId)
    assert.equal(settled.status, 'waiting')
    assert.equal(settled.attempts.length, 1)
    await call(`tasks/${racedId}/cancel`, 'POST', {}, 200)

    // Direct Runner defense-in-depth checks: missing skills & locally disallowed full access fail closed before session launch.
    const directHome = new Executor()
    try {
      assert.equal((await directHome.cli('concierge', 'full-access', 'claude', 'off')).code, 0)
      const journal = new Journal(directHome.home, device)
      const runFail = async command => {
        const attempt = `att_direct_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        const seq = journal.commandsThrough + 1
        journal.acceptCommand({ id: `cmd_${attempt}`, seq, attempt, generation: 1, op: 'start', ...command })
        const runner = new Runner({
          journal, invocation: journal.invocation(attempt),
          repository: { path: repo.directory, branch: 'main' }, home: directHome.home, authorized: () => true
        })
        await runner.run()
        return journal.pending.findLast(e => e.attempt === attempt && e.kind === 'finished')?.data
      }
      const missingSkillEnd = await runFail({
        number: 901, agent: 'claude', mode: 'investigate', instruction: 'mode',
        skills: ['definitely-missing-skill'], workerSettings: { skills: ['definitely-missing-skill'] }
      })
      assert.equal(missingSkillEnd.status, 'failed')
      assert.match(missingSkillEnd.reason, /Skills no longer available: definitely-missing-skill/)

      const fullDeniedEnd = await runFail({
        number: 902, agent: 'claude', mode: 'investigate', instruction: 'mode',
        permission: 'full', workerSettings: { permission: 'full' }
      })
      assert.equal(fullDeniedEnd.status, 'failed')
      assert.match(fullDeniedEnd.reason, /Full access is no longer allowed/)
    } finally {
      directHome.remove()
    }
  } finally {
    assert.equal((await executor.cli('concierge', 'full-access', 'claude', 'on')).code, 0)
    await until(async () => (await service.overview()).devices.find(d => d.id === device)?.agents.find(a => a.id === 'claude')?.fullAccess === true, 'fullAccess restored')
  }

  // moveOptions respects worker_settings: an online computer lacking fullAccess or the model is NOT offered.
  const exec2 = new Executor()
  exec2.env.NIGHTSHIFT_CLAUDE_BIN = join(root, 'test/fake-claude.mjs')
  try {
    await exec2.cli('pair', service.url, (await call('pairing-codes', 'POST')).code)
    await exec2.cli('repo', 'add', repo.directory, '--allow', 'openai,anthropic')
    assert.equal((await exec2.cli('agent', 'check', 'claude')).code, 0)
    assert.equal((await exec2.cli('concierge', 'full-access', 'claude', 'off')).code, 0)
    // Put both clones under the same project_repository so moveOptions considers exec2.
    exec2.start()
    const ov2 = await until(async () => {
      const r = await service.overview()
      const d2 = r.devices.find(d => d.id !== device && d.online && d.agents.find(a => a.id === 'claude')?.available)
      return d2 && r.repositories.filter(x => x.device_id === d2.id).length && { r, d2 }
    }, 'second executor online')
    const repo2 = ov2.r.repositories.find(x => x.device_id === ov2.d2.id)
    await call(`repositories/${repo2.id}/project`, 'PUT', { projectId: project }, 200)
    await executor.stop()
    await service.app.pool.query('UPDATE device SET connected_until = now() - interval \'1 minute\' WHERE id = $1', [device])

    const fullTask = await taskFor('mode', { permission: 'full' }, { routing: { computer: 'named', device } })
    const askTask = await taskFor('mode', { permission: 'ask' }, { routing: { computer: 'named', device } })
    const wrongModelTask = await taskFor('mode', { model: 'no-such-model', permission: 'ask' }, { routing: { computer: 'named', device } })
    assert.deepEqual((await service.task(fullTask)).moveOptions, [])
    assert.deepEqual((await service.task(wrongModelTask)).moveOptions, [])
    assert.deepEqual((await service.task(askTask)).moveOptions.map(c => c.id), [ov2.d2.id])
    await call(`tasks/${fullTask}/cancel`, 'POST', {}, 200)
    await call(`tasks/${wrongModelTask}/cancel`, 'POST', {}, 200)
    await call(`tasks/${askTask}/cancel`, 'POST', {}, 200)
  } finally {
    await exec2.stop()
    exec2.remove()
    const d2 = (await service.overview()).devices.find(d => d.id !== device && !d.revoked_at)
    if (d2) await raw(`devices/${d2.id}/revoke`, 'POST', {})
    executor.start()
    await until(async () => {
      const d = (await service.overview()).devices.find(x => x.id === device)
      return d?.online && d.agents.find(a => a.id === 'claude')?.fullAccess === true
    }, 'primary executor back online')
  }
})

test('З7: export uses v1 without settings and v2 with settings, and import validates v2 settings strictly', async () => {
  await settings({ permission: 'ask' })
  const plain = await call('workflows', 'POST', {
    name: 'Plain v1 export',
    definition: { steps: [{ id: 'plan', kind: 'agent', role: 'plan', agents: ['claude'], instruction: 'mode' }] }
  })
  const plainDoc = await call(`workflows/${plain.id}/export`)
  assert.equal(plainDoc.version, 1)

  const definition = {
    steps: [
      { id: 'plan', kind: 'agent', role: 'plan', agents: ['claude'], instruction: 'mode', settings: { model: 'haiku' } },
      {
        id: 'implement', kind: 'agent', role: 'implement', agents: ['codex'], instruction: 'skills', command: 'true', after: ['plan'],
        settings: { model: 'gpt-5.4-mini', permission: 'auto', skills: ['computer-check'] }
      }
    ]
  }
  const workflow = await call('workflows', 'POST', { name: 'Two configured agents', definition })
  const document = await call(`workflows/${workflow.id}/export`)
  assert.equal(document.version, 2)
  assert.deepEqual(document.definition.steps.map(s => s.settings), definition.steps.map(s => s.settings))

  // v1 import strips any stray settings field.
  const old = await call('workflows/import', 'POST', { document: { ...document, version: 1 } })
  assert.equal((await call(`workflows/${old.id}`)).draft.steps[0].settings, undefined)

  // Invalid v2 settings are rejected with 400.
  for (const badSettings of [
    { model: 'bad model' },
    { permission: 'superadmin' },
    { skills: ['bad skill!'] },
    { agents: { 'BAD AGENT': { model: 'haiku' } } },
    { agents: { claude: { model: 'bad model' } } }
  ]) {
    const res = await raw('workflows/import', 'POST', {
      document: {
        format: 'nightshift-workflow', version: 2, name: 'Bad',
        definition: { steps: [{ id: 'plan', kind: 'agent', role: 'plan', agents: ['claude'], instruction: 'mode', settings: badSettings }] }
      }
    })
    assert.equal(res.status, 400, JSON.stringify({ badSettings, body: res.body }))
  }

  // Round-trip v2 import into project and execute both steps.
  const copy = await call('workflows/import', 'POST', { projectId: project, document })
  const run = await start(copy, 'Two distinct agents')
  const ended = await runEnded(run.id)
  assert.equal(ended.status, 'succeeded')
  const [plan, implement] = await Promise.all(ended.steps.map(s => service.task(s.task_id)))
  assert.match(plan.attempts[0].result.summary, /Permission mode: default\. Model: haiku/)
  assert.match(implement.attempts[0].result.summary, /Codex skills: computer-check/)
  assert.equal(plan.attempts[0].launch.model, 'haiku')
  assert.equal(plan.attempts[0].launch.permission, 'ask')
  assert.equal(implement.attempts[0].launch.model, 'gpt-5.4-mini')
  assert.equal(implement.attempts[0].launch.permission, 'auto')
  assert.deepEqual(implement.attempts[0].launch.skills, ['computer-check'])
})

test('UI harness: workerFields hides disallowed Full access, separates per-agent defaults, renders observed launchDetails, and discloses v2 full-access before import', async () => {
  await settings({ permission: 'ask', agents: { claude: { model: 'sonnet' } } })
  const doneTask = await completed(await taskFor('mode', { model: 'haiku', permission: 'ask' }))
  assert.equal((await executor.cli('concierge', 'full-access', 'codex', 'off')).code, 0)
  await until(async () => (await service.overview()).devices.find(d => d.id === device)?.agents.find(a => a.id === 'codex')?.fullAccess === false, 'codex fullAccess off')
  const browser = createBrowser({ baseUrl: service.url })
  try {
    // 1. New task form: Claude offers Full access, Codex does NOT, and switching Claude -> Codex does not leak Claude's model.
    const win = await browser.openWindow({ url: `/#/projects/${project}/tasks`, cookie: service.cookie })
    await win.waitFor(`return !document.getElementById('stage').hidden && document.querySelector('#task-worker-settings select[name=workerPermission]') !== null`, 'task worker fields rendered')
    const uiCheck = await win.eval(`
      const agent = document.getElementById('agent')
      agent.value = 'claude'
      agent.dispatchEvent(new Event('change', { bubbles: true }))
      const claudePerms = [...document.querySelectorAll('#task-worker-settings select[name=workerPermission] option')].map(o => o.value)
      const claudeModelSel = document.querySelector('#task-worker-settings select[name=workerModel]')
      claudeModelSel.value = 'haiku'
      claudeModelSel.dispatchEvent(new Event('change', { bubbles: true }))
      agent.value = 'codex'
      agent.dispatchEvent(new Event('change', { bubbles: true }))
      const codexPerms = [...document.querySelectorAll('#task-worker-settings select[name=workerPermission] option')].map(o => o.value)
      const codexModelVal = document.querySelector('#task-worker-settings select[name=workerModel]').value
      const codexModelOpts = [...document.querySelectorAll('#task-worker-settings select[name=workerModel] option')].map(o => o.value)
      return { claudePerms, codexPerms, codexModelVal, codexModelOpts }
    `)
    assert.ok(uiCheck.claudePerms.includes('full'), `Claude offers full access when locally allowed: ${JSON.stringify(uiCheck)}`)
    assert.ok(!uiCheck.codexPerms.includes('full'), 'Codex hides full access when locally disallowed')
    assert.equal(uiCheck.codexModelVal, '', 'Switching agent resets Claude model choice')
    assert.ok(!uiCheck.codexModelOpts.includes('haiku'), 'Codex model list does not mix in Claude models')

    // 2. Settings > General renders separate per-agent default controls (Claude Code vs Codex).
    await win.eval(`location.hash = '#/projects/' + arg + '/settings/general'`, project)
    await win.waitFor(`return document.querySelectorAll('#projects .worker-agent').length >= 2`, 'per-agent project defaults rendered')
    const legends = await win.eval(`return [...document.querySelectorAll('#projects .worker-agent legend')].map(l => l.textContent)`)
    assert.ok(legends.includes('Claude Code') && legends.includes('Codex'), JSON.stringify(legends))

    // 3. Task detail renders launchDetails including observed source tag.
    await win.eval(`location.hash = '#/projects/' + arg.project + '/tasks/' + arg.task`, { project, task: doneTask.id })
    await win.waitFor(`return document.querySelector('.worker-launch') !== null`, 'launch details rendered')
    const launchText = await win.eval(`return document.querySelector('.worker-launch').textContent`)
    assert.match(launchText, /haiku/)
    assert.match(launchText, /Ask/)
    assert.match(launchText, /observed|reported/i)

    // 4. Workflow v2 import with permission:'full' shows pre-import disclosure BEFORE calling POST /api/workflows/import.
    await win.eval(`location.hash = '#/projects/' + arg + '/flows'`, project)
    await win.waitFor(`return document.querySelector('#flow-list input[type=file]') !== null`, 'workflow importer rendered')
    const beforeImports = await win.eval(`return __harness.fetches.filter(f => f.path === '/api/workflows/import').length`)
    const v2Full = JSON.stringify({
      format: 'nightshift-workflow', version: 2, name: 'Full import test',
      definition: { steps: [{ id: 'impl', name: 'Implement', kind: 'agent', role: 'implement', agents: ['claude'], instruction: 'mode', command: 'true', settings: { model: 'haiku', permission: 'full', skills: ['computer-check'] } }] }
    })
    await win.eval(`
      const input = document.querySelector('#flow-list input[type=file]')
      input.files = [{ text: async () => arg }]
      input.dispatchEvent(new Event('change', { bubbles: true }))
    `, v2Full)
    await win.waitFor(`return document.querySelector('.import-preview') !== null`, 'pre-import disclosure preview shown')
    const midImports = await win.eval(`return __harness.fetches.filter(f => f.path === '/api/workflows/import').length`)
    assert.equal(midImports, beforeImports, 'Must disclose settings/full access BEFORE importing!')
    const previewText = await win.eval(`return document.querySelector('.import-preview').textContent`)
    assert.match(previewText, /Full access/i)
    assert.match(previewText, /haiku/)
    assert.match(previewText, /computer-check/)
    // Clicking Confirm imports as draft.
    await win.eval(`document.querySelector('.import-preview button.confirm-import').click()`)
    await win.waitFor(`return __harness.fetches.filter(f => f.path === '/api/workflows/import').length === arg + 1`, 'confirmed import posted', 10000, beforeImports)
  } finally {
    await browser.close()
    assert.equal((await executor.cli('concierge', 'full-access', 'codex', 'on')).code, 0)
    await until(async () => (await service.overview()).devices.find(d => d.id === device)?.agents.find(a => a.id === 'codex')?.fullAccess === true, 'codex fullAccess restored')
  }
})
