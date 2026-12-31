// Keeping this computer's NightShift current, and running it at login. Nothing here is done unless the owner types the command.
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, platform, userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** The folder this code runs from. */
export const appDirectory = () => realpathSync(fileURLToPath(new URL('..', import.meta.url)))

/** The copy the installer made, and the only one `update` changes: a developer's own checkout is never moved. */
export const installedDirectory = home => join(home, 'app')

const git = (directory, ...args) => run('git', ['-C', directory, ...args], { timeout: 120000 }).then(({ stdout }) => stdout.trim())

export const commitOf = directory => git(directory, 'rev-parse', 'HEAD').catch(() => null)

/** What the site says it runs: the short revision and the full commit (null when it was not told). */
export async function siteVersion (site) {
  const answer = await fetch(new URL('/api/version', site), { signal: AbortSignal.timeout(15000) })
  if (!answer.ok) throw new Error(`The site answered ${answer.status} when asked which version it runs`)
  const { revision = null, commit = null } = await answer.json()
  return { revision, commit: /^[0-9a-f]{40}$/.test(commit ?? '') ? commit : null }
}

/**
 * Bring a checkout to the commit the site runs. It refuses a folder with changes of its own, goes only to the commit
 * the site named, and checks that Git ended up on exactly that hash: the hash covers every file, so nothing else is fetched.
 */
export async function update (directory, wanted) {
  if (!/^[0-9a-f]{40}$/.test(wanted ?? '')) throw new Error('The site does not say which version it runs. Nothing was changed')
  const top = await git(directory, 'rev-parse', '--show-toplevel').catch(() => null)
  if (!top || realpathSync(top) !== realpathSync(directory)) throw new Error(`${directory} is not a Git checkout of its own`)
  if (await git(directory, 'status', '--porcelain')) {
    throw new Error(`${directory} has changes of its own. Commit or discard them first. Nothing was changed`)
  }
  const before = await commitOf(directory)
  if (before === wanted) return { before, after: wanted, changed: false }
  // A commit can be asked for by name; if the remote does not allow that, the branches bring it.
  await git(directory, 'fetch', '--quiet', 'origin', wanted).catch(() => git(directory, 'fetch', '--quiet', 'origin'))
  await git(directory, 'cat-file', '-e', `${wanted}^{commit}`).catch(() => {
    throw new Error(`The remote does not have the commit ${wanted.slice(0, 7)} that the site runs`)
  })
  await git(directory, 'checkout', '--quiet', '--detach', wanted)
  const after = await commitOf(directory)
  if (after !== wanted) throw new Error(`Git ended at ${after?.slice(0, 7)}, not at ${wanted.slice(0, 7)}`)
  return { before, after, changed: true }
}

const LABEL = 'ai.nightshift.executor'
const UNIT = 'nightshift-executor.service'

/** The PATH of the terminal that asks, without repeats and without folders that are not there. */
const tidy = path => [...new Set((path ?? '').split(':').filter(Boolean))].filter(directory => existsSync(directory)).join(':') || '/usr/bin:/bin'

const xml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const quoted = value => `"${String(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%')}"`

// Unlike ExecStart= and Environment=, these systemd path fields treat quotation marks as literal characters.
function systemdPath (value) {
  if (!value.startsWith('/') || /[\0\r\n]/.test(value)) throw new Error('The service needs an absolute path on one line')
  return value.replaceAll('%', '%%')
}

/**
 * The files and commands that run the executor at login. Returned, not run, so the owner can read them (`--dry-run`)
 * and tests can check them. `path` is the PATH of the terminal that asks: an agent's own program is found through it.
 */
export function servicePlan ({ system = platform(), home, node = process.execPath, cli, path = process.env.PATH, user = homedir(), uid = process.getuid?.(), account = userInfo().username }) {
  const log = join(home, 'executor.log')
  path = tidy(path)
  const custom = home !== join(user, '.nightshift')
  if (system === 'darwin') {
    const file = join(user, 'Library', 'LaunchAgents', `${LABEL}.plist`)
    const target = `gui/${uid}/${LABEL}`
    const entries = {
      PATH: path, HOME: user, ...(custom ? { NIGHTSHIFT_HOME: home } : {})
    }
    return {
      system, file, log,
      content: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${xml(node)}</string><string>${xml(cli)}</string><string>start</string></array>
  <key>EnvironmentVariables</key>
  <dict>${Object.entries(entries).map(([k, v]) => `<key>${k}</key><string>${xml(v)}</string>`).join('')}</dict>
  <key>WorkingDirectory</key><string>${xml(home)}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict>
</plist>
`,
      install: [['launchctl', 'bootout', target], ['launchctl', 'bootstrap', `gui/${uid}`, file]],
      uninstall: [['launchctl', 'bootout', target]],
      restart: [['launchctl', 'kickstart', '-k', target]],
      status: ['launchctl', 'print', target]
    }
  }
  if (system === 'linux') {
    const file = join(user, '.config', 'systemd', 'user', UNIT)
    return {
      system, file, log,
      content: `[Unit]
Description=NightShift executor
After=network-online.target

[Service]
ExecStart=${quoted(node)} ${quoted(cli)} start
Environment=${quoted(`PATH=${path}`)}
${custom ? `Environment=${quoted(`NIGHTSHIFT_HOME=${home}`)}\n` : ''}WorkingDirectory=${systemdPath(home)}
Restart=on-failure
RestartSec=30
StandardOutput=append:${systemdPath(log)}
StandardError=append:${systemdPath(log)}

[Install]
WantedBy=default.target
`,
      install: [['systemctl', '--user', 'daemon-reload'], ['systemctl', '--user', 'enable', '--now', UNIT]],
      uninstall: [['systemctl', '--user', 'disable', '--now', UNIT], ['systemctl', '--user', 'daemon-reload']],
      // A user service runs only while its user is logged in, unless lingering is on: then it starts at boot (F79).
      // `marker` records that the installer turned it on, so that uninstall takes back only that.
      linger: {
        user: account,
        show: ['loginctl', 'show-user', account, '--property=Linger', '--value'],
        enable: ['loginctl', 'enable-linger', account],
        disable: ['loginctl', 'disable-linger', account],
        command: `sudo loginctl enable-linger ${account}`,
        marker: join(home, 'linger-set-by-nightshift')
      },
      restart: [['systemctl', '--user', 'restart', UNIT]],
      status: ['systemctl', '--user', 'is-active', UNIT]
    }
  }
  throw new Error('Starting at login is set up on macOS and Linux only. Run `start` in a terminal instead')
}

const tryRun = (command, args, env = process.env) => run(command, args, { timeout: 30000, env }).then(() => true, () => false)
const answer = (command, args, env) => run(command, args, { timeout: 30000, env }).then(({ stdout }) => stdout.trim(), () => null)

/** Is lingering on for the user: 'yes', 'no', or null when logind does not say. */
export const lingering = (plan, env = process.env) => plan.linger ? answer(plan.linger.show[0], plan.linger.show.slice(1), env) : Promise.resolve(null)

/** Turn lingering on, unless it is on already. Without sudo: when the system refuses, the owner is told the exact line instead. */
async function enableLingering (plan, env) {
  const { enable, command, marker } = plan.linger
  const now = await lingering(plan, env)
  if (now === null) return { state: 'unknown', command }
  if (now === 'yes') return { state: 'on', command }
  if (!await tryRun(enable[0], enable.slice(1), env)) return { state: 'refused', command }
  writeFileSync(marker, `${new Date().toISOString()}\n`, { mode: 0o600 })
  return { state: 'enabled', command }
}

/** What to tell the owner about starting at boot. Empty where there is no such thing (macOS starts it at login). */
export function lingerNote (plan, linger) {
  if (!plan.linger || !linger) return ''
  const { user } = plan.linger
  if (linger.state === 'enabled') return `Lingering is on for ${user}: the executor starts at boot, before anyone logs in. \`service uninstall\` turns it off again`
  if (linger.state === 'on') return `Lingering is already on for ${user}: the executor starts at boot`
  if (linger.state === 'unknown') return `Could not check whether the executor starts at boot (loginctl did not answer). It starts when you log in. To start it at boot too, run once: ${linger.command}`
  return `The executor starts when you log in, not at boot. To start it at boot too, run once: ${linger.command}`
}

/** Write the file and start it. The first command only clears an older copy, so its failure is fine. */
export async function installService (plan, { env = process.env } = {}) {
  mkdirSync(dirname(plan.file), { recursive: true })
  writeFileSync(plan.file, plan.content, { mode: 0o644 })
  for (const [index, [command, ...args]] of plan.install.entries()) {
    const done = await tryRun(command, args, env)
    if (!done && index === plan.install.length - 1) throw new Error(`${command} ${args.join(' ')} failed. The file stays at ${plan.file}`)
  }
  return { linger: plan.linger ? await enableLingering(plan, env) : undefined }
}

/** Take back what install did: the unit, and lingering only if install is what turned it on. */
export async function removeService (plan, { env = process.env } = {}) {
  for (const [command, ...args] of plan.uninstall) await tryRun(command, args, env)
  rmSync(plan.file, { force: true })
  if (plan.linger && existsSync(plan.linger.marker)) {
    const [command, ...args] = plan.linger.disable
    if (!await tryRun(command, args, env)) {
      throw new Error(`Could not turn off lingering for ${plan.linger.user}. Run service uninstall again to retry`)
    }
    rmSync(plan.linger.marker, { force: true })
  }
}

export const serviceInstalled = plan => existsSync(plan.file)
export function serviceRunning (plan, { env = process.env } = {}) {
  const [command, ...args] = plan.status
  return tryRun(command, args, env)
}
export const restartService = async plan => { for (const [command, ...args] of plan.restart) await tryRun(command, args) }
