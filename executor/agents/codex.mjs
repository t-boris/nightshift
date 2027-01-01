// Codex through its app-server (F25).
import { CodexAppServer } from '../codex.mjs'
import { codexPlanLimit } from './plan-limits.mjs'
import { managerAccess } from '../project-scope.mjs'

const APPROVALS = {
  'item/commandExecution/requestApproval': 'command',
  'item/fileChange/requestApproval': 'file_change'
}

const usageOf = total => total && {
  input: total.inputTokens - (total.cachedInputTokens ?? 0),
  cacheRead: total.cachedInputTokens ?? 0,
  cacheWrite: 0,
  output: total.outputTokens,
  reasoning: total.reasoningOutputTokens ?? 0,
  totalTokens: total.totalTokens
}

// How much Codex may do without the owner: what it asks about, and where it may write.
const PERMISSIONS = {
  ask: { approvalPolicy: 'untrusted', sandbox: 'workspace-write' },
  auto: { approvalPolicy: 'on-request', sandbox: 'workspace-write' },
  full: { approvalPolicy: 'never', sandbox: 'danger-full-access' }
}

function permissionFromCodex (approvalPolicy, sandbox) {
  const sandboxType = typeof sandbox === 'string' ? sandbox : sandbox?.type
  if (approvalPolicy === 'untrusted') return 'ask'
  if (approvalPolicy === 'on-request') return 'auto'
  if (approvalPolicy === 'never' && (sandboxType === 'dangerFullAccess' || sandboxType === 'danger-full-access')) return 'full'
  return null
}

export function createSession ({ cwd, resume, systemPrompt, model: chosen, permission = 'ask', skills = [], billingMethod, scope, hooks }) {
  let codex
  let threadId
  let turnId
  let usage = null
  let rateLimits = null
  // A resumed thread reports totals that include earlier attempts, so they are measured from where this one began.
  let before = null
  let requests = 0
  let model = null
  let summary = ''
  let settled = false
  let resolveTurn
  let early
  let cancelled = false
  const fileChanges = new Map()
  const settle = outcome => {
    if (settled || !resolveTurn) return
    settled = true
    resolveTurn(outcome)
  }

  function notification (method, params) {
    if (method === 'account/rateLimits/updated') rateLimits = params.rateLimits
    // Codex asks in a message of its own and keeps the turn open. The answer is steered into that turn.
    if (method === 'item/completed' && params.item?.delivery === 'async' && params.item.questions?.length &&
        params.threadId === threadId) {
      answer(params.item.questions, params.turnId).catch(error =>
        hooks.progress({ type: 'blocked', text: `The answer did not reach Codex: ${error.message}` }))
    }
    if (params.threadId && params.threadId !== threadId) return
    if (method === 'turn/completed') {
      const { id, status, error } = params.turn
      const outcome = {
        status: status === 'completed' ? 'completed' : status === 'failed' ? 'failed' : 'interrupted',
        reason: error?.message,
        planLimit: billingMethod === 'plan' ? codexPlanLimit(error, rateLimits) : null
      }
      // The completion can arrive before the turn/start response has been read.
      if (!turnId) early = { id, outcome }
      else if (id === turnId) settle(outcome)
    } else if (method === 'item/started' && params.item?.type === 'fileChange') {
      const paths = (params.item.changes ?? []).flatMap(c => [c.path, c.kind?.move_path]).filter(Boolean)
      fileChanges.set(params.item.id, [...new Set(paths)])
    } else if (method === 'item/completed') {
      const item = params.item
      if (item?.type === 'agentMessage' && item.text) {
        summary = item.text
        hooks.progress({ type: 'message', text: item.text })
      } else if (item?.type === 'commandExecution') {
        hooks.progress({
          type: 'command', text: item.command, exitCode: item.exitCode ?? null, status: item.status,
          output: item.aggregatedOutput ?? ''
        })
      } else if (item?.type === 'fileChange') {
        hooks.progress({
          type: 'file_change', status: item.status, text: (item.changes ?? []).map(c => c.path).join('\n'),
          output: (item.changes ?? []).map(c => c.diff).filter(Boolean).join('\n')
        })
      }
    } else if (method === 'thread/tokenUsage/updated') {
      const { total, last } = params.tokenUsage ?? {}
      if (!total || total.totalTokens === usage?.totalTokens) return
      before ??= Object.fromEntries(Object.entries(total).map(([key, value]) => [key, value - (last?.[key] ?? value)]))
      usage = total
      requests += 1
    }
  }

  async function answer (questions, asked) {
    const answers = await hooks.ask(questions.map((q, i) => ({
      id: String(i), header: '', question: q.title, options: (q.options ?? []).map(label => ({ label, description: '' }))
    })))
    const text = answers
      ? questions.map((q, i) => `${q.title}\nAnswer: ${answers[String(i)]}`).join('\n\n')
      : 'The owner did not answer. Continue with your best judgement or stop.'
    await codex.request('turn/steer', { threadId, expectedTurnId: asked, input: [{ type: 'text', text, text_elements: [] }] })
  }

  async function request (id, method, params) {
    if (scope && method === 'account/chatgptAuthTokens/refresh') {
      const refresh = new CodexAppServer({ cwd: scope.profile.directory, scope: scope.profile })
      try {
        await refresh.initialize()
        const { account } = await refresh.request('account/read', { refreshToken: true }, 8000)
        const login = account?.type === 'chatgpt' && managerAccess(scope.profile)
        if (!login) throw new Error('Sign in again')
        return codex.respond(id, login)
      } catch { return codex.refuse(id, 'Use Sign in to Codex again in the NightShift Mac app.') }
      finally { refresh.close() }
    }
    const kind = APPROVALS[method]
    if (!kind) {
      codex.refuse(id, 'NightShift does not support this request')
      hooks.progress({ type: 'blocked', text: `Refused an unsupported Codex request: ${method}` })
      return
    }
    if (params.threadId !== threadId || (turnId && params.turnId !== turnId)) {
      return codex.respond(id, { decision: 'decline' })
    }
    const decision = await hooks.approve(kind, {
      command: params.command ?? null,
      // FileChangeRequestApprovalParams omits cwd; anchor file changes to the session's worktree.
      cwd: kind === 'file_change' ? cwd : (params.cwd ?? null),
      reason: params.reason ?? null,
      files: fileChanges.get(params.itemId) ?? null,
      grantRoot: params.grantRoot ?? null,
      network: params.networkApprovalContext ?? null
    })
    codex.respond(id, { decision })
  }

  return {
    async say (text) {
      if (!codex || !turnId || settled) throw new Error('The agent has already finished')
      await codex.request('turn/steer', { threadId, expectedTurnId: turnId, input: [{ type: 'text', text, text_elements: [] }] })
    },
    async run (prompt) {
      const completed = new Promise(resolve => { resolveTurn = resolve })
      codex = new CodexAppServer({
        cwd,
        scope,
        args: billingMethod === 'plan' ? ['-c', 'model_provider="openai"'] : [],
        env: billingMethod === 'plan' ? Object.fromEntries(Object.entries(process.env).filter(([name]) =>
          !['OPENAI_API_KEY', 'OPENAI_BASE_URL', 'CODEX_API_KEY'].includes(name))) : process.env,
        onNotification: notification,
        onRequest: request,
        onExit: reason => settle({ status: 'interrupted', reason })
      })
      await codex.initialize({ experimental: Boolean(scope) })
      if (scope) {
        const login = managerAccess(scope.profile)
        if (!login) return { status: 'failed', reason: 'Codex needs to be signed in on this Mac. In the NightShift menu bar app, open Agents and choose Sign in to Codex.' }
        try { await codex.request('account/login/start', { type: 'chatgptAuthTokens', ...login }) }
        catch { return { status: 'failed', reason: 'Codex could not use the local sign-in. In NightShift, open Agents and choose Check sign-in or Sign in to Codex.' } }
      }
      if (billingMethod === 'plan' || billingMethod === 'api') {
        const { account } = await codex.request('account/read', { refreshToken: false })
        const expected = billingMethod === 'plan' ? 'chatgpt' : 'apiKey'
        if (account?.type !== expected) return { status: 'failed', reason: billingMethod === 'plan'
          ? 'Sign in to Codex with the ChatGPT plan configured for this computer'
          : 'Sign in to Codex with the API key configured for this computer' }
      }
      const requested = chosen || process.env.NIGHTSHIFT_CODEX_MODEL
      const policy = { cwd, ...PERMISSIONS[permission] ?? PERMISSIONS.ask, approvalsReviewer: 'user' }
      // The project process already lives in a macOS sandbox, which cannot be nested. Keep the chosen approval policy.
      if (scope) policy.sandbox = 'danger-full-access'
      if (requested) policy.model = requested
      let thread
      let threadInfo = null
      if (resume && !scope) {
        const resumed = await codex.request('thread/resume',
          systemPrompt ? { threadId: resume, ...policy, developerInstructions: systemPrompt } : { threadId: resume, ...policy }).catch(() => null)
        thread = resumed?.thread
        threadInfo = resumed
        model = resumed?.model
        if (!thread) hooks.progress({ type: 'blocked', text: 'The earlier Codex session could not be resumed. Starting a new one' })
      }
      if (!thread) {
        const started = await codex.request('thread/start', { ...policy, ...(systemPrompt && { developerInstructions: systemPrompt }), ...(scope && { ephemeral: true }) })
        if (scope && started.thread?.ephemeral !== true) throw new Error('Update Codex on this Mac to run a project-only manager')
        thread = started.thread
        threadInfo = started
        model = started.model
      }
      threadId = thread.id
      if (cancelled) return { status: 'interrupted', session: threadId, usage: null, summary }
      const { turn } = await codex.request('turn/start', {
        threadId,
        input: [{ type: 'text', text: prompt, text_elements: [] },
          // The skills the owner chose are named in the turn, so that Codex uses them.
          ...skills.map(({ name, path }) => ({ type: 'skill', name, path }))],
        ...(process.env.NIGHTSHIFT_CODEX_EFFORT ? { effort: process.env.NIGHTSHIFT_CODEX_EFFORT } : {}),
        ...(requested ? { model: requested } : {})
      })
      turnId = turn.id
      const reportedModel = typeof model === 'string' && model ? model : null
      const reportedPermission = permissionFromCodex(threadInfo?.approvalPolicy, threadInfo?.sandbox)
      // Prefer what Codex reported in thread/start over what was requested.
      const used = reportedModel ?? requested ?? null
      hooks.started(threadId, turnId, {
        model: used,
        permission: reportedPermission ?? permission,
        skills: skills.map(s => s.name),
        source: {
          model: reportedModel ? 'agent' : (requested ? 'requested' : 'default'),
          permission: reportedPermission ? 'agent' : 'requested',
          skills: skills.length ? 'requested' : 'default'
        }
      })
      if (early?.id === turnId) settle(early.outcome)
      if (cancelled) codex.request('turn/interrupt', { threadId, turnId }).catch(() => {})
      const outcome = await completed
      const own = usage && Object.fromEntries(Object.entries(usage).map(([key, value]) => [key, value - (before[key] ?? 0)]))
      const counted = own && usageOf(own)
      const byModel = counted && used
        ? { models: [used], byModel: { [used]: { input: counted.input, cacheRead: counted.cacheRead, cacheWrite: 0, output: counted.output } } }
        : {}
      return { ...outcome, session: threadId, usage: counted && { ...counted, requests, ...byModel }, summary }
    },
    cancel () {
      cancelled = true
      if (turnId && !settled) codex.request('turn/interrupt', { threadId, turnId }).catch(() => {})
    },
    close: () => codex?.close()
  }
}
