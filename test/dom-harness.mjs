// Lightweight zero-dependency DOM and multi-window browser harness for running the real web/app.js
// in isolated Node Worker threads against the real HTTP Service and Executor.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = new URL('../', import.meta.url)

/**
 * The window of the Mac app runs the modules that desktop/share.mjs copies into desktop/ui/shared. The folder is
 * generated and ignored by Git, so a fresh checkout has none, and the test jobs of CI never build the app. share.mjs
 * can run any number of times at once: it never removes the folder or rewrites a file that did not change.
 */
export function prepareDesktopUi () {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('desktop/share.mjs', ROOT))], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`desktop/share.mjs failed:\n${result.stdout}${result.stderr}`)
}
let desktopUiReady = false

// ─── Worker side: minimal faithful DOM + browser globals ─────────────────────

if (!isMainThread) {
  const { baseUrl, initialUrl, cookie: initialCookie, localPath, sessionData, historyStack, historyIndex, hidden, notificationPermission, rootDir, mode } = workerData
  const isDesktop = mode === 'desktop'
  let currentCookie = initialCookie ?? ''
  const delays = new Map()
  const harness = {
    fetches: [],
    stageHiddenCount: 0,
    destinationOpens: [],
    scrollCalls: [],
    assignedUrls: [],
    reloaded: false,
    notifications: [],
    errors: []
  }

  // Synchronous shared localStorage backed by a temp file in the browser's temp dir.
  const readLocal = () => {
    try { return JSON.parse(readFileSync(localPath, 'utf8')) } catch { return {} }
  }
  const writeLocal = data => writeFileSync(localPath, JSON.stringify(data))
  const localStore = new Proxy({}, {
    get (_, prop) {
      if (prop === 'getItem') return k => { const d = readLocal(); return Object.hasOwn(d, String(k)) ? d[String(k)] : null }
      if (prop === 'setItem') return (k, v) => { const d = readLocal(); d[String(k)] = String(v); writeLocal(d) }
      if (prop === 'removeItem') return k => { const d = readLocal(); delete d[String(k)]; writeLocal(d) }
      if (prop === 'clear') return () => writeLocal({})
      if (prop === 'key') return i => Object.keys(readLocal())[i] ?? null
      if (prop === 'length') return Object.keys(readLocal()).length
      return readLocal()[prop]
    },
    ownKeys () { return Object.keys(readLocal()) },
    getOwnPropertyDescriptor (_, prop) {
      const d = readLocal()
      return Object.hasOwn(d, prop) ? { enumerable: true, configurable: true, value: d[prop] } : undefined
    }
  })

  // Per-window sessionStorage preserved across reload().
  const sessionMap = new Map(Object.entries(sessionData ?? {}))
  const sessionStore = new Proxy({}, {
    get (_, prop) {
      if (prop === 'getItem') return k => sessionMap.has(String(k)) ? sessionMap.get(String(k)) : null
      if (prop === 'setItem') return (k, v) => sessionMap.set(String(k), String(v))
      if (prop === 'removeItem') return k => sessionMap.delete(String(k))
      if (prop === 'clear') return () => sessionMap.clear()
      if (prop === 'key') return i => [...sessionMap.keys()][i] ?? null
      if (prop === 'length') return sessionMap.size
      return sessionMap.get(String(prop))
    },
    ownKeys () { return [...sessionMap.keys()] },
    getOwnPropertyDescriptor (_, prop) {
      return sessionMap.has(String(prop)) ? { enumerable: true, configurable: true, value: sessionMap.get(String(prop)) } : undefined
    }
  })

  // Minimal CSS selector matching covering every selector used in web/*.js.
  function matchSimple (el, sel) {
    if (!el || el.nodeType !== 1) return false
    let rest = sel
    const negs = []
    rest = rest.replace(/:not\(([^)]+)\)/g, (_, inner) => { negs.push(inner.trim()); return '' })
    let checkedReq = false
    rest = rest.replace(/:checked\b/g, () => { checkedReq = true; return '' })
    if (checkedReq && !el.checked) return false
    const attrs = []
    rest = rest.replace(/\[([^\]=]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g, (_, name, v1, v2, v3) => {
      attrs.push([name.trim(), v1 ?? v2 ?? v3 ?? null])
      return ''
    })
    let idReq = null
    rest = rest.replace(/#([\w-]+)/g, (_, id) => { idReq = id; return '' })
    const classes = []
    rest = rest.replace(/\.([\w-]+)/g, (_, cls) => { classes.push(cls); return '' })
    const tagReq = rest.trim().toLowerCase()
    if (tagReq && tagReq !== '*' && el.tagName.toLowerCase() !== tagReq) return false
    if (idReq && el.id !== idReq) return false
    for (const c of classes) if (!el.classList.contains(c)) return false
    for (const [name, val] of attrs) {
      if (!el.hasAttribute(name)) return false
      if (val !== null && el.getAttribute(name) !== val) return false
    }
    for (const neg of negs) if (matchSimple(el, neg)) return false
    return true
  }

  function matchesSelector (el, selector) {
    for (const branch of selector.split(',')) {
      const tokens = branch.trim().split(/\s+/).filter(Boolean)
      if (!tokens.length) continue
      // Support both descendant (`A B`) and direct-child (`A > B`) combinators.
      const parts = []
      for (let i = 0; i < tokens.length; i++) {
        if (tokens[i] === '>') { parts.at(-1).direct = true }
        else parts.push({ sel: tokens[i], direct: false })
      }
      if (!matchSimple(el, parts.at(-1).sel)) continue
      let cur = el
      let ok = true
      for (let i = parts.length - 2; i >= 0; i--) {
        if (parts[i].direct) {
          cur = cur.parentElement
          if (!cur || !matchSimple(cur, parts[i].sel)) { ok = false; break }
        } else {
          let p = cur.parentElement
          while (p && !matchSimple(p, parts[i].sel)) p = p.parentElement
          if (!p) { ok = false; break }
          cur = p
        }
      }
      if (ok) return true
    }
    return false
  }

  class MiniEvent {
    constructor (type, init = {}) {
      this.type = type
      this.bubbles = Boolean(init.bubbles)
      this.cancelable = init.cancelable !== false
      this.defaultPrevented = false
      this.target = null
      this.currentTarget = null
      Object.assign(this, init)
    }
    preventDefault () { this.defaultPrevented = true }
    composedPath () {
      const path = []
      let n = this.target
      while (n) { path.push(n); n = n.parentElement }
      path.push(document, windowObj)
      return path
    }
  }
  class MiniCustomEvent extends MiniEvent {
    constructor (type, init = {}) {
      super(type, init)
      this.detail = init.detail ?? null
    }
  }

  class StyleMap {
    constructor () { this._props = new Map() }
    setProperty (k, v) { this._props.set(k, String(v)) }
    removeProperty (k) { this._props.delete(k) }
    getPropertyValue (k) { return this._props.get(k) ?? '' }
  }

  class ClassList {
    constructor (el) { this._el = el }
    _list () { return (this._el._attrs.get('class') ?? '').split(/\s+/).filter(Boolean) }
    _save (list) {
      if (list.length) this._el._attrs.set('class', [...new Set(list)].join(' '))
      else this._el._attrs.delete('class')
    }
    contains (c) { return this._list().includes(c) }
    add (...cs) { this._save([...this._list(), ...cs.filter(Boolean)]) }
    remove (...cs) { this._save(this._list().filter(x => !cs.includes(x))) }
    toggle (c, force) {
      const has = this.contains(c)
      const next = force === undefined ? !has : Boolean(force)
      if (next) this.add(c)
      else this.remove(c)
      return next
    }
  }

  function camelToKebab (s) { return s.replace(/[A-Z]/g, m => '-' + m.toLowerCase()) }
  function kebabToCamel (s) { return s.replace(/-([a-z])/g, (_, c) => c.toUpperCase()) }

  let document
  class TextNode {
    constructor (text) { this.nodeType = 3; this._text = String(text); this.parentElement = null }
    get textContent () { return this._text }
    set textContent (v) { this._text = String(v) }
    get isConnected () { let p = this.parentElement; while (p) { if (p === document.documentElement) return true; p = p.parentElement } return false }
    remove () { this.parentElement?._removeChild(this) }
    replaceWith (...nodes) {
      if (!this.parentElement) return
      this.before(...nodes)
      this.remove()
    }
  }

  function isHiddenOrDisconnected (el) {
    if (!el || !el.isConnected) return true
    let cur = el
    while (cur) {
      if (cur._attrs?.has('hidden')) return true
      cur = cur.parentElement
    }
    return false
  }

  function checkActiveElement () {
    if (document && document.activeElement && document.activeElement !== document.body) {
      if (isHiddenOrDisconnected(document.activeElement)) {
        document.activeElement = document.body
      }
    }
  }

  class MiniElement {
    constructor (tag) {
      this.nodeType = 1
      this.tagName = tag.toUpperCase()
      this._attrs = new Map()
      this._children = []
      this._listeners = new Map()
      this.parentElement = null
      this.style = new StyleMap()
      this.classList = new ClassList(this)
      this._value = undefined
      this._defaultValue = ''
      this._checked = false
      this.scrollTop = 0
      this.scrollHeight = 0
      this.clientHeight = 0
      this.clientWidth = 0
      this.width = 0
      this.height = 0
      this.dataset = new Proxy({}, {
        get: (_, prop) => {
          const v = this._attrs.get('data-' + camelToKebab(String(prop)))
          return v === undefined ? undefined : v
        },
        set: (_, prop, val) => { this.setAttribute('data-' + camelToKebab(String(prop)), String(val)); return true },
        deleteProperty: (_, prop) => { this.removeAttribute('data-' + camelToKebab(String(prop))); return true }
      })
    }
    get id () { return this._attrs.get('id') ?? '' }
    set id (v) { this.setAttribute('id', v) }
    get name () { return this._attrs.get('name') ?? '' }
    set name (v) { this.setAttribute('name', v) }
    get type () { return this._attrs.get('type') ?? (this.tagName === 'BUTTON' ? 'submit' : 'text') }
    set type (v) { this.setAttribute('type', v) }
    get href () { return this._attrs.get('href') ?? '' }
    set href (v) { this.setAttribute('href', v) }
    get title () { return this._attrs.get('title') ?? '' }
    set title (v) { this.setAttribute('title', v) }
    get content () { return this._attrs.get('content') ?? '' }
    set content (v) { this.setAttribute('content', v) }
    get className () { return this._attrs.get('class') ?? '' }
    set className (v) { this.setAttribute('class', v) }
    get tabIndex () { return this.hasAttribute('tabindex') ? Number(this.getAttribute('tabindex')) : -1 }
    set tabIndex (v) { this.setAttribute('tabindex', String(v)) }
    get open () { return this.hasAttribute('open') }
    set open (v) { if (v) this.setAttribute('open', ''); else this.removeAttribute('open') }
    get required () { return this.hasAttribute('required') }
    set required (v) { if (v) this.setAttribute('required', ''); else this.removeAttribute('required') }
    get disabled () { return this.hasAttribute('disabled') }
    set disabled (v) { if (v) this.setAttribute('disabled', ''); else this.removeAttribute('disabled') }
    get hidden () { return this._attrs.has('hidden') }
    set hidden (v) {
      const was = this._attrs.has('hidden')
      const next = Boolean(v)
      if (next) this._attrs.set('hidden', '')
      else this._attrs.delete('hidden')
      if (this.id === 'stage' && next && !was) harness.stageHiddenCount++
      if (this.id === 'destination' && !next && was) harness.destinationOpens.push(this.textContent)
      if (next) checkActiveElement()
    }
    get offsetParent () { return isHiddenOrDisconnected(this) ? null : document.body }
    get isConnected () {
      if (this === document.documentElement) return true
      let p = this.parentElement
      while (p) { if (p === document.documentElement) return true; p = p.parentElement }
      return false
    }
    get children () { return this._children.filter(c => c.nodeType === 1) }
    get firstElementChild () { return this.children[0] ?? null }
    get lastElementChild () { return this.children.at(-1) ?? null }
    get options () { return this.querySelectorAll('option') }
    get defaultValue () { return this._defaultValue }
    set defaultValue (v) { this._defaultValue = String(v) }
    get value () {
      if (this.tagName === 'SELECT') {
        const opts = this.options
        if (this._value !== undefined && opts.some(o => o.value === this._value)) return this._value
        const sel = opts.find(o => o.hasAttribute('selected'))
        if (sel) return sel.value
        return opts[0]?.value ?? ''
      }
      if (this.tagName === 'OPTION') return this._attrs.has('value') ? this._attrs.get('value') : this.textContent
      return this._value ?? this._attrs.get('value') ?? ''
    }
    set value (v) {
      const s = v == null ? '' : String(v)
      if (this.tagName === 'SELECT') {
        const opts = this.options
        this._value = opts.some(o => o.value === s) ? s : ''
      } else {
        this._value = s
      }
    }
    get checked () { return this._checked }
    set checked (v) { this._checked = Boolean(v) }
    get textContent () {
      return this._children.map(c => c.textContent).join('')
    }
    set textContent (v) {
      for (const c of this._children) c.parentElement = null
      this._children = v === '' || v == null ? [] : [new TextNode(String(v))]
      for (const c of this._children) c.parentElement = this
      if (this.id === 'destination' && !this.hidden) harness.destinationOpens.push(String(v ?? ''))
      checkActiveElement()
    }
    get innerText () { return this.textContent }
    set innerHTML (v) { this.textContent = '' }
    getAttribute (name) { return this._attrs.has(name) ? this._attrs.get(name) : null }
    hasAttribute (name) { return this._attrs.has(name) }
    setAttribute (name, value) {
      const s = String(value)
      this._attrs.set(name, s)
      if (name === 'value' && this._value === undefined) { this._value = s; this._defaultValue = s }
      if (name === 'checked') this._checked = true
      if (name === 'hidden') {
        if (this.id === 'stage') harness.stageHiddenCount++
        checkActiveElement()
      }
    }
    removeAttribute (name) {
      this._attrs.delete(name)
      if (name === 'checked') this._checked = false
    }
    _toNode (child) {
      if (child instanceof MiniElement || child instanceof TextNode) {
        child.remove()
        child.parentElement = this
        return child
      }
      const t = new TextNode(child)
      t.parentElement = this
      return t
    }
    append (...nodes) {
      for (const n of nodes) this._children.push(this._toNode(n))
    }
    prepend (...nodes) {
      const built = nodes.map(n => this._toNode(n))
      this._children.unshift(...built)
    }
    after (...nodes) {
      if (!this.parentElement) return
      const idx = this.parentElement._children.indexOf(this)
      const built = nodes.map(n => this.parentElement._toNode(n))
      this.parentElement._children.splice(idx + 1, 0, ...built)
    }
    before (...nodes) {
      if (!this.parentElement) return
      const idx = this.parentElement._children.indexOf(this)
      const built = nodes.map(n => this.parentElement._toNode(n))
      this.parentElement._children.splice(idx, 0, ...built)
    }
    _removeChild (node) {
      const i = this._children.indexOf(node)
      if (i >= 0) { this._children.splice(i, 1); node.parentElement = null }
      checkActiveElement()
    }
    remove () { this.parentElement?._removeChild(this) }
    replaceWith (...nodes) {
      if (!this.parentElement) return
      this.before(...nodes)
      this.remove()
    }
    replaceChildren (...nodes) {
      for (const c of this._children) c.parentElement = null
      this._children = []
      this.append(...nodes)
      checkActiveElement()
    }
    cloneNode (deep = false) {
      const copy = new MiniElement(this.tagName)
      for (const [k, v] of this._attrs) copy._attrs.set(k, v)
      copy._value = this._value
      copy._defaultValue = this._defaultValue
      copy._checked = this._checked
      if (deep) {
        for (const c of this._children) {
          copy.append(c.nodeType === 3 ? new TextNode(c._text) : c.cloneNode(true))
        }
      }
      return copy
    }
    reset () {
      for (const el of this.querySelectorAll('input, textarea, select')) {
        if (el.type === 'checkbox' || el.type === 'radio') el.checked = el.hasAttribute('checked')
        else if (el.tagName === 'SELECT') el._value = undefined
        else el.value = el.defaultValue
      }
    }
    focus () {
      if (!isHiddenOrDisconnected(this)) document.activeElement = this
    }
    blur () { if (document.activeElement === this) document.activeElement = document.body }
    scrollIntoView () {}
    getBoundingClientRect () { return { width: 300, height: 40, top: 0, left: 0, right: 300, bottom: 40 } }
    getContext () {
      return { clearRect () {}, setTransform () {}, save () {}, restore () {}, fillRect () {}, beginPath () {}, arc () {}, fill () {}, stroke () {}, moveTo () {}, lineTo () {} }
    }
    contains (other) {
      let cur = other
      while (cur) { if (cur === this) return true; cur = cur.parentElement }
      return false
    }
    closest (selector) {
      let cur = this
      while (cur) { if (matchesSelector(cur, selector)) return cur; cur = cur.parentElement }
      return null
    }
    querySelectorAll (selector) {
      const out = []
      const walk = node => {
        for (const child of node._children) {
          if (child.nodeType !== 1) continue
          if (matchesSelector(child, selector)) out.push(child)
          walk(child)
        }
      }
      walk(this)
      return out
    }
    querySelector (selector) { return this.querySelectorAll(selector)[0] ?? null }
    addEventListener (type, fn) {
      const list = this._listeners.get(type) ?? []
      list.push(fn)
      this._listeners.set(type, list)
    }
    removeEventListener (type, fn) {
      const list = this._listeners.get(type)
      if (!list) return
      this._listeners.set(type, list.filter(f => f !== fn))
    }
    dispatchEvent (event) {
      if (!event.target) event.target = this
      let cur = this
      while (cur) {
        event.currentTarget = cur
        for (const fn of [...(cur._listeners.get(event.type) ?? [])]) fn.call(cur, event)
        if (!event.bubbles) break
        cur = cur.parentElement
      }
      if (event.bubbles) {
        for (const fn of [...(document._listeners.get(event.type) ?? [])]) fn.call(document, event)
        for (const fn of [...(windowListeners.get(event.type) ?? [])]) fn.call(windowObj, event)
      }
      return !event.defaultPrevented
    }
    get open () { return this.hasAttribute('open') }
    showModal () {
      this.setAttribute('open', '')
      this.querySelector('[autofocus]')?.focus()
    }
    close () {
      if (!this.open) return
      this.removeAttribute('open')
      this.dispatchEvent(new MiniEvent('close'))
    }
    click () {
      this.focus()
      const ev = new MiniEvent('click', { bubbles: true, cancelable: true })
      this.dispatchEvent(ev)
      if (!ev.defaultPrevented && this.tagName === 'A' && this.href) {
        if (this.href.startsWith('#')) {
          if (locationObj.hash !== this.href) {
            historyObj.pushState(null, '', this.href)
            dispatchWindow(new MiniEvent('hashchange'))
          }
        }
      }
      if (!ev.defaultPrevented && this.tagName === 'BUTTON' && this.type === 'submit') {
        const form = this.closest('form')
        if (form) form.dispatchEvent(new MiniEvent('submit', { bubbles: true, cancelable: true }))
      }
    }
  }

  // Parse web/index.html into the MiniElement tree.
  const VOID = new Set(['meta', 'link', 'img', 'input', 'br', 'hr', 'source', 'area', 'base', 'col', 'embed', 'param', 'track', 'wbr'])
  function parseHtml (html) {
    const root = new MiniElement('html')
    const stack = [root]
    const re = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)([^>]*?)(\/?)>|([^<]+)/g
    let m
    while ((m = re.exec(html))) {
      if (m[0].startsWith('<!--') || m[0].toLowerCase().startsWith('<!doctype')) continue
      if (m[1]) {
        const close = m[1].toLowerCase()
        for (let i = stack.length - 1; i > 0; i--) {
          if (stack[i].tagName.toLowerCase() === close) { stack.length = i; break }
        }
      } else if (m[2]) {
        const tag = m[2].toLowerCase()
        if (tag === 'html') continue
        const el = new MiniElement(tag)
        const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
        let a
        while ((a = attrRe.exec(m[3]))) {
          if (a[1]) el.setAttribute(a[1], a[2] ?? a[3] ?? a[4] ?? '')
        }
        stack.at(-1).append(el)
        if (!m[4] && !VOID.has(tag)) stack.push(el)
      } else if (m[5]) {
        const text = m[5]
        if (text.trim()) stack.at(-1).append(new TextNode(text))
      }
    }
    return root
  }

  const indexHtml = readFileSync(join(rootDir, isDesktop ? 'desktop/ui/index.html' : 'web/index.html'), 'utf8')
  const docRoot = parseHtml(indexHtml)
  const docBody = docRoot.querySelector('body')
  const docHead = docRoot.querySelector('head')
  document = {
    documentElement: docRoot,
    body: docBody,
    head: docHead,
    title: 'NightShift',
    hidden: Boolean(hidden),
    activeElement: docBody,
    _listeners: new Map(),
    getElementById (id) { return docRoot.querySelector('#' + id) },
    createElement (tag) { return new MiniElement(tag) },
    createElementNS (_, tag) { return new MiniElement(tag) },
    importNode (node, deep) { return node.cloneNode(deep) },
    querySelector (sel) { return docRoot.querySelector(sel) },
    querySelectorAll (sel) { return docRoot.querySelectorAll(sel) },
    addEventListener (type, fn) {
      const list = this._listeners.get(type) ?? []
      list.push(fn)
      this._listeners.set(type, list)
    },
    removeEventListener (type, fn) {
      const list = this._listeners.get(type)
      if (list) this._listeners.set(type, list.filter(f => f !== fn))
    },
    dispatchEvent (ev) {
      for (const fn of [...(this._listeners.get(ev.type) ?? [])]) fn.call(document, ev)
      return !ev.defaultPrevented
    }
  }

  // History + Location
  const stack = historyStack?.length ? [...historyStack] : [initialUrl]
  let idx = historyIndex ?? (stack.length - 1)
  const currentUrl = () => new URL(stack[idx], baseUrl)
  const locationObj = {
    get href () { return currentUrl().href },
    get origin () { return currentUrl().origin },
    get hostname () { return currentUrl().hostname },
    get pathname () { return currentUrl().pathname },
    get search () { return currentUrl().search },
    get hash () { return currentUrl().hash },
    set hash (v) {
      const next = new URL(currentUrl().href)
      next.hash = v
      historyObj.pushState(null, '', next.pathname + next.search + next.hash)
      dispatchWindow(new MiniEvent('hashchange'))
    },
    assign (url) { harness.assignedUrls.push(String(url)) },
    reload () { harness.reloaded = true }
  }
  const historyObj = {
    pushState (_, __, url) {
      const next = new URL(url, currentUrl().href).href
      stack.splice(idx + 1)
      stack.push(next)
      idx = stack.length - 1
    },
    replaceState (_, __, url) {
      stack[idx] = new URL(url, currentUrl().href).href
    },
    back () {
      if (idx > 0) { idx--; dispatchWindow(new MiniEvent('hashchange')) }
    },
    forward () {
      if (idx < stack.length - 1) { idx++; dispatchWindow(new MiniEvent('hashchange')) }
    }
  }

  const windowListeners = new Map()
  function dispatchWindow (ev) {
    for (const fn of [...(windowListeners.get(ev.type) ?? [])]) fn.call(windowObj, ev)
  }

  const swListeners = new Map()
  const swRegistration = {
    showNotification (title, options) {
      harness.notifications.push({ title, options })
      return Promise.resolve()
    },
    pushManager: { getSubscription: async () => null }
  }
  const windowObj = globalThis
  const realFetch = globalThis.fetch
  const wrappedFetch = async (input, init = {}) => {
    const url = new URL(String(input), baseUrl)
    const path = url.pathname + url.search
    for (const [substr, ms] of delays) {
      if (path.includes(substr)) await new Promise(r => setTimeout(r, ms))
    }
    const headers = new Headers(init.headers ?? {})
    if (currentCookie && !headers.has('cookie')) headers.set('cookie', currentCookie)
    const res = await realFetch(url.href, { ...init, headers })
    // Capture updated session cookies on sign-in / sign-out.
    for (const setCookie of res.headers.getSetCookie?.() ?? []) {
      if (setCookie.startsWith('ns_session=')) {
        const pair = setCookie.split(';')[0]
        currentCookie = pair === 'ns_session=' ? '' : pair
      }
    }
    harness.fetches.push({ method: init.method ?? 'GET', path, status: res.status })
    return res
  }

  Object.defineProperty(globalThis, 'window', { value: windowObj, configurable: true })
  Object.defineProperty(globalThis, 'document', { value: document, configurable: true })
  Object.defineProperty(globalThis, 'Element', { value: MiniElement, configurable: true })
  Object.defineProperty(globalThis, 'Event', { value: MiniEvent, configurable: true })
  Object.defineProperty(globalThis, 'CustomEvent', { value: MiniCustomEvent, configurable: true })
  Object.defineProperty(globalThis, 'location', { value: locationObj, configurable: true })
  Object.defineProperty(globalThis, 'history', { value: historyObj, configurable: true })
  Object.defineProperty(globalThis, 'localStorage', { value: localStore, configurable: true })
  Object.defineProperty(globalThis, 'sessionStorage', { value: sessionStore, configurable: true })
  Object.defineProperty(globalThis, 'fetch', {
    value: isDesktop ? async () => { throw new Error('Direct WebView fetch blocked by IPC-only CSP') } : wrappedFetch,
    configurable: true
  })
  const RealFormData = globalThis.FormData
  Object.defineProperty(globalThis, 'FormData', {
    value: class extends RealFormData {
      constructor (form) {
        if (form instanceof MiniElement) {
          super()
          for (const ctrl of form.querySelectorAll('input, select, textarea')) {
            const name = ctrl.getAttribute('name')
            if (!name || ctrl.disabled) continue
            const type = (ctrl.getAttribute('type') || '').toLowerCase()
            if ((type === 'checkbox' || type === 'radio') && !ctrl.checked) continue
            const val = ctrl.tagName === 'TEXTAREA' && ctrl.value === '' ? ctrl.textContent : ctrl.value
            this.append(name, val ?? '')
          }
        } else {
          super(form)
        }
      }
    },
    configurable: true
  })
  Object.defineProperty(globalThis, 'CSS', { value: { escape: s => String(s).replace(/([^\w-])/g, '\\$1') }, configurable: true })
  Object.defineProperty(globalThis, 'DOMParser', {
    value: class { parseFromString () { return { documentElement: new MiniElement('svg') } } },
    configurable: true
  })
  Object.defineProperty(globalThis, 'matchMedia', {
    value: () => ({ matches: false, addEventListener () {}, removeEventListener () {} }),
    configurable: true
  })
  Object.defineProperty(globalThis, 'devicePixelRatio', { value: 1, configurable: true })
  Object.defineProperty(globalThis, 'requestAnimationFrame', { value: () => 0, configurable: true })
  Object.defineProperty(globalThis, 'cancelAnimationFrame', { value: () => {}, configurable: true })
  Object.defineProperty(globalThis, 'scrollTo', { value: (x, y) => harness.scrollCalls.push([x, y]), configurable: true })
  Object.defineProperty(globalThis, 'Notification', {
    value: { permission: notificationPermission ?? 'default', requestPermission: async () => notificationPermission ?? 'default' },
    configurable: true
  })
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      onLine: true,
      serviceWorker: {
        addEventListener (type, fn) {
          const list = swListeners.get(type) ?? []
          list.push(fn)
          swListeners.set(type, list)
        },
        getRegistration: async () => swRegistration
      },
      clipboard: { writeText: async () => {} }
    },
    configurable: true
  })
  globalThis.addEventListener = (type, fn) => {
    const list = windowListeners.get(type) ?? []
    list.push(fn)
    windowListeners.set(type, list)
  }
  globalThis.removeEventListener = (type, fn) => {
    const list = windowListeners.get(type)
    if (list) windowListeners.set(type, list.filter(f => f !== fn))
  }
  globalThis.dispatchEvent = dispatchWindow
  globalThis.__harness = harness
  globalThis.__swListeners = swListeners
  const origConsoleError = console.error
  console.error = (...args) => { harness.errors.push(args.map(String).join(' ')); origConsoleError(...args) }

  // Load either the real web/app.js or the real Mac Tauri workspace-host + shell (over native IPC).
  const tauriPending = new Map()
  let tauriCallId = 0
  const tauriEventListeners = new Map()
  if (isDesktop) {
    globalThis.__TAURI__ = {
      core: {
        invoke (cmd, args = {}) {
          const id = ++tauriCallId
          return new Promise((resolve, reject) => {
            tauriPending.set(id, { resolve, reject })
            parentPort.postMessage({ tauriInvoke: { id, cmd, args } })
          })
        }
      },
      event: {
        listen (name, cb) {
          const list = tauriEventListeners.get(name) ?? []
          list.push(cb)
          tauriEventListeners.set(name, list)
          return Promise.resolve(() => {})
        }
      }
    }
    globalThis.__emitTauriEvent = (name, payload) => {
      for (const fn of tauriEventListeners.get(name) ?? []) fn({ event: name, payload })
    }
  }

  parentPort.on('message', async msg => {
    if (msg.tauriReply) {
      const p = tauriPending.get(msg.tauriReply.id)
      if (!p) return
      tauriPending.delete(msg.tauriReply.id)
      if (msg.tauriReply.ok) p.resolve(msg.tauriReply.result)
      else p.reject(new Error(msg.tauriReply.error))
      return
    }
    try {
      let result
      if (msg.op === 'eval') {
        const fn = new Function('arg', `return (async () => { ${msg.code} })()`)
        result = await fn(msg.arg)
        if (msg.bool) result = Boolean(result)
      } else if (msg.op === 'state') {
        result = {
          url: locationObj.pathname + locationObj.search + locationObj.hash,
          hash: locationObj.hash,
          cookie: currentCookie,
          session: Object.fromEntries(sessionMap),
          historyStack: [...stack],
          historyIndex: idx
        }
      } else if (msg.op === 'setCookie') {
        currentCookie = msg.cookie ?? ''
      } else if (msg.op === 'setDelay') {
        if (msg.ms > 0) delays.set(msg.substr, msg.ms)
        else delays.delete(msg.substr)
      } else if (msg.op === 'clearDelays') {
        delays.clear()
      } else if (msg.op === 'dispatch') {
        dispatchWindow(new MiniEvent(msg.type, msg.init ?? {}))
      } else if (msg.op === 'pagehide') {
        dispatchWindow(new MiniEvent('pagehide'))
        result = {
          url: locationObj.pathname + locationObj.search + locationObj.hash,
          hash: locationObj.hash,
          cookie: currentCookie,
          session: Object.fromEntries(sessionMap),
          historyStack: [...stack],
          historyIndex: idx
        }
      }
      parentPort.postMessage({ id: msg.id, ok: true, result })
    } catch (error) {
      parentPort.postMessage({ id: msg.id, ok: false, error: `${error.name}: ${error.message}\n${error.stack}` })
    }
  })

  if (isDesktop) {
    await import(pathToFileURL(join(rootDir, 'desktop/ui/workspace-host.js')).href)
    await import(pathToFileURL(join(rootDir, 'desktop/ui/shell.js')).href)
  } else {
    await import(pathToFileURL(join(rootDir, 'web/app.js')).href)
  }
  parentPort.postMessage({ ready: true })
}

// ─── Main thread API ─────────────────────────────────────────────────────────

export function createBrowser ({ baseUrl, initialLocalStorage = {} }) {
  const dir = mkdtempSync(join(tmpdir(), 'ns-dom-'))
  const localPath = join(dir, 'local.json')
  writeFileSync(localPath, JSON.stringify(initialLocalStorage))
  const workers = new Set()

  function spawnWindow ({ url = '/', cookie = '', sessionData = {}, historyStack = null, historyIndex = null, hidden = false, notificationPermission = 'default', mode = 'web', tauriHandler = null }) {
    if (mode === 'desktop' && !desktopUiReady) { prepareDesktopUi(); desktopUiReady = true }
    const worker = new Worker(new URL(import.meta.url), {
      workerData: {
        baseUrl, initialUrl: url, cookie, localPath, sessionData, historyStack, historyIndex,
        hidden, notificationPermission, mode, rootDir: new URL('.', ROOT).pathname
      }
    })
    workers.add(worker)
    let nextId = 0
    const pending = new Map()
    let readyResolve, readyReject
    const ready = new Promise((res, rej) => { readyResolve = res; readyReject = rej })
    worker.on('message', async msg => {
      if (msg.tauriInvoke) {
        const { id, cmd, args } = msg.tauriInvoke
        try {
          const result = await tauriHandler(cmd, args)
          worker.postMessage({ tauriReply: { id, ok: true, result } })
        } catch (err) {
          worker.postMessage({ tauriReply: { id, ok: false, error: err?.message || String(err) } })
        }
        return
      }
      if (msg.ready) return readyResolve()
      const p = pending.get(msg.id)
      if (!p) return
      pending.delete(msg.id)
      if (msg.ok) p.resolve(msg.result)
      else p.reject(new Error(msg.error))
    })
    worker.on('error', err => {
      readyReject(err)
      for (const p of pending.values()) p.reject(err)
      pending.clear()
    })
    const send = payload => new Promise((resolve, reject) => {
      const id = ++nextId
      pending.set(id, { resolve, reject })
      worker.postMessage({ id, ...payload })
    })
    const terminate = async () => {
      workers.delete(worker)
      await worker.terminate()
    }
    return { ready, send, terminate }
  }

  async function openWindow (options = {}) {
    let current = spawnWindow(options)
    await current.ready
    const win = {
      eval: (code, arg) => current.send({ op: 'eval', code, arg }),
      state: () => current.send({ op: 'state' }),
      setCookie: cookie => current.send({ op: 'setCookie', cookie }),
      setDelay: (substr, ms) => current.send({ op: 'setDelay', substr, ms }),
      clearDelays: () => current.send({ op: 'clearDelays' }),
      dispatch: (type, init) => current.send({ op: 'dispatch', type, init }),
      async waitFor (code, what = 'condition', timeoutMs = 10000, arg) {
        const deadline = Date.now() + timeoutMs
        while (Date.now() < deadline) {
          const val = await current.send({ op: 'eval', code, arg, bool: true })
          if (val) return true
          await new Promise(r => setTimeout(r, 40))
        }
        const diag = await win.eval(`return {
          hash: location.hash,
          stageHidden: document.getElementById('stage')?.hidden,
          destHidden: document.getElementById('destination')?.hidden,
          destText: document.getElementById('destination')?.textContent,
          loginHidden: document.getElementById('login')?.hidden,
          wsShellHidden: document.getElementById('ws-shell')?.hidden,
          wsError: document.getElementById('ws-error')?.textContent,
          projectsHidden: document.getElementById('projects')?.hidden,
          projectsText: document.getElementById('projects')?.textContent?.slice(0, 200),
          projectContext: document.querySelectorAll('#breadcrumbs li')[1]?.textContent,
          errors: __harness.errors
        }`)
        throw new Error(`Timed out waiting for ${what}: ${JSON.stringify(diag)}`)
      },
      async reload (overrides = {}) {
        const saved = await current.send({ op: 'pagehide' })
        await current.terminate()
        current = spawnWindow({
          url: overrides.url ?? saved.url,
          cookie: overrides.cookie ?? saved.cookie,
          sessionData: saved.session,
          historyStack: saved.historyStack,
          historyIndex: saved.historyIndex,
          hidden: overrides.hidden ?? options.hidden,
          notificationPermission: overrides.notificationPermission ?? options.notificationPermission
        })
        await current.ready
      },
      async close () {
        await current.send({ op: 'pagehide' }).catch(() => {})
        await current.terminate()
      }
    }
    return win
  }

  return {
    openWindow,
    readLocalStorage: () => JSON.parse(readFileSync(localPath, 'utf8')),
    async close () {
      for (const w of [...workers]) { workers.delete(w); await w.terminate() }
      rmSync(dir, { recursive: true, force: true })
    }
  }
}
