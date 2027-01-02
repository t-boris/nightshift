// BUG-035 / GitHub issue #107: the F38 import reads acceptance criteria from checklists
// and from a numbered list under an "Acceptance criteria" heading, and from nowhere else.
// The function is pure: no database, service or model is involved.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { extractChecklistCriteria } from '../server/work.mjs'

// Bodies of t-boris/nightshift issues #103 and #107 exactly as GitHub returned them on 2027-01-02.
// Copies, so that the tests do not depend on the live issues: the text of #103 is never edited.
const fixture = number => readFileSync(new URL(`./fixtures/github-issue-${number}.md`, import.meta.url), 'utf8')
const bodies = result => result.criteria.map(c => c.body)

test('#103: the eight numbered criteria under "Acceptance criteria" are imported in order and unchecked (was 0 of 8)', () => {
  const result = extractChecklistCriteria(fixture(103))
  assert.equal(result.criteria.length, 8)
  assert.equal(result.truncated, false)
  assert.ok(result.criteria.every(c => c.checked === false))
  const starts = [
    'The app window shows the 40-character commit',
    '`executor version` and `executor version --json`',
    'The value is written into the package at build time',
    'A package built from a tree with uncommitted changes',
    'Two builds of the same clean commit',
    'The release check',
    'Automated tests cover the build-time value',
    'The revision fits in the narrowest supported app window'
  ]
  starts.forEach((start, index) => assert.ok(result.criteria[index].body.startsWith(start),
    `criterion ${index + 1} starts with "${start}", got "${result.criteria[index].body.slice(0, 60)}"`))
  // The number and the marker are not part of the criterion.
  assert.ok(result.criteria.every(c => !/^\d+[.)]/.test(c.body)))
  assert.equal(result.criteria[7].body.endsWith('with a screenshot of the window attached to the pull request.'), true)
  assert.deepEqual(result.acceptanceSection, { found: true, count: 8 })
})

test('#107: its own six checkbox criteria are still imported (6 of 6) and the numbered steps of its Reproduction are not', () => {
  const body = fixture(107)
  // The body has a numbered list of four steps under "## Reproduction": a list that is not acceptance criteria.
  assert.equal([...body.matchAll(/^\d+\. /gm)].length, 4)
  const result = extractChecklistCriteria(body)
  assert.equal(result.criteria.length, 6)
  assert.equal(result.truncated, false)
  assert.ok(result.criteria.every(c => c.checked === false))
  const starts = [
    'A numbered list (`1.` or `1)`) under a heading that names acceptance criteria',
    'Numbered lists elsewhere in the issue',
    'Checkbox items keep their present behaviour',
    'An issue with an acceptance-criteria section that yields no criteria',
    'Importing the same issue again, or from two accounts at once',
    'Automated tests cover a numbered list'
  ]
  starts.forEach((start, index) => assert.ok(result.criteria[index].body.startsWith(start), `criterion ${index + 1}`))
  assert.deepEqual(result.acceptanceSection, { found: true, count: 6 })
})

test('both marker styles, "1." and "1)", are read, in the order written', () => {
  const dot = extractChecklistCriteria('## Acceptance criteria\n\n1. First\n2. Second\n3. Third')
  assert.deepEqual(bodies(dot), ['First', 'Second', 'Third'])
  const paren = extractChecklistCriteria('## Acceptance criteria\n\n1) First\n2) Second\n10) Tenth')
  assert.deepEqual(bodies(paren), ['First', 'Second', 'Tenth'])
  // The written numbers decide nothing: the order of the lines does.
  const shuffled = extractChecklistCriteria('## Acceptance criteria\n\n3. Written first\n1. Written second\n2. Written third')
  assert.deepEqual(bodies(shuffled), ['Written first', 'Written second', 'Written third'])
})

test('numbered lists outside the section are not criteria', () => {
  const body = [
    '## Steps to reproduce',
    '',
    '1. Open the page',
    '2. Press the button',
    '',
    '## Acceptance criteria',
    '',
    '1. The page opens',
    '2. The button works',
    '',
    '## How to verify',
    '',
    '1. Build the package',
    '2. Run it'
  ].join('\n')
  const result = extractChecklistCriteria(body)
  assert.deepEqual(bodies(result), ['The page opens', 'The button works'])
  // A numbered list with no such section at all gives nothing and says there was no section.
  const none = extractChecklistCriteria('## Steps to reproduce\n\n1. Open the page\n2. Press the button\n\nAcceptance criteria: it works.')
  assert.deepEqual(none.criteria, [])
  assert.deepEqual(none.acceptanceSection, { found: false, count: 0 })
})

test('mixed checkbox and numbered items keep the order of the lines and the checked state of the checkboxes', () => {
  const body = [
    '## Acceptance criteria',
    '',
    '1. Numbered one',
    '- [x] Checked box',
    '2. Numbered two',
    '* [ ] Open box',
    '3) Numbered three'
  ].join('\n')
  const result = extractChecklistCriteria(body)
  assert.deepEqual(result.criteria, [
    { body: 'Numbered one', checked: false },
    { body: 'Checked box', checked: true },
    { body: 'Numbered two', checked: false },
    { body: 'Open box', checked: false },
    { body: 'Numbered three', checked: false }
  ])
  assert.deepEqual(result.acceptanceSection, { found: true, count: 5 })
})

test('a numbered task item in the section keeps its box state and not the box text', () => {
  const result = extractChecklistCriteria('## Acceptance criteria\n\n1. [x] Done already\n2. [ ] Still to do\n3. [X] Also done')
  assert.deepEqual(result.criteria, [
    { body: 'Done already', checked: true },
    { body: 'Still to do', checked: false },
    { body: 'Also done', checked: true }
  ])
})

test('checkbox items keep their present behaviour: anywhere in the body, any bullet, fenced code excluded', () => {
  const body = [
    'Implement addition in sum.mjs.',
    '',
    '```md',
    '- [ ] Ignored checklist line inside fenced code block',
    '```',
    '',
    '- [ ] sum(2, 2) returns 4',
    '* [x] Unit test passes on checked commit',
    '+ [ ] Plus bullet',
    '  - [ ] Nested box',
    '- not a box',
    '- [] no space in the box',
    '-[ ] no space after the bullet',
    '1. Numbered but outside any acceptance section'
  ].join('\n')
  const result = extractChecklistCriteria(body)
  assert.deepEqual(result.criteria, [
    { body: 'sum(2, 2) returns 4', checked: false },
    { body: 'Unit test passes on checked commit', checked: true },
    { body: 'Plus bullet', checked: false },
    { body: 'Nested box', checked: false }
  ])
  assert.deepEqual(result.acceptanceSection, { found: false, count: 0 })
})

test('fenced code inside the section is ignored, and a heading inside a fence does not end the section', () => {
  const body = [
    '## Acceptance criteria',
    '',
    '1. Before the fence',
    '',
    '```md',
    '## Not a heading',
    '2. Numbered line inside the fence',
    '- [ ] Box inside the fence',
    '```',
    '',
    '~~~',
    '3. Numbered line inside a tilde fence',
    '~~~',
    '',
    '2. After the fence'
  ].join('\n')
  assert.deepEqual(bodies(extractChecklistCriteria(body)), ['Before the fence', 'After the fence'])
})

test('the section ends at the next heading of the same or a higher level; a deeper heading stays inside it', () => {
  const body = [
    '# Title',
    '',
    '## Acceptance criteria',
    '',
    '1. One',
    '',
    '### Functional',
    '',
    '2. Two, under a deeper heading',
    '',
    '#### Detail',
    '',
    '3. Three, deeper still',
    '',
    '## Out of scope',
    '',
    '1. Not a criterion',
    '',
    '# Another top heading',
    '',
    '1. Not a criterion either'
  ].join('\n')
  assert.deepEqual(bodies(extractChecklistCriteria(body)), ['One', 'Two, under a deeper heading', 'Three, deeper still'])
  // A section at a deeper level ends at a heading of its own level, not at a lower one above it.
  const deep = [
    '## Spec',
    '### Acceptance criteria',
    '1. In',
    '### Notes',
    '1. Out'
  ].join('\n')
  assert.deepEqual(bodies(extractChecklistCriteria(deep)), ['In'])
})

test('the heading is found by its name at any level, in any case, with decoration, and only by its whole name', () => {
  for (const heading of [
    '# Acceptance criteria',
    '### Acceptance Criteria',
    '## ACCEPTANCE CRITERIA',
    '## Acceptance criteria:',
    '## **Acceptance criteria**',
    '## Acceptance criteria ##',
    '  ## Acceptance   criteria',
    '###### _Acceptance criteria_'
  ]) {
    const result = extractChecklistCriteria(`${heading}\n\n1. Works`)
    assert.deepEqual(bodies(result), ['Works'], `heading "${heading}"`)
  }
  for (const heading of [
    '## Acceptance criteria for version two',
    '## Not acceptance criteria',
    '## Criteria',
    '## Acceptance',
    '    ## Acceptance criteria'
  ]) {
    assert.deepEqual(extractChecklistCriteria(`${heading}\n\n1. Works`).criteria, [], `heading "${heading}"`)
  }
  // Text that only says the words is not a heading.
  assert.deepEqual(extractChecklistCriteria('Acceptance criteria\n\n1. Works').criteria, [])
})

test('nested lists and continuation lines are not separate criteria', () => {
  const body = [
    '## Acceptance criteria',
    '',
    '1. Top one',
    '   wrapped onto a second line',
    '   1. Nested numbered',
    '   2. Nested numbered again',
    '   - nested bullet',
    '2. Top two',
    '',
    '- A plain bullet in the section',
    '  1. Numbered under a plain bullet',
    '',
    '3. Top three'
  ].join('\n')
  assert.deepEqual(bodies(extractChecklistCriteria(body)), ['Top one', 'Top two', 'Top three'])
})

test('plain bullets and prose in the section are not criteria, and an empty section is reported as found with none', () => {
  const plain = extractChecklistCriteria('## Acceptance criteria\n\n- It works\n- It is fast\n\nAnd it is nice.')
  assert.deepEqual(plain.criteria, [])
  assert.deepEqual(plain.acceptanceSection, { found: true, count: 0 })
  const empty = extractChecklistCriteria('## Acceptance criteria')
  assert.deepEqual(empty.acceptanceSection, { found: true, count: 0 })
  // The section yields nothing even though a checkbox elsewhere was imported: the count is the section's own.
  const elsewhere = extractChecklistCriteria('- [ ] Task elsewhere\n\n## Acceptance criteria\n\n- prose bullet')
  assert.deepEqual(bodies(elsewhere), ['Task elsewhere'])
  assert.deepEqual(elsewhere.acceptanceSection, { found: true, count: 0 })
})

test('the limit of 50 applies to numbered items too, and empty or missing input gives nothing', () => {
  const many = ['## Acceptance criteria', '', ...Array.from({ length: 60 }, (_, i) => `${i + 1}. Item ${i + 1}`)].join('\n')
  const result = extractChecklistCriteria(many)
  assert.equal(result.criteria.length, 50)
  assert.equal(result.truncated, true)
  assert.equal(result.criteria[49].body, 'Item 50')
  const exactly = extractChecklistCriteria(['## Acceptance criteria', ...Array.from({ length: 50 }, (_, i) => `${i + 1}. Item ${i + 1}`)].join('\n'))
  assert.equal(exactly.criteria.length, 50)
  assert.equal(exactly.truncated, false)
  for (const empty of ['', null, undefined]) {
    const none = extractChecklistCriteria(empty)
    assert.deepEqual(none.criteria, [])
    assert.equal(none.truncated, false)
    assert.deepEqual(none.acceptanceSection, { found: false, count: 0 })
  }
})

test('long items are cut at 2000 characters, empty items are skipped, and Windows line endings work', () => {
  const long = 'x'.repeat(2500)
  const result = extractChecklistCriteria(`## Acceptance criteria\r\n\r\n1. ${long}\r\n2. \r\n3. Third\r\n`)
  assert.equal(result.criteria.length, 2)
  assert.equal(result.criteria[0].body.length, 2000)
  assert.equal(result.criteria[1].body, 'Third')
  // A number that is not followed by a space after its dot or bracket is not a list marker (CommonMark).
  const notLists = extractChecklistCriteria('## Acceptance criteria\n\n1.5 seconds at most\n1.Glued\n2)Glued')
  assert.deepEqual(notLists.criteria, [])
})

test('a very long run of spaces in a line costs linear time: the body of an issue comes from outside', () => {
  // GitHub allows a body of 65,536 characters. A lazy match that is followed by trailing spaces takes seconds on these.
  const spaces = ' '.repeat(65000)
  const shapes = [
    `## Acceptance criteria\n\n1. a${spaces}x`,
    `- [ ] a${spaces}x`,
    `## a${spaces}x\n\n1. b`,
    `## Acceptance criteria${spaces}x`,
    `## Acceptance criteria\n\n1. a${spaces}`,
    `## a ${spaces}#`
  ]
  const started = performance.now()
  for (const body of shapes) extractChecklistCriteria(body)
  const elapsed = performance.now() - started
  assert.ok(elapsed < 1000, `six pathological bodies took ${Math.round(elapsed)} ms`)
  // Trailing whitespace of a line is not part of a criterion.
  assert.deepEqual(bodies(extractChecklistCriteria(`## Acceptance criteria\n\n1. Kept\t  \n- [ ] Box   \n`)), ['Kept', 'Box'])
})
