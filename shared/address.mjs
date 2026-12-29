// Which Git addresses may be cloned, checked by the service and again by the computer.

const PATTERNS = [
  /^https:\/\/[\w.-]+(:\d+)?\/[\w./~%+-]+$/,
  /^ssh:\/\/([\w.-]+@)?[\w.-]+(:\d+)?\/[\w./~%+-]+$/,
  /^[\w.-]+@[\w.-]+:[\w./~%+-]+$/
]

/** https or ssh only, and never with a password or token written into the address. */
export const isRepositoryAddress = value =>
  typeof value === 'string' && value.length <= 500 && !value.startsWith('-') && PATTERNS.some(p => p.test(value))

/** A folder name that stays inside the working folder. */
export const isFolderName = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value)

export const folderNameOf = url => url.replace(/\/+$/, '').split(/[/:]/).pop().replace(/\.git$/, '')
