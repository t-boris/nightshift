// What this computer can say about itself: load, memory, free disk, uptime. Measured here, reported to the site.
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { arch, cpus, freemem, loadavg, platform, totalmem, uptime } from 'node:os'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
let revision
/** The Git commit of the code that runs here, when it is a checkout. Looked up once. */
async function commitOfThisCode () {
  revision ??= await run('git', ['-C', fileURLToPath(new URL('..', import.meta.url)), 'rev-parse', 'HEAD'], { timeout: 5000 })
    .then(({ stdout }) => stdout.trim(), () => null)
  return revision
}
const VERSION = (() => {
  try { return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version } catch { return null }
})()

/** Memory that can be given to a program: on a Mac the free, inactive and speculative pages, not only the free ones. */
async function freeMemory () {
  if (platform() !== 'darwin') return freemem()
  try {
    const { stdout } = await run('vm_stat', [], { timeout: 5000 })
    const size = Number(/page size of (\d+) bytes/.exec(stdout)?.[1])
    const pages = name => Number(new RegExp(`Pages ${name}:\\s+(\\d+)`).exec(stdout)?.[1] ?? 0)
    const free = (pages('free') + pages('inactive') + pages('speculative')) * size
    return Number.isFinite(free) && free > 0 ? free : freemem()
  } catch {
    return freemem()
  }
}

export async function measure (home) {
  const cores = cpus().length || 1
  const disk = await statfs(home).catch(() => null)
  return {
    // Load of the last minute per core, as a percentage. Above 100 means work is waiting.
    cpu: Math.round(loadavg()[0] / cores * 100),
    cores,
    memory: { total: totalmem(), free: await freeMemory() },
    disk: disk ? { total: disk.blocks * disk.bsize, free: disk.bavail * disk.bsize } : { total: null, free: null },
    uptime: Math.round(uptime()),
    node: process.version,
    platform: `${platform()} ${arch()}`,
    version: VERSION,
    revision: await commitOfThisCode()
  }
}
