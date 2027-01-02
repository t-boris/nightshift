#!/usr/bin/env node
// Native headless executor (F11). Runs on the owner's computer with the owner's installed tools.
import { fileURLToPath } from 'node:url'
import { execFile, spawn } from 'node:child_process'
import { hostname } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { assertSafeSite } from '../shared/protocol.mjs'
import { DEFAULT_DESTINATIONS } from '../shared/agents.mjs'
import { AGENTS } from './agents/index.mjs'
import { capabilities, probe } from './capabilities.mjs'
import { describeFailure } from './outage.mjs'
import { conciergeOn, desk, fullAccessAllowed, setConcierge, setFullAccess } from './concierge.mjs'
import * as live from './live.mjs'
import * as model from './model.mjs'
import * as recordings from './recordings.mjs'
import { callState } from './callwatch.mjs'
import { dictating, startDictation, stopDictation } from './dictation.mjs'
import { callService, ExecutorClient, pauseFile, repositoryId } from './client.mjs'
import { serveMcp } from './mcp.mjs'
import { git, gitAddress, inspectRepository, publishTaskBranch, removeWorktree } from './git.mjs'
import { githubRepository } from './ci.mjs'
import { measure } from './stats.mjs'
import { featureAvailable, unavailableWords } from './system.mjs'
import { readBuildInfo } from './build-info.mjs'
import { appDirectory, commitOf, installedDirectory, installService, lingerNote, lingering, removeService, restartService, serviceInstalled, servicePlan, serviceRunning, siteVersion, update } from './install.mjs'
import { acquireLock, ensureHome, readJson, runningPid, writeJson } from './state.mjs'
import { destinationsOf, exclude, reconcile, setWorkspace, workspaceOf } from './workspace.mjs'
import { managerAccess, managerCodexProfile, projectCodexAvailable } from './project-scope.mjs'
import { CodexAppServer, browserCodexLogin } from './codex.mjs'
import { siteApi, siteAuthPoll, siteAuthStart, siteSignOut, siteStatus } from './site-session.mjs'

const USAGE = `Usage: npm run executor -- <command>

  pair <site> [--name <device name>]          Sign in through the browser and pair this computer
  pair <site> <code> [--name <device name>]   Pair with a code from the Cockpit instead
  repo add <path> [--name <label>]            Permit a local Git repository
           [--allow <destination,...>]        Where its material may be sent (default: openai)
  repo allow <path> <destination,...>         Change that: openai, anthropic, github, google, local
  repo push <path> <remote> | off             Push task checkpoints and merges to this remote
  repo ci <path> <check,...> | off            Require these CI checks before a merge, read with your gh sign-in
      [--repo owner/name] [--allow-rerun]     The repository on GitHub, and leave to start failed runs again
  workspace set <folder> | off | show         The working folder: every Git repository in it is offered
  manager login [--device-auth]              Sign in to Codex for project managers on this Mac
  manager status                             Check whether local project managers can use Codex
  concierge on | off | status                 Allow or forbid the agent that looks after this computer
  concierge full-access <agent> on | off      Full access is on everywhere; turn it off to make an agent ask here
  concierge settings [json]                   Show or change the concierge's agent, models, modes and rules
  dictate start | stop | state                                 Speak into this computer's microphone and get text
  live list | overview | log | stop <attempt> | say <attempt> <text>  Follow the agents working now
  repo list                                   Show permitted repositories
  repo remove <path>                          Withdraw permission
  start                                       Run the executor in this terminal
  status [--json] [--tools]                   Show whether it is running and connected
  logs [--lines <1-400>]                      Show the tail of this computer's executor log
  agent list                                  Show installed agents and what they may do
  agent check <id>                            Check an agent's controls with two short real runs
  mcp                                         Serve the local MCP server for an IDE on stdio
  pause | resume                              Stop or allow new work. Running work continues
  stop                                        Stop the running executor
  record add <file> --space <title>           Transcribe an audio or video file into a discovery space
  record start --space <title> [--call]       Dictate, or with --call record a Zoom or Meet call too
      [--title <name>] [--consent]            A call needs --consent: everyone agreed to be recorded
  record stop | list [--json] | retry <id>    Stop recording, show what is kept, try again
  record spaces [--json]                      Show the discovery spaces
  record model <ggml file> [--vad <file>]     The local speech model to transcribe with
  version [--json]                            The version of this computer's NightShift and of the site's
  update                                      Move the copy the installer made to the version the site runs
  service install | uninstall | status | restart [--dry-run]
                                              Run the executor at login (macOS LaunchAgent, Linux user service)
  record watch [on|off]                       Ask on the site and in the menu whether to record when a call program holds the microphone
  record watch ignore <name> | --clear        Never take this program (part of its name) for a call
  record answer record | decline              Answer the question about a call, here instead of on the site
  record live [on|off]                        Show the words of a call on the site while it goes on
  record model download [--background]        Download the speech model NightShift recommends
  worktree list                               Show task worktrees kept on this computer
  limits [--slots <1-8>] [--hours <HH:MM-HH:MM>|always] [--agents <id,...>|any]
                                              What this computer may run, shown on the site too
  worktree remove <attempt> | --finished      Remove finished worktrees. Task branches stay
  worktree discard <attempt> --yes            Remove a finished worktree and delete its task branch
  unpair                                      Forget the pairing on this computer`

const home = ensureHome()
const files = {
  pairing: join(home, 'pairing.json'),
  repositories: join(home, 'repositories.json'),
  status: join(home, 'status.json'),
  pending: join(home, 'pending-pairing.json')
}

function option (args, name) {
  const at = args.indexOf(name)
  if (at < 0) return undefined
  const [, value] = args.splice(at, 2)
  return value
}

/** Task worktrees known to the journal. Only a finished one that still exists can be removed. */
function worktrees () {
  const journal = readJson(join(home, 'journal.json'), null)
  const invocations = Object.values(journal?.invocations ?? {}).filter(i => i.worktree)
  const latest = new Map(invocations.map(i => [i.worktree.directory, i]))
  return [...latest.values()].map(i => {
    const finished = live.read(home, i.attempt).findLast(step => step.kind === 'finished')?.data
    return {
      attempt: i.attempt,
      task: i.command.number,
      branch: i.worktree.branch,
      directory: i.worktree.directory,
      state: i.state,
      exists: existsSync(i.worktree.directory),
      repository: i.command.repository,
      headCommit: finished?.headCommit ?? null,
      worktree: i.worktree
    }
  })
}

/** What the package says about itself. A damaged file is reported, never hidden: the status must still answer. */
function packageBuild () {
  try {
    return readBuildInfo(appDirectory())
  } catch (error) {
    return { damaged: error.message }
  }
}

async function readStatus (withTools) {
  const pairing = readJson(files.pairing, null)
  const pid = runningPid(home)
  const status = readJson(files.status, {})
  const rawRepos = readJson(files.repositories, [])
  const repositories = await Promise.all(rawRepos.map(async repo => {
    const remote = await gitAddress(repo.path).catch(() => null)
    return { ...repo, gitAddress: remote || null, github: githubRepository(remote) }
  }))
  const managerSupported = projectCodexAvailable()
  const managerSignedIn = managerSupported ? Boolean(managerAccess(managerCodexProfile(home))) : null
  return {
    home,
    logPath: join(home, 'executor.log'),
    // The revision this package was built from (null for a checkout). The window and the menu bar show it.
    build: packageBuild(),
    running: pid,
    paired: pairing && { site: pairing.site, name: pairing.name, revoked: pairing.revoked === true },
    connected: Boolean(pid && status.connected),
    // Why it is not connected: the part that failed (the site, its database, a time limit).
    outage: pid && !status.connected ? status.outage ?? null : null,
    transport: pid ? status.transport ?? null : null,
    paused: existsSync(pauseFile(home)),
    active: pid ? status.active ?? null : null,
    managerSignedIn,
    recording: recordings.recording(home)?.title ?? null,
    watching: recordings.settings(home).watch === true && featureAvailable('call-notice'),
    call: callState(home),
    recordings: recordings.list(home).slice(-20).reverse()
      .map(({ id, title, state, erasure, note }) => ({ id, title, state, erasure, note })),
    speechModel: recordings.modelPath(home),
    modelSize: model.published().size,
    modelDownload: model.downloadState(home),
    repositories,
    workspace: workspaceOf(home).path,
    concierge: conciergeOn(home),
    worktrees: worktrees().map(({ worktree, ...rest }) => rest),
    ...(withTools ? { tools: await capabilities(home) } : {})
  }
}

function requirePairing () {
  const pairing = readJson(files.pairing, null)
  if (!pairing) throw new Error('Not paired. Run: npm run executor -- pair <site> <code>')
  if (pairing.revoked) throw new Error(`This device was revoked by ${pairing.site}. Pair again with a new code`)
  return pairing
}

/** One computer pairs with one site. A revoked pairing may be replaced for the same site. */
function assertCanPair (origin) {
  const existing = readJson(files.pairing, null)
  if (existing && existing.site !== origin) {
    throw new Error(`This computer is paired with ${existing.site}. Run unpair before pairing with another site`)
  }
  if (existing && !existing.revoked) throw new Error(`Already paired with ${existing.site}`)
}

const platform = () => `${process.platform} ${process.arch}, Node ${process.versions.node}`

function savePairing (site, name, { deviceId, credential }) {
  writeJson(files.pairing, { site, deviceId, credential, name })
  rmSync(files.pending, { force: true })
}

/** Ask the site for a pairing that a signed-in person approves in the browser. */
async function requestPairing (site, name) {
  const origin = assertSafeSite(site)
  assertCanPair(origin)
  const request = await callService(origin, '/api/executor/pair-requests', { body: { name, platform: platform() } })
  writeJson(files.pending, { site: origin, name, requestId: request.requestId, secret: request.secret })
  return request
}

/** Collect the credential if the request has been approved. */
async function claimPairing () {
  const pending = readJson(files.pending, null)
  if (!pending) throw new Error('No pairing is waiting. Start again')
  assertCanPair(pending.site)
  const result = await callService(pending.site, '/api/executor/pair-claim',
    { body: { requestId: pending.requestId, secret: pending.secret } })
  if (result.pending) return null
  savePairing(pending.site, pending.name, result)
  return pending
}

function openBrowser (url) {
  const [command, ...args] = process.platform === 'darwin'
    ? ['open']
    : process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler'] : ['xdg-open']
  // Headless computers have no browser; the address is printed either way.
  execFile(command, [...args, url], () => {})
}

const spacesFile = join(home, 'spaces.json')

/** A discovery space by its title or id. The last list is kept, so that recording works without the site. */
async function findSpace (wanted) {
  const pairing = requirePairing()
  let spaces
  try {
    ({ spaces } = await callService(pairing.site, '/api/executor/discoveries', { method: 'GET', credential: pairing.credential }))
    writeJson(spacesFile, spaces)
  } catch (error) {
    if (error.status) throw error
    spaces = readJson(spacesFile, [])
  }
  const found = spaces.filter(s => s.id === wanted || s.title.toLowerCase() === String(wanted ?? '').toLowerCase())
  if (found.length === 1) return found[0]
  const known = spaces.map(s => `"${s.title}"`).join(', ') || 'none yet. Create one on the site under Discovery'
  throw new Error(`${found.length ? 'Several spaces have this title, use its id' : 'Name a discovery space with --space'}. Spaces: ${known}`)
}

async function announce (id) {
  const pairing = requirePairing()
  await recordings.announce(home, id,
    (path, options) => callService(pairing.site, path, { credential: pairing.credential, ...options }))
}

const waits = () => runningPid(home)
  ? 'It is transcribed on this computer'
  : 'It waits: start the executor to transcribe it'

const commands = {
  async record ([action, ...args]) {
    const flag = text => { const at = args.indexOf(text); if (at >= 0) args.splice(at, 1); return at >= 0 }
    if (action === 'model' && args[0] === 'download') {
      if (flag('--background')) {
        const running = model.downloadState(home)
        if (running && !running.error) {
          throw new Error('The model is already being downloaded')
        }
        // Its own process, so that the app is free and may even be closed meanwhile.
        const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'record', 'model', 'download'],
          { detached: true, stdio: 'ignore' })
        model.noteDownload(home, child.pid)
        child.unref()
        return console.log('Downloading the speech model')
      }
      let shown = -1
      const path = await model.download(home, (received, total) => {
        const percent = Math.floor(received / total * 100)
        if (percent !== shown) console.log(`${(shown = percent)}%`)
      })
      return console.log(`Saved ${path}`)
    }
    if (action === 'answer') {
      const choice = args[0]
      if (!['record', 'decline'].includes(choice)) throw new Error(USAGE)
      const asking = callState(home)?.asking
      if (!asking) throw new Error('No call is being asked about on this computer')
      const pairing = requirePairing()
      await callService(pairing.site, `/api/executor/call-notices/${asking.id}/answer`,
        { method: 'POST', credential: pairing.credential, body: { action: choice } })
      return console.log(choice === 'record' ? 'Recording starts in a few seconds' : 'Not recording this call')
    }
    if (action === 'watch') {
      if (args[0] === 'ignore') {
        const list = recordings.settings(home).watchIgnore ?? []
        if (args[1] === '--clear') recordings.saveSettings(home, { watchIgnore: [] })
        else if (args[1]) recordings.saveSettings(home, { watchIgnore: [...new Set([...list, args[1]])] })
        return console.log(`Not taken for a call: ${(recordings.settings(home).watchIgnore ?? []).join(', ') || 'nothing of your own'}`)
      }
      const on = args[0] === 'on'
      // A system that cannot notice calls says so, and saves nothing: this is information, not a fault.
      if (!featureAvailable('call-notice')) {
        if (on) throw new Error(unavailableWords('call-notice'))
        if (args[0] !== 'off') return console.log(`${unavailableWords('call-notice')}. Nothing is watched here`)
      }
      if (!on && args[0] !== 'off') {
        const seen = callState(home)
        const lines = [`Noticing calls is ${recordings.settings(home).watch === true ? 'on' : 'off'}. Change it with: record watch on|off`]
        if (seen) {
          lines.push(`Microphone now: ${seen.seeing.map(p => `${p.name}${p.known ? '' : ' (not a known call program)'}`).join(', ') || 'no program'}`)
          if (seen.asking) lines.push(`Asking whether to record: ${seen.asking.apps.join(', ')}. Answer with: record answer record|decline`)
        }
        const ignored = recordings.settings(home).watchIgnore ?? []
        if (ignored.length) lines.push(`Never taken for a call: ${ignored.join(', ')}`)
        return console.log(lines.join('\n'))
      }
      recordings.saveSettings(home, { watch: on })
      return console.log(on
        ? 'On. When a call program holds your microphone, the site asks whether to record. Nothing is recorded before you say yes'
        : 'Off')
    }
    if (action === 'live') {
      const on = args[0] === 'on'
      if (!on && args[0] !== 'off') {
        return console.log(`Words of a call on the site while it goes on: ${recordings.settings(home).live === false ? 'off' : 'on'}. Change it with: record live on|off`)
      }
      recordings.saveSettings(home, { live: on })
      return console.log(on ? 'On' : 'Off. A call is transcribed after it ends')
    }
    if (action === 'model') {
      const vad = option(args, '--vad')
      if (!args[0] || !existsSync(args[0])) throw new Error('Give the path of a ggml model file')
      recordings.saveSettings(home, { model: resolve(args[0]), ...(vad ? { vad: resolve(vad) } : {}) })
      return console.log('Saved')
    }
    if (action === 'spaces') {
      const pairing = requirePairing()
      const { spaces } = await callService(pairing.site, '/api/executor/discoveries', { method: 'GET', credential: pairing.credential })
      writeJson(spacesFile, spaces)
      if (flag('--json')) return console.log(JSON.stringify(spaces))
      for (const s of spaces) console.log(`${s.id}\t${s.title}`)
      return
    }
    if (action === 'list') {
      const list = recordings.list(home).map(({ reported, ...r }) => r)
      if (flag('--json')) return console.log(JSON.stringify(list))
      if (!list.length) return console.log('No recordings')
      for (const r of list) console.log(`${r.id}\t${r.state}\tremoval ${r.erasure}\t${r.title}${r.note ? `\t${r.note}` : ''}`)
      return
    }
    if (action === 'stop') {
      const record = await recordings.stopCapture(home)
      await announce(record.id)
      return console.log(record.state === 'queued' ? `Stopped. ${waits()}` : record.note)
    }
    if (action === 'retry') {
      recordings.retry(home, args[0])
      return console.log(`Queued again. ${waits()}`)
    }
    const call = flag('--call')
    const consent = flag('--consent')
    const space = option(args, '--space')
    const title = option(args, '--title')
    if (action === 'add') {
      if (!args[0]) throw new Error(USAGE)
      const added = await recordings.addFile(home, args[0], await findSpace(space), title)
      await announce(added.id)
      return console.log(`Copied into NightShift. ${waits()}. Your own file stays where it is`)
    }
    if (action !== 'start') throw new Error(USAGE)
    if (!featureAvailable('call-capture')) {
      throw new Error(`${unavailableWords('call-capture')}. Add a recording file instead: record add <file> --space <title>`)
    }
    if (call && !consent) {
      throw new Error('Tell everyone in the call that it is recorded and transcribed. When they agree, add --consent')
    }
    await recordings.startCapture(home, await findSpace(space), { call, title })
    console.log(`Recording${call ? ' your microphone and the sound of this computer' : ''}. Stop with: record stop`)
  },

  async pair (args) {
    const name = option(args, '--name') ?? hostname()
    const flag = text => { const at = args.indexOf(text); if (at >= 0) args.splice(at, 1); return at >= 0 }
    const [json, start, finish, noOpen] = ['--json', '--start', '--finish', '--no-open'].map(flag)
    const [site, code] = args
    if (finish) {
      const paired = await claimPairing()
      return console.log(json ? JSON.stringify({ paired: Boolean(paired) }) : paired ? 'Paired' : 'Waiting for approval')
    }
    if (!site) throw new Error(USAGE)
    if (code) {
      const origin = assertSafeSite(site)
      assertCanPair(origin)
      savePairing(origin, name, await callService(origin, '/api/executor/pair', { body: { code, name, platform: platform() } }))
      return console.log(`Paired "${name}" with ${origin}`)
    }
    const request = await requestPairing(site, name)
    // The app shows the code and waits by itself.
    if (start) return console.log(JSON.stringify({ userCode: request.userCode, approveUrl: request.approveUrl }))
    console.log(`Approve this computer in your browser:\n  ${request.approveUrl}\nCheck that it shows the code ${request.userCode}`)
    if (!noOpen) openBrowser(request.approveUrl)
    const deadline = Date.now() + request.expiresSeconds * 1000
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 2000))
      const paired = await claimPairing()
      if (paired) return console.log(`Paired "${paired.name}" with ${paired.site}`)
    }
    throw new Error('The request expired without an approval')
  },

  async repo ([action, ...args]) {
    const repositories = readJson(files.repositories, [])
    if (action === 'list') {
      if (!repositories.length) return console.log('No permitted repositories')
      for (const r of repositories) console.log(`${r.name}\t${r.path}\tmay send to: ${r.destinations ? r.destinations.join(', ') || 'nowhere' : r.auto ? 'every ready agent' : DEFAULT_DESTINATIONS.join(', ')}`)
      return
    }
    if (action === 'push') {
      const [path, remote] = args
      if (!path || !remote) throw new Error(USAGE)
      const found = await inspectRepository(path)
      const known = repositories.find(r => r.path === found.path)
      if (!known) throw new Error('This folder is not permitted. Add it first')
      if (remote === 'off') delete known.push
      // The address is recorded, so that a remote of the same name pointing elsewhere is never written to.
      else known.push = { remote, url: await git(found.path, ['remote', 'get-url', '--push', remote]) }
      writeJson(files.repositories, repositories)
      return console.log(known.push ? `Pushes to ${remote} (${known.push.url})` : 'Nothing is pushed')
    }
    if (action === 'ci') {
      const rerun = args.includes('--allow-rerun')
      const rest = args.filter(a => a !== '--allow-rerun')
      const slug = option(rest, '--repo')
      const [path, list] = rest
      if (!path || !list) throw new Error(USAGE)
      const pairing = requirePairing()
      const found = await inspectRepository(path)
      const known = repositories.find(r => r.path === found.path)
      if (!known) throw new Error('This folder is not permitted. Add it first')
      const required = list === 'off' ? [] : list.split(',').map(n => n.trim()).filter(Boolean)
      if (!required.length) delete known.ci
      else {
        const repository = slug ?? githubRepository(known.push?.url)
        if (!known.push) throw new Error('CI sees only pushed commits. Turn on `repo push` for this folder first')
        if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? '')) throw new Error('Name the repository with --repo owner/name')
        known.ci = { repository, required, rerun }
      }
      await callService(pairing.site, '/api/executor/repositories', {
        credential: pairing.credential,
        body: {
          id: repositoryId(pairing.deviceId, found.path), name: known.name, path: known.path, defaultBranch: known.branch,
          destinations: destinationsOf(known, await capabilities(home)), ci: known.ci ?? null
        }
      })
      writeJson(files.repositories, repositories)
      return console.log(known.ci
        ? `A merge needs ${known.ci.required.join(', ')} on ${known.ci.repository}. The site may ${rerun ? 'read CI and start failed runs again' : 'only read CI'}`
        : 'No CI checks are required')
    }
    const name = option(args, '--name')
    const allow = option(args, '--allow') ?? (action === 'allow' ? args.splice(1, 1)[0] : undefined)
    if (!args[0] || !['add', 'remove', 'allow'].includes(action) || (action === 'allow' && allow === undefined)) {
      throw new Error(USAGE)
    }
    const destinations = allow === undefined ? undefined : allow.split(',').map(d => d.trim()).filter(Boolean)
    if (destinations?.some(d => !/^[a-z][a-z0-9-]{0,39}$/.test(d) || d === 'unknown')) {
      throw new Error('Destinations are names such as openai, anthropic, github, google or local')
    }
    const pairing = requirePairing()
    const found = await inspectRepository(args[0])
    const id = repositoryId(pairing.deviceId, found.path)
    const others = repositories.filter(r => r.path !== found.path)
    const known = repositories.find(r => r.path === found.path)
    if (action === 'allow' && !known) throw new Error('This folder is not permitted. Add it first')
    if (action !== 'remove') {
      const repository = {
        name: name ?? known?.name ?? basename(found.path),
        path: found.path,
        branch: found.branch,
        // Unset for a repository of the working folder, which then follows the ready agents.
        destinations: destinations ?? known?.destinations ?? (known?.auto ? undefined : DEFAULT_DESTINATIONS),
        ...(known?.auto ? { auto: true } : {}),
        ...(known?.push ? { push: known.push } : {}),
        ...(known?.ci ? { ci: known.ci } : {})
      }
      // Permit locally only what the service accepted.
      await callService(pairing.site, '/api/executor/repositories', {
        credential: pairing.credential,
        body: {
          id, name: repository.name, path: repository.path, defaultBranch: repository.branch,
          destinations: destinationsOf(repository, await capabilities(home)),
          gitAddress: await gitAddress(found.path),
          headCommit: await git(found.path, ['rev-parse', `refs/heads/${repository.branch}`]).catch(() => null)
        }
      })
      writeJson(files.repositories, [...others, repository])
      exclude(home, found.path, false)
      console.log(`Permitted ${found.path}. It may send to: ${repository.destinations?.join(', ') || 'every ready agent'}`)
    } else {
      if (known?.auto) exclude(home, found.path, true)
      writeJson(files.repositories, others)
      await callService(pairing.site, `/api/executor/repositories/${id}`, { method: 'DELETE', credential: pairing.credential })
      console.log(`Withdrew ${found.path}`)
    }
  },

  async concierge ([action = 'status', ...rest]) {
    if (action === 'status') return console.log(conciergeOn(home) ? 'The concierge is on' : 'The concierge is off')
    if (action === 'full-access') {
      const [agent, value] = rest
      if (!AGENTS[agent] || !['on', 'off'].includes(value)) throw new Error(USAGE)
      setFullAccess(home, agent, value === 'on')
      const pairing = readJson(files.pairing, null)
      if (pairing && !pairing.revoked) {
        const agents = (await capabilities(home)).map(({ command, controls, ...reported }) => reported)
        await callService(pairing.site, '/api/executor/agents', { method: 'PUT', credential: pairing.credential, body: { agents } })
      }
      return console.log(value === 'on'
        ? `${AGENTS[agent].name} may be given full access here again: any command, without asking`
        : `${AGENTS[agent].name} is no longer given full access here: it asks`)
    }
    if (action === 'settings') {
      const pairing = requirePairing()
      const [json] = rest
      const changes = json ? JSON.parse(json) : null
      const device = await callService(pairing.site, '/api/executor/limits', {
        method: changes ? 'PUT' : 'GET', credential: pairing.credential, ...(changes ? { body: changes } : {})
      })
      return console.log(JSON.stringify({
        settings: device.concierge_settings, rules: device.allow_rules, projects: device.projects ?? [],
        fullAccess: Object.keys(AGENTS).filter(a => fullAccessAllowed(home, a))
      }))
    }
    if (action !== 'on' && action !== 'off') throw new Error(USAGE)
    setConcierge(home, action === 'on')
    const pairing = readJson(files.pairing, null)
    if (pairing && !pairing.revoked) {
      const at = desk(home)
      const id = repositoryId(pairing.deviceId, at.path)
      const call = (route, options) => callService(pairing.site, route, { credential: pairing.credential, ...options })
      if (action === 'off') await call(`/api/executor/repositories/${id}`, { method: 'DELETE' })
      else {
        await call('/api/executor/repositories', {
          body: {
            id, name: at.name, path: at.path, defaultBranch: at.branch, kind: 'concierge',
            destinations: destinationsOf(at, await capabilities(home))
          }
        })
      }
    }
    console.log(action === 'on'
      ? 'The concierge is on. Anyone signed in to your NightShift account can now ask it to work on this computer'
      : 'The concierge is off')
  },

  // The words come out on the screen and nowhere else: nothing is queued or sent to the site.
  async dictate ([action]) {
    if (action === 'start') {
      if (!featureAvailable('dictation')) throw new Error(unavailableWords('dictation'))
      await startDictation(home)
      return console.log('Listening')
    }
    if (action === 'stop') return console.log(await stopDictation(home))
    if (action === 'state') return console.log(JSON.stringify({ listening: Boolean(dictating(home)) }))
    throw new Error(USAGE)
  },

  async live ([action = 'list', attempt, ...words]) {
    if (action === 'log') return console.log(JSON.stringify(live.read(home, String(attempt))))
    // What the menu app shows as a control centre: the measurements and every agent with its last lines.
    if (action === 'overview') {
      const agents = runningPid(home) ? readJson(files.status, {}).running ?? [] : []
      return console.log(JSON.stringify({ stats: await measure(home), agents: agents.map(a => ({ ...a, tail: live.tail(home, a.attempt) })) }))
    }
    if (action === 'say') {
      if (!runningPid(home)) throw new Error('The executor is not running')
      if (!attempt || !words.join(' ').trim()) throw new Error(USAGE)
      live.leave(home, attempt, { text: words.join(' ').trim() })
      return console.log('Sent to the agent')
    }
    if (action === 'stop') {
      if (!runningPid(home) || !attempt) throw new Error('No such agent is working')
      live.leave(home, attempt, { stop: true })
      return console.log('Stopping the agent')
    }
    if (action !== 'list') throw new Error(USAGE)
    console.log(JSON.stringify(runningPid(home) ? readJson(files.status, {}).running ?? [] : []))
  },

  async manager ([action, option]) {
    if (action === 'status' && !projectCodexAvailable()) return console.log(JSON.stringify({ supported: false, signedIn: false }))
    const profile = managerCodexProfile(home)
    if (action === 'status') {
      if (option === '--refresh') {
        const app = new CodexAppServer({ cwd: profile.directory, scope: profile })
        try {
          await app.initialize()
          const { account } = await app.request('account/read', { refreshToken: true }, 12_000)
          return console.log(JSON.stringify({ supported: true, signedIn: account?.type === 'chatgpt' && Boolean(managerAccess(profile)) }))
        } finally { app.close() }
      }
      return console.log(JSON.stringify({ supported: true, signedIn: Boolean(managerAccess(profile)) }))
    }
    if (action === 'open-login') {
      await browserCodexLogin(profile)
      return console.log('Codex is signed in on this Mac.')
    }
    if (action !== 'login') throw new Error('Use nightshift manager login or nightshift manager status')
    if (option && option.startsWith('-') && option !== '--device-auth') throw new Error('Use nightshift manager login [--device-auth]')
    await new Promise((resolve, reject) => {
      const child = spawn(profile.binary, [...profile.args, 'login', ...(option === '--device-auth' ? [option] : [])],
        { cwd: profile.directory, env: profile.env, stdio: 'inherit' })
      child.on('error', reject)
      child.on('exit', code => code === 0 ? resolve() : reject(new Error('Codex sign-in did not finish. See the message above.')))
    })
  },

  async workspace ([action, path]) {
    if (action === 'show') return console.log(workspaceOf(home).path ?? 'No working folder is set')
    if (action !== 'off' && (action !== 'set' || !path)) throw new Error(USAGE)
    const chosen = setWorkspace(home, action === 'off' ? null : path)
    // A running executor sends the changes itself. Otherwise they are sent now.
    const gone = await reconcile(home)
    const pairing = readJson(files.pairing, null)
    if (pairing && !pairing.revoked) {
      const agents = await capabilities(home)
      const call = (route, options) => callService(pairing.site, route, { credential: pairing.credential, ...options })
      for (const r of gone) await call(`/api/executor/repositories/${repositoryId(pairing.deviceId, r.path)}`, { method: 'DELETE' })
      for (const r of readJson(files.repositories, []).filter(r => r.auto)) {
        await call('/api/executor/repositories', {
          body: {
            id: repositoryId(pairing.deviceId, r.path), name: r.name, path: r.path, defaultBranch: r.branch,
            destinations: destinationsOf(r, agents), ci: r.ci ?? null
          }
        })
      }
    }
    console.log(chosen ? `Working folder: ${chosen}` : 'No working folder is set')
  },

  async start () {
    const pairing = requirePairing()
    const release = acquireLock(home)
    const client = new ExecutorClient({
      home, pairing, log: message => console.log(`${new Date().toLocaleTimeString()}  ${message}`)
    })
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => client.stop())
    console.log(`Executor running (process ${process.pid}), one slot. Press Ctrl+C to stop`)
    try {
      await client.run()
    } finally {
      release()
      console.log('Executor stopped')
    }
  },

  async logs (args) {
    const requested = Number(option(args, '--lines') ?? 80)
    const count = Number.isInteger(requested) ? Math.min(Math.max(requested, 1), 400) : 80
    const path = join(home, 'executor.log')
    if (!existsSync(path)) return console.log('No executor log recorded yet.')
    const raw = readFileSync(path, 'utf8')
    const tail = raw.slice(-32768).split(/\r?\n/).slice(-count).join('\n').trim()
    console.log(tail || 'No executor log recorded yet.')
  },

  async status (args) {
    const status = await readStatus(args.includes('--tools'))
    if (args.includes('--json')) return console.log(JSON.stringify(status))
    const { paired } = status
    console.log(`Executor:   ${status.running ? `running (process ${status.running})` : 'stopped'}`)
    console.log(`Paired:     ${paired ? `${paired.site}${paired.revoked ? ' (revoked)' : ''}` : 'no'}`)
    console.log(`Connected:  ${status.connected ? `yes (${status.transport === 'https' ? 'HTTPS requests' : 'WebSocket'})` : `no${status.outage ? `: ${status.outage.text}` : ''}`}`)
    console.log(`New work:   ${status.paused ? 'paused' : 'accepted'}`)
    console.log(`Active:     ${status.active ? `task ${status.active.task}` : 'none'}`)
    console.log(`Permitted:  ${status.repositories.map(r => r.path).join(', ') || 'nothing'}`)
    console.log(`Worktrees:  ${status.worktrees.filter(w => w.exists).length} kept`)
    for (const tool of status.tools ?? []) console.log(`${tool.name}: ${tool.available ? tool.version : tool.reason}`)
    console.log(`State:      ${home}`)
  },

  async agent ([action, id]) {
    if (action === 'check') {
      if (!AGENTS[id]) throw new Error(`Choose one of: ${Object.keys(AGENTS).join(', ')}`)
      const result = await probe(home, id, message => console.log(message))
      console.log(result.available ? `${result.name} is ready. ${result.limited ?? ''}` : `${result.name}: ${result.reason}`)
      if (!result.available) process.exitCode = 1
      return
    }
    if (action !== 'list') throw new Error(USAGE)
    for (const a of await capabilities(home)) {
      console.log(`${a.id}\t${a.available ? 'ready' : 'blocked'}\t${a.version ?? '-'}\tsends to ${a.destination}\t${a.reason ?? a.limited ?? ''}`)
    }
  },

  async limits (args) {
    const pairing = requirePairing()
    const json = args.includes('--json')
    const slots = option(args, '--slots')
    const hours = option(args, '--hours')
    const agents = option(args, '--agents')
    const changes = {}
    if (slots !== undefined) changes.slots = Number(slots)
    if (hours !== undefined) {
      const [from, to] = hours.split('-')
      changes.hours = hours === 'always' ? null : { from, to, zone: Intl.DateTimeFormat().resolvedOptions().timeZone }
    }
    if (agents !== undefined) changes.allowedAgents = agents === 'any' ? null : agents.split(',').filter(Boolean)
    const device = await callService(pairing.site, '/api/executor/limits', {
      method: Object.keys(changes).length ? 'PUT' : 'GET',
      credential: pairing.credential,
      ...(Object.keys(changes).length ? { body: changes } : {})
    })
    const limits = {
      slots: device.slots,
      load: device.load,
      hours: device.hours_from && { from: device.hours_from.slice(0, 5), to: device.hours_to.slice(0, 5), zone: device.hours_zone },
      allowedAgents: device.allowed_agents,
      pausedOnSite: device.paused
    }
    if (json) return console.log(JSON.stringify(limits))
    console.log(`Slots:   ${limits.load} of ${limits.slots} busy`)
    console.log(`Hours:   ${limits.hours ? `${limits.hours.from}-${limits.hours.to} ${limits.hours.zone}` : 'always'}`)
    console.log(`Agents:  ${limits.allowedAgents?.join(', ') ?? 'any'}`)
    if (limits.pausedOnSite) console.log('Paused on the site')
  },

  async mcp () {
    serveMcp(requirePairing())
  },

  async version (args) {
    const pairing = readJson(files.pairing, null)
    const directory = appDirectory()
    // A package carries the revision it was built from and is not asked anything else. A checkout asks Git.
    const built = readBuildInfo(directory)
    const here = built ? built.commit : await commitOf(directory)
    const dirty = built ? built.dirty : null
    const site = pairing ? await siteVersion(pairing.site).catch(() => null) : null
    const managed = directory === (existsSync(installedDirectory(home)) ? realpathSync(installedDirectory(home)) : null)
    // A build of uncommitted changes is never "the same" as a commit, even when its commit is the one the site runs.
    const known = site && here ? (site.commit ? site.commit === here : Boolean(site.revision && here.startsWith(site.revision))) : null
    const same = known === null ? null : known && !dirty
    if (args.includes('--json')) {
      return console.log(JSON.stringify({
        commit: here, dirty, source: built ? 'package' : here ? 'git' : null, installed: managed,
        site: site?.commit ?? null, siteRevision: site?.revision ?? null, sameAsSite: same
      }))
    }
    const where = built ? 'built into this app' : managed ? 'made by the installer' : directory
    console.log(`This computer: ${built?.label ?? here?.slice(0, 7) ?? 'not a Git checkout'} (${where})`)
    if (dirty) console.log('This app was built from a tree with changes that were not committed. It is not that commit')
    if (site) {
      console.log(`The site:      ${site.revision ?? site.commit?.slice(0, 7) ?? 'did not say'}${same ? ' - the same' : ''}`)
      if (!same) {
        console.log(built ? 'Install the app that was built from the revision the site runs'
          : managed ? 'Run `update` to move this computer to it' : 'This copy is not the installer\'s: update it with Git yourself')
      }
    }
  },

  async update () {
    const pairing = requirePairing()
    const directory = appDirectory()
    if (!existsSync(installedDirectory(home)) || directory !== realpathSync(installedDirectory(home))) {
      throw new Error(`This copy (${directory}) is not the one the installer made, so it is not moved. Update it with Git yourself`)
    }
    const { commit } = await siteVersion(pairing.site)
    const result = await update(directory, commit)
    if (!result.changed) return console.log(`Already at ${result.after.slice(0, 7)}, the version the site runs`)
    console.log(`Updated ${result.before.slice(0, 7)} -> ${result.after.slice(0, 7)}, the version the site runs`)
    const plan = servicePlan({ home, cli: join(directory, 'executor', 'cli.mjs') })
    if (serviceInstalled(plan)) {
      await restartService(plan)
      console.log('The service was restarted')
    } else if (runningPid(home)) console.log('The executor that runs now still has the old code. Stop it and start it again')
  },

  async service ([action, ...rest]) {
    const plan = servicePlan({ home, cli: join(appDirectory(), 'executor', 'cli.mjs') })
    if (!['install', 'uninstall', 'status', 'restart'].includes(action)) throw new Error(USAGE)
    if (rest.includes('--dry-run')) {
      console.log(`File: ${plan.file}\n\n${plan.content}`)
      for (const command of plan[action] ?? []) console.log(Array.isArray(command[0]) ? command.join(' ') : command.join(' '))
      return
    }
    if (action === 'status') {
      const running = await serviceRunning(plan)
      console.log(`${serviceInstalled(plan) ? 'Installed' : 'Not installed'}${serviceInstalled(plan) ? running ? ', running' : ', not running' : ''}. Log: ${plan.log}`)
      // On Linux a user service starts at boot only with lingering: say which it is.
      if (serviceInstalled(plan) && plan.linger) {
        const boot = await lingering(plan)
        console.log(boot === 'yes' ? 'Starts at boot (lingering is on)' : boot === 'no' ? `Starts when you log in, not at boot. To start it at boot too, run once: ${plan.linger.command}` : 'Whether it starts at boot could not be checked')
      }
      return
    }
    if (action === 'install') {
      requirePairing()
      if (rest.includes('--if-missing') && serviceInstalled(plan)) return console.log('The executor service is already installed')
      const installed = await installService(plan)
      console.log(`The executor now starts at login. File: ${plan.file}. Log: ${plan.log}`)
      const boot = lingerNote(plan, installed.linger)
      if (boot) console.log(boot)
      if (runningPid(home)) console.log('One is already running in a terminal: the service waits until it stops')
    } else if (action === 'uninstall') {
      await removeService(plan)
      console.log('The executor no longer starts at login')
    } else {
      if (rest.includes('--if-installed')) {
        if (!serviceInstalled(plan)) {
          if (runningPid(home)) console.log('The executor in the terminal still runs the earlier version. Restart it when its work finishes')
          return
        }
        if ((await readStatus(false)).active) return console.log('The executor is working. Run service restart when it finishes')
      }
      await restartService(plan)
      console.log('Restart requested')
    }
  },

  async pause () {
    writeFileSync(pauseFile(home), '', { mode: 0o600 })
    console.log('Paused. Running work continues and nothing new starts')
  },

  async resume () {
    rmSync(pauseFile(home), { force: true })
    console.log('New work is accepted again')
  },

  async worktree ([action, target, fork]) {
    const known = worktrees()
    if (action === 'list') {
      if (!known.some(w => w.exists)) return console.log('No task worktrees are kept')
      for (const w of known.filter(w => w.exists)) console.log(`${w.attempt}\ttask ${w.task}\t${w.state}\t${w.branch}\t${w.directory}`)
      return
    }
    if (action === 'publish') {
      const pairing = requirePairing()
      const chosen = known.find(w => w.attempt === target && w.state === 'finished')
      if (pairing.revoked || !chosen) throw new Error('Choose a finished worktree on this paired Mac.')
      const repository = readJson(files.repositories, []).find(r => repositoryId(pairing.deviceId, r.path) === chosen.repository)
      if (!repository) throw new Error('This repository is no longer permitted on this Mac.')
      const finished = live.read(home, chosen.attempt).findLast(step => step.kind === 'finished')?.data
      if (finished?.status !== 'succeeded' || finished.test?.exitCode !== 0 || !finished.files?.length) {
        throw new Error('This attempt needs a changed revision and a passing check before it can open a pull request.')
      }
      const result = await publishTaskBranch(repository.path, { number: chosen.task, branch: chosen.branch,
        commit: finished.headCommit, base: repository.branch, forkOwner: fork?.trim() })
      return console.log(JSON.stringify(result))
    }
    const discard = action === 'discard'
    if ((action !== 'remove' && !discard) || !target) throw new Error(USAGE)
    if (discard && (target === '--finished' || !process.argv.includes('--yes'))) {
      throw new Error('Discarding deletes the branch and its commits. Name one attempt and add --yes')
    }
    const chosen = target === '--finished'
      ? known.filter(w => w.exists && w.state === 'finished')
      : known.filter(w => w.attempt === target)
    if (target !== '--finished' && !chosen.length) throw new Error(`Unknown worktree: ${target}`)
    let failed = 0
    for (const w of chosen) {
      try {
        // A run that has not reported its end may still be writing there.
        if (w.state !== 'finished') throw new Error('The task has not finished')
        await removeWorktree(w.worktree)
        if (discard && w.branch) {
          // Only this task's own branch. Usage and history stay on the site.
          const permitted = readJson(files.repositories, [])
            .find(r => repositoryId(requirePairing().deviceId, r.path) === w.repository)
          if (!permitted) throw new Error('Its folder is no longer permitted. The branch is kept')
          await git(permitted.path, ['branch', '-D', w.branch])
          console.log(`Discarded task ${w.task}: worktree and branch ${w.branch} removed`)
        } else console.log(`Removed the worktree of task ${w.task}. Branch ${w.branch} is kept`)
      } catch (error) {
        failed++
        console.error(`Kept the worktree of task ${w.task} (${w.directory}): ${error.message}`)
      }
    }
    if (!chosen.length) console.log('No finished worktrees to remove')
    if (failed) process.exitCode = 1
  },

  async stop () {
    const pid = runningPid(home)
    if (!pid) return console.log('The executor is not running')
    process.kill(pid, 'SIGTERM')
    console.log('Stop requested')
  },

  async site ([action, ...rest]) {
    if (action === 'status') return console.log(JSON.stringify(siteStatus(home)))
    if (action === 'auth-start') return console.log(JSON.stringify(await siteAuthStart(home, rest[0])))
    if (action === 'auth-poll') return console.log(JSON.stringify(await siteAuthPoll(home)))
    if (action === 'sign-out') return console.log(JSON.stringify(await siteSignOut(home)))
    if (action === 'api') {
      const chunks = []
      for await (const chunk of process.stdin) chunks.push(chunk)
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      const payload = raw ? JSON.parse(raw) : {}
      return console.log(JSON.stringify(await siteApi(home, payload)))
    }
    throw new Error('Use site status | auth-start [site] | auth-poll | sign-out | api')
  },

  async unpair () {
    if (runningPid(home)) throw new Error('Stop the executor first')
    for (const path of [files.pairing, files.pending, files.status, files.repositories, join(home, 'journal.json'), pauseFile(home)]) {
      rmSync(path, { force: true })
    }
    console.log('Pairing removed from this computer. Task worktrees are kept')
  }
}

const [command, ...args] = process.argv.slice(2)
try {
  if (!commands[command]) {
    console.log(USAGE)
    process.exitCode = command ? 1 : 0
  } else {
    await commands[command](args)
  }
} catch (error) {
  console.error(describeFailure(error).text)
  process.exitCode = 1
}
