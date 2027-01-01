// One invocation of the fixed sequence: edit with the chosen agent, run the test command, return the evidence.
import { callDirectory } from './callfiles.mjs'
import { fixedRules } from '../shared/roles.mjs'
import { CALL_PROMPT, fullAccessAllowed, MANAGER_PROMPT, PROMPT } from './concierge.mjs'
import { chosen as chosenSkills, claudePlugin, lendToCodex } from './skills.mjs'
import { record } from './live.mjs'
import { projectDirectory, projectReadiness } from './workspace.mjs'
import { projectCodexLaunch } from './project-scope.mjs'
import { lstatSync, readlinkSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, parse, resolve, sep } from 'node:path'
import { AGENTS } from './agents/index.mjs'
import { runCheck } from './check.mjs'
import { OutputRedactor, REMOVED } from './output-redaction.mjs'
import { readChecks, rerunFailed } from './ci.mjs'
import {
  checkpoint, continueWorktree, createDetached, createWorktree, integrate, mergeBase, publishFile, push, removeWorktree,
  snapshot
} from './git.mjs'

const STOP_STATUS = { cancel: 'cancelled' }
const STOP_REASON = {
  cancel: 'Cancelled by the owner',
  lease: 'Execution authority could not be confirmed before the lease deadline',
  revoked: 'The device was revoked',
  shutdown: 'The executor was stopped',
  budget: 'Stopped by the time limit of a budget'
}
const TEXT_LIMIT = 4000
// What an agent said or saw in one step. Longer ones keep their beginning and end.
const STEP_LIMIT = 64 * 1024
// What the owner approves must be shown whole. Anything larger is declined instead of shortened.
const APPROVAL_LIMIT = 64 * 1024
const OUTPUT_LIMIT = 20000
const STOP_GRACE_MS = 10000

const clip = (value, limit = TEXT_LIMIT) =>
  typeof value === 'string' && value.length > limit ? `${value.slice(0, limit)}…` : value
const tail = (value, limit) => value.length > limit ? `…${value.slice(-limit)}` : value
const ends = value => value.length > STEP_LIMIT
  ? `${value.slice(0, STEP_LIMIT / 2)}\n… ${value.length - STEP_LIMIT} characters left out …\n${value.slice(-STEP_LIMIT / 2)}`
  : value

/**
 * Resolve every file path on disk in POSIX component order (never collapsing `symlink/..` lexically)
 * and confirm it stays strictly inside `rootDir` without crossing outside through any symlink.
 */
function pathsRealInside (rootDir, files) {
  if (typeof rootDir !== 'string' || !isAbsolute(rootDir)) return false
  let rootReal
  try { rootReal = realpathSync(rootDir) } catch { return false }
  const insideRoot = p => p === rootReal || p.startsWith(rootReal + sep)
  for (const candidate of files) {
    if (typeof candidate !== 'string' || !candidate || candidate.includes('\\') || candidate.includes('\0')) return false
    let built, rest
    if (isAbsolute(candidate)) {
      const parsedStart = parse(candidate)
      built = parsedStart.root
      rest = candidate.slice(parsedStart.root.length).split(sep).filter(Boolean)
    } else {
      built = rootReal
      rest = candidate.split(sep).filter(Boolean)
    }
    let links = 0
    let fromSymlinkInRoot = false
    while (rest.length) {
      const part = rest.shift()
      if (part === '.') continue
      if (part === '..') {
        built = dirname(built)
        if (fromSymlinkInRoot && !insideRoot(built)) return false
        continue
      }
      const next = join(built, part)
      let stat
      try { stat = lstatSync(next) } catch (error) {
        if (error.code === 'ENOENT') { built = next; continue }
        return false
      }
      if (stat.isSymbolicLink()) {
        if (++links > 40) return false
        const target = readlinkSync(next)
        const wasInside = insideRoot(built)
        if (wasInside) fromSymlinkInRoot = true
        if (isAbsolute(target)) {
          // An absolute symlink inside the worktree must point inside the real worktree.
          if (wasInside && !insideRoot(resolve(target)) && !resolve(target).startsWith(resolve(rootDir) + sep) && resolve(target) !== resolve(rootDir)) {
            return false
          }
          const parsed = parse(target)
          built = parsed.root
          rest = [...target.slice(parsed.root.length).split(sep).filter(Boolean), ...rest]
        } else {
          rest = [...target.split(sep).filter(Boolean), ...rest]
        }
      } else {
        built = next
      }
    }
    if (!built.startsWith(rootReal + sep)) return false
  }
  return true
}

export class Runner {
  #session
  #check
  #approvals = new Map()
  #questions = 0
  #stopReason = null
  #killTimer
  #worktree
  #outcome = null
  #redactor

  constructor ({ journal, invocation, repository, home, authorized }) {
    this.journal = journal
    this.invocation = invocation
    this.repository = repository
    this.home = home
    this.authorized = authorized
    this.#redactor = new OutputRedactor({ files: invocation.command.outputPolicy?.secretFiles })
  }

  get attempt () { return this.invocation.attempt }

  get #agent () { return this.invocation.command.agent ?? 'codex' }

  #emit (kind, data) {
    if (kind === 'test_started') data = { ...data, command: this.#redactor.text(data.command) }
    if (kind === 'said') data = { ...data, text: this.#redactor.text(data.text) }
    if (kind === 'finished') {
      data = { ...data, reason: this.#redactor.text(data.reason), summary: this.#redactor.text(data.summary),
        ...(typeof data.diff === 'string' && { diff: this.#redactor.text(data.diff) }) }
    }
    record(this.home, this.attempt, kind, data)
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

  /** The owner's word to the working agent. */
  say (text) {
    if (this.#stopReason || !this.authorized()) return
    if (!this.#session?.say) {
      return this.#emit('progress', { type: 'blocked', text: 'This agent cannot be spoken to while it works' })
    }
    this.#emit('said', { text })
    Promise.resolve(this.#session.say(text))
      .catch(error => this.#emit('progress', { type: 'blocked', text: `The message did not reach the agent: ${error.message}` }))
  }

  answer ({ question, decision, answers }) {
    const resolve = this.#approvals.get(question)
    // A reply is valid only while the question is open and this computer still holds authority.
    if (!resolve || this.#stopReason || !this.authorized()) {
      this.#emit('approval_resolved', { question, applied: false })
      return
    }
    this.#approvals.delete(question)
    resolve(decision, answers)
    this.#emit('approval_resolved', { question, applied: true })
  }

  async run () {
    let failure = null
    let test = null
    let done = {}
    const { maxSeconds } = this.invocation.command
    const budgetTimer = maxSeconds ? setTimeout(() => this.stop('budget'), maxSeconds * 1000) : null
    try {
      // Record the launch before anything starts, so a restart never launches it a second time.
      this.#update({ state: 'launched' })
      const ALLOWED_MODES = ['change', 'investigate', 'check', 'refresh', 'merge', 'decision', 'ci', 'concierge']
      if (!ALLOWED_MODES.includes(this.#mode)) {
        throw new Error(`Unsupported execution mode: ${this.#mode}`)
      }
      if (this.#mode === 'merge' || this.#mode === 'decision') {
        done = await this.#publish()
      } else if (this.#mode === 'ci') {
        done = await this.#readCi()
      } else if (this.#mode === 'concierge') {
        // No branch and no worktree: it works on the computer, in its own directory.
        this.#emit('started', { invocation: this.invocation.invocation, agent: this.#agent })
        this.#outcome = await this.#edit()
        if (this.#outcome.status !== 'completed') failure = this.#outcome
      } else {
        await this.#prepare()
        this.#assertContinuing()
        if (this.#mode === 'change' || this.#mode === 'investigate') {
          this.#outcome = await this.#edit()
          if (this.#outcome.status !== 'completed') failure = this.#outcome
          this.#assertContinuing()
          // A stage ended: keep what the agent produced before the check can disturb anything.
          if (!failure && !this.#isDetached()) await this.#checkpoint()
        }
        if (!failure && this.invocation.command.testCommand) test = await this.#test()
      }
    } catch (error) {
      if (!this.#stopReason) failure = { status: this.#session ? 'interrupted' : 'failed', reason: error.message }
    }
    clearTimeout(this.#killTimer)
    clearTimeout(budgetTimer)
    await this.#session?.close()
    await this.#finish(failure, test, done)
  }

  get #mode () { return this.invocation.command.mode ?? 'change' }

  #isDetached () {
    return this.#mode === 'check' || (this.#mode === 'investigate' && this.invocation.command.reviewReadOnly === true)
  }

  /** Merge a reviewed revision or write an accepted decision, after a last look at this computer's authority. */
  async #publish () {
    const { command } = this.invocation
    const into = this.repository.branch
    this.#emit('started', { invocation: this.invocation.invocation, agent: null })
    this.#assertContinuing()
    const { ci } = this.repository
    if (this.#mode === 'merge' && ci) {
      // Asked again here: a check may have changed since the site last heard.
      const now = await readChecks(ci, command.head)
      if (!now.ok) {
        throw new Error(`Required CI checks have not passed: ${now.checks.filter(c => c.state !== 'passed')
          .map(c => `${c.name} is ${c.state}`).join(', ')}`)
      }
      this.#assertContinuing()
    }
    const commit = this.#mode === 'merge'
      ? await integrate(this.repository.path, { into, ...command })
      : await publishFile(this.repository.path,
        { into, path: command.path, content: command.content, message: `Record a decision\n\n${command.instruction}\n` })
    const pushed = await this.#push(commit, `refs/heads/${into}`)
    return { integratedCommit: commit, ...(pushed ? { pushed } : {}) }
  }

  /** Report the required checks of one revision, first starting failed runs again when asked and allowed. */
  async #readCi () {
    const { command } = this.invocation
    const { ci } = this.repository
    this.#emit('started', { invocation: this.invocation.invocation, agent: null })
    this.#assertContinuing()
    if (!ci) throw new Error('This computer has no CI checks configured for the folder')
    if (command.rerun && !ci.rerun) throw new Error('This computer only allows CI to be read')
    const restarted = command.rerun ? await rerunFailed(ci, command.head) : undefined
    return { ci: { ...await readChecks(ci, command.head), ...(restarted === undefined ? {} : { restarted }) } }
  }

  /** Send a commit to the destination the owner authorized. Lost authority prevents the write. */
  async #push (commit, ref) {
    if (!this.repository.push || ['revoked', 'lease'].includes(this.#stopReason)) return null
    return push(this.repository.path, this.repository.push, commit, ref)
  }

  /** Commit the current state on the task branch and send it where allowed. */
  async #checkpoint () {
    const changes = await checkpoint(this.#worktree, `NightShift task ${this.invocation.command.number}: checkpoint`)
    const pushed = await this.#push(changes.headCommit, `refs/heads/${this.#worktree.branch}`)
    this.#emit('checkpoint', { commit: changes.headCommit, ...(pushed ? { pushed } : {}) })
  }

  /** During a long edit, save the files at an interval without touching the branch the agent works on. */
  #startCheckpoints () {
    const every = Number(process.env.NIGHTSHIFT_CHECKPOINT_SECONDS || 300) * 1000
    const ref = `refs/nightshift/checkpoints/${this.attempt}`
    let previous = null
    let saving = null
    const timer = setInterval(() => {
      if (saving || this.#stopReason) return
      saving = (async () => {
        const commit = await snapshot(this.#worktree, ref, previous)
        if (!commit) return
        previous = commit
        const pushed = await this.#push(commit, ref)
        this.#emit('checkpoint', { commit, ref, ...(pushed ? { pushed } : {}) })
      })().catch(error => this.#emit('progress', { type: 'blocked', text: `Checkpoint failed: ${error.message}` }))
        .finally(() => { saving = null })
    }, every)
    return async () => {
      clearInterval(timer)
      await saving
    }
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
    this.#worktree = this.#isDetached()
      ? await createDetached({ repository: this.repository.path, directory, revision: command.baseRef })
      : earlier
      ? await continueWorktree({
        repository: this.repository.path,
        directory,
        branch: earlier.branch,
        baseCommit: earlier.baseCommit,
        transferredHead: earlier.transferredHead,
        previous: this.journal.invocation(earlier.attempt)?.worktree
      })
      : await createWorktree({
        repository: this.repository.path,
        directory,
        branch: `nightshift/task-${command.number}-${suffix}`,
        baseRef: command.baseRef
      })
    if (this.#mode === 'refresh') {
      // The change is now measured against the new base.
      this.#worktree = { ...this.#worktree, baseCommit: await mergeBase(this.#worktree, this.repository.branch) }
    }
    this.#redactor.open(this.#worktree.directory)
    this.#update({ worktree: this.#worktree })
    this.#emit('started', {
      invocation: this.invocation.invocation,
      agent: this.#mode === 'change' || this.#mode === 'investigate' ? this.#agent : null,
      branch: this.#worktree.branch,
      baseCommit: this.#worktree.baseCommit,
      worktree: this.#worktree.directory
    })
  }

  /** The mode asked for, as far as this computer allows it. A step that is not the work of an agent always asks. */
  #permission () {
    const { mode, permission } = this.invocation.command
    if (!['concierge', 'change', 'investigate'].includes(mode) || !permission) return 'ask'
    if (permission === 'full' && !fullAccessAllowed(this.home, this.#agent)) {
      this.#emit('progress', { type: 'blocked', text: 'Full access is not allowed on this computer for this agent. Asking instead' })
      return 'ask'
    }
    return permission
  }

  async #edit () {
    const { command } = this.invocation
    const concierge = this.#mode === 'concierge'
    // A project's manager works in the folder of its project, any other concierge in its own directory.
    const cwd = concierge
      ? (command.call ? callDirectory(this.home, command.call, this.repository.path) : command.manager?.folder ? projectDirectory(this.home, command.manager.folder) : this.repository.path)
      : this.#worktree.directory
    this.#redactor.open(cwd)
    if (command.manager && this.invocation.generation === 1) this.#progress({ type: 'message', text: projectReadiness(cwd) })
    if (command.manager?.projectOnly && this.#agent !== 'codex') throw new Error('Project-only access requires Codex')
    const scope = command.manager?.projectOnly ? projectCodexLaunch(cwd, { executorHome: this.home, readOnly: this.invocation.generation === 1 }) : null
    const { skills, missing } = command.skills?.length ? await chosenSkills(this.#agent, command.skills) : { skills: [], missing: [] }
    if ((!concierge || command.workerSettings?.skills?.length) && missing.length) throw new Error(`Skills no longer available: ${missing.join(', ')}`)
    this.#assertContinuing()
    for (const name of missing) this.#emit('progress', { type: 'blocked', text: `The skill ${name} is not available on this computer` })
    const permission = this.#permission()
    if ((!concierge || command.agentRole) && command.workerSettings?.permission === 'full' && permission !== 'full') {
      throw new Error('Full access is no longer allowed on this computer')
    }
    // Derive fixed-rule purpose from actual execution context, never trusting a role's starter name.
    const rolePurpose = command.manager ? 'manager'
      : command.call ? 'call'
        : concierge ? 'concierge'
          : command.agentRole?.purpose === 'reviewer' ? 'reviewer' : 'worker'
    this.#session = AGENTS[this.#agent].session({
      scope,
      systemPrompt: command.agentRole
        ? [typeof command.agentRole.prompt === 'string' ? command.agentRole.prompt : '', fixedRules(rolePurpose)].filter(Boolean).join('\n\n')
        : null,
      model: command.model,
      permission,
      billingMethod: command.billingMethod,
      // Claude Code is given a folder with the chosen skills; Codex finds them in its working folder and is told their names.
      ...(this.#agent === 'codex' ? { skills: scope ? [] : concierge ? lendToCodex(cwd, skills) : skills } : {}),
      skillNames: scope ? [] : skills.map(s => s.name),
      ...(skills.length && this.#agent === 'claude' ? { plugin: claudePlugin(this.home, skills) } : {}),
      cwd,
      resume: !scope && command.continueFrom?.agent === this.#agent ? command.continueFrom.session : null,
      hooks: {
        started: (session, turn, launch) => {
          this.#update({ threadId: session, turnId: turn })
          this.#emit('turn_started', { threadId: session, turnId: turn, launch })
          if (this.#stopReason) this.#session.cancel()
        },
        progress: item => this.#progress(item),
        approve: (kind, detail) => this.#approve(kind, detail, cwd),
        ask: questions => this.#approve('question', { questions }, cwd)
      }
    })
    const task = `${command.instruction}\n\nThe repository is your current directory. ` +
      'If you cannot continue without a decision of the owner, ask with your question tool and wait. ' + (command.testCommand
      ? `After you finish, NightShift will run this check: ${command.testCommand}\nDo not commit.`
      : 'This is an investigation: answer the question and do not change files unless asked.\nDo not commit.')
    // A continued conversation already knows who it is.
    const resumed = command.continueFrom?.agent === this.#agent && command.continueFrom.session
    const given = skills.length ? `\n\nSkills given to you: ${skills.map(s => s.name).join(', ')}. Use one whenever its description fits what is asked.` : ''
    const prompt = !concierge ? task + given : command.agentRole ? command.instruction + (resumed ? '' : given) : resumed ? command.instruction : `${command.call ? CALL_PROMPT : command.manager ? MANAGER_PROMPT : PROMPT}${given}\n\n${command.instruction}`
    const stopCheckpoints = concierge || this.#isDetached() ? async () => {} : this.#startCheckpoints()
    try {
      return await this.#session.run(scope && command.managerContext ? `${command.managerContext}\n\nCurrent request:\n${prompt}` : prompt)
    } finally {
      await stopCheckpoints()
    }
  }

  /** Everything the agent said and did goes to the site: the owner follows it there and keeps it for analysis. */
  #progress ({ output, ...item }) {
    const limit = item.type === 'message' ? STEP_LIMIT : item.type === 'command' ? 4000 : TEXT_LIMIT
    this.#emit('progress', { ...item, text: clip(this.#redactor.text(item.text), limit), ...(output ? { output: ends(this.#redactor.text(String(output))) } : {}) })
  }

  #approve (kind, detail, cwd) {
    const refused = kind === 'question' ? null : 'decline'
    if (this.#stopReason || !this.authorized()) return Promise.resolve(refused)
    let checked = detail
    if (kind === 'file_change' && Array.isArray(detail?.files) && detail.files.length &&
        !pathsRealInside(detail.cwd ?? cwd, detail.files)) {
      checked = { ...detail, outsideWorktree: true }
    }
    if (JSON.stringify(this.#redactor.detail(checked)) !== JSON.stringify(checked)) {
      this.#emit('progress', { type: 'blocked', text: 'Declined an approval containing information ' + REMOVED })
      return Promise.resolve(refused)
    }
    if (JSON.stringify(checked).length > APPROVAL_LIMIT) {
      this.#emit('progress', { type: 'blocked', text: 'Declined a request too large to show in full' })
      return Promise.resolve(refused)
    }
    const question = `${this.attempt}:${++this.#questions}`
    return new Promise(resolve => {
      // A request is settled by a decision, a question by the words given, or by nothing.
      this.#approvals.set(question, kind === 'question'
        ? (decision, answers) => resolve(decision === 'accept' ? answers ?? null : null)
        : resolve)
      this.#emit('approval_requested', { question, revision: 1, kind, detail: checked })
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
      const { exitCode, output, refused } = await this.#check.promise
      // `refused`: this computer could not make the sandbox, so the command did not run at all.
      const test = { command: this.#redactor.text(testCommand), exitCode,
        output: output.length >= 1024 * 1024 ? REMOVED : tail(this.#redactor.text(output), OUTPUT_LIMIT), ...(refused ? { refused: true } : {}) }
      this.#emit('test_finished', test)
      return test
    } finally {
      this.#check = null
    }
  }

  async #finish (failure, test, done) {
    let status, reason
    if (this.#stopReason) {
      status = STOP_STATUS[this.#stopReason] ?? 'interrupted'
      reason = STOP_REASON[this.#stopReason]
    } else if (failure) {
      status = failure.status
      reason = failure.reason ?? `${AGENTS[this.#agent].name} did not complete the turn`
    } else if (!test || test.exitCode === 0) {
      status = 'succeeded'
      reason = null
    } else {
      status = 'failed'
      reason = test.refused
        ? 'The test was not run: this computer cannot isolate it. The output of the test says what to install'
        : `The test command exited with code ${test.exitCode}`
    }

    let changes = {}
    if (this.#worktree && this.#isDetached()) {
      // A detached check or read-only review proves something about the exact checkpoint SHA and leaves nothing behind.
      changes = { headCommit: this.#worktree.baseCommit }
      await removeWorktree(this.#worktree).catch(() => {})
    } else if (this.#worktree) {
      try {
        changes = await checkpoint(this.#worktree, `NightShift task ${this.invocation.command.number}: ${status}`)
        const pushed = await this.#push(changes.headCommit, `refs/heads/${this.#worktree.branch}`)
        if (pushed) changes.pushed = pushed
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
      summary: clip(this.#redactor.text(this.#outcome?.summary ?? '')),
      test,
      usage: this.#outcome?.usage ?? null,
      ...(this.#outcome?.planLimit && { planLimit: this.#outcome.planLimit }),
      ...changes,
      ...done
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
  const redactor = new OutputRedactor({ files: invocation.command.outputPolicy?.secretFiles })
  if (worktree && !changes.worktreeRemoved) {
    try { redactor.open(worktree.directory) } catch {}
  }
  if (typeof changes.diff === 'string') changes.diff = redactor.text(changes.diff)
  journal.append(invocation.attempt, invocation.generation, 'finished', {
    status: invocation.cancelRequested ? 'cancelled' : 'interrupted',
    reason: redactor.text(reason),
    invocation: invocation.invocation,
    threadId: invocation.threadId ?? null,
    branch: worktree?.branch ?? null,
    baseCommit: worktree?.baseCommit ?? null,
    worktree: worktree?.directory ?? null,
    ...changes
  })
  journal.update(invocation.attempt, { state: 'finished' })
}
