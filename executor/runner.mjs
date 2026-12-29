// One invocation of the fixed sequence: edit with Codex, run the test command, return the evidence.
import { join } from 'node:path'
import { CodexAppServer } from './codex.mjs'
import { checkpoint, continueWorktree, createWorktree } from './git.mjs'

const APPROVALS = {
  'item/commandExecution/requestApproval': 'command',
  'item/fileChange/requestApproval': 'file_change'
}
const STOP_STATUS = { cancel: 'cancelled' }
const STOP_REASON = {
  cancel: 'Cancelled by the owner',
  lease: 'Execution authority could not be confirmed before the lease deadline',
  revoked: 'The device was revoked',
  shutdown: 'The executor was stopped'
}
const TEXT_LIMIT = 4000
// What the owner approves must be shown whole. Anything larger is declined instead of shortened.
const APPROVAL_LIMIT = 64 * 1024
const OUTPUT_LIMIT = 20000
const STOP_GRACE_MS = 10000

const clip = (value, limit = TEXT_LIMIT) =>
  typeof value === 'string' && value.length > limit ? `${value.slice(0, limit)}…` : value
const tail = (value, limit) => value.length > limit ? `…${value.slice(-limit)}` : value

export class Runner {
  #codex
  #threadId
  #turnId
  #testProcess
  #turn = {}
  #approvals = new Map()
  #fileChanges = new Map()
  #stopReason = null
  #killTimer
  #worktree
  #summary = ''
  #usage = null

  constructor ({ journal, invocation, repository, home, authorized }) {
    this.journal = journal
    this.invocation = invocation
    this.repository = repository
    this.home = home
    this.authorized = authorized
  }

  get attempt () { return this.invocation.attempt }

  #emit (kind, data) {
    return this.journal.append(this.attempt, this.invocation.generation, kind, data)
  }

  #update (changes) { this.journal.update(this.attempt, changes) }

  /** Stop new privileged actions now. The run ends once Codex confirms or the grace period expires. */
  stop (reason) {
    if (this.#stopReason) return
    this.#stopReason = reason
    for (const [question, { id }] of this.#approvals) {
      this.#codex?.respond(id, { decision: 'decline' })
      this.#emit('approval_resolved', { question, applied: false })
    }
    this.#approvals.clear()
    if (this.#turnId && !this.#turn.settled) {
      this.#codex?.request('turn/interrupt', { threadId: this.#threadId, turnId: this.#turnId }).catch(() => {})
    }
    if (this.#testProcess) {
      this.#codex?.request('command/exec/terminate', { processId: this.#testProcess }).catch(() => {})
    }
    this.#killTimer = setTimeout(() => this.#codex?.close(), STOP_GRACE_MS)
  }

  answer ({ question, decision }) {
    const pending = this.#approvals.get(question)
    // A reply is valid only for the turn that asked, while this computer still holds authority.
    if (!pending || pending.turnId !== this.#turnId || this.#stopReason || !this.authorized()) {
      this.#emit('approval_resolved', { question, applied: false })
      return
    }
    this.#approvals.delete(question)
    this.#codex.respond(pending.id, { decision })
    this.#emit('approval_resolved', { question, applied: true })
  }

  async run () {
    let failure = null
    let test = null
    try {
      // Record the launch before anything starts, so a restart never launches it a second time.
      this.#update({ state: 'launched' })
      await this.#prepare()
      this.#assertContinuing()
      const turn = await this.#edit()
      if (turn.status !== 'completed') failure = turn
      this.#assertContinuing()
      if (!failure) test = await this.#test()
    } catch (error) {
      if (!this.#stopReason) failure = { status: this.#codex ? 'interrupted' : 'failed', reason: error.message }
    }
    clearTimeout(this.#killTimer)
    await this.#codex?.close()
    await this.#finish(failure, test)
  }

  #assertContinuing () {
    if (this.#stopReason || !this.authorized()) {
      this.#stopReason ??= 'lease'
      throw new Error('stopped')
    }
  }

  async #prepare () {
    const { command } = this.invocation
    const suffix = this.attempt.slice(-6).toLowerCase().replace(/[^a-z0-9]/g, 'x')
    const directory = join(this.home, 'worktrees', this.attempt)
    const earlier = command.continueFrom
    this.#worktree = earlier
      ? await continueWorktree({
        repository: this.repository.path,
        directory,
        branch: earlier.branch,
        baseCommit: earlier.baseCommit,
        previous: this.journal.invocation(earlier.attempt)?.worktree
      })
      : await createWorktree({
        repository: this.repository.path,
        directory,
        branch: `nightshift/task-${command.number}-${suffix}`,
        baseRef: command.baseRef
      })
    this.#update({ worktree: this.#worktree })
    this.#emit('started', {
      invocation: this.invocation.invocation,
      branch: this.#worktree.branch,
      baseCommit: this.#worktree.baseCommit,
      worktree: this.#worktree.directory
    })
  }

  async #edit () {
    const { command } = this.invocation
    const completed = new Promise(resolve => { this.#turn.resolve = resolve })
    this.#codex = new CodexAppServer({
      cwd: this.#worktree.directory,
      onNotification: (method, params) => this.#notification(method, params),
      onRequest: (id, method, params) => this.#request(id, method, params),
      onExit: reason => this.#settle({ status: 'interrupted', reason })
    })
    await this.#codex.initialize()
    const { thread } = await this.#codex.request('thread/start', {
      cwd: this.#worktree.directory,
      sandbox: 'workspace-write',
      approvalPolicy: 'untrusted',
      approvalsReviewer: 'user'
    })
    this.#threadId = thread.id
    this.#update({ threadId: thread.id })
    this.#assertContinuing()

    const prompt = `${command.instruction}\n\nThe repository is your current directory. ` +
      `After you finish, NightShift will run this check: ${command.testCommand}\nDo not commit.`
    const { turn } = await this.#codex.request('turn/start', {
      threadId: thread.id,
      input: [{ type: 'text', text: prompt, text_elements: [] }],
      ...(process.env.NIGHTSHIFT_CODEX_EFFORT ? { effort: process.env.NIGHTSHIFT_CODEX_EFFORT } : {}),
      ...(process.env.NIGHTSHIFT_CODEX_MODEL ? { model: process.env.NIGHTSHIFT_CODEX_MODEL } : {})
    })
    this.#turnId = turn.id
    this.#update({ turnId: turn.id })
    this.#emit('turn_started', { threadId: thread.id, turnId: turn.id })
    if (this.#turn.early?.id === turn.id) this.#settle(this.#turn.early.outcome)
    if (this.#stopReason) this.#codex.request('turn/interrupt', { threadId: thread.id, turnId: turn.id }).catch(() => {})
    return completed
  }

  #settle (outcome) {
    if (this.#turn.settled || !this.#turn.resolve) return
    this.#turn.settled = true
    this.#turn.resolve(outcome)
  }

  #notification (method, params) {
    if (params.threadId && params.threadId !== this.#threadId) return
    if (method === 'turn/completed') {
      const { id, status, error } = params.turn
      const outcome = { status: status === 'completed' ? 'completed' : status === 'failed' ? 'failed' : 'interrupted', reason: error?.message }
      // The completion can arrive before the turn/start response has been read.
      if (!this.#turnId) this.#turn.early = { id, outcome }
      else if (id === this.#turnId) this.#settle(outcome)
    } else if (method === 'item/started' && params.item?.type === 'fileChange') {
      this.#fileChanges.set(params.item.id, params.item.changes?.map(c => c.path) ?? [])
    } else if (method === 'item/completed') {
      this.#item(params.item)
    } else if (method === 'thread/tokenUsage/updated') {
      this.#usage = params.tokenUsage?.total ?? null
    }
  }

  /** Forward a filtered view of progress. Raw tool output stays on this computer. */
  #item (item) {
    if (item?.type === 'agentMessage' && item.text) {
      this.#summary = clip(item.text)
      this.#emit('progress', { type: 'message', text: this.#summary })
    } else if (item?.type === 'commandExecution') {
      this.#emit('progress', {
        type: 'command', text: clip(item.command, 1000), exitCode: item.exitCode ?? null, status: item.status
      })
    } else if (item?.type === 'fileChange') {
      this.#emit('progress', {
        type: 'file_change', status: item.status, text: (item.changes ?? []).map(c => c.path).join('\n')
      })
    }
  }

  #request (id, method, params) {
    const kind = APPROVALS[method]
    if (!kind) {
      this.#codex.refuse(id, 'NightShift does not support this request')
      this.#emit('progress', { type: 'blocked', text: `Refused an unsupported Codex request: ${method}` })
      return
    }
    if (this.#stopReason || !this.authorized() || params.threadId !== this.#threadId ||
        (this.#turnId && params.turnId !== this.#turnId)) {
      this.#codex.respond(id, { decision: 'decline' })
      return
    }
    this.#turnId ??= params.turnId
    const detail = {
      command: params.command ?? null,
      cwd: params.cwd ?? null,
      reason: params.reason ?? null,
      files: this.#fileChanges.get(params.itemId) ?? null,
      grantRoot: params.grantRoot ?? null,
      network: params.networkApprovalContext ?? null
    }
    if (JSON.stringify(detail).length > APPROVAL_LIMIT) {
      this.#codex.respond(id, { decision: 'decline' })
      this.#emit('progress', { type: 'blocked', text: 'Declined a request too large to show in full' })
      return
    }
    const question = `${params.turnId}:${id}`
    this.#approvals.set(question, { id, turnId: params.turnId })
    this.#emit('approval_requested', { question, revision: 1, kind, detail })
  }

  /** Run the owner's test command inside the Codex sandbox, without network access. */
  async #test () {
    const { testCommand } = this.invocation.command
    const timeoutMs = Number(process.env.NIGHTSHIFT_TEST_TIMEOUT_MS) || 10 * 60 * 1000
    const shell = process.platform === 'win32' ? ['cmd.exe', '/d', '/s', '/c'] : ['/bin/sh', '-c']
    this.#emit('test_started', { command: testCommand })
    this.#testProcess = `test-${this.attempt}`
    try {
      const result = await this.#codex.request('command/exec', {
        command: [...shell, testCommand],
        processId: this.#testProcess,
        cwd: this.#worktree.directory,
        timeoutMs,
        outputBytesCap: 1024 * 1024,
        sandboxPolicy: {
          type: 'workspaceWrite',
          writableRoots: [this.#worktree.directory],
          networkAccess: process.env.NIGHTSHIFT_TEST_NETWORK === '1',
          excludeTmpdirEnvVar: false,
          excludeSlashTmp: false
        }
      }, timeoutMs + 30000)
      const test = {
        command: testCommand,
        exitCode: result.exitCode,
        output: tail([result.stdout, result.stderr].filter(Boolean).join('\n'), OUTPUT_LIMIT)
      }
      this.#emit('test_finished', test)
      return test
    } finally {
      this.#testProcess = null
    }
  }

  async #finish (failure, test) {
    let status, reason
    if (this.#stopReason) {
      status = STOP_STATUS[this.#stopReason] ?? 'interrupted'
      reason = STOP_REASON[this.#stopReason]
    } else if (failure) {
      status = failure.status
      reason = failure.reason ?? 'Codex did not complete the turn'
    } else if (test.exitCode === 0) {
      status = 'succeeded'
      reason = null
    } else {
      status = 'failed'
      reason = `The test command exited with code ${test.exitCode}`
    }

    let changes = {}
    if (this.#worktree) {
      try {
        changes = await checkpoint(this.#worktree, `NightShift task ${this.invocation.command.number}: ${status}`)
      } catch (error) {
        reason = [reason, `Could not checkpoint the worktree: ${error.message}`].filter(Boolean).join('. ')
        if (status === 'succeeded') status = 'failed'
      }
    }
    this.#emit('finished', {
      status,
      reason,
      invocation: this.invocation.invocation,
      branch: this.#worktree?.branch ?? null,
      baseCommit: this.#worktree?.baseCommit ?? null,
      worktree: this.#worktree?.directory ?? null,
      summary: this.#summary,
      test,
      usage: this.#usage,
      ...changes
    })
    this.#update({ state: 'finished' })
  }
}

/** After a restart, preserve what a launched invocation left behind. It is never launched again. */
export async function recoverInvocation (journal, invocation) {
  const worktree = invocation.worktree
  let changes = {}
  let reason = 'The executor restarted during this run. It was not started again'
  if (worktree) {
    try {
      changes = await checkpoint(worktree, `NightShift task ${invocation.command.number}: recovered`)
    } catch (error) {
      reason += `. Could not checkpoint the worktree: ${error.message}`
    }
  }
  journal.append(invocation.attempt, invocation.generation, 'finished', {
    status: invocation.cancelRequested ? 'cancelled' : 'interrupted',
    reason,
    invocation: invocation.invocation,
    threadId: invocation.threadId ?? null,
    branch: worktree?.branch ?? null,
    baseCommit: worktree?.baseCommit ?? null,
    worktree: worktree?.directory ?? null,
    ...changes
  })
  journal.update(invocation.attempt, { state: 'finished' })
}
