// What the assistant of a call may leave behind for the site: the kinds of file that are kept, and how large one may be.
// The computer only sends these, and the service only keeps these.
export const MIME = {
  html: 'text/html', htm: 'text/html', md: 'text/markdown', txt: 'text/plain', csv: 'text/csv', json: 'application/json',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf'
}
export const FILE_LIMIT = 1024 * 1024
export const FILES_MAX = 30
export const FILE_NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._()-]{0,99}$/u
export const extensionOf = name => name.split('.').pop().toLowerCase()
