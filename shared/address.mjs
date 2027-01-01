// Which Git addresses may be cloned, checked by the service and again by the computer.

const PATTERNS = [
  /^https:\/\/[\w.-]+(:\d+)?\/[\w./~%+-]+$/,
  /^ssh:\/\/([\w.-]+@)?[\w.-]+(:\d+)?\/[\w./~%+-]+$/,
  /^[\w.-]+@[\w.-]+:[\w./~%+-]+$/
]

/** https or ssh only, and never with a password or token written into the address. */
export const isRepositoryAddress = value =>
  typeof value === 'string' && value.length <= 500 && !value.startsWith('-') && PATTERNS.some(p => p.test(value))

/** The origin identity presented by a GitHub clone, independent of its authorized transport. */
export function githubCloneAddress (value) {
  if (!isRepositoryAddress(value)) return null
  const match = /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([a-z0-9-]+)\/([a-z0-9_.-]+)\/?$/i.exec(value)
  if (!match) return null
  const repository = match[2].toLowerCase().replace(/\.git$/, '')
  return repository && repository !== '.' && repository !== '..' ? `https://github.com/${match[1].toLowerCase()}/${repository}.git` : null
}

export function repositoryAddress (value) {
  return isRepositoryAddress(value) ? githubCloneAddress(value) ?? value : null
}

/** A folder name that stays inside the working folder. Letters of any language are fine; separators and dots at the start are not. */
export const isFolderName = value =>
  typeof value === 'string' && value === value.normalize('NFC') && /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,63}$/u.test(value)

/** The folder of a project: its name with what a folder name cannot hold turned into dashes. */
export const projectFolderOf = (name, fallback) => {
  const folder = String(name ?? '').normalize('NFC').trim().replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[^\p{L}\p{N}]+|[-.]+$/gu, '').slice(0, 64)
  return isFolderName(folder) ? folder : fallback
}

/** The folder of a project as a row of the project table gives it: its name made safe, or its id when nothing is left. */
export const folderOfProject = ({ id, name }) => projectFolderOf(name, id.replace(/[^A-Za-z0-9._-]/g, '-'))

export const folderNameOf = url => url.replace(/\/+$/, '').split(/[/:]/).pop().replace(/\.git$/, '')

/** Absolute paths only. Each computer checks the path using its own filesystem before applying it. */
export function isWorkingFolderPath (path) {
  return typeof path === 'string' && path.length <= 1024 && !/[\x00-\x1f\x7f]/.test(path) &&
    (path.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(path))
}
