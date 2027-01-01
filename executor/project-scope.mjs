import { constants, accessSync, lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'

const seatbelt = '/usr/bin/sandbox-exec'
const binaries = [
  '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
  '/opt/homebrew/bin/codex', '/usr/local/bin/codex'
]

const executable = path => {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch { return false }
}

export function projectCodexAvailable () {
  return process.platform === 'darwin' && executable(seatbelt) && binaries.some(executable)
}

function privateDirectory (parent, name) {
  const path = join(parent, name)
  const current = lstatSync(path, { throwIfNoEntry: false })
  if (current && !current.isDirectory()) throw new Error('The isolated manager state must be a directory inside the project')
  if (!current) mkdirSync(path, { mode: 0o700 })
  return path
}

/** Every descendant of the manager process inherits these restrictions, including commands and tools. */
export function projectCodexLaunch (directory, { readOnly = false } = {}) {
  if (!projectCodexAvailable()) throw new Error('Project-only access requires Codex in Applications or Homebrew and macOS sandbox support')
  const root = realpathSync(directory)
  const home = privateDirectory(root, '.nightshift-manager')
  const temporary = privateDirectory(home, 'tmp')
  const subpath = path => `(subpath ${JSON.stringify(path)})`
  const locations = ['/Users', '/Volumes', '/private/tmp', '/private/var/folders', '/private/var/root', '/private/var/mobile']
  const outside = locations.map(path => `(require-all ${subpath(path)} (require-not ${subpath(root)}))`)
  const ancestors = []
  for (let path = dirname(root); dirname(path) !== path; path = dirname(path)) ancestors.push(`(literal ${JSON.stringify(path)})`)
  const profile = `(version 1)(allow default)(deny file-read* ${outside.join(' ')})` +
    (ancestors.length ? `(allow file-read-metadata ${ancestors.join(' ')})` : '') +
    `(deny file-write*)(allow file-write* ${subpath(readOnly ? home : root)} (literal "/dev/null"))(deny appleevent-send)`
  return {
    binary: seatbelt,
    prefix: ['-p', profile, binaries.find(executable)],
    // Only the dedicated agent home is visible. Do not inherit credentials or load the owner’s Codex profile.
    env: { HOME: home, CODEX_HOME: home, TMPDIR: temporary, PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' }
  }
}
