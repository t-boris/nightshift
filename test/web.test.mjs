// The site is served from an explicit list, so a file that is imported but not listed breaks the page.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createDatabase, Service } from './helpers.mjs'

let service

before(async () => {
  service = new Service(await createDatabase('ns_web'))
  await service.start()
})
after(() => service.stop())

test('every file the page asks for is served, and every backdrop is offered', async () => {
  const seen = new Set()
  const pending = ['/']
  const scenes = []
  while (pending.length) {
    const path = pending.pop()
    if (seen.has(path)) continue
    seen.add(path)
    const response = await fetch(new URL(path, service.url))
    assert.equal(response.status, 200, path)
    const text = await response.text()
    const found = path === '/'
      ? [...text.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css|png|webmanifest))"/g)]
      : path.endsWith('.js') ? [...text.matchAll(/from '(\.\/[^']+\.js)'/g)] : []
    pending.push(...found.map(m => new URL(m[1], new URL(path, service.url)).pathname))
    if (path === '/manifest.webmanifest') pending.push(...JSON.parse(text).icons.map(i => i.src))
    if (path.startsWith('/backdrops/') && path !== '/backdrops/host.js') {
      const module = await import(`../web${path}`)
      scenes.push(...module.default.map(scene => scene.id))
    }
  }
  assert.equal(scenes.length, 18)
  assert.equal(new Set(scenes).size, 18)
})
