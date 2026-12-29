// One invocation of the fixed sequence: edit with the chosen agent, run the test command, return the evidence.
import { join } from 'node:path'
import { AGENTS } from './agents/index.mjs'
import { runCheck } from './check.mjs'
import { checkpoint, continueWorktree, createWorktree } from './git.mjs'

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
  #session
  #check
  #approvals = new Map()
  #questions = 0
  #stopReason = null
  #killTimer
  #worktree
  #outcome = null

  constructor ({ journal, invocation, repository, home, authorized }) {
    this.journal = journal
    this.invocation = invocation
    this.repository = repository
    this.home = home
    this.authorized = authorized
  }

  get attempt () { return this.invocation.attempt }

  get #agent () { return this.invocation.command.agent ?? 'codex' }

  #emit (kind, data) {
    return this.journal.append(this.attempt, this.invocation.generation, kind, data)
  }

  #update (changes) { this.journal.update(this.attempt, changes) }

  /** Stop new privileged actions now. The run ends once the agent confirms or the grace period expires. */
  stop (reason) {
    if (this.#stopReason) return
    this.#stopReason = reason
    for (const [question, resolve] of this.#approvals) {
      resolve('decline')
      this.#emit('approval_resolved', { question, applied: false })
    }
    this.#approvals.clear()
    this.#session?.cancel()
    this.#check?.stop()
    this.#killTimer = setTimeout(() => this.#session?.close(), STOP_GRACE_MS)
  }

  answer ({ question, decision }) {
    const resolve = this.#approvals.get(question)
    // A reply is valid only while the question is open and this computer still holds authority.
    if (!resolve || this.#stopReason || !this.authorized()) {
      this.#emit('approval_resolved', { question, applied: false })
      return
    }
    this.#approvals.delete(question)
    resolve(decision)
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
      this.#outcome = await this.#edit()
      if (this.#outcome.status !== 'completed') failure = this.#outcome
      this.#assertContinuing()
      if (!failure) test = await this.#test()
    } catch (error) {
      if (!this.#stopReason) failure = { status: this.#session ? 'interrupted' : 'failed', reason: error.message }
    }
    clearTimeout(this.#killTimer)
    await this.#session?.close()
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
      agent: this.#agent,
      branch: this.#worktree.branch,
      baseCommit: this.#worktree.baseCommit,
      worktree: this.#worktree.directory
    })
  }

  async #edit () {
    const { command } = this.invocation
    this.#session = AGENTS[this.#agent].session({
      cwd: this.#worktree.directory,
      resume: command.continueFrom?.agent === this.#agent ? command.continueFrom.session : null,
      hooks: {
        started: (session, turn) => {
          this.#update({ threadId: session, turnId: turn })
          this.#emit('turn_started', { threadId: session, turnId: turn })
          if (this.#stopReason) this.#session.cancel()
        },
        progress: item => this.#progress(item),
        approve: (kind, detail) => this.#approve(kind, detail)
      }
    })
    const prompt = `${command.instruction}\n\nThe repository is your current directory. ` +
      `After you finish, NightShift will run this check: ${command.testCommand}\nDo not commit.`
    return this.#session.run(prompt)
  }

  /** Forward a filtered view of progress. Raw tool output stays on this computer. */
  #progress (item) {
    this.#emit('progress', { ...item, text: clip(item.text, item.type === 'command' ? 1000 : TEXT_LIMIT) })
  }

  #approve (kind, detail) {
    if (this.#stopReason || !this.authorized()) return Promise.resolve('decline')
    if (JSON.stringify(detail).length > APPROVAL_LIMIT) {
      this.#emit('progress', { type: 'blocked', text: 'Declined a request too large to show in full' })
      return Promise.resolve('decline')
    }
    const question = `${this.attempt}:${++this.#questions}`
    return new Promise(resolve => {
      this.#approvals.set(question, resolve)
      this.#emit('approval_requested', { question, revision: 1, kind, detail })
    })
  }

  /** Run the owner's test command in a sandbox, without network access by default. */
  async #test () {
    const { testCommand } = this.invocation.command
    this.#emit('test_started', { command: testCommand })
    this.#check = runCheck({
      command: testCommand,
      directory: this.#worktree.directory,
      timeoutMs: Number(process.env.NIGHTSHIFT_TEST_TIMEOUT_MS) || 10 * 60 * 1000,
      network: process.env.NIGHTSHIFT_TEST_NETWORK === '1'
    })
    try {
      const { exitCode, output } = await this.#check.promise
      const test = { command: testCommand, exitCode, output: tail(output, OUTPUT_LIMIT) }
      this.#emit('test_finished', test)
      return test
    } finally {
      this.#check = null
    }
  }

  async #finish (failure, test) {
    let status, reason
    if (this.#stopReason) {
      status = STOP_STATUS[this.#stopReason] ?? 'interrupted'
      reason = STOP_REASON[this.#stopReason]
    } else if (failure) {
      status = failure.status
      reason = failure.reason ?? `${AGENTS[this.#agent].name} did not complete the turn`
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
      agent: this.#agent,
      branch: this.#worktree?.branch ?? null,
      baseCommit: this.#worktree?.baseCommit ?? null,
      worktree: this.#worktree?.directory ?? null,
      summary: clip(this.#outcome?.summary ?? ''),
      test,
      usage: this.#outcome?.usage ?? null,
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
