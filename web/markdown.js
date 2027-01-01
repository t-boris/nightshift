import { marked } from '../node_modules/marked/lib/marked.esm.js'

/** Build message markup from Markdown tokens. HTML, images, and non-web links are inert text. */
export function markdown (el, source) {
  const children = tokens => (tokens ?? []).flatMap(render)
  const inlineTags = { strong: 'strong', em: 'em', del: 'del', paragraph: 'p', blockquote: 'blockquote' }
  const tableRow = (cells, tag) => el('tr', {}, cells.map(cell => el(tag, {}, children(cell.tokens))))

  function render (token) {
    if (Object.hasOwn(inlineTags, token.type)) return el(inlineTags[token.type], {}, children(token.tokens))
    switch (token.type) {
      case 'heading': return el(`h${token.depth}`, {}, children(token.tokens))
      case 'codespan': return el('code', {}, token.text)
      case 'code': return el('pre', {}, el('code', {}, token.text))
      case 'hr': return el('hr')
      case 'br': return el('br')
      case 'space': return ''
      case 'list': return el(token.ordered ? 'ol' : 'ul', token.ordered ? { start: token.start } : {}, token.items.map(item =>
        el('li', {}, ...(item.task ? [item.checked ? '✓ ' : '☐ '] : []), children(item.tokens))))
      case 'table': return el('div', { class: 'message-table' }, el('table', {},
        el('thead', {}, tableRow(token.header, 'th')), el('tbody', {}, token.rows.map(row => tableRow(row, 'td')))))
      case 'link': {
        let url
        try { url = new URL(token.href) } catch {}
        return url && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
          ? el('a', { href: url.href, rel: 'noopener noreferrer', target: '_blank' }, children(token.tokens))
          : el('span', { title: token.href }, children(token.tokens))
      }
      default: return token.tokens ? children(token.tokens) : token.text ?? token.raw ?? ''
    }
  }

  try { return children(marked.lexer(source, { gfm: true })) } catch { return [source] }
}
