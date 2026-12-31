import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from 'node:fs'
import { join, sep } from 'node:path'
import { isSecretFile } from '../shared/output-policy.mjs'

export const REMOVED = '[removed on the computer]'
const SECRET_ENV = /(?:^|_)(?:TOKEN|PASSWORD|PASSWD|SECRET|AUTH|AUTHORIZATION|API_KEY|ACCESS_KEY|PRIVATE_KEY|CREDENTIALS|DATABASE_URL)(?:_|$)/i
const PROVIDER_TOKEN = /\b(?:gh[pousr]_[A-Za-z0-9_]{24,}|github_pat_[A-Za-z0-9_]{24,}|sk-[A-Za-z0-9_-]{24,}|xox[aboprs]-[A-Za-z0-9-]{16,}|AKIA[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{30,})\b/g
const BEARER = /(\bAuthorization *: *Bearer +)[A-Za-z0-9._~+/-]{8,}=*/gi
const PRIVATE_KEY = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----/g
const LIMIT = 64 * 1024

export class OutputRedactor {
  #directory
  #files
  #values = new Set()
  #versions = new Map()
  #ordered = []
  #unreadable = false

  constructor ({ env = process.env, files = [] } = {}) {
    this.#files = files.filter(isSecretFile)
    for (const [name, value] of Object.entries(env)) {
      if (SECRET_ENV.test(name) && typeof value === 'string' && value.length >= 4) this.#values.add(value)
    }
    this.#sort()
  }

  open (directory) { this.#directory = realpathSync(directory) }

  #sort () { this.#ordered = [...this.#values].sort((a, b) => b.length - a.length) }

  #read () {
    if (!this.#directory || this.#unreadable) return
    const oldSize = this.#values.size
    for (const name of this.#files) {
      let descriptor
      try {
        const path = realpathSync(join(this.#directory, name))
        if (!path.startsWith(this.#directory + sep)) throw new Error('Marked file is outside the checkout')
        descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
        const stat = fstatSync(descriptor)
        if (!stat.isFile() || stat.size > LIMIT) throw new Error('Marked file is not a small regular file')
        const version = [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':')
        if (this.#versions.get(path) === version) continue
        const buffer = Buffer.alloc(LIMIT + 1)
        let length = 0
        while (length < buffer.length) {
          const read = readSync(descriptor, buffer, length, buffer.length - length, null)
          if (read === 0) break
          length += read
        }
        if (length > LIMIT) throw new Error('Marked file grew while reading')
        for (const line of buffer.toString('utf8', 0, length).split(/\r?\n/).map(line => line.trim()).filter(Boolean)) {
          this.#values.add(line)
          const assignment = /^(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=\s*(.+)$/.exec(line)
          if (assignment) this.#values.add(assignment[1].replace(/^(['"])(.*)\1$/, '$2'))
        }
        if (this.#values.size > 4096 || [...this.#values].reduce((sum, value) => sum + value.length, 0) > 1024 * 1024) {
          throw new Error('Too many marked values to keep for the attempt')
        }
        this.#versions.set(path, version)
      } catch (error) {
        if (error.code !== 'ENOENT') this.#unreadable = true
      } finally {
        if (descriptor !== undefined) closeSync(descriptor)
      }
    }
    if (this.#values.size !== oldSize) this.#sort()
  }

  text (value) {
    if (typeof value !== 'string' || !value) return value
    this.#read()
    return this.#clean(value)
  }

  #clean (value) {
    if (this.#unreadable) return REMOVED
    const normalized = value.replace(PRIVATE_KEY, REMOVED).replace(PROVIDER_TOKEN, REMOVED).replace(BEARER, '$1' + REMOVED)
    return normalized.split(REMOVED).map(part => {
      for (const secret of this.#ordered) if (secret) part = part.replaceAll(secret, REMOVED)
      return part
    }).join(REMOVED)
  }

  detail (detail) {
    this.#read()
    const clean = value => {
      if (typeof value === 'string') return value ? this.#clean(value) : value
      if (Array.isArray(value)) return value.map(clean)
      if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clean(item)]))
      }
      return value
    }
    return clean(detail)
  }
}
