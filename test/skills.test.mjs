// The skills that can be given to an agent: what NightShift ships, how a skill's header is read, and how skills are
// handed to the agents.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { claudePlugin, header, lendToCodex, ownSkills } from '../executor/skills.mjs'

const directory = mkdtempSync(join(tmpdir(), 'ns-skills-'))
const skill = (name, text) => {
  mkdirSync(join(directory, name), { recursive: true })
  writeFileSync(join(directory, name, 'SKILL.md'), text)
  return join(directory, name, 'SKILL.md')
}

test('the header of a skill is read, folded descriptions included', () => {
  assert.deepEqual(header(skill('plain', '---\nname: plain\ndescription: Does one thing.\n---\nBody')),
    { name: 'plain', description: 'Does one thing.' })
  assert.deepEqual(header(skill('quoted', '---\nname: "quoted"\ndescription: \'Says "hello"\'\n---\n')),
    { name: 'quoted', description: 'Says "hello"' })
  assert.deepEqual(header(skill('folded', '---\nname: folded\ndescription: >\n  First line\n  second line\nother: x\n---\n')),
    { name: 'folded', description: 'First line second line' })
  assert.equal(header(skill('headless', 'No header here')), null)
  assert.equal(header(join(directory, 'missing', 'SKILL.md')), null)
})

test('NightShift ships skills that say what they are for', () => {
  const own = ownSkills()
  assert.deepEqual(own.map(s => s.name).sort(), ['computer-check', 'computer-cleanup'])
  for (const s of own) {
    assert.equal(s.source, 'nightshift')
    assert.ok(s.description.length > 40, `${s.name} needs a description`)
    assert.ok(readFileSync(s.path, 'utf8').length > 300)
  }
})

test('Claude Code is given a folder with exactly the chosen skills', () => {
  const home = join(directory, 'home')
  const [check, cleanup] = ownSkills()
  const folder = claudePlugin(home, [check])
  assert.equal(JSON.parse(readFileSync(join(folder, '.claude-plugin', 'plugin.json'), 'utf8')).name, 'nightshift-skills')
  assert.deepEqual(readdirSync(join(folder, 'skills')), [check.name])
  assert.ok(lstatSync(join(folder, 'skills', check.name)).isSymbolicLink())
  assert.ok(existsSync(join(folder, 'skills', check.name, 'SKILL.md')))
  // Another choice is another folder; asking again for the same one leaves it as it was.
  assert.notEqual(claudePlugin(home, [check, cleanup]), folder)
  assert.equal(claudePlugin(home, [check]), folder)
})

test('Codex is lent only the chosen skills of NightShift, and nothing from an earlier launch stays', () => {
  const desk = join(directory, 'desk')
  mkdirSync(desk)
  const [check, cleanup] = ownSkills()
  const theirs = { name: 'fake:docs', source: 'agent', path: '/elsewhere/docs/SKILL.md' }
  const items = lendToCodex(desk, [check, theirs])
  assert.deepEqual(items.map(i => i.name), ['computer-check', 'fake:docs'])
  assert.equal(items[0].path, realpathSync(check.path))
  // What Codex has of its own is named, not copied.
  assert.equal(items[1].path, '/elsewhere/docs/SKILL.md')
  assert.deepEqual(readdirSync(join(desk, '.agents', 'skills')), ['computer-check'])
  lendToCodex(desk, [cleanup])
  assert.deepEqual(readdirSync(join(desk, '.agents', 'skills')), ['computer-cleanup'])
  assert.deepEqual(lendToCodex(desk, []), [])
  assert.ok(!existsSync(join(desk, '.agents', 'skills')))
})

test.after(() => rmSync(directory, { recursive: true, force: true }))
