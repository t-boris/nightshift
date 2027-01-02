// The pages of the site take their helpers from one `ui` object. A module that reaches them through `ui.` must do so
// everywhere: a bare `api(` inside a function that never took it from `ui` is only found when someone presses the icon.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { root } from './helpers.mjs'

for (const file of ['computers.js', 'voice.js', 'inbox.js', 'projects.js', 'workspace.js', 'discovery.js', 'xray.js', 'cockpit.js', 'qa.js', 'discussions.js', 'files.js', 'deployments.js']) {
  test(`${file} reaches the page helpers only through ui`, () => {
    const source = readFileSync(join(root, 'web', file), 'utf8')
    assert.match(source, /\bui\.api\(/, `${file} is expected to call the API through ui.api`)
    assert.doesNotMatch(source, /(?<![.\w])api\(/, `${file} calls api( without ui.: use ui.api(`)
  })
}
