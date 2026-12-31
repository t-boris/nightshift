/** A marked file is named relative to the worker's checkout. */
export function isSecretFile (path) {
  return typeof path === 'string' && path.length <= 512 && !/[\x00-\x1f\x7f\\:]/.test(path) &&
    path.split('/').every(part => part && part !== '.' && part !== '..')
}
