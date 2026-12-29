// Matrix Rain, Aurora, Network and Typewriter, ported from MarkView (MIT, see web/NOTICES.txt).
// MarkView measures y from the bottom; canvas measures it from the top, so vertical positions are mirrored here.
// The theme's bright text colour is colors.text.

const TAU = Math.PI * 2

const range = (random, low, high) => low + (high - low) * random()
const int = (random, count) => Math.floor(random() * count)
const mod = (value, length) => ((value % length) + length) % length

// Core Animation's easeInEaseOut, the cubic bezier (0.42, 0) (0.58, 1), as a table.
const EASE = (() => {
  const bezier = (s, a, b) => 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s
  const table = []
  for (let index = 0; index <= 256; index++) {
    let low = 0
    let high = 1
    for (let step = 0; step < 24; step++) {
      const middle = (low + high) / 2
      if (bezier(middle, 0.42, 0.58) < index / 256) low = middle
      else high = middle
    }
    table.push(bezier(low, 0, 1))
  }
  return table
})()

// 0 to 1 and back, `seconds` each way, slowing down at both ends.
const sway = (time, seconds, delay) => {
  const phase = mod(time + delay, seconds * 2) / seconds
  return EASE[Math.round((phase < 1 ? phase : 2 - phase) * 256)]
}

const between = (from, to, fraction) => from + (to - from) * fraction

// Piecewise linear keyframes.
const keyed = (fraction, times, values) => {
  let index = 1
  while (index < times.length - 1 && fraction > times[index]) index++
  const span = times[index] - times[index - 1]
  return between(values[index - 1], values[index], span > 0 ? (fraction - times[index - 1]) / span : 1)
}

const offscreen = (width, height) => {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

// A round glow as a sprite; stops are [offset, colour].
const radialSprite = (side, stops) => {
  const canvas = offscreen(side, side)
  const ctx = canvas.getContext('2d')
  const half = side / 2
  const gradient = ctx.createRadialGradient(half, half, 0, half, half, half)
  for (const [offset, color] of stops) gradient.addColorStop(offset, color)
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, side, side)
  return canvas
}

const dot = (ctx, x, y, radius) => {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, TAU)
  ctx.fill()
}

// Matrix rain

const CELL_WIDTH = 16
const CELL_HEIGHT = 19
// Half-width katakana, digits and the punctuation of Markdown and code.
const ALPHABET = Array.from('ｦｱｳｴｵｶｷｹｺｻｼｽｾﾀﾂﾃﾅﾆﾇﾈﾊﾋﾎﾏﾐﾑﾒﾓﾔﾕﾗﾘﾜ0123456789=*+-<>|:.#[]{}()/~_')
const LENGTHS = [9, 13, 17, 21, 26]
const VARIANTS = 6
const MAX_COLUMNS = 220

// The colour `fraction` of the way from one hex colour to another.
const blend = (from, to, fraction) => {
  const a = parseInt(from.slice(1), 16)
  const b = parseInt(to.slice(1), 16)
  const channel = shift => Math.round(between((a >> shift) & 255, (b >> shift) & 255, fraction))
  return `rgb(${channel(16)},${channel(8)},${channel(0)})`
}

// One strip of symbols: the tail (top) is clear, the head (bottom) is bright with a glow.
function stripSprite (glyphs, scale, { colors, strength, alpha }) {
  const canvas = offscreen(Math.ceil(CELL_WIDTH * scale), Math.ceil(CELL_HEIGHT * glyphs.length * scale))
  const ctx = canvas.getContext('2d')
  ctx.scale(scale, scale)
  ctx.font = '500 15px ui-monospace, SFMono-Regular, Menlo, monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const last = glyphs.length - 1
  glyphs.forEach((glyph, index) => {
    if (index === last) {
      ctx.fillStyle = colors.text
      ctx.shadowColor = alpha(colors.green, 0.9)
      ctx.shadowBlur = 7
    } else if (index === last - 1) {
      ctx.fillStyle = blend(colors.green, colors.text, 0.4)
    } else {
      ctx.fillStyle = alpha(colors.green, Math.pow(index / Math.max(last, 1), 1.7) * strength)
    }
    ctx.fillText(glyph, CELL_WIDTH / 2, (index + 0.5) * CELL_HEIGHT)
  })
  return canvas
}

function matrix (env) {
  const { ctx, width, height, random } = env
  const scale = ctx.getTransform?.().a || 1
  const symbol = () => ALPHABET[int(random, ALPHABET.length)]
  const strips = LENGTHS.map(length => {
    const glyphs = Array.from({ length }, symbol)
    const variants = [stripSprite(glyphs, scale, env)]
    for (let version = 1; version < VARIANTS; version++) {
      // The head always changes, and a quarter of the others.
      glyphs[length - 1] = symbol()
      for (let change = 0; change < Math.max(2, Math.floor(length / 4)); change++) glyphs[int(random, length - 1)] = symbol()
      variants.push(stripSprite(glyphs, scale, env))
    }
    return variants
  })
  const count = Math.floor(width / CELL_WIDTH)
  const margin = (width - count * CELL_WIDTH) / 2
  const columns = []
  for (let index = 0; index < count; index++) {
    // Most positions carry one stream; some carry a second one, so the streams overlap a little.
    for (const chance of [0.62, 0.22]) {
      if (columns.length >= MAX_COLUMNS) break
      if (random() >= chance) continue
      const first = int(random, VARIANTS)
      const lengthIndex = int(random, LENGTHS.length)
      const stripHeight = LENGTHS[lengthIndex] * CELL_HEIGHT
      const speed = range(random, 70, 190)
      const phase = random()
      const variantSeconds = range(random, 0.5, 1.4)
      columns.push({
        x: margin + index * CELL_WIDTH,
        variants: strips[lengthIndex],
        height: stripHeight,
        first,
        fall: (height + stripHeight) / speed,
        phase,
        variantSeconds
      })
    }
  }
  return time => {
    for (const column of columns) {
      const top = mod(time / column.fall + column.phase, 1) * (height + column.height) - column.height
      const cycle = column.variantSeconds * VARIANTS
      const step = Math.floor(mod(time + column.phase * cycle, cycle) / column.variantSeconds)
      const sprite = column.variants[(column.first + step) % VARIANTS]
      ctx.drawImage(sprite, column.x, top, CELL_WIDTH, column.height)
    }
  }
}

// Aurora

function aurora ({ ctx, width, height, colors, dark, strength, random, alpha }) {
  const tints = [colors.green, colors.cyan, colors.purple, colors.blue]
  const blobSprites = tints.map(tint => radialSprite(256, [[0, alpha(tint, 1)], [0.5, alpha(tint, 0.4)], [1, alpha(tint, 0)]]))
  // Bright a little above the foot and clear at both ends: a ray has no hard edge.
  const raySprites = tints.map(tint => {
    const canvas = offscreen(4, 256)
    const context = canvas.getContext('2d')
    const gradient = context.createLinearGradient(0, 0, 0, 256)
    gradient.addColorStop(0, alpha(tint, 0))
    gradient.addColorStop(0.84, alpha(tint, 1))
    gradient.addColorStop(1, alpha(tint, 0))
    context.fillStyle = gradient
    context.fillRect(0, 0, 4, 256)
    return canvas
  })

  const blobs = Array.from({ length: 7 }, (_, index) => ({
    x: range(random, 0.08, 0.92) * width,
    y: (1 - range(random, 0.5, 0.92)) * height,
    width: range(random, 0.45, 0.8) * width,
    height: range(random, 0.16, 0.3) * height,
    rotation: -range(random, -0.35, 0.35),
    tint: index % tints.length,
    opacity: range(random, 0.32, 0.55),
    dx: range(random, -0.18, 0.18) * width,
    dy: -range(random, -0.05, 0.05) * height,
    breath: range(random, 0.08, 0.22),
    seconds: range(random, 14, 26),
    delay: range(random, 0, 10)
  }))
  const rays = Array.from({ length: 44 }, () => ({
    x: random() * width,
    width: range(random, 1.5, 4),
    height: range(random, 0.25, 0.55) * height,
    tint: int(random, tints.length),
    opacity: range(random, 0.1, 0.3),
    seconds: range(random, 3, 8),
    delay: range(random, 0, 8)
  }))
  const stars = Array.from({ length: 70 }, () => ({
    x: random() * width,
    y: (1 - range(random, 0.35, 1)) * height,
    radius: range(random, 0.6, 1.6),
    low: range(random, 0.05, 0.3),
    seconds: range(random, 1.6, 5),
    delay: range(random, 0, 5)
  }))

  return time => {
    ctx.fillStyle = dark ? colors.text : colors.textDim
    for (const star of stars) {
      ctx.globalAlpha = between(star.low, 0.95, sway(time, star.seconds, star.delay))
      dot(ctx, star.x, star.y, star.radius)
    }
    for (const ray of rays) {
      ctx.globalAlpha = ray.opacity * strength * between(0.15, 1, sway(time, ray.seconds, ray.delay))
      const x = ray.x + between(-14, 14, sway(time, ray.seconds * 3, ray.delay))
      // The foot stands at 0.58 of the height, counted from the bottom.
      ctx.drawImage(raySprites[ray.tint], x - ray.width / 2, height * 0.42 - ray.height, ray.width, ray.height)
    }
    for (const blob of blobs) {
      const x = blob.x + blob.dx * sway(time, blob.seconds, blob.delay)
      const y = blob.y + blob.dy * sway(time, blob.seconds * 1.3, blob.delay)
      const size = 1 + blob.breath * sway(time, blob.seconds * 0.8, blob.delay)
      ctx.globalAlpha = blob.opacity * strength * between(1, 0.55, sway(time, blob.seconds * 1.1, blob.delay))
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(blob.rotation)
      ctx.drawImage(blobSprites[blob.tint], -blob.width * size / 2, -blob.height * size / 2, blob.width * size, blob.height * size)
      ctx.restore()
    }
    ctx.globalAlpha = 1
  }
}

// Network

function network ({ ctx, width, height, colors, strength, random, alpha }) {
  if (width < 40 || height < 40) return () => {}
  // One jittered node per grid cell; the cell grows when there would be too many nodes.
  const spacing = Math.max(120, Math.sqrt(width * height / 140))
  const columns = Math.max(2, Math.floor(width / spacing))
  const rows = Math.max(2, Math.floor(height / spacing))
  const nodes = []
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      nodes.push({
        x: (column + range(random, 0.15, 0.85)) * width / columns,
        y: (row + range(random, 0.15, 0.85)) * height / rows,
        radius: range(random, 1.8, 3.4),
        breathes: random() < 0.3,
        seconds: range(random, 1.8, 4.5),
        delay: range(random, 0, 4)
      })
    }
  }
  const edges = []
  const seen = new Set()
  nodes.forEach((node, index) => {
    const away = other => Math.hypot(nodes[other].x - node.x, nodes[other].y - node.y)
    const near = [...nodes.keys()].filter(other => other !== index).sort((a, b) => away(a) - away(b))
    for (const other of near.slice(0, random() < 0.3 ? 3 : 2)) {
      const low = Math.min(index, other)
      const high = Math.max(index, other)
      const key = low * nodes.length + high
      if (!seen.has(key)) {
        seen.add(key)
        edges.push([nodes[low], nodes[high]])
      }
    }
  })
  const pulses = []
  for (const [from, to] of edges) {
    if (random() >= 0.4) continue
    pulses.push({
      from,
      to,
      travel: range(random, 1.6, 4),
      idle: range(random, 1, 7),
      delay: range(random, 0, 6),
      tint: int(random, 3)
    })
  }

  const halo = radialSprite(64, [
    [0, alpha(colors.cyan, 0.9 * strength)], [0.25, alpha(colors.cyan, 0.25 * strength)], [1, alpha(colors.cyan, 0)]])
  const sparks = [colors.green, colors.cyan, colors.purple].map(tint => radialSprite(32, [
    [0, alpha(colors.text, strength)], [0.3, alpha(tint, 0.7 * strength)], [1, alpha(tint, 0)]]))
  const lineColor = alpha(colors.green, 0.26 * strength)
  const dotColor = alpha(colors.green, 0.6 * strength)

  return time => {
    ctx.strokeStyle = lineColor
    ctx.lineWidth = 1
    ctx.lineCap = 'butt'
    ctx.beginPath()
    for (const [from, to] of edges) {
      ctx.moveTo(from.x, from.y)
      ctx.lineTo(to.x, to.y)
    }
    ctx.stroke()
    ctx.fillStyle = dotColor
    ctx.beginPath()
    for (const node of nodes) {
      if (node.breathes) continue
      ctx.moveTo(node.x + node.radius, node.y)
      ctx.arc(node.x, node.y, node.radius, 0, TAU)
    }
    ctx.fill()
    for (const node of nodes) {
      if (!node.breathes) continue
      const side = node.radius * 9
      ctx.globalAlpha = between(0.25, 1, sway(time, node.seconds, node.delay))
      ctx.drawImage(halo, node.x - side / 2, node.y - side / 2, side, side)
    }
    for (const pulse of pulses) {
      const total = pulse.travel + pulse.idle
      const run = pulse.travel / total
      const fraction = mod(time + pulse.delay, total) / total
      if (fraction >= run) continue
      const along = fraction / run
      ctx.globalAlpha = keyed(fraction, [0, run * 0.12, run * 0.88, run], [0, 1, 1, 0])
      ctx.drawImage(sparks[pulse.tint], between(pulse.from.x, pulse.to.x, along) - 8, between(pulse.from.y, pulse.to.y, along) - 8, 16, 16)
    }
    ctx.globalAlpha = 1
  }
}

// Typewriter

const PITCH = 30
const DETAIL = 1

// Bars shaped like words, from `start` over about `length` points, never past the right edge of the page.
function words (random, page, start, length) {
  const result = []
  let x = start
  const end = Math.min(start + Math.max(length, 14), page.left + page.width)
  while (x < end - 10) {
    const word = Math.min(range(random, 14, 56), end - x)
    result.push([x, x + word])
    x += word + range(random, 11, 15)
  }
  return result.length ? result : [[start, start + 14]]
}

// The blocks of a page come in a fixed order: a paragraph, a list under a subheading, a fenced code block, a paragraph.
function typeBlock (block, random) {
  if (block % 4 === 1) {
    const count = 3 + int(random, 2)
    return [{ kind: 'sub' }, ...Array.from({ length: count }, () => ({ kind: 'bullet' }))]
  }
  if (block % 4 === 2) {
    const count = 3 + int(random, 2)
    return [{ kind: 'fence', flag: true }, ...Array.from({ length: count }, () => ({ kind: 'code' })), { kind: 'fence' }]
  }
  const count = 2 + int(random, 2)
  return Array.from({ length: count }, (_, index) => ({ kind: 'paragraph', flag: index === count - 1 }))
}

// The rows of a page and the rows of its first code block.
function typeRows (lineCount, random) {
  const rows = [{ kind: 'heading' }, { kind: 'blank' }]
  let code = null
  for (let block = 0; rows.length < lineCount; block++) {
    const first = rows.length
    rows.push(...typeBlock(block, random))
    if (block % 4 === 2 && !code) code = [first, rows.length - 1]
    rows.push({ kind: 'blank' })
  }
  if (code) code = code[0] <= lineCount - 2 ? [code[0], Math.min(code[1], lineCount - 1)] : null
  return { rows: rows.slice(0, lineCount), code }
}

// What is written on one row: parts, each written in one go in one colour.
function typeLine (row, y, page, { colors, strength, random, alpha }) {
  const left = page.left
  const part = (bars, lineWidth, color, opacity, isDot = false) => ({
    words: bars,
    y,
    lineWidth,
    color: alpha(color, opacity * strength),
    isDot,
    length: isDot ? 0.01 : bars.reduce((sum, [from, to]) => sum + to - from, 0)
  })
  const text = (from, length) => words(random, page, from, length)

  switch (row.kind) {
    case 'heading': {
      const length = page.width * range(random, 0.35, 0.6)
      return [part([[left, left + 13]], 10, colors.blue, 0.8), part(text(left + 28, length), 10, colors.text, 0.55)]
    }
    case 'sub': {
      const length = page.width * range(random, 0.28, 0.45)
      return [part([[left, left + 24]], 7, colors.blue, 0.6), part(text(left + 36, length), 8, colors.text, 0.45)]
    }
    case 'paragraph': {
      // The last line of a paragraph is a short one.
      const length = page.width * (row.flag ? range(random, 0.25, 0.65) : range(random, 0.9, 1))
      return [part(text(left, length), 6.5, colors.textDim, 0.5)]
    }
    case 'bullet': {
      const length = page.width * range(random, 0.35, 0.8) - 28
      return [part([[left + 10, left + 10]], 8, colors.cyan, 0.8, true), part(text(left + 28, length), 6.5, colors.textDim, 0.5)]
    }
    case 'fence': {
      // The opening fence names a language.
      const parts = [part([[left, left + 26]], 6, colors.orange, 0.55)]
      if (row.flag) parts.push(part([[left + 38, left + 38 + range(random, 30, 46)]], 6, colors.purple, 0.6))
      return parts
    }
    case 'code': {
      let x = left + 14 + int(random, 3) * Math.min(20, page.width / 12)
      const palette = [[colors.purple, 24, 40], [colors.cyan, 40, 110], [random() < 0.5 ? colors.green : colors.textDim, 30, 90]]
      const parts = []
      for (const [color, low, high] of palette.slice(0, 2 + int(random, 2))) {
        if (x > left + page.width - 36) break
        const piece = part(text(x, range(random, low, high)), 6, color, 0.6)
        parts.push(piece)
        x = piece.words[piece.words.length - 1][1] + 12
      }
      return parts
    }
    default:
      return []
  }
}

// The x of the caret once `drawn` points of the part are written (gaps between words are jumped).
function caretX (part, drawn) {
  if (part.isDot) return part.words[0][0] + (drawn > 0 ? 8 : -6)
  let left = drawn
  for (const [from, to] of part.words) {
    if (left <= to - from) return from + left + 3
    left -= to - from
  }
  return part.words[part.words.length - 1][1] + 3
}

// One page: its parts with their timing, the code panel and the cycle of typing, rest and fade.
function typePage (page, lineCount, env) {
  const { height, random } = env
  const rowY = row => height / 2 - (lineCount / 2 - row - 0.5) * PITCH
  const { rows, code } = typeRows(lineCount, random)
  const lines = rows.map((row, index) => typeLine(row, rowY(index), page, env))

  const parts = []
  let time = range(random, 0.3, 0.7)
  const speed = range(random, 190, 260)
  for (const line of lines) {
    if (!line.length) {
      time += 0.5
      continue
    }
    for (const part of line) {
      part.start = time
      part.duration = Math.max(0.1, part.length / speed)
      part.steps = part.isDot ? 1 : Math.max(1, Math.round(part.length / 7.5))
      parts.push(part)
      time += part.duration + 0.04
    }
    time += range(random, 0.1, 0.28)
  }
  const hold = range(random, 4.5, 6.5)
  const fade = 1.6
  const length = time + hold + fade + 0.9
  const offset = time * range(random, 0.15, 0.5)

  let panel = null
  if (code) {
    const first = parts.find(part => Math.abs(part.y - rowY(code[0])) < 1)
    const panelHeight = (code[1] - code[0] + 1) * PITCH - PITCH * 0.1
    panel = {
      x: page.left - 14,
      y: rowY(code[1]) + PITCH * 0.45 - panelHeight,
      width: page.width + 28,
      height: panelHeight,
      appear: first ? Math.max(0, first.start - 0.3) : 0
    }
  }
  return { parts, panel, length, offset, fadeTimes: [0, (time + hold) / length, (time + hold + fade) / length, 1] }
}

const roundedRect = (ctx, x, y, width, height, radius) => {
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + width, y, x + width, y + height, radius)
  ctx.arcTo(x + width, y + height, x, y + height, radius)
  ctx.arcTo(x, y + height, x, y, radius)
  ctx.arcTo(x, y, x + width, y, radius)
  ctx.closePath()
}

function typewriter (env) {
  const { ctx, width, height, colors, strength, alpha } = env
  const lineCount = Math.max(6, Math.min(Math.floor((height - 90) / PITCH), 11 + 2 * DETAIL))
  // The pages are written in the margins beside a 760 point middle; a window with no margin gets one page behind it.
  const side = (width - 760) / 2
  let places = []
  if (side >= 110) {
    const perSide = side >= 1000 ? 2 : 1
    const slot = side / perSide
    const pageWidth = Math.min(520, Math.max(190, slot - 36))
    for (let index = 0; index < perSide; index++) {
      places.push({ left: Math.max(18, slot * (index + 0.5) - pageWidth / 2), width: pageWidth })
    }
    places.push(...places.map(place => ({ left: width - place.left - place.width, width: place.width })))
  } else {
    const pageWidth = Math.min(520, width - 70)
    places = [{ left: (width - pageWidth) / 2, width: pageWidth }]
  }
  const pages = places.map(place => typePage(place, lineCount, env))
  const panelFill = alpha(colors.textDim, 0.07 * strength)
  const panelStroke = alpha(colors.textDim, 0.2 * strength)
  const caretColor = alpha(colors.text, 0.85 * strength)
  const caretHeight = PITCH * 0.62

  return time => {
    const blink = mod(time, 1.1) < 0.55 ? 1 : 0.1
    for (const page of pages) {
      const local = mod(time + page.offset, page.length)
      const opacity = keyed(local / page.length, page.fadeTimes, [1, 1, 0, 0])
      if (opacity <= 0) continue
      const { panel, parts } = page
      if (panel) {
        ctx.globalAlpha = opacity * Math.max(0, Math.min(1, (local - panel.appear) / 0.4))
        roundedRect(ctx, panel.x, panel.y, panel.width, panel.height, 7)
        ctx.fillStyle = panelFill
        ctx.fill()
        ctx.strokeStyle = panelStroke
        ctx.lineWidth = 1
        ctx.stroke()
      }
      ctx.globalAlpha = opacity
      ctx.lineCap = 'round'
      let x = caretX(parts[0], 0)
      let y = parts[0].y
      for (const part of parts) {
        if (local < part.start) break
        // Discrete key presses: steps + 1 values, each held for an equal share of the duration.
        const step = Math.min(part.steps, Math.floor((local - part.start) / part.duration * (part.steps + 1)))
        const drawn = part.length * step / part.steps
        x = caretX(part, drawn)
        y = part.y
        if (step === 0) continue
        ctx.strokeStyle = part.color
        ctx.lineWidth = part.lineWidth
        ctx.beginPath()
        let left = drawn
        for (const [from, to] of part.words) {
          if (left <= 0) break
          ctx.moveTo(from, part.y)
          ctx.lineTo(Math.max(from + 0.01, Math.min(to, from + left)), part.y)
          left -= to - from
        }
        ctx.stroke()
      }
      ctx.globalAlpha = opacity * blink
      ctx.fillStyle = caretColor
      roundedRect(ctx, x - 1.3, y - caretHeight / 2, 2.6, caretHeight, 1.3)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }
}

export default [
  { id: 'matrix', name: 'Matrix Rain', create: matrix },
  { id: 'aurora', name: 'Aurora', create: aurora },
  { id: 'network', name: 'Network', create: network },
  { id: 'typewriter', name: 'Typewriter', create: typewriter }
]
