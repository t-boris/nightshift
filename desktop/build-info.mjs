// Writes the revision the app is built from into the package (#103). `tauri build` runs it before every build, after
// share.mjs. The value comes from the source tree that is packaged, never from the environment and never from a flag:
// there is nothing to set, so a package cannot be made to claim a commit it was not built from.
//
//   node desktop/build-info.mjs              write desktop/src-tauri/build-info.json
//
// Two builds of one clean commit write the same bytes (no time, no path, no machine name). A tree with changes that
// are not committed is written as dirty. Without a Git checkout there is no honest value, so the build stops.
import { execFileSync } from 'node:child_process'
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serializeBuildInfo } from '../executor/build-info.mjs'

const here = dirname(fileURLToPath(import.meta.url))
/** Where the package takes the file from: tauri.conf.json lists it as a resource. */
export const TARGET = join(here, 'src-tauri', 'build-info.json')

// The folders tauri.conf.json copies into the package. A file Git ignores inside one of them still ends up in the
// package, so it makes the build dirty too. Everything else that is ignored (node_modules, target, ui/shared) is
// generated from tracked files and is not part of what the commit says.
const PACKAGED = ['executor', 'shared', 'skills']

const git = (repository, ...args) => execFileSync('git', ['-C', repository, '--no-optional-locks', ...args],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })

/** The commit of the tree at `repository` and whether it has anything the commit does not say. */
export function describeTree (repository) {
  let top
  try {
    top = git(repository, 'rev-parse', '--show-toplevel').trim()
  } catch {
    throw new Error(`${repository} is not a Git checkout, so the build has no commit to record. Build from a checkout`)
  }
  const commit = git(repository, 'rev-parse', 'HEAD').trim()
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`Git gave ${JSON.stringify(commit)}, not a full commit`)
  const changed = git(top, 'status', '--porcelain', '--untracked-files=all')
  const ignoredInside = git(top, 'status', '--porcelain', '--ignored', '--untracked-files=all', '--', ...PACKAGED)
    .split('\n').some(line => line.startsWith('!! '))
  return { commit, dirty: changed.trim() !== '' || ignoredInside }
}

/** Write the file. `target` is only for tests. */
export function writeBuildInfo (repository, target = TARGET) {
  const info = describeTree(repository)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, serializeBuildInfo(info))
  return info
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const { commit, dirty } = writeBuildInfo(join(here, '..'))
    console.log(`Build revision ${commit}${dirty ? ' (uncommitted changes: this build is marked dirty)' : ''}`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
