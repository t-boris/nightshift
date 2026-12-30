// Local MCP server for an IDE (F16): `executor/cli.mjs mcp`. It submits and follows NightShift tasks with the
// same checks as the Cockpit. It offers no shell, no file access and no approvals.
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { callService, ServiceError } from './client.mjs'
import { describeFailure } from './outage.mjs'

const object = (properties, required = []) =>
  ({ type: 'object', properties, required, additionalProperties: false })
const string = description => ({ type: 'string', description })

const TOOLS = [
  {
    name: 'nightshift_workspace',
    description: 'The folders this computer permits, where each may send project material, and the agents available.',
    inputSchema: object({})
  },
  {
    name: 'nightshift_submit_task',
    description: 'Start a task: an agent edits an isolated worktree, then the test command is run. ' +
      'The owner approves the agent\'s actions in the Cockpit. Repeating a requestId returns the same task.',
    inputSchema: object({
      requestId: string('8 to 100 characters. Reuse it when retrying the same request.'),
      repositoryId: string('From nightshift_workspace'),
      instruction: string('What the agent should do'),
      testCommand: string('The check run after the edit, for example: npm test'),
      baseRef: string('Git revision to start from; defaults to HEAD'),
      agent: string('Agent id from nightshift_workspace; defaults to codex')
    }, ['repositoryId', 'instruction', 'testCommand'])
  },
  {
    name: 'nightshift_task',
    description: 'The state, history and result of one task.',
    inputSchema: object({ taskId: string('Task id') }, ['taskId'])
  },
  {
    name: 'nightshift_cancel_task',
    description: 'Ask to stop a task.',
    inputSchema: object({ taskId: string('Task id') }, ['taskId'])
  }
]

const TASK_ID = /^task_[A-Za-z0-9_-]+$/

async function call (pairing, name, args) {
  const site = (path, options = {}) =>
    callService(pairing.site, path, { method: 'GET', credential: pairing.credential, ...options })
  const tool = TOOLS.find(t => t.name === name)
  if (!tool) throw new Error(`Unsupported: NightShift has no tool "${name}"`)
  const unknown = Object.keys(args).find(key => !(key in tool.inputSchema.properties))
  if (unknown) throw new Error(`Unsupported argument: ${unknown}`)
  if ('taskId' in tool.inputSchema.properties && !TASK_ID.test(args.taskId ?? '')) throw new Error('A task id is required')

  if (name === 'nightshift_workspace') return site('/api/executor/workspace')
  if (name === 'nightshift_task') return site(`/api/executor/tasks/${args.taskId}`)
  if (name === 'nightshift_cancel_task') return site(`/api/executor/tasks/${args.taskId}/cancel`, { method: 'POST' })
  const { requestId = randomUUID(), ...body } = args
  const result = await site('/api/executor/tasks', { method: 'POST', body, headers: { 'idempotency-key': requestId } })
  return { ...result, requestId, cockpit: `${pairing.site}/#${result.id}` }
}

export function serveMcp (pairing, { input = process.stdin, output = process.stdout } = {}) {
  const send = message => output.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  const reply = (id, result) => send({ id, result })

  createInterface({ input }).on('line', async line => {
    let message
    try { message = JSON.parse(line) } catch { return send({ id: null, error: { code: -32700, message: 'Parse error' } }) }
    const { id, method, params = {} } = message
    if (id === undefined) return
    if (method === 'initialize') {
      return reply(id, {
        protocolVersion: params.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'nightshift', version: '0.1.0' }
      })
    }
    if (method === 'ping') return reply(id, {})
    if (method === 'tools/list') return reply(id, { tools: TOOLS })
    if (method !== 'tools/call') return send({ id, error: { code: -32601, message: `Unsupported method: ${method}` } })
    try {
      const result = await call(pairing, params.name, params.arguments ?? {})
      reply(id, { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] })
    } catch (error) {
      const text = error instanceof ServiceError && error.status < 500 ? error.message : describeFailure(error).text
      reply(id, { content: [{ type: 'text', text }], isError: true })
    }
  })
}
