import { constants, accessSync, lstatSync, mkdirSync, realpathSync, openSync, fstatSync, closeSync, readFileSync } from 'node:fs'
import { dirname, join, relative, isAbsolute } from 'node:path'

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
  if (!current) mkdirSync(path, { mode: 0o700, recursive: true })
  return path
}

const localEnv = { PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' }
const authConfig = store => ['-c', `cli_auth_credentials_store="${store}"`, '-c', 'forced_login_method="chatgpt"']

/** A private Codex profile used only by the local executor's login and credential broker. */
export function managerCodexProfile (executorHome) {
  if (!projectCodexAvailable()) throw new Error('Project-only access requires Codex in Applications or Homebrew and macOS sandbox support')
  const directory = privateDirectory(realpathSync(executorHome), 'manager-codex')
  return { binary: binaries.find(executable), args: authConfig('file'), directory, env: { ...localEnv, HOME: process.env.HOME ?? directory, CODEX_HOME: directory } }
}

/** Only the access token goes to Codex over its private app-server pipe. Never forward the refresh token. */
export function managerAccess (profile) {
  let file
  try {
    file = openSync(join(profile.directory, 'auth.json'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const stat = fstatSync(file)
    if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077) || stat.size > 1024 * 1024) return null
    const { tokens } = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof tokens?.access_token !== 'string' || !tokens.access_token || typeof tokens.account_id !== 'string' || !tokens.account_id) return null
    return { accessToken: tokens.access_token, chatgptAccountId: tokens.account_id }
  } catch { return null } finally { if (file !== undefined) closeSync(file) }
}

/** Every descendant of the manager process inherits these restrictions, including commands and tools. */
export function projectCodexLaunch (directory, { executorHome, readOnly = false } = {}) {
  const profile = managerCodexProfile(executorHome)
  const root = realpathSync(directory)
  const home = privateDirectory(root, '.nightshift-manager')
  const temporary = privateDirectory(home, 'tmp')
  const fromRoot = relative(root, profile.directory)
  if (!fromRoot || (!isAbsolute(fromRoot) && !fromRoot.startsWith('../'))) throw new Error('Keep the NightShift state directory outside the project folder')
  const subpath = path => `(subpath ${JSON.stringify(path)})`
  const locations = ['/Users', '/Volumes', '/private/tmp', '/private/var/folders', '/private/var/root', '/private/var/mobile']
  const outside = locations.map(path => `(require-all ${subpath(path)} (require-not ${subpath(root)}))`)
  const ancestors = new Set()
  for (let path = dirname(root); dirname(path) !== path; path = dirname(path)) ancestors.add(`(literal ${JSON.stringify(path)})`)
  const sandbox = `(version 1)(allow default)(deny file-read* ${outside.join(' ')})` +
    `(allow file-read-metadata ${[...ancestors].join(' ')})` +
    `(deny file-write*)(allow file-write* ${subpath(readOnly ? home : root)} (literal "/dev/null"))` +
    `(deny file-read* file-write* ${subpath(profile.directory)} (literal ${JSON.stringify(join(home, 'auth.json'))}))` +
    '(deny appleevent-send)'
  return {
    binary: seatbelt,
    prefix: ['-p', sandbox, profile.binary],
    args: [...authConfig('ephemeral'), '-c', 'history.persistence="none"', '-c', `log_dir=${JSON.stringify(temporary)}`, '-c', `sqlite_home=${JSON.stringify(temporary)}`],
    profile,
    env: { ...localEnv, HOME: home, CODEX_HOME: home, TMPDIR: temporary }
  }
}
