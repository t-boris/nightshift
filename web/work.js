// Work items with their evidence (F35, F52, F62, F63), GitHub issue import (F38), review and merge (F60, F61, F92) and usage (F27).
import { icon } from './icons.js'
import { PLACES, listHead } from './layout.js'
import { agentInherited, workerAgents, workerFields } from './worker-settings.js'
import { usageDashboard } from './usage.js'
import * as xray from './xray.js'
import * as discussions from './discussions.js'
import * as cockpit from './cockpit.js'
const $ = id => document.getElementById(id)
let ui = null

export function setup (helpers) { ui = helpers }

const newKey = () => crypto.randomUUID()
const post = (path, body = {}, key) => ui.api(path,
  { method: 'POST', body, headers: key ? { 'Idempotency-Key': key } : {} })
const short = commit => commit?.slice(0, 10) ?? '—'
export const field = (label, control) => ui.el('label', {}, label, control)
export const starterLabel = name => name ? `Started by ${name}` : 'Initiator not recorded'

const ghImport = { projectId: null, repositoryId: '', state: 'open', query: '', issues: [], repositories: [], loading: false, error: '', preview: null, busy: false, lastMessage: '' }

export function resetImportState (projectId = null) {
  Object.assign(ghImport, { projectId, repositoryId: '', state: 'open', query: '', issues: [], repositories: [], loading: false, error: '', preview: null, busy: false, lastMessage: '' })
}

/** Reusable F38 GitHub issue picker + URL importer with preview, criteria list and idempotent re-import notice. */
export function githubImportPanel (projectId, { onImported, onClose, compact = false, autoFocus = false } = {}) {
  const { el } = ui
  if (!projectId) return null
  if (ghImport.projectId !== projectId) resetImportState(projectId)

  const container = el('section', { class: `ws-card gh-import${compact ? ' compact' : ''}`, role: 'region', 'aria-label': 'Import GitHub issue', tabindex: '-1' })
  let needsAutoFocus = Boolean(autoFocus)

  const drawPanel = () => {
    const activeBefore = document.activeElement
    const activeKey = activeBefore && container.contains(activeBefore) ? (activeBefore.dataset?.ghFocus || '') : ''
    const repoSelect = el('select', { 'aria-label': 'GitHub repository', 'data-gh-focus': 'repo', disabled: ghImport.loading || !ghImport.repositories.length },
      ...(ghImport.repositories.length
        ? ghImport.repositories.map(r => el('option', { value: r.id, selected: r.id === ghImport.repositoryId || null }, `${r.name} (${r.slug})`))
        : [el('option', { value: '' }, 'No bound GitHub repository')]))
    if (ghImport.repositoryId && ghImport.repositories.some(r => r.id === ghImport.repositoryId)) repoSelect.value = ghImport.repositoryId
    repoSelect.addEventListener('change', () => { ghImport.repositoryId = repoSelect.value; loadIssues() })

    const searchInput = el('input', { type: 'search', value: ghImport.query, placeholder: 'Filter open issues by # or title', 'aria-label': 'Filter GitHub issues', 'data-gh-focus': 'search' })
    searchInput.addEventListener('input', () => { ghImport.query = searchInput.value })
    const searchForm = el('form', { class: 'gh-import-bar' },
      repoSelect,
      searchInput,
      el('button', { type: 'submit', class: 'plain', disabled: ghImport.loading }, icon('refresh-cw', 13), ghImport.loading ? ' Loading…' : ' Load issues'))
    searchForm.addEventListener('submit', event => { event.preventDefault(); loadIssues() })

    const urlInput = el('input', { type: 'url', name: 'url', placeholder: 'https://github.com/owner/repo/issues/123', 'aria-label': 'GitHub issue URL', 'data-gh-focus': 'url', required: true })
    const urlForm = el('form', { class: 'gh-import-url' },
      field('Or paste a GitHub issue URL from a bound repository', urlInput),
      el('div', { class: 'actions' },
        el('button', { type: 'submit', class: 'plain', disabled: ghImport.busy }, 'Preview issue'),
        el('button', {
          type: 'button',
          disabled: ghImport.busy,
          onclick: () => { if (urlInput.value.trim()) runImport({ url: urlInput.value.trim() }) }
        }, 'Import URL')))
    urlForm.addEventListener('submit', event => {
      event.preventDefault()
      if (urlInput.value.trim()) runPreview({ url: urlInput.value.trim() })
    })

    const issueList = ghImport.issues.length
      ? el('ul', { class: 'ws-list gh-issue-list' }, ghImport.issues.slice(0, 20).map(issue => el('li', {},
        el('div', { class: 'g' },
          el('b', {}, `#${issue.number} ${issue.title}`),
          el('small', {}, [
            issue.author ? `@${issue.author}` : null,
            issue.checklistCount ? `${issue.checklistCount} checklist ${issue.checklistCount === 1 ? 'criterion' : 'criteria'}` : null,
            ...(issue.labels ?? []).map(l => `[${l}]`)
          ].filter(Boolean).join(' · '))),
        issue.imported && el('span', { class: 'ws-chip ok' }, `Item #${issue.imported.number}`),
        el('button', {
          type: 'button', class: 'plain', disabled: ghImport.busy,
          onclick: () => runPreview({ repositoryId: ghImport.repositoryId || ghImport.repositories[0]?.id, number: issue.number })
        }, 'Preview'),
        el('button', {
          type: 'button', disabled: ghImport.busy,
          onclick: () => runImport({ repositoryId: ghImport.repositoryId || ghImport.repositories[0]?.id, number: issue.number })
        }, issue.imported ? 'Open / Sync' : 'Import'))))
      : !ghImport.loading && ghImport.repositories.length > 0 && el('p', { class: 'hint' }, 'No open issues loaded yet. Click Load issues or paste an issue URL.')

    const p = ghImport.preview
    const previewCard = p && el('div', { class: 'import-preview', role: 'region', 'aria-label': 'GitHub issue preview' },
      el('h3', {}, `Preview: #${p.preview.number} ${p.preview.title}`),
      p.existing && el('p', { class: 'note' }, `Already imported as Item #${p.existing.number} (${p.existing.state}). Importing again refreshes GitHub metadata and opens the existing card without creating a duplicate.${p.existing.titleChanged ? ' Local title edits will be preserved.' : ''}`),
      el('p', {}, el('a', { href: p.preview.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, p.preview.sourceUrl),
        ` · ${p.preview.kind} · ${p.preview.remoteState}`, p.preview.remoteAuthor ? ` · @${p.preview.remoteAuthor}` : ''),
      p.preview.labels?.length > 0 && el('div', { class: 'label-pills' }, p.preview.labels.map(l => el('span', { class: 'ws-chip' }, l))),
      p.preview.description && el('p', { class: 'instruction' }, p.preview.description.slice(0, 600) + (p.preview.description.length > 600 ? '…' : '')),
      p.preview.criteria?.length > 0 && el('div', {},
        el('strong', {}, `Checklist criteria (${p.preview.criteria.length})`),
        el('ul', {}, p.preview.criteria.map(c => el('li', {}, c.body)))),
      p.preview.limits?.length > 0 && el('ul', { class: 'import-warning' }, p.preview.limits.map(w => el('li', {}, w))),
      el('div', { class: 'actions' },
        el('button', {
          type: 'button', disabled: ghImport.busy,
          onclick: () => runImport({ repositoryId: p.repository.id, number: p.preview.number, kind: p.preview.kind })
        }, p.existing ? `Refresh & open Item #${p.existing.number}` : 'Confirm import'),
        el('button', { type: 'button', class: 'plain', onclick: () => { ghImport.preview = null; drawPanel() } }, 'Dismiss preview')))

    // Native replaceChildren draws null and false as text, only el() skips them: the optional parts are filtered.
    container.replaceChildren(
      el('div', { class: 'ws-row' },
        el('h3', {}, icon('download', 14), ' Import GitHub issue'),
        el('span', { class: 'grow' }),
        onClose && el('button', { type: 'button', class: 'ib', title: 'Close import', 'aria-label': 'Close GitHub issue import', 'data-gh-focus': 'close', onclick: onClose }, icon('x', 14))),
      ...[ghImport.error && el('p', { class: 'error', role: 'alert' }, ghImport.error),
        ghImport.lastMessage && el('p', { class: 'note', role: 'status' }, ghImport.lastMessage)].filter(Boolean),
      searchForm,
      urlForm,
      ...[previewCard, issueList].filter(Boolean))

    // Restore focus across async panel refreshes (e.g. when loadIssues finishes) and move focus into the panel on open.
    if (activeKey) {
      container.querySelector(`[data-gh-focus="${CSS.escape(activeKey)}"]`)?.focus({ preventScroll: true })
    } else if (needsAutoFocus && container.isConnected) {
      needsAutoFocus = false
      const target = container.querySelector('[data-gh-focus="search"]')
        || container.querySelector('[data-gh-focus="url"]')
        || container.querySelector('select:not([disabled])')
        || container.querySelector('button')
      target?.focus({ preventScroll: true })
    }
  }

  const loadIssues = async () => {
    ghImport.loading = true
    ghImport.error = ''
    drawPanel()
    try {
      const params = new URLSearchParams({ state: ghImport.state })
      if (ghImport.repositoryId) params.set('repositoryId', ghImport.repositoryId)
      if (ghImport.query.trim()) params.set('q', ghImport.query.trim())
      const data = await ui.api(`/api/projects/${encodeURIComponent(projectId)}/github-issues?${params}`)
      ghImport.repositories = data.repositories ?? []
      if (!ghImport.repositoryId && data.repository?.id) ghImport.repositoryId = data.repository.id
      ghImport.issues = data.issues ?? []
    } catch (err) {
      ghImport.error = err.message
    } finally {
      ghImport.loading = false
      drawPanel()
    }
  }

  const runPreview = async payload => {
    ghImport.busy = true
    ghImport.error = ''
    ghImport.lastMessage = ''
    drawPanel()
    try {
      ghImport.preview = await post(`/api/projects/${encodeURIComponent(projectId)}/github-issues/preview`, payload)
    } catch (err) {
      ghImport.preview = null
      ghImport.error = err.message
    } finally {
      ghImport.busy = false
      drawPanel()
    }
  }

  const runImport = async payload => {
    ghImport.busy = true
    ghImport.error = ''
    ghImport.lastMessage = ''
    drawPanel()
    try {
      const res = await post(`/api/projects/${encodeURIComponent(projectId)}/github-issues/import`, payload)
      ghImport.preview = null
      ghImport.lastMessage = res.existing
        ? `Opened existing Item #${res.number} and refreshed GitHub metadata.`
        : `Imported as Item #${res.number}${res.criteriaImported ? ` with ${res.criteriaImported} criteria` : ''}.`
      if (onImported) await onImported(res)
      else ui.openObject('item', res.id)
    } catch (err) {
      ghImport.error = err.message
    } finally {
      ghImport.busy = false
      drawPanel()
    }
  }

  drawPanel()
  if (!ghImport.repositories.length && !ghImport.loading && !ghImport.error) loadIssues()
  return container
}

/** A form whose values survive redraws, sent once per click. */
export function form (name, label, fields, send) {
  const { el, act } = ui
  const button = el('button', {}, label)
  const node = el('form', {}, fields, button)
  let key = newKey()
  for (const control of node.querySelectorAll('input, textarea, select')) control.dataset.keep = `${name}.${control.name}`
  node.addEventListener('submit', event => {
    event.preventDefault()
    button.disabled = true
    const values = Object.fromEntries(new FormData(node))
    act(async () => {
      try {
        await send(values, key)
        node.reset()
        key = newKey()
      } finally {
        button.disabled = false
      }
    })
  })
  return node
}

const PROOF = {
  passed: ['succeeded', 'passed'],
  failed: ['failed', 'failed'],
  stale: ['waiting', 'stale: the change was amended'],
  blocked: ['waiting', 'could not run'],
  uncovered: ['cancelled', 'not checked']
}

const NEXT = {
  ready: 'Mark ready',
  implementing: 'Back to implementing',
  checking: 'Move to checking',
  review: 'Move to review',
  done: 'Close as done',
  draft: 'Back to draft',
  dropped: 'Drop'
}

function criterionRow (item, criterion) {
  const { el, act } = ui
  const [tone, text] = PROOF[criterion.proof]
  const latest = criterion.latest
  return el('li', {},
    el('div', {}, `${criterion.position}. ${criterion.body} `, el('span', { class: `badge ${tone}` }, text)),
    criterion.check_command && el('small', {}, 'check: ', el('code', {}, criterion.check_command)),
    latest && el('small', {}, ' · last run on ', el('code', {}, short(latest.revision)), `, exit ${latest.exit_code} `,
      el('button', { class: 'plain', onclick: () => ui.openTask(latest.task_id) }, 'open the run')),
    el('div', { class: 'actions' },
      criterion.check_command && el('button', {
        class: 'plain', onclick: () => act(() => post(`/api/items/${item.id}/checks`, { criterionId: criterion.id }, newKey()))
      }, 'Run check'),
      latest?.outcome === 'failed' && el('button', {
        class: 'plain',
        onclick: () => act(async () => { ui.openObject('item', (await post(`/api/evidence/${latest.id}/bug`)).id) })
      }, 'Make a bug'),
      !['done', 'dropped'].includes(item.state) && el('button', {
        class: 'plain danger',
        onclick: () => act(() => ui.api(`/api/items/${item.id}`, { method: 'PATCH', body: { removeCriterion: criterion.id } }))
      }, 'Remove')))
}

function noteRow (note) {
  const { el } = ui
  const published = note.kind === 'decision' && note.status === 'accepted'
    ? note.commit ? `in Git as ${short(note.commit)}`
      : note.sync_status === 'failed' ? `not in Git: ${note.sync_reason}` : 'saved here, waiting for a computer to write it to Git'
    : null
  return el('li', {},
    el('strong', {}, note.kind), ` ${note.body}`,
    note.answer && el('p', {}, `Answer: ${note.answer}`),
    published && el('small', {}, ` · ${published}`),
    note.status === 'open' && note.kind !== 'note' && form(`accept-${note.id}`,
      note.kind === 'question' ? 'Answer' : 'Accept decision',
      [field(note.kind === 'question' ? 'Answer' : 'Reason (optional)',
        el('input', { name: 'answer', maxlength: 10000, required: note.kind === 'question' }))],
      values => post(`/api/notes/${note.id}/accept`, values)))
}

function itemView (item) {
  const { el, act } = ui
  const open = !['done', 'dropped'].includes(item.state)
  const repository = item.project_repository_id ?? item.repository_id
  const agents = ui.agentChoices(repository)
  const gh = item.github_issue
  return [
    el('h2', {}, `${item.kind} ${item.number}: ${item.title} `, el('span', { class: 'badge' }, item.state)),
    gh && el('div', { class: 'item-source-strip' },
      el('a', { href: gh.url, target: '_blank', rel: 'noopener noreferrer' }, `${gh.repository}#${gh.number}`),
      ' ', el('span', { class: `ws-chip ${gh.state === 'closed' ? 'ok' : 'run'}` }, `GitHub ${gh.state}`),
      gh.author && el('small', {}, ` · Issue author @${gh.author}`),
      item.author && el('small', {}, ` · Imported/created by ${item.author}`),
      item.project_id && el('button', {
        type: 'button', class: 'plain',
        onclick: () => act(() => post(`/api/projects/${item.project_id}/github-issues/import`, { url: gh.url }))
      }, icon('refresh-cw', 12), ' Refresh from GitHub')),
    item.labels?.length > 0 && el('div', { class: 'label-pills' }, item.labels.map(label => el('span', { class: 'ws-chip' }, label))),
    item.description && el('p', { class: 'instruction' }, item.description),
    el('div', { class: 'actions' },
      ...Object.entries(item.next).map(([state, missing]) => el('button', {
        class: state === 'dropped' ? 'plain danger' : 'plain',
        disabled: missing.length > 0,
        title: missing.join('; '),
        onclick: () => act(() => post(`/api/items/${item.id}/state`, { state }))
      }, NEXT[state])),
      item.project_id && el('button', {
        type: 'button', class: 'plain',
        onclick: () => { discussions.openForWorkItem(item.id); ui.chooseProject(item.project_id, 'discussions') }
      }, icon('messages-square', 12), ' Discuss'),
      item.project_id && ['ready', 'implementing'].includes(item.state) && el('button', {
        type: 'button', class: 'plain',
        onclick: () => { cockpit.preselectWorkItems([item.id]); ui.chooseProject(item.project_id, 'cockpit') }
      }, icon('play', 12), ' Cockpit'),
      item.project_id && el('button', {
        type: 'button', class: 'plain',
        onclick: () => ui.chooseProject(item.project_id, 'qa')
      }, icon('circle-check', 12), ' E2E QA')),
    Object.entries(item.next).filter(([, m]) => m.length).map(([state, missing]) =>
      el('small', { class: 'block' }, `${NEXT[state]} needs: ${missing.join('; ')}`)),
    el('h3', {}, 'Acceptance criteria'),
    item.revision && el('small', {}, 'Current revision ', el('code', {}, short(item.revision))),
    el('ul', { class: 'criteria' }, item.criteria.map(c => criterionRow(item, c))),
    open && form(`criterion-${item.id}`, 'Add criterion', [
      field('Criterion', el('input', { name: 'body', required: true, maxlength: 2000 })),
      field('Check command (optional)', el('input', { name: 'checkCommand', maxlength: 2000 }))
    ], values => ui.api(`/api/items/${item.id}`, { method: 'PATCH', body: { addCriterion: values } })),
    ['ready', 'implementing', 'checking', 'review'].includes(item.state) && (() => {
      const overview = ui.overview()
      const clones = overview.repositories.filter(r =>
        item.project_repository_id ? r.project_repository_id === item.project_repository_id : r.id === item.repository_id)
      const defaults = overview.projects.find(p => p.id === item.project_id)?.settings?.worker ?? {}
      const agentSelect = el('select', { name: 'agent' }, agents.map(a =>
        el('option', { value: a.id }, a.blocked ? `${a.name} (blocked)` : a.name)))
      const computerSelect = el('select', { name: 'computer' }, ui.routingChoices(repository))
      const implWorker = workerFields(el, { id: `implement-launch-${item.id}`, inherited: agentInherited(defaults, agentSelect.value) })
      let lastAgent = agentSelect.value
      const syncImplWorker = () => {
        const agentId = agentSelect.value
        const switched = Boolean(lastAgent && agentId !== lastAgent)
        const prev = implWorker.value()
        const saved = switched
          ? (Object.hasOwn(prev, 'permission') ? { permission: prev.permission } : {})
          : prev
        lastAgent = agentId
        const profiles = workerAgents(overview, clones, { device: computerSelect.value, ids: [agentId] })
        implWorker.setAgents(profiles, saved, agentInherited(defaults, agentId))
      }
      syncImplWorker()
      agentSelect.addEventListener('change', syncImplWorker)
      computerSelect.addEventListener('change', syncImplWorker)
      return el('details', { open: item.state === 'ready' },
        el('summary', {}, 'Start an implementation task'),
        form(`implement-${item.id}`, 'Start', [
          field('Agent', agentSelect),
          field('Computer', computerSelect),
          field('Required labels', el('input', { name: 'labels', maxlength: 800, placeholder: 'os:linux, tool:docker' })),
          implWorker.node,
          field('Test command', el('input', {
            name: 'testCommand', required: true, value: item.criteria.find(c => c.check_command)?.check_command
          })),
          field('Extra instruction (optional)', el('textarea', { name: 'instruction', rows: 2 }))
        ], async ({ computer, labels, agent, testCommand, instruction }, key) => {
          const chosen = implWorker.value()
          ui.openTask((await post(`/api/items/${item.id}/implement`, {
            agent, testCommand, instruction, routing: ui.routingInput(computer, labels),
            ...(Object.keys(chosen).length ? { settings: chosen } : {})
          }, key)).id)
        }))
    })(),
    item.origin?.length > 0 && el('h3', {}, 'Where it came from'),
    item.origin?.length > 0 && el('ul', {}, item.origin.map(line => el('li', {},
      el('strong', {}, line.body), el('small', {}, ` · ${line.kind} from discovery "${line.space}"`),
      el('ul', { class: 'citations' }, line.citations.map(c => el('li', {},
        el('small', {}, [c.startMs === null ? `§${c.position}` : `${Math.floor(c.startMs / 60000)}:${String(Math.floor(c.startMs / 1000) % 60).padStart(2, '0')}`, c.speaker].filter(Boolean).join(' · ')),
        ' ', el('q', {}, c.quote))))))),
    el('h3', {}, 'Tasks'),
    el('ul', {}, item.tasks.map(t => el('li', {},
      el('button', { class: 'plain', onclick: () => ui.openTask(t.id) }, `#${t.number} ${t.mode}: ${t.instruction.split('\n')[0].slice(0, 80)}`),
      ' ', el('span', { class: `badge ${t.status}` }, t.integrated_commit ? 'merged' : t.status),
      t.delivery && el('small', {}, ' · ', el('a', { href: t.delivery.url, target: '_blank', rel: 'noopener noreferrer' }, `PR #${t.delivery.number}`),
        ` (${t.delivery.state}) · CI ${t.delivery.ciState}`,
        t.delivery.githubAuthor ? ` · GitHub @${t.delivery.githubAuthor}` : '',
        t.started_by ? ` · Initiator ${t.started_by}` : '',
        t.computer ? ` · Mac ${t.computer}` : '',
        t.agent ? ` · Agent ${ui.agentName(t.agent)}` : '')))),
    el('h3', {}, 'Decisions, questions and notes'),
    el('ul', {}, item.notes.map(noteRow)),
    form(`note-${item.id}`, 'Add', [
      field('Kind', el('select', { name: 'kind' }, ['decision', 'question', 'note'].map(k => el('option', {}, k)))),
      field('Text', el('textarea', { name: 'body', rows: 2, required: true, maxlength: 10000 }))
    ], values => post(`/api/items/${item.id}/notes`, values)),
    el('h3', {}, 'History'),
    el('ul', {}, item.events.map(e => el('li', {},
      `${e.from_state} → ${e.to_state} `, el('small', {}, new Date(e.created_at).toLocaleString()))))
  ].flat().filter(Boolean)
}

/** What is being added beside the list of work items: 'new', 'import' or nothing. */
let adding = null

function newItemForm (repositories) {
  const { el } = ui
  return el('section', { class: 'ws-card' }, el('h2', {}, 'New work item'),
    form('new-item', 'Create', [
      field('Repository', el('select', { name: 'repositoryId', required: true }, repositories.map(r =>
        el('option', { value: r.id }, r.git_address ? r.git_address.replace(/^https:\/\//, '').replace(/\.git$/, '') : r.name)))),
      field('Kind', el('select', { name: 'kind' }, el('option', {}, 'feature'), el('option', {}, 'bug'))),
      field('Title', el('input', { name: 'title', required: true, maxlength: 200 })),
      field('Description', el('textarea', { name: 'description', rows: 3, maxlength: 20000 })),
      field('First acceptance criterion', el('input', { name: 'criterion', maxlength: 2000 })),
      field('Its check command (optional)', el('input', { name: 'checkCommand', maxlength: 2000 }))
    ], async ({ criterion, checkCommand, ...values }) => {
      const criteria = criterion ? [{ body: criterion, checkCommand }] : []
      ui.openObject('item', (await post('/api/items', { ...values, criteria })).id)
    }))
}

export async function renderItems (item) {
  if (item) adding = null
  const selectedItem = item?.id
  const { el, api, draw } = ui
  const overview = ui.overview()
  const address = overview.project ? `/api/items?project=${encodeURIComponent(overview.project)}` : '/api/items'
  const items = overview.within((await api(address)).items)
  const repositories = overview.projectRepositories.filter(r => r.clones.length)
  const add = (kind, name, text, label) => el('button', {
    type: 'button', class: kind === 'new' ? '' : 'plain', title: label, 'aria-label': label, 'aria-pressed': String(adding === kind), 'data-focus': `item-${kind}`,
    onclick: () => {
      adding = adding === kind ? null : kind
      if (selectedItem) ui.openObject('item', null)
      else ui.refresh()
    }
  }, icon(name, 14), ` ${text}`)
  draw('item-list', [items, selectedItem, overview.project, adding], () => {
    $('item-list').replaceChildren(
      listHead(ui, { ...PLACES.items, actions: [
        add('new', 'plus', 'New item', 'New work item'),
        overview.project ? add('import', 'download', 'Import', 'Import GitHub issue') : null] }),
      el('ul', { class: 'item-list' }, items.map(i => el('li', { class: i.id === selectedItem ? 'selected' : '' },
        el('button', { class: 'plain', onclick: () => ui.openObject('item', i.id) },
          `${i.github_issue ? `#${i.github_issue.number} · ` : ''}${i.kind} ${i.number}: ${i.title}`),
        el('span', { class: 'badge' }, i.state)))))
  })
  const identity = item?.project_repository_id ?? item?.repository_id
  const projectDefaults = item && overview.projects.find(p => p.id === item.project_id)?.settings?.worker
  draw('item-detail', [item, projectDefaults, item && ui.agentChoices(identity), item && ui.routingChoices(identity).map(o => o.textContent), !item && [adding, overview.project, repositories.map(r => r.id)]], () => {
    $('item-detail').replaceChildren(...(item ? itemView(item) : [
      adding === 'new' ? newItemForm(repositories)
        : adding === 'import' && overview.project ? githubImportPanel(overview.project, { onImported: res => ui.openObject('item', res.id) })
          : el('p', { class: 'hint empty' }, items.length ? 'Select a work item, or add one.' : 'No work item yet. Add one, or import a GitHub issue inside a project.')]))
  })
}

/** Review and merge of the newest changed revision of a task (F60, F61, F92). */
export function changeSection (task) {
  const { el, act } = ui
  const change = task.change
  if (!change || (!change.risk.files && !task.integrated_commit)) return null
  const delivery = task.delivery
  const identityRow = el('dl', { class: 'identity-grid' },
    el('dt', {}, 'Initiator'), el('dd', {}, task.started_by || 'Not recorded'),
    el('dt', {}, 'Computer'), el('dd', {}, task.computer ? `${task.computer.name}${task.computer.online ? '' : ' (offline)'}` : '—'),
    el('dt', {}, 'Agent'), el('dd', {}, ui.agentName(task.agent)),
    delivery?.githubAuthor && [el('dt', {}, 'GitHub PR author'), el('dd', {}, `@${delivery.githubAuthor}`)])
  const deliveryCard = delivery && el('div', { class: `delivery-status ci-${delivery.ciState}` },
    el('div', { class: 'ws-row wrap' },
      el('a', { href: delivery.url, target: '_blank', rel: 'noopener noreferrer' }, `Pull request #${delivery.number}`),
      el('span', { class: `ws-chip ${delivery.state === 'merged' ? 'ok' : delivery.state === 'closed' ? 'bad' : 'run'}` }, delivery.draft ? 'draft' : delivery.state),
      el('span', { class: `ws-chip ${delivery.ciState === 'passed' ? 'ok' : delivery.ciState === 'failed' || delivery.ciState === 'unavailable' ? 'bad' : 'wait'}` },
        delivery.ciState === 'failed' ? 'Red CI · failed' : `CI: ${delivery.ciState}`),
      el('button', { type: 'button', class: 'plain', onclick: () => act(() => post(`/api/tasks/${task.id}/pull-request/sync`)) },
        icon('refresh-cw', 12), ' Sync PR & CI')),
    el('small', { class: 'block' }, `Branch `, el('code', {}, delivery.branch), ` → `, el('code', {}, delivery.baseBranch), ` · head `, el('code', {}, short(delivery.headSha))),
    delivery.mismatchReason && el('p', { class: 'error', role: 'alert' }, `Mismatch: ${delivery.mismatchReason}`),
    delivery.ciError && el('p', { class: 'error', role: 'alert' }, `CI error: ${delivery.ciError}`),
    delivery.ciChecks?.length > 0 && el('ul', { class: 'ci-check-list' }, delivery.ciChecks.map(c => el('li', {},
      c.htmlUrl ? el('a', { href: c.htmlUrl, target: '_blank', rel: 'noopener noreferrer' }, c.name) : el('span', {}, c.name),
      ' ', el('span', { class: `ws-chip ${c.state === 'passed' ? 'ok' : c.state === 'failed' || c.state === 'unavailable' ? 'bad' : 'wait'}` },
        `${c.rawState || c.state}${c.required ? ' (required)' : ''}`)))),
    delivery.reviews?.length > 0 && el('ul', { class: 'ci-check-list' }, delivery.reviews.map(r => el('li', {},
      `Review by @${r.author}: `, el('strong', {}, r.state), r.stale ? ' (stale SHA)' : ''))),
    delivery.secondReviewer && el('p', { class: 'note' },
      `Second-participant merge confirmation by ${delivery.secondReviewer.name} on `, el('code', {}, short(delivery.secondReviewer.headSha)),
      delivery.secondReviewer.note ? ` · ${delivery.secondReviewer.note}` : ''),
    delivery.mergeCommitSha && el('p', {}, 'Merged on GitHub as ', el('code', {}, short(delivery.mergeCommitSha)),
      delivery.mergedBy ? ` by @${delivery.mergedBy}` : '',
      delivery.closesIssueNumber ? (delivery.issueClosed === true ? ` · Issue #${delivery.closesIssueNumber} closed` : ` · Issue #${delivery.closesIssueNumber} closure not confirmed yet`) : ''))
  if (task.integrated_commit) {
    return el('section', { class: 'review' }, el('h3', {}, 'Merged'),
      identityRow,
      deliveryCard,
      el('p', {}, `Into ${task.default_branch} as `, el('code', {}, short(task.integrated_commit)),
        ` on ${new Date(task.integrated_at).toLocaleString()}.`))
  }
  const idle = ['succeeded', 'failed', 'cancelled', 'interrupted'].includes(task.status)
  const latest = task.reviews.at(-1)
  const current = latest && latest.head_commit === change.head && latest.base_commit === change.base
  const verdict = (value, note) => post(`/api/tasks/${task.id}/review`, { verdict: value, note, headCommit: change.head })
  const note = el('textarea', { rows: 2, maxlength: 4000, 'data-keep': `review.${task.id}` })
  const ci = task.ci
  const said = change.ci
  return el('section', { class: 'review' },
    el('h3', {}, 'Review and merge'),
    identityRow,
    el('p', {}, 'Revision ', el('code', {}, short(change.head)), ' on base ', el('code', {}, short(change.base)), ' · ',
      el('span', { class: `badge ${change.risk.level === 'low' ? 'succeeded' : change.risk.level === 'high' ? 'failed' : 'waiting'}` },
        `${change.risk.level} risk`),
      ' ',
      task.project_id && el('button', {
        type: 'button', class: 'plain',
        onclick: () => {
          xray.openForContext({
            tab: 'pr_impact',
            repoId: task.project_repository_id || '',
            selectorKind: 'pr',
            selectorValue: delivery?.number ? `#${delivery.number}` : '',
            taskId: task.id,
            workItemId: task.work_item_id || '',
            baseSha: change.base,
            headSha: change.head
          })
          ui.chooseProject(task.project_id, 'xray')
        }
      }, icon('compass', 12), ' Open PR Impact & Review')),
    (() => {
      const box = el('div', { class: 'xr-task-evidence' })
      ui.api(`/api/tasks/${encodeURIComponent(task.id)}/xray-evidence`).then(({ findings = [], marks = [] }) => {
        if (!findings.length && !marks.length) return
        box.replaceChildren(...[
          findings.length > 0 && el('div', { class: 'wb-block' },
            el('strong', {}, `Cited Audit & Review findings (${findings.length})`),
            el('ul', { class: 'ci-check-list' }, findings.map(f => el('li', {},
              el('span', {}, `${f.title} · `, el('code', {}, `${f.filePath}:${f.startLine} @ ${short(f.headSha)}`)),
              el('span', { class: `ws-chip ${f.severity === 'high' || f.severity === 'bug' ? 'bad' : 'wait'}` }, `${f.severity} · ${f.status}`))))),
          marks.length > 0 && el('div', { class: 'wb-block' },
            el('strong', {}, `File review marks (${marks.length})`),
            el('ul', { class: 'ci-check-list' }, marks.map(m => el('li', {},
              el('code', {}, `${m.filePath} @ ${short(m.headSha)}`),
              el('span', { class: `ws-chip ${m.stale ? 'wait' : m.verdict === 'ok' ? 'ok' : m.verdict === 'bug' ? 'bad' : 'wait'}` },
                `${m.verdict}${m.stale ? ' (stale)' : ''} · ${m.reviewerName}`)))))].filter(Boolean))
      }).catch(() => {})
      return box
    })(),
    el('ul', {}, change.risk.reasons.map(r => el('li', {}, r))),
    task.git_address?.startsWith('https://github.com/') && idle && el('div', { class: 'delivery-pr' },
      deliveryCard || (task.pull_request && el('p', {}, el('a', { href: task.pull_request.url, target: '_blank', rel: 'noopener noreferrer' },
        `Pull request #${task.pull_request.number}`), ' · ', el('code', {}, short(task.pull_request.head)), ' ',
        el('button', { type: 'button', class: 'plain', onclick: () => act(() => post(`/api/tasks/${task.id}/pull-request/sync`)) }, 'Sync PR & CI'))),
      task.status === 'succeeded' && task.pull_request?.head !== change.head && el('div', {},
        el('p', { class: 'hint' }, `Use Worktrees in the NightShift Mac app to push the checked task branch and open its pull request${task.github_issue ? ` (include Closes #${task.github_issue.number})` : ''}.`),
        form(`pull-request-${task.id}`, 'Share pull request', [field('GitHub pull request URL',
          el('input', { name: 'url', type: 'url', required: true }))], values => post(`/api/tasks/${task.id}/pull-request`, values)))),
    ci && el('div', {},
      el('p', {}, `Required CI checks on ${ci.repository}: ` + (said
        ? said.checks.map(c => `${c.name} ${c.state}`).join(', ')
        : `${ci.required.join(', ')} — not read for this revision`)),
      said?.error && el('p', { class: 'note' }, `CI could not be read: ${said.error}`),
      idle && task.status === 'succeeded' && el('div', { class: 'actions' },
        el('button', { class: 'plain', onclick: () => act(() => post(`/api/tasks/${task.id}/ci`)) }, 'Read CI checks'),
        ci.rerun && said?.checks.some(c => c.state === 'failed') && el('button', {
          class: 'plain', onclick: () => act(() => post(`/api/tasks/${task.id}/ci`, { rerun: true }))
        }, 'Start failed runs again'))),
    change.baseMoved && el('p', { class: 'note' }, `${task.default_branch} has moved. Refresh the task, then review it again.`),
    latest && el('p', {}, current ? `Your verdict on this revision: ${latest.verdict}. ${latest.note}`
      : `An earlier ${latest.verdict} verdict no longer applies: the revision or its base changed.`),
    idle && [
      field(change.risk.level === 'high' ? 'What you checked (required)' : 'Review note (optional)', note),
      el('div', { class: 'actions' },
        el('button', { onclick: () => act(() => verdict('approved', note.value)) }, 'Approve this revision'),
        el('button', { class: 'plain', onclick: () => act(() => verdict('changes_requested', note.value)) }, 'Request changes'),
        change.baseMoved && el('button', {
          class: 'plain', onclick: () => act(() => post(`/api/tasks/${task.id}/refresh`))
        }, 'Refresh from the base'),
        current && latest.verdict === 'approved' && !change.baseMoved && (!ci || said?.ok) && el('button', {
          onclick: () => act(() => post(`/api/tasks/${task.id}/merge`))
        }, `Squash and merge into ${task.default_branch}`))
    ])
}

/** Which work item a task belongs to, or a way to link one later. */
export function linkSection (task, items) {
  const { el } = ui
  const linked = items.find(i => i.id === task.work_item_id)
  if (linked) {
    return el('p', {}, 'Part of ', el('button', {
      class: 'plain', onclick: () => ui.openObject('item', linked.id)
    }, `${linked.kind} ${linked.number}: ${linked.title}`))
  }
  const candidates = items.filter(i => i.repository_id === task.repository_id ||
    (task.project_repository_id && i.project_repository_id === task.project_repository_id))
  if (!candidates.length || task.mode === 'decision') return null
  return form(`link-${task.id}`, 'Link', [field('Link to a work item',
    el('select', { name: 'itemId' }, candidates.map(i => el('option', { value: i.id }, `${i.kind} ${i.number}: ${i.title}`))))],
  ({ itemId }) => post(`/api/items/${itemId}/tasks`, { taskId: task.id }))
}

export const dollars = value => value === null || value === undefined ? 'no estimate' : `$${Number(value).toFixed(value && value < 1 ? 4 : 2)}`

/** An estimate with the rates and sources it was computed from. */
function costView (cost) {
  const { el } = ui
  return el('details', {}, el('summary', {}, dollars(cost.usd)),
    cost.missing.map(text => el('small', { class: 'block' }, text)),
    cost.lines.map(line => el('small', { class: 'block' },
      `${line.model}: ${count(line.units.input)} in × $${line.rate.input}, ${count(line.units.cacheRead)} cached × $${line.rate.cache_read}, ` +
      `${count(line.units.output)} out × $${line.rate.output} per 1M. Rate of ${line.rate.effective_from}, ${line.rate.source}`)))
}

const count = value => value === null || value === undefined ? 'unknown' : value.toLocaleString()
export const renderUsage = (fixedProject = '') => usageDashboard(ui, { dollars, costView, fixedProject })
