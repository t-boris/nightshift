// Settings window of the menu bar app. It only calls the executor program and shows what it answers.
import { icon } from './shared/icons.js'
import { describeRule } from './rules.js'
import { buildView, copyBuild } from './build.js'
const { invoke } = window.__TAURI__.core
const $ = id => document.getElementById(id)
const REFRESH_MS = 2000

let status = null
let tools = null
let busy = false
let readinessLogOpen = false
let nextStepAction = null

function el (tag, attributes = {}, ...children) {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) {
    if (name === 'onclick') node.addEventListener('click', value)
    else if (value !== false && value != null) node.setAttribute(name, value === true ? '' : value)
  }
  node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false))
  return node
}

const cli = (...args) => invoke('cli', { args })

function say (text, bad = true) {
  $('message').hidden = !text
  $('message').textContent = text
  $('message').className = bad ? 'error' : 'note'
}

/** Run one executor command, show what it said and refresh. */
async function run (args, { quiet = false } = {}) {
  if (busy) return false
  busy = true
  document.body.classList.add('busy')
  try {
    const result = await cli(...args)
    const text = (result.code ? result.stderr || result.stdout : result.stdout).trim()
    if (result.code || !quiet) say(text, result.code !== 0)
    return result.code === 0
  } catch (error) {
    say(String(error))
    return false
  } finally {
    busy = false
    document.body.classList.remove('busy')
    await refresh()
  }
}

function stateLine (s) {
  if (!s.paired) return ['Not paired', 'waiting']
  if (s.paired.revoked) return ['Revoked by the site', 'bad']
  if (!s.running) return ['Stopped', 'muted']
  if (!s.connected) return [s.outage?.text ?? 'Not connected to the site yet', 'waiting']
  if (s.active) return [`Working on task ${s.active.task}`, 'accent']
  if (s.paused) return ['Paused', 'waiting']
  return ['Ready', 'good']
}

function render () {
  const s = status
  const [label, tone] = stateLine(s)
  $('state').textContent = label
  $('state').className = `badge ${tone}`
  const usable = s.paired && !s.paired.revoked
  $('summary').textContent = !s.paired
    ? 'Pair this computer with your NightShift site to begin.'
    : s.running
      ? `The executor is running${s.connected ? ` and connected${s.transport === 'https' ? ' over HTTPS requests' : ''}` : ', waiting for the site'}. One task at a time.`
      : 'The executor is stopped. The site cannot give this computer any work.'
  $('toggle').textContent = s.running ? 'Stop executor' : 'Start executor'
  $('toggle').disabled = !usable && !s.running
  $('pause').textContent = s.paused ? 'Resume new work' : 'Pause new work'
  $('cockpit').disabled = !s.paired
  if ($('open-browser')) $('open-browser').disabled = !s.paired

  $('paired').hidden = !s.paired
  $('pair-form').hidden = Boolean(usable)
  if (s.paired) {
    $('site').textContent = s.paired.revoked ? `${s.paired.site} (revoked: pair again with a new code)` : s.paired.site
    $('device').textContent = s.paired.name
    if (s.paired.revoked) $('pair-site').value = s.paired.site
  }
  $('unpair').disabled = Boolean(s.running)

  // Redrawn only on a change, so that a checkbox is not replaced under the pointer.
  $('workspace-path').textContent = s.workspace ?? 'Not chosen'
  const folders = JSON.stringify([s.repositories, usable, tools?.map(t => t.available)])
  if (folders !== drawnFolders) {
    drawnFolders = folders
    $('folders').replaceChildren(...(s.repositories.length
      ? s.repositories.map(folderRow)
      : [el('li', { class: 'hint' }, s.workspace ? 'No Git repository in this folder yet.' : 'Choose a working folder.')]))
  }
  $('choose-workspace').disabled = !usable

  const kept = s.worktrees.filter(w => w.exists)
  const changedWorktrees = JSON.stringify(kept)
  if ($('worktrees').dataset.shown !== changedWorktrees) {
    $('worktrees').dataset.shown = changedWorktrees
    $('worktrees').replaceChildren(...(kept.length ? kept.map(worktreeRow) : [el('li', { class: 'hint' }, 'Nothing is kept.')]))
  }
  $('clean').disabled = !kept.some(w => w.state === 'finished')
  $('home').textContent = `State: ${s.home}`
  renderBuild(s.build)
  renderReadiness(s, usable)
  renderRecordings(s, usable)
  $('concierge').checked = Boolean(s.concierge)
  $('concierge').disabled = !usable
  renderCentre()
  renderConcierge(tools ?? [])
}

/** The revision this app was built from: a short form to read, the full value to copy, and a mark when it is not a clean commit. */
let shownBuild = null
function renderBuild (build) {
  const view = buildView(build)
  const key = JSON.stringify(view)
  if (key === shownBuild) return
  shownBuild = key
  $('build').hidden = !view
  if (!view) return
  $('build').classList.toggle('is-dirty', view.dirty)
  $('build-chip').textContent = view.text
  $('build-chip').title = view.title
  $('build-chip').setAttribute('aria-label', view.damaged ? view.title : `Build revision ${view.text}. Copy the full revision`)
  $('build-note').textContent = view.dirty ? 'uncommitted changes' : view.damaged ? 'cannot be read' : ''
  $('build-full').hidden = true
  $('build-full').value = view.copy ?? ''
}

$('build-chip').addEventListener('click', async () => {
  const view = buildView(status?.build)
  const result = await copyBuild(view, navigator.clipboard)
  if (result === 'copied') {
    $('build-note').textContent = 'copied'
    setTimeout(() => { shownBuild = null; renderBuild(status?.build) }, 1500)
  } else if (result === 'manual') {
    // The window may not write to the clipboard: show the whole value, selected, to copy by hand.
    $('build-full').hidden = false
    $('build-full').focus()
    $('build-full').select()
  }
})

function renderReadiness (s, usable) {
  const repos = s.repositories ?? []
  const ghRepos = repos.filter(r => r.github)
  const repoTitle = ghRepos.length ? ghRepos.map(r => r.github).join(', ')
    : repos.length ? repos.map(r => r.name).join(', ') : 'No repository connected'
  $('ready-repo').textContent = repoTitle
  $('ready-repo-sub').textContent = repos.length
    ? `${repos.length} permitted ${repos.length === 1 ? 'copy' : 'copies'}${repos[0]?.branch ? ` · ${repos[0].branch}` : ''}`
    : 'Choose a working folder or add a repository'

  $('ready-mac').textContent = s.paired ? `${s.paired.name}${s.paired.revoked ? ' (revoked)' : ''}` : 'Not paired yet'
  $('ready-folder').textContent = s.workspace ?? 'Working folder not chosen'

  const readyTools = (tools ?? []).filter(t => t.available)
  const blockedTools = (tools ?? []).filter(t => t.found && !t.available)
  const execLine = !s.paired ? 'Sign in and pair required'
    : s.paired.revoked ? 'Pairing revoked — sign in again'
      : !s.running ? 'Executor stopped'
        : !s.connected ? (s.outage?.text ?? 'Connecting to site…')
          : s.paused ? 'Connected (paused)' : 'Connected and ready'
  $('ready-executor').textContent = execLine
  const managerNote = s.managerSignedIn === true ? 'Codex manager signed in'
    : s.managerSignedIn === false ? 'Codex manager not signed in' : ''
  const agentLine = tools == null ? 'Checking installed agents…'
    : readyTools.length ? `Ready agents: ${readyTools.map(t => t.name).join(', ')}`
      : blockedTools.length ? `${blockedTools[0].name} blocked: ${blockedTools[0].reason || 'check agent'}`
        : 'No coding agent installed (static tools separate)'
  $('ready-agents').textContent = [agentLine, managerNote].filter(Boolean).join(' · ')

  let next = { label: 'Open Project Workspace', reason: 'Connected repository and executor are ready.', act: () => document.querySelector('[data-show="workspace"]')?.click() }
  if (!usable) {
    next = { label: 'Sign in and pair', reason: 'Pair this Mac with your NightShift site first.', act: () => $('pair-site')?.focus() }
  } else if (!s.running) {
    next = { label: 'Start executor', reason: 'Start the local executor so the site can reach this Mac.', act: () => $('toggle')?.click() }
  } else if (!repos.length && !s.workspace) {
    next = { label: 'Choose working folder', reason: 'Select a folder so NightShift can prepare project copies.', act: () => $('choose-workspace')?.click() }
  } else if (!repos.length) {
    next = { label: 'Open Repositories', reason: 'Add or prepare a project repository in your working folder.', act: () => document.querySelector('[data-show="folders"]')?.click() }
  } else if (tools && !readyTools.length) {
    next = { label: 'Check agents', reason: blockedTools.length ? 'Resolve blocked agent check on Agents tab.' : 'Install and verify an agent on Agents tab.', act: () => document.querySelector('[data-show="agents"]')?.click() }
  }
  nextStepAction = next.act
  $('ready-next').textContent = next.label
  $('ready-next-reason').textContent = next.reason
  $('ready-log-path').textContent = s.logPath ? `Log file: ${s.logPath}` : ''
}

async function refreshReadinessLog () {
  const result = await cli('logs', '--lines', '80')
  $('ready-log').textContent = result.code ? (result.stderr.trim() || 'Could not read executor log.') : result.stdout.trim()
  $('ready-log').scrollTop = $('ready-log').scrollHeight
}

function worktreeRow (w) {
  const fork = el('input', { 'aria-label': 'Fork owner', maxlength: '39', placeholder: 'GitHub username for a fork' })
  const publish = el('button', { type: 'submit' }, 'Push branch and open PR')
  const form = el('form', {}, el('label', {}, 'Fork owner (optional)', fork), publish)
  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (publish.disabled) return
    publish.disabled = true
    say('Publishing the checked branch to GitHub…', false)
    try {
      const result = await cli('worktree', 'publish', w.attempt, fork.value)
      if (result.code) return say(result.stderr.trim() || 'The branch could not be published.')
      await invoke('open_site', { url: JSON.parse(result.stdout).url })
      say('The branch is on GitHub. Review and submit the pull request in your browser.', false)
    } catch (error) { say(String(error)) } finally { publish.disabled = false }
  })
  return el('li', {}, el('div', {}, el('strong', {}, `Task ${w.task}`), ` ${w.state === 'finished' ? 'finished' : 'in progress'}`,
    el('small', {}, `${w.branch}${w.headCommit ? ` · ${w.headCommit.slice(0, 10)}` : ''} · ${w.directory}`), w.state === 'finished' && w.branch && el('details', {},
      el('summary', {}, 'Open pull request'),
      el('small', { class: 'hint' }, 'Include Closes #<issue> in the PR description so GitHub closes the linked issue on merge.'),
      form)),
    w.state === 'finished' && el('button', { class: 'plain', onclick: () => run(['worktree', 'remove', w.attempt]) }, 'Remove'))
}

const MODES = [['ask', 'Ask: every command and change'], ['auto', 'Auto: only risky ones'], ['full', 'Full access: never']]
let concierge = null
let conciergeShown = ''

const choice = (label, value, options, onchange) => {
  const node = el('select', { 'aria-label': label },
    ...options.map(([id, text, disabled]) => el('option', { value: id, ...(disabled ? { disabled: true } : {}) }, text)))
  node.value = value
  node.addEventListener('change', () => onchange(node.value))
  return node
}

async function saveSettings (changes) {
  if (await run(['concierge', 'settings', JSON.stringify(changes)])) await refreshConcierge()
}

function renderConcierge (tools) {
  if (!concierge) return
  const saved = concierge.settings ?? {}
  const agents = tools.filter(t => t.available)
  const signature = JSON.stringify([concierge, agents.map(a => [a.id, a.models])])
  if (signature === conciergeShown) return
  conciergeShown = signature
  $('concierge-agent').replaceChildren(...agents.map(a => el('option', { value: a.id }, a.name)))
  $('concierge-agent').value = saved.agent ?? 'codex'
  $('concierge-agents').replaceChildren(...agents.map(a => {
    const full = el('input', { type: 'checkbox' })
    full.checked = concierge.fullAccess.includes(a.id)
    full.addEventListener('change', async () => {
      if (await run(['concierge', 'full-access', a.id, full.checked ? 'on' : 'off'])) await refreshConcierge()
    })
    const change = (key, value) => saveSettings({ concierge: { ...saved, [key]: { ...saved[key], [a.id]: value } } })
    return el('fieldset', {}, el('legend', {}, a.name),
      a.models?.length
        ? choice(`Model of ${a.name}`, saved.models?.[a.id] ?? '', [['', 'Default model'], ...a.models.map(m => [m, m])], v => change('models', v))
        : el('small', {}, 'Its own default model'),
      choice(`Mode of ${a.name}`, saved.modes?.[a.id] ?? 'ask',
        MODES.map(([id, text]) => [id, text, id === 'full' && !full.checked]), v => change('modes', v)),
      el('label', { class: 'check' }, full, ' Allow full access here: any command, without asking'))
  }))
  const projects = concierge.projects ?? []
  $('rules-block').hidden = !concierge.rules.length
  $('rules').replaceChildren(...concierge.rules.map(entry => {
    const { what, scope } = describeRule(entry, projects)
    return el('li', {},
      el('div', {}, el('code', {}, what), el('small', {}, scope)),
      el('button', { class: 'plain', onclick: () => saveSettings({ allowRules: concierge.rules.filter(r => r !== entry) }) }, 'Remove'))
  }))
}

async function refreshConcierge () {
  if (!status?.paired) return
  const result = await cli('concierge', 'settings')
  if (result.code) return
  concierge = JSON.parse(result.stdout)
  conciergeShown = ''
}

let liveAgents = []
let chosen = null

const NAMES = { codex: 'Codex', claude: 'Claude Code', copilot: 'GitHub Copilot', cline: 'Cline', gemini: 'Gemini' }
const titleOf = a => `${a.concierge ? 'Concierge' : `Task ${a.task}`} · ${NAMES[a.agent] ?? a.agent}`

/** One step of an agent, as it would read in a terminal. */
function step ({ kind, data }) {
  const line = (mark, text, output) => el('div', { class: `step ${mark}` }, el('span', {}, text), output && el('pre', {}, output))
  if (kind === 'progress') {
    return line(data.type, data.type === 'command' ? `$ ${data.text}` : data.type === 'file_change' ? `± ${data.text}` : data.text, data.output)
  }
  if (kind === 'said') return line('mine', `› ${data.text}`)
  if (kind === 'approval_requested') {
    return line('asks', data.kind === 'question'
      ? `? ${data.detail.questions.map(q => q.question).join(' ')} (answer on the site)`
      : `? Waits for permission: ${data.detail.command ?? data.detail.files?.join(', ') ?? data.kind} (answer on the site)`)
  }
  return kind === 'finished' ? line('asks', `Finished: ${data.status}${data.reason ? `. ${data.reason}` : ''}`) : null
}

let overview = null

const gigabytes = bytes => `${Math.round(bytes / 2 ** 30)} GB`
function lasting (ms) {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 90) return `${seconds} s`
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`
  if (seconds < 172800) return `${Math.round(seconds / 3600)} h`
  return `${Math.round(seconds / 86400)} d`
}
const MODE_NAMES = { ask: 'ask', auto: 'auto', full: 'full access' }
const starterLabel = name => name ? `Started by ${name}` : 'Initiator not recorded'

/** An icon that does one thing. The text is its title, never a label. */
const tool = (name, title, onclick, kind = '') =>
  el('button', { type: 'button', class: `ib ${kind}`.trim(), title, 'aria-label': title, onclick }, icon(name, 16))

const fill = fraction => {
  const node = el('i')
  node.style.width = `${Math.min(100, Math.max(2, fraction * 100))}%`
  return node
}

/** What this computer measures about itself, as the site shows it. */
function tiles (s, agents) {
  const tile = (name, label, value, fraction, level = '', title = '') => el('div', { class: `tile ${level}`.trim(), title },
    el('small', {}, icon(name, 13), label), el('strong', {}, value), fraction != null && el('div', { class: 'meter' }, fill(fraction)))
  const used = s.memory?.total ? 1 - s.memory.free / s.memory.total : null
  const free = s.disk?.total ? s.disk.free / s.disk.total : null
  return [
    tile('cpu', 'Processor', s.cpu != null ? `${s.cpu}%` : '–', s.cpu != null ? s.cpu / 100 : null, s.cpu > 100 ? 'bad' : s.cpu > 80 ? 'warn' : ''),
    tile('memory-stick', 'Memory', used != null ? `${gigabytes(s.memory.total - s.memory.free)} / ${gigabytes(s.memory.total)}` : '–', used,
      used > 0.92 ? 'bad' : used > 0.8 ? 'warn' : ''),
    tile('hard-drive', 'Disk free', free != null ? gigabytes(s.disk.free) : '–', free != null ? 1 - free : null,
      free < 0.05 || s.disk?.free < 5 * 2 ** 30 ? 'bad' : free < 0.12 ? 'warn' : ''),
    tile('clock', 'Up', s.uptime != null ? lasting(s.uptime * 1000) : '–', null, '', [s.platform, s.node && `Node ${s.node}`].filter(Boolean).join(' · ')),
    tile('bot', 'Working', String(agents.length), null)
  ]
}

/** The words to an agent: Enter sends, Shift+Enter starts a new line, and the field grows with what is written. */
function speaking (input, send) {
  input.addEventListener('input', () => {
    input.style.height = 'auto'
    input.style.height = `${Math.min(input.scrollHeight, 180)}px`
  })
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      if (input.value.trim()) send(input.value)
    }
  })
}

// Speaking: the computer's own microphone and speech model; the text lands in the field to read before it is sent.
let listening = null
const writing = new Set()

function microphone (field, key) {
  const here = listening === key
  const busy = writing.has(key)
  const button = tool(busy ? 'loader' : 'mic', busy ? 'Writing down what you said…' : here ? 'Stop and write it down' : 'Speak', async () => {
    if (writing.has(key) || (listening && !here)) return
    if (!here) {
      const started = await cli('dictate', 'start')
      if (started.code) return say((started.stderr || started.stdout).trim())
      listening = key
      say('', false)
    } else {
      listening = null
      writing.add(key)
      renderMicrophones()
      const heard = await cli('dictate', 'stop')
      writing.delete(key)
      const target = document.querySelector(`[data-keep="${key}"]`) ?? field
      if (heard.code) say((heard.stderr || heard.stdout).trim())
      else if (heard.stdout.trim()) {
        target.value = `${target.value}${target.value && !/\s$/.test(target.value) ? ' ' : ''}${heard.stdout.trim()}`
        target.dispatchEvent(new Event('input'))
        target.focus()
      } else say('Nothing was heard')
    }
    renderMicrophones()
  }, here ? 'mic on' : 'mic')
  button.dataset.mic = key
  return button
}

/** The microphones show who is listening, whichever field they are in. */
function renderMicrophones () {
  for (const old of document.querySelectorAll('[data-mic]')) {
    const field = document.querySelector(`[data-keep="${old.dataset.mic}"]`) ?? $('live-text')
    old.replaceWith(microphone(field, old.dataset.mic))
  }
}

const sayTo = async (agent, text) => { await run(['live', 'say', agent.attempt, text]) }
const stop = agent => run(['live', 'stop', agent.attempt])

function card (a) {
  const input = el('textarea', { rows: 1, maxlength: 4000, 'aria-label': `Message to ${titleOf(a)}`, placeholder: 'Tell it something…', 'data-keep': a.attempt })
  const submit = el('button', { class: 'ib', title: 'Send', 'aria-label': 'Send' }, icon('send', 16))
  const form = el('form', { class: 'say' }, input, microphone(input, a.attempt), submit)
  const send = async text => { await sayTo(a, text); input.value = '' }
  speaking(input, send)
  form.addEventListener('submit', event => { event.preventDefault(); if (input.value.trim()) send(input.value) })
  return el('article', { class: 'card' },
    el('div', { class: 'head' }, icon('bot', 16), el('b', {}, a.concierge ? 'Concierge' : `Task ${a.task}`),
      el('span', { class: 'pill' }, el('i', { class: 'dot busy' }), 'working'),
      tool('maximize-2', 'Open the terminal', () => { chosen = a; refreshLive() }),
      tool('square', 'Stop', () => stop(a), 'stop')),
    el('div', { class: 'meta' },
      el('span', {}, `${NAMES[a.agent] ?? a.agent} · ${a.model ?? 'default model'}`),
      el('span', {}, starterLabel(a.startedBy)),
      a.permission && el('span', {}, MODE_NAMES[a.permission] ?? a.permission),
      a.skills?.length > 0 && el('span', { title: a.skills.join(', ') }, icon('sparkles', 12), `${a.skills.length} ${a.skills.length === 1 ? 'skill' : 'skills'}`),
      a.startedAt && el('span', {}, icon('clock', 12), `running ${lasting(Date.now() - a.startedAt)}`)),
    el('pre', {}, (a.tail ?? []).join('\n') || 'Starting…'),
    el('div', { class: 'row' }, form))
}

/**
 * Redraw the control centre. The measurements and the cards change on their own, so each is redrawn only when it
 * changed, and what is being typed in a card, and where, is kept.
 */
function renderCentre () {
  const agents = status?.running ? overview?.agents ?? [] : []
  const shown = chosen == null
  $('live-centre').hidden = !shown
  $('live-talk').hidden = shown
  if (!shown) return
  const changed = (node, signature) => node.dataset.shown !== signature && Boolean(node.dataset.shown = signature)
  const stats = overview?.stats
  if (changed($('live-tiles'), JSON.stringify([stats && [stats.cpu, stats.memory, stats.disk, stats.uptime >> 6, stats.platform, stats.node], agents.length]))) {
    $('live-tiles').replaceChildren(...(stats ? tiles(stats, agents) : []))
  }
  const toolsPanel = $('live-tool-status')
  const found = (tools ?? []).filter(tool => tool.found)
  if (changed(toolsPanel, JSON.stringify(found.map(({ name, available, reason, limited }) => [name, available, reason, limited])))) {
    toolsPanel.hidden = !found.length
    toolsPanel.replaceChildren(...(found.length ? [el('h2', {}, icon('bot', 13), 'Tools'),
      el('div', { class: 'tool-status-list', role: 'list' }, found.map(tool => {
        const state = tool.available === false || tool.reason ? 'Unavailable' : tool.limited ? 'Limited' : 'Ready'
        return el('span', { class: 'tool-status-pill', role: 'listitem', title: tool.reason || tool.limited || state },
          el('b', {}, tool.name), el('span', { class: `tool-state ${state.toLowerCase()}` }, state))
      }))] : []))
  }
  // How long an agent has run moves with the clock, so the cards are also redrawn every half minute.
  if (changed($('live-cards'), JSON.stringify([agents, Math.floor(Date.now() / 30000)]))) {
    const kept = new Map([...document.querySelectorAll('#live-cards [data-keep]')].map(f => [f.dataset.keep, f.value]))
    const focused = document.activeElement?.dataset?.keep
    $('live-cards').replaceChildren(...agents.map(card))
    for (const field of document.querySelectorAll('#live-cards [data-keep]')) {
      if (kept.get(field.dataset.keep)) field.value = kept.get(field.dataset.keep)
      if (field.value) field.dispatchEvent(new Event('input'))
      if (focused === field.dataset.keep) { field.focus(); field.setSelectionRange(field.value.length, field.value.length) }
    }
    $('live-empty').hidden = agents.length > 0
  }
}

async function refreshLive () {
  const listed = await cli('live', 'overview')
  overview = listed.code ? null : JSON.parse(listed.stdout)
  liveAgents = overview?.agents ?? []
  renderCentre()
  if (chosen) {
    const log = await cli('live', 'log', chosen.attempt)
    if (log.code) return
    const working = liveAgents.some(a => a.attempt === chosen.attempt)
    $('live-title').textContent = `${titleOf(chosen)}${working ? '' : ' (finished)'}`
    $('live-starter').textContent = starterLabel(chosen.startedBy)
    $('live-say').hidden = !working
    if ($('live-buttons').dataset.of !== `${chosen.attempt}:${working}`) {
      $('live-buttons').dataset.of = `${chosen.attempt}:${working}`
      $('live-text').dataset.keep = 'terminal'
      $('live-buttons').replaceChildren(...(working ? [
        microphone($('live-text'), 'terminal'),
        el('button', { class: 'ib', title: 'Send', 'aria-label': 'Send' }, icon('send', 16)),
        tool('square', 'Stop', () => stop(chosen), 'stop')] : []))
    }
    const screen = $('live-log')
    const signature = `${chosen.attempt}:${log.stdout.length}`
    if (screen.dataset.shown !== signature) {
      // Someone reading further up is left where they are.
      const following = screen.scrollHeight - screen.scrollTop - screen.clientHeight < 40
      screen.replaceChildren(...JSON.parse(log.stdout).map(step).filter(Boolean))
      if (following || !screen.dataset.shown?.startsWith(chosen.attempt)) screen.scrollTop = screen.scrollHeight
      screen.dataset.shown = signature
    }
  }
}

/** Back from the terminal to all the agents. */
function leaveTerminal () {
  chosen = null
  renderCentre()
}

function renderRecordings (s, usable) {
  $('recordings-section').hidden = !usable
  $('record-stop').disabled = !s.recording
  $('dictate').disabled = $('record-call').disabled = Boolean(s.recording) || !$('space').value
  $('add-recording').disabled = !$('space').value
  $('model').textContent = s.speechModel ?? 'not set'
  const download = s.modelDownload
  const loading = Boolean(download && !download.error)
  const megabytes = `${Math.round(s.modelSize / 1e6)} MB`
  // The offer goes once NightShift holds its own copy.
  $('download-model').hidden = Boolean(s.speechModel?.startsWith(s.home))
  $('download-model').disabled = loading
  $('download-model').textContent = loading ? 'Downloading…' : download ? 'Continue download' : `Download (${megabytes})`
  $('download-state').hidden = !download
  $('download-state').textContent = !download
    ? ''
    : download.error ?? `${Math.floor(download.received / download.total * 100)}% of ${megabytes}`
  $('recordings').replaceChildren(...s.recordings.map(r => el('li', {},
    el('div', {}, el('strong', {}, r.title), ` ${r.state === 'recording' ? '● recording' : r.state}`,
      el('small', {}, `${r.erasure === 'verified' ? 'Recording removed' : r.erasure === 'failed' ? 'Removal failed, tried again' : 'Recording kept until transcribed'}${r.note ? ` · ${r.note}` : ''}`)),
    r.state === 'failed' && r.erasure !== 'verified' &&
      el('button', { class: 'plain', onclick: () => run(['record', 'retry', r.id]) }, 'Retry'))))
}

/** The spaces come from the site, so they are asked for less often than the local state. */
async function loadSpaces () {
  if (!status?.paired || status.paired.revoked) return
  const result = await cli('record', 'spaces', '--json')
  if (result.code) return
  const spaces = JSON.parse(result.stdout)
  const chosen = $('space').value
  $('space').replaceChildren(...spaces.map(s => el('option', { value: s.id }, s.title)))
  if (spaces.some(s => s.id === chosen)) $('space').value = chosen
  render()
}

const DESTINATIONS = {
  openai: 'OpenAI', anthropic: 'Anthropic', github: 'GitHub Copilot', google: 'Google', local: 'Local model'
}
let drawnFolders = ''

/** A folder with the places its material may be sent. An agent sending elsewhere is not started in it. */
function folderRow (r) {
  const ready = (tools ?? []).filter(t => t.available).map(t => t.destination)
  const allowed = r.destinations ?? (r.auto ? [...new Set(ready)] : ['openai'])
  const boxes = [...new Set([...Object.keys(DESTINATIONS), ...allowed])].map(name => {
    const box = el('input', { type: 'checkbox', checked: allowed.includes(name) })
    box.addEventListener('change', () => {
      const next = box.checked ? [...allowed, name] : allowed.filter(d => d !== name)
      run(['repo', 'allow', r.path, next.join(',')], { quiet: true })
    })
    return el('label', { class: 'check' }, box, ` ${DESTINATIONS[name] ?? name}`)
  })
  return el('li', {},
    el('div', {}, el('strong', {}, r.name), el('small', {}, r.path),
      el('div', { class: 'destinations' }, el('small', {}, 'May send to:'), boxes)),
    el('button', { class: 'plain danger', onclick: () => run(['repo', 'remove', r.path]) }, 'Remove'))
}

function renderTools () {
  $('tools').replaceChildren(...(tools ?? []).map(t => el('li', {},
    el('div', {}, el('strong', {}, t.name),
      el('small', {}, !t.found
        ? `Not installed (${t.command})`
        : `${t.version} · sends to ${t.destination}${t.reason ? ` · ${t.reason}` : ''}${t.limited ? ` · ${t.limited}` : ''}`)),
    t.found && el('button', {
      class: 'plain',
      title: 'Two short real runs that use a little of your quota',
      onclick: async () => {
        say(`Checking ${t.name}. This takes up to a few minutes…`, false)
        await run(['agent', 'check', t.id])
        refresh(true)
      }
    }, 'Check'),
    el('span', { class: `badge ${t.available ? 'good' : t.found ? 'waiting' : 'muted'}` },
      t.available ? 'ready' : t.found ? 'blocked' : 'missing'))))
}

let limitsFor = null

async function refreshManagerLogin (recheck = false) {
  if (recheck) $('manager-signin-state').textContent = 'Checking your local Codex sign-in…'
  const result = await cli('manager', 'status', ...(recheck ? ['--refresh'] : []))
  if (result.code) {
    $('manager-signin-state').textContent = 'Codex sign-in could not be checked. Try again.'
    return
  }
  const { supported, signedIn } = JSON.parse(result.stdout)
  $('manager-signin').hidden = !supported
  $('manager-signin-state').textContent = signedIn ? 'Signed in on this Mac. Project managers can use this ChatGPT account.'
    : 'Sign in once on this Mac to let project managers use your ChatGPT account.'
  $('manager-login').textContent = signedIn ? 'Sign in again' : 'Sign in to Codex'
}

$('manager-login').addEventListener('click', async () => {
  if ($('manager-login').disabled) return
  $('manager-login').disabled = true
  $('manager-signin-state').textContent = 'Finish signing in to ChatGPT in your browser.'
  try {
    const result = await cli('manager', 'open-login')
    if (result.code) say(result.stderr.trim() || 'Codex sign-in could not be completed.')
    else say('', false)
    await refreshManagerLogin()
  } finally { $('manager-login').disabled = false }
})
$('manager-login-check').addEventListener('click', () => refreshManagerLogin(true))
document.querySelector('[data-show=agents]').addEventListener('click', () => refreshManagerLogin())

/** Read once per pairing and after saving, so that what is being typed is not replaced. */
async function loadLimits () {
  const result = await cli('limits', '--json')
  if (result.code) return
  const limits = JSON.parse(result.stdout)
  limitsFor = status.paired.site
  $('slots').value = limits.slots
  $('hours-from').value = limits.hours?.from ?? ''
  $('hours-to').value = limits.hours?.to ?? ''
  $('allowed-agents').replaceChildren(el('small', {}, 'Agents that may run here:'), ...(tools ?? []).filter(t => t.found).map(t => {
    const box = el('input', {
      type: 'checkbox', value: t.id, checked: !limits.allowedAgents || limits.allowedAgents.includes(t.id)
    })
    return el('label', { class: 'check' }, box, ` ${t.name}`)
  }))
}

$('limits-form').addEventListener('submit', async event => {
  event.preventDefault()
  const from = $('hours-from').value
  const to = $('hours-to').value
  const boxes = [...$('allowed-agents').querySelectorAll('input')]
  const chosen = boxes.filter(b => b.checked).map(b => b.value)
  await run(['limits', '--slots', $('slots').value, '--hours', from && to ? `${from}-${to}` : 'always',
    ...(boxes.length ? ['--agents', chosen.length === boxes.length ? 'any' : chosen.join(',') || 'none'] : [])], { quiet: true })
  await loadLimits()
})

async function refresh (withTools = false) {
  try {
    const result = await cli('status', '--json', ...(withTools ? ['--tools'] : []))
    if (result.code) return say(result.stderr.trim() || 'The executor program did not answer')
    status = JSON.parse(result.stdout)
    if (status.tools) { tools = status.tools; renderTools() }
    render()
    $('limits-section').hidden = !status.paired
    if (status.paired && tools && limitsFor !== status.paired.site) await loadLimits()
    if (status.paired && !concierge) await refreshConcierge()
  } catch (error) {
    say(String(error))
  }
}

$('toggle').addEventListener('click', async () => {
  if (status?.running) return run(['stop'], { quiet: true })
  say('')
  try {
    await invoke('start_executor')
  } catch (error) {
    say(String(error))
  }
  refresh()
})
$('ready-next').addEventListener('click', () => { if (nextStepAction) nextStepAction() })
$('ready-recheck').addEventListener('click', async () => {
  $('readiness-checked').textContent = 'Rechecking…'
  await refresh(true)
  await refreshManagerLogin().catch(() => {})
  if (readinessLogOpen) await refreshReadinessLog()
  $('readiness-checked').textContent = `Checked ${new Date().toLocaleTimeString()}`
})
$('ready-log-toggle').addEventListener('click', async () => {
  readinessLogOpen = !readinessLogOpen
  $('ready-log-panel').hidden = !readinessLogOpen
  $('ready-log-toggle').setAttribute('aria-expanded', String(readinessLogOpen))
  if (readinessLogOpen) await refreshReadinessLog()
})
$('ready-log-refresh').addEventListener('click', refreshReadinessLog)
$('pause').addEventListener('click', () => run([status?.paused ? 'resume' : 'pause'], { quiet: true }))
$('cockpit').addEventListener('click', () => document.querySelector('[data-show="workspace"]')?.click())
$('open-browser')?.addEventListener('click', () => status?.paired?.site && invoke('open_site', { url: status.paired.site }).catch(e => say(String(e))))
$('unpair').addEventListener('click', () => run(['unpair']))
// Sign in through the browser: show the code, open the approval page and wait for the answer.
let waiting = null
function stopWaiting () {
  clearInterval(waiting)
  waiting = null
  $('pair-waiting').hidden = true
}
$('pair-form').addEventListener('submit', async event => {
  event.preventDefault()
  stopWaiting()
  say('')
  try {
    const started = await cli('pair', $('pair-site').value.trim(), '--start')
    if (started.code) return say(started.stderr.trim())
    const { userCode, approveUrl } = JSON.parse(started.stdout)
    $('pair-user-code').textContent = userCode
    $('pair-waiting').hidden = false
    await invoke('open_site', { url: approveUrl })
    waiting = setInterval(async () => {
      const answer = await cli('pair', '--finish', '--json')
      if (answer.code) {
        stopWaiting()
        return say(answer.stderr.trim())
      }
      if (JSON.parse(answer.stdout).paired) {
        stopWaiting()
        say('This computer is paired', false)
        refresh()
      }
    }, 2000)
  } catch (error) {
    say(String(error))
  }
})
$('pair-with-code').addEventListener('click', async () => {
  const code = $('pair-code').value.trim()
  if (!code) return say('Enter the pairing code')
  stopWaiting()
  // A revoked pairing is replaced by the new one for the same site.
  if (await run(['pair', $('pair-site').value.trim(), code])) $('pair-code').value = ''
})
$('concierge-agent').addEventListener('change', () =>
  saveSettings({ concierge: { ...concierge?.settings, agent: $('concierge-agent').value } }))
document.querySelector('[data-show=computer]').addEventListener('click', refreshConcierge)
$('concierge').addEventListener('change', () => run(['concierge', $('concierge').checked ? 'on' : 'off']))
const sayInTerminal = async text => {
  if (chosen && await run(['live', 'say', chosen.attempt, text])) $('live-text').value = ''
}
speaking($('live-text'), sayInTerminal)
$('live-say').addEventListener('submit', event => {
  event.preventDefault()
  if ($('live-text').value.trim()) sayInTerminal($('live-text').value)
})
$('live-tools').replaceChildren(tool('minimize-2', 'Back to all the agents (Esc)', leaveTerminal))
// Escape leaves the terminal, as on the site.
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && chosen && !document.querySelector('[data-page="live"]').hidden) leaveTerminal()
})
$('choose-workspace').addEventListener('click', async () => {
  const folder = await invoke('pick_folder')
  if (folder) run(['workspace', 'set', folder])
})
$('dictate').addEventListener('click', () => run(['record', 'start', '--space', $('space').value]))
$('record-call').addEventListener('click', async () => {
  if (!$('consent').checked) return say('Tell everyone in the call that it is recorded. When they agree, tick the box')
  await run(['record', 'start', '--space', $('space').value, '--call', '--consent'])
  // Consent is given for one call.
  $('consent').checked = false
})
$('record-stop').addEventListener('click', () => run(['record', 'stop']))
$('add-recording').addEventListener('click', async () => {
  const file = await invoke('pick_file')
  if (file) run(['record', 'add', file, '--space', $('space').value])
})
$('download-model').addEventListener('click', () => run(['record', 'model', 'download', '--background']))
$('choose-model').addEventListener('click', async () => {
  const file = await invoke('pick_file')
  if (file) run(['record', 'model', file])
})
$('probe').addEventListener('click', () => refresh(true))
$('clean').addEventListener('click', () => run(['worktree', 'remove', '--finished']))

refresh(true).then(loadSpaces)
setInterval(() => { if (!busy) refresh() }, REFRESH_MS)
setInterval(() => { if (!busy) refreshLive() }, REFRESH_MS)
setInterval(() => { if (!busy) loadSpaces() }, 15000)
