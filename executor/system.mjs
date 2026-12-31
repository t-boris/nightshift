// What this computer says about its operating system, for Computers: its name, and what it cannot do. A feature that a
// system does not have is information, not a failure: the call features need programs that exist for macOS only (F79).
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { arch as architecture, release as kernelRelease } from 'node:os'

/** The programs the features need. Where the owner points an environment variable at one, the feature is available there. */
const FEATURES = [
  { id: 'call-capture', label: 'Call capture', program: 'NIGHTSHIFT_CAPTURE_BIN', need: 'the macOS program that records the sound of a call' },
  { id: 'call-notice', label: 'Noticing calls', program: 'NIGHTSHIFT_MICWATCH_BIN', need: 'the macOS program that lists what holds the microphone' },
  { id: 'dictation', label: 'Dictation', program: 'NIGHTSHIFT_CAPTURE_BIN', need: 'the macOS program that records the microphone' }
]

const NAMES = { darwin: 'macOS', linux: 'Linux', win32: 'Windows' }
const systemName = platform => NAMES[platform] ?? platform

/** Can this system do it? macOS has the programs; elsewhere only a program the owner named. */
export const featureAvailable = (id, { platform = process.platform, env = process.env } = {}) => {
  const feature = FEATURES.find(f => f.id === id)
  return platform === 'darwin' || Boolean(feature && env[feature.program])
}

/** The words for a feature this system lacks, as a command or a log says them. */
export function unavailableWords (id, platform = process.platform) {
  const feature = FEATURES.find(f => f.id === id)
  return `${feature.label} is not available on ${systemName(platform)}`
}

const releaseText = () => {
  for (const file of ['/etc/os-release', '/usr/lib/os-release']) if (existsSync(file)) return readFileSync(file, 'utf8')
  return ''
}
const field = (text, name) => new RegExp(`^${name}="?([^"\\n]+)"?\\s*$`, 'm').exec(text)?.[1]?.trim()

let macVersion
const macosVersion = () => {
  if (macVersion === undefined) {
    try { macVersion = execFileSync('/usr/bin/sw_vers', ['-productVersion'], { encoding: 'utf8', timeout: 5000 }).trim() } catch { macVersion = '' }
  }
  return macVersion
}

/**
 * The report. Everything is injectable so that a test can describe another system: `release` is the text of
 * /etc/os-release, `version` the macOS version, `sandbox` what `sandboxStatus()` found.
 */
export function describeSystem ({
  platform = process.platform, arch = architecture(), kernel = kernelRelease(), release, version, env = process.env, sandbox = null
} = {}) {
  let name
  if (platform === 'linux') {
    const text = release ?? releaseText()
    name = field(text, 'PRETTY_NAME') ?? field(text, 'NAME') ?? 'Linux'
  } else if (platform === 'darwin') {
    name = ['macOS', version ?? macosVersion()].filter(Boolean).join(' ')
  } else name = systemName(platform)
  return {
    name: name.slice(0, 60),
    platform,
    arch,
    kernel,
    unavailable: FEATURES.filter(f => !featureAvailable(f.id, { platform, env }))
      .map(f => ({ id: f.id, why: `${f.label} needs ${f.need}. There is none for ${systemName(platform)} yet` })),
    sandbox
  }
}

/** The names of the features, as Computers lists them. */
export const featureLabels = Object.fromEntries(FEATURES.map(f => [f.id, f.label]))
