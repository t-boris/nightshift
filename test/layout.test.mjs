// The site has one layout: every place is listed once, has one name, and its page starts with that name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createBrowser } from './dom-harness.mjs'
import { createDatabase, Service } from './helpers.mjs'
import { GROUPS, PLACES } from '../web/layout.js'

// The sections that a screen of the site draws, and its element.
const SCREENS = { tasks: 'app', items: 'items', flows: 'flows', discovery: 'discovery', usage: 'usage' }

const sections = GROUPS.flatMap(group => group.sections)

test('every section of a project has its own name and icon', () => {
  for (const key of ['id', 'title', 'icon']) assert.equal(new Set(sections.map(s => s[key])).size, sections.length, `two sections share a ${key}`)
  for (const s of sections) assert.ok(s.lead, `${s.id} says what it is for`)
})

test('a page is called what the navigation and the breadcrumb call it, and a form opens only when asked for', async t => {
  const service = new Service(await createDatabase('ns_layout'))
  await service.start()
  t.after(() => service.stop())
  await service.signIn()
  const made = await service.call('/api/projects', { method: 'POST', body: { name: 'Alpha' }, headers: { 'Idempotency-Key': crypto.randomUUID() } })
  const project = made.body.id
  const browser = createBrowser({ baseUrl: service.url })
  t.after(() => browser.close())
  const win = await browser.openWindow({ url: `/#/projects/${project}/overview`, cookie: service.cookie })

  for (const { id, title } of sections) {
    await win.eval(`location.hash = '#/projects/${project}/${id}'`)
    const main = SCREENS[id] ?? 'projects'
    await win.waitFor(`return !document.getElementById('${main}').hidden && document.querySelector('#project-nav [data-facet="${id}"]')?.getAttribute('aria-current') === 'true' &&
      document.querySelector('#${main} h1')?.textContent === arg`, `${id} starts with its name`, 10000, title)
    const crumbs = await win.eval(`return [...document.querySelectorAll('#breadcrumbs li')].map(li => li.textContent)`)
    assert.equal(crumbs[1], 'Alpha')
    if (id === 'settings') assert.equal(crumbs[2], title)
    else if (id !== 'overview') assert.equal(crumbs.at(-1), title)
    assert.equal(await win.eval(`return document.querySelectorAll('#${main} h1').length`), 1, `${id} has one title`)
  }

  for (const view of ['projects', 'discovery', 'flows', 'usage', 'spending', 'account']) {
    await win.eval(`location.hash = '#/${view}'`)
    await win.waitFor(`return !document.getElementById('${view}').hidden && document.querySelector('#${view} h1')?.textContent === arg`, `${view} starts with its name`, 10000, PLACES[view].title)
  }
  await win.eval(`location.hash = '#/spending'`)
  await win.waitFor(`return document.querySelector('#spending .page-tabs [aria-current="page"]')?.textContent === 'Limits and costs' &&
    document.querySelector('#views [data-view="usage"]').getAttribute('aria-current') === 'page'`, 'usage and costs are one place with two tabs')

  // The form of a work item is beside the list only after New item.
  await win.eval(`location.hash = '#/projects/${project}/items'`)
  await win.waitFor(`return !document.getElementById('items').hidden && !!document.querySelector('[data-focus="item-new"]')`, 'work items')
  assert.equal(await win.eval(`return document.querySelectorAll('#items form').length`), 0)
  await win.eval(`document.querySelector('[data-focus="item-new"]').click()`)
  await win.waitFor(`return !!document.querySelector('#item-detail [name="title"]')`, 'form of a new item')

  // Start → New task goes to Tasks with the form open and the cursor in it; closing it gives the focus back.
  await win.eval(`location.hash = '#/projects/${project}/overview'`)
  await win.waitFor(`return !!document.querySelector('.ws-start')`, 'overview')
  await win.eval(`document.querySelector('.ws-start').click()`)
  await win.waitFor(`return !!document.querySelector('.ws-start-menu')`, 'Start menu')
  await win.eval(`[...document.querySelectorAll('.ws-start-menu button')].find(b => b.textContent.includes('New task')).click()`)
  await win.waitFor(`return document.getElementById('app').classList.contains('composing') && document.activeElement?.id === 'instruction'`, 'new task form')
  await win.eval(`document.getElementById('close-task').click()`)
  assert.deepEqual(await win.eval(`return [document.getElementById('app').classList.contains('composing'), document.activeElement?.dataset?.focus]`), [false, 'new-task'])
  assert.deepEqual(await win.eval('return __harness.errors'), [])
})
