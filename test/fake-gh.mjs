#!/usr/bin/env node
// Stand-in for `gh`. It answers from the JSON file named by NIGHTSHIFT_FAKE_GH and records each call.
import { appendFileSync, readFileSync } from 'node:fs'

const file = process.env.NIGHTSHIFT_FAKE_GH
const args = process.argv.slice(2)
appendFileSync(`${file}.log`, `${args.join(' ')}\n`)
const state = JSON.parse(readFileSync(file, 'utf8'))
if (state.down) {
  console.error('gh: could not connect to api.github.com')
  process.exit(1)
}
if (args[0] === 'api') {
  console.log(JSON.stringify(args[1].includes('/check-runs') ? { check_runs: state.runs ?? [] } : { statuses: [] }))
} else if (args[1] === 'list') {
  console.log(JSON.stringify([{ databaseId: 7, conclusion: 'failure' }, { databaseId: 8, conclusion: 'success' }]))
}
