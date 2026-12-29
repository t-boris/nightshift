// How the app looks in this browser: theme, accent, backdrop, transparency and pane widths.
import THEMES from './themes.js'
import { createHost } from './backdrops/host.js'
import signal from './backdrops/signal.js'
import dev from './backdrops/dev.js'
import nature from './backdrops/nature.js'
import science from './backdrops/science.js'
import { icon } from './icons.js'

const KEY = 'nightshift.appearance'
const ACCENTS = ['#4C8DFF', '#2BB5A6', '#4CAF50', '#E0B422', '#E6A15C', '#E5534B', '#E35D9B', '#9B7BE0']
const SCENES = [...signal, ...dev, ...nature, ...science]
const DEFAULTS = { theme: 'system', accent: null, backdrop: 'matrix', transparency: 30, widths: {} }

const $ = id => document.getElementById(id)
const dark = matchMedia('(prefers-color-scheme: dark)')

function load () {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY)) }
  } catch {
    return { ...DEFAULTS }
  }
}

const settings = load()
const save = () => localStorage.setItem(KEY, JSON.stringify(settings))
// "Shuffle" keeps one scene until the page is loaded again.
const shuffled = SCENES[Math.floor(Math.random() * SCENES.length)]

const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16))
const hex = parts => '#' + parts.map(p => Math.round(p).toString(16).padStart(2, '0')).join('')
const mix = (from, to, share) => hex(rgb(from).map((v, i) => v + (rgb(to)[i] - v) * share))

function luminance (colour) {
  const [r, g, b] = rgb(colour).map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05)

/** The accent moved toward white or black until it can be read on both backgrounds. */
function readable (accent, theme, isDark) {
  let colour = accent
  for (let share = 0.05; share <= 1; share += 0.05) {
    if (Math.min(contrast(colour, theme.bg), contrast(colour, theme.bgSidebar)) >= 4.5) break
    colour = mix(accent, isDark ? '#ffffff' : '#000000', share)
  }
  return colour
}

const themeById = id => THEMES.find(t => t.id === id) ??
  THEMES.find(t => t.id === (dark.matches ? 'classic-dark' : 'classic-light'))

function palette () {
  const theme = themeById(settings.theme)
  const isDark = contrast('#ffffff', theme.bg) > contrast('#000000', theme.bg)
  const accent = settings.accent ?? theme.accent
  const blue = !settings.accent && theme.accentText ? theme.accentText : readable(accent, theme, isDark)
  const badge = settings.accent ?? theme.badge ?? accent
  const selection = !settings.accent && theme.selection ? theme.selection : mix(theme.bg, accent, isDark ? 0.38 : 0.24)
  const onAccent = contrast('#ffffff', badge) >= contrast('#000000', badge) ? '#ffffff' : '#000000'
  return { theme, dark: isDark, colors: { ...theme, accent, blue, badge, selection, onAccent } }
}

let host = null

function apply () {
  const { theme, dark: isDark, colors } = palette()
  const root = document.documentElement
  const variables = {
    bg: theme.bg, 'bg-side': theme.bgSidebar, 'bg-input': theme.bgInput, 'bg-hover': theme.bgHover,
    'bg-active': theme.bgActive, 'bg-banner': theme.bgBanner, text: theme.text, dim: theme.textDim,
    bright: theme.textBright, line: theme.border, accent: colors.accent, blue: colors.blue, badge: colors.badge,
    'on-accent': colors.onAccent, selection: colors.selection, green: theme.green, orange: theme.orange,
    yellow: theme.yellow, purple: theme.purple, red: theme.red, cyan: theme.cyan
  }
  for (const [name, value] of Object.entries(variables)) root.style.setProperty(`--${name}`, value)
  root.style.setProperty('--see-through', `${settings.transparency}%`)
  root.style.colorScheme = isDark ? 'dark' : 'light'
  root.dataset.theme = theme.id
  document.querySelector('meta[name="theme-color"]').content = theme.bgSidebar
  const scene = settings.backdrop === 'shuffle' ? shuffled : SCENES.find(s => s.id === settings.backdrop) ?? null
  host.show(scene, { colors, dark: isDark })
}

function change (values) {
  Object.assign(settings, values)
  save()
  apply()
  renderPicker()
}

function element (tag, attributes = {}, ...children) {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) {
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value)
    else if (value !== false && value != null) node.setAttribute(name, value === true ? '' : value)
  }
  node.append(...children.flat().filter(Boolean))
  return node
}

/** A small picture of a theme: its two backgrounds, text and accent. */
function miniature (theme) {
  const box = element('span', { class: 'miniature', 'aria-hidden': true }, element('i'), element('b'), element('b'))
  box.style.background = theme.bg
  box.children[0].style.background = theme.bgSidebar
  box.children[1].style.background = theme.text
  box.children[2].style.background = theme.accent
  return box
}

function renderPicker () {
  const picker = $('appearance')
  if (picker.hidden) return
  const scroll = picker.querySelector('.themes')?.scrollTop ?? 0
  const themeRow = (id, name, picture) => element('button', {
    type: 'button', class: 'theme-row', 'aria-pressed': String(settings.theme === id), onclick: () => change({ theme: id, accent: null })
  }, picture, element('span', {}, name), settings.theme === id && icon('check'))
  const swatch = (colour, label) => {
    const node = element('button', {
      type: 'button', class: 'swatch', title: label, 'aria-label': label, 'aria-pressed': String(settings.accent === colour),
      onclick: () => change({ accent: colour })
    })
    node.style.background = colour ?? themeById(settings.theme).accent
    return node
  }
  const backdrop = element('select', { id: 'backdrop-choice', onchange: event => change({ backdrop: event.target.value }) },
    [['off', 'Off'], ['shuffle', 'Shuffle'], ...SCENES.map(s => [s.id, s.name])]
      .map(([value, name]) => element('option', { value }, name)))
  backdrop.value = settings.backdrop
  const range = element('input', {
    type: 'range', min: 0, max: 70, step: 5, value: settings.transparency,
    // Only the colours move while dragging; the list is redrawn when the handle is released.
    oninput: event => {
      settings.transparency = Number(event.target.value)
      document.documentElement.style.setProperty('--see-through', `${settings.transparency}%`)
    },
    onchange: () => change({})
  })
  const themes = element('div', { class: 'themes' },
    themeRow('system', 'System', miniature(themeById(dark.matches ? 'classic-dark' : 'classic-light'))),
    THEMES.map(t => themeRow(t.id, t.name, miniature(t))))
  picker.replaceChildren(
    element('h3', {}, 'Theme'), themes,
    element('h3', {}, 'Accent'),
    element('div', { class: 'swatches' }, swatch(null, 'The theme\'s own accent'), ACCENTS.map(a => swatch(a, a))),
    element('label', {}, 'Background', backdrop),
    element('label', {}, 'Transparency', range))
  themes.scrollTop = scroll
}

/** A handle that changes the width of one side pane and remembers it. */
function resizer (grid, side, limits) {
  const handle = element('div', { class: `resizer ${side}`, role: 'separator', 'aria-orientation': 'vertical', tabindex: 0 })
  const name = `${grid.id}-${side}`
  const set = width => {
    settings.widths[name] = Math.round(Math.max(limits[0], Math.min(limits[1], width)))
    grid.style.setProperty(`--${side}`, `${settings.widths[name]}px`)
  }
  const current = () => (side === 'left' ? grid.firstElementChild : grid.lastElementChild).getBoundingClientRect().width
  if (settings.widths[name]) set(settings.widths[name])
  handle.addEventListener('pointerdown', event => {
    event.preventDefault()
    const from = event.clientX
    const width = current()
    const move = e => set(width + (side === 'left' ? e.clientX - from : from - e.clientX))
    const stop = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', stop)
      save()
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', stop)
  })
  handle.addEventListener('keydown', event => {
    const step = { ArrowLeft: -16, ArrowRight: 16 }[event.key]
    if (!step) return
    set(current() + (side === 'left' ? step : -step))
    save()
  })
  return handle
}

export function setupAppearance () {
  host = createHost($('backdrop'))
  for (const node of document.querySelectorAll('[data-icon]')) node.prepend(icon(node.dataset.icon, Number(node.dataset.iconSize) || 14))
  for (const id of ['app', 'items', 'flows', 'discovery']) {
    const grid = $(id)
    // The menu bar app uses this file too and has no such panes.
    if (!grid) continue
    grid.firstElementChild.after(resizer(grid, 'left', [200, 520]))
    if (id === 'app') grid.lastElementChild.before(resizer(grid, 'right', [260, 640]))
  }
  const picker = $('appearance')
  const toggle = $('open-appearance')
  const close = () => {
    picker.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
  }
  toggle.addEventListener('click', () => {
    if (!picker.hidden) return close()
    picker.hidden = false
    toggle.setAttribute('aria-expanded', 'true')
    renderPicker()
  })
  addEventListener('pointerdown', event => {
    if (!picker.hidden && !picker.contains(event.target) && !toggle.contains(event.target)) close()
  })
  addEventListener('keydown', event => { if (event.key === 'Escape') close() })
  dark.addEventListener('change', apply)
  apply()
}
