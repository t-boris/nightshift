// Does the Mac package say it was built from the commit being released? (#103)
//
// The package is the .app that `tauri build` makes. The revision it was built from is a file inside it, and the copy
// of the executor inside it reports that file. Both are read here, and both must name the commit and a clean tree:
// a package built from another commit, from uncommitted changes, or with no revision at all is a failed release.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BUILD_INFO_FILE, parseBuildInfo } from '../executor/build-info.mjs'

/** What the package's own program says about its version, asked from an empty home so that no site is involved. */
function bundledVersion (resources) {
  const home = mkdtempSync(join(tmpdir(), 'ns-package-check-'))
  try {
    const out = execFileSync(process.execPath, [join(resources, 'executor', 'cli.mjs'), 'version', '--json'], {
      encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NIGHTSHIFT_HOME: home }
    })
    return JSON.parse(out)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

/**
 * Returns what the package says when it names `expected` (a full 40-character commit) and a clean tree.
 * Throws one error that lists everything that is wrong.
 */
export function checkPackage (app, expected) {
  if (!/^[0-9a-f]{40}$/.test(expected ?? '')) throw new Error('The release check needs the full 40-character commit that is being released')
  const resources = join(app, 'Contents', 'Resources')
  const file = join(resources, BUILD_INFO_FILE)
  if (!existsSync(file)) throw new Error(`${app} has no ${BUILD_INFO_FILE}: the package does not say which commit it was built from`)
  const problems = []
  let info
  try {
    info = parseBuildInfo(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${file}: ${error.message}`)
  }
  if (info.commit !== expected) problems.push(`the package was built from ${info.commit}, not from ${expected}`)
  if (info.dirty) problems.push('the package was built from a tree with uncommitted changes')

  // The program inside the package must say the same, and must have got it from the package, not from a Git checkout.
  let said
  try {
    said = bundledVersion(resources)
  } catch (error) {
    problems.push(`the program inside the package could not report its version: ${error.message.split('\n')[0]}`)
  }
  if (said) {
    if (said.source !== 'package') problems.push(`the program inside the package reads its version from ${said.source ?? 'nowhere'}, not from the package`)
    if (said.commit !== info.commit) problems.push(`the program inside the package says ${said.commit}, the file says ${info.commit}`)
    if (said.dirty !== info.dirty) problems.push('the program inside the package disagrees with the file about uncommitted changes')
  }
  if (problems.length) throw new Error(`${app} is not the release of ${expected.slice(0, 12)}:\n- ${problems.join('\n- ')}`)
  return info
}
