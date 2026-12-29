// Development scenes ported from MarkView (MIT, see web/NOTICES.txt): Bug Swarm, Orbit, Device Lab, Circuit Flow,
// Code Garden, Launch and Git Flow. Coordinates are those of the original (y points up): every frame flips the canvas.
// The original scales detail with the size of the project; here it is always 1.

const DETAIL = 1
const TAU = Math.PI * 2

// Shared helpers

function tools (env) {
  const { ctx, width, height, colors, strength, alpha, random } = env
  const scale = (ctx.getTransform && ctx.getTransform().a) || 1
  const range = (low, high) => low + (high - low) * random()
  const sprites = new Map()

  // An offscreen picture of w x h CSS pixels.
  function offscreen (w, h, draw) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.ceil(w * scale))
    canvas.height = Math.max(1, Math.ceil(h * scale))
    const g = canvas.getContext('2d')
    g.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0)
    g.lineCap = 'round'
    g.lineJoin = 'round'
    draw(g)
    return canvas
  }

  // A radial glow, clear at its rim, stretched to the radii rx and ry.
  function glow (tint, x, y, rx, ry = rx, opacity = 1) {
    let sprite = sprites.get(tint)
    if (!sprite) {
      sprite = offscreen(64, 64, g => {
        const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32)
        gradient.addColorStop(0, alpha(tint, 0.8 * strength))
        gradient.addColorStop(1, alpha(tint, 0))
        g.fillStyle = gradient
        g.fillRect(0, 0, 64, 64)
      })
      sprites.set(tint, sprite)
    }
    ctx.globalAlpha = opacity
    ctx.drawImage(sprite, x - rx, y - ry, rx * 2, ry * 2)
    ctx.globalAlpha = 1
  }

  return {
    ctx,
    width,
    height,
    colors,
    strength,
    alpha,
    random,
    range,
    offscreen,
    glow,
    int: count => Math.min(count - 1, Math.floor(random() * count)),
    chance: probability => random() < probability,
    bright: env.dark ? '#ffffff' : '#000000',
    tints: [colors.cyan, colors.purple, colors.green, colors.blue, colors.orange]
  }
}

// A layer the size of the window, drawn once in y-up coordinates.
function backdrop (t, width, draw) {
  return t.offscreen(width, t.height, g => {
    g.translate(0, t.height)
    g.scale(1, -1)
    draw(g)
  })
}

// Puts a picture made by backdrop() into the flipped frame.
function place (t, picture, x, width) {
  t.ctx.save()
  t.ctx.translate(x, t.height)
  t.ctx.scale(1, -1)
  t.ctx.drawImage(picture, 0, 0, width, t.height)
  t.ctx.restore()
}

// Wraps the drawing of a scene into the flipped coordinates.
const upward = (t, draw) => (time) => {
  t.ctx.save()
  t.ctx.translate(0, t.height)
  t.ctx.scale(1, -1)
  t.ctx.lineCap = 'round'
  t.ctx.lineJoin = 'round'
  draw(time)
  t.ctx.restore()
}

const mod = (value, n) => ((value % n) + n) % n

// The timing curves of Core Animation: a cubic Bezier from (0,0) to (1,1).
const curve = (x1, y1, x2, y2) => x => {
  const at = (p1, p2, s) => 3 * (1 - s) * (1 - s) * s * p1 + 3 * (1 - s) * s * s * p2 + s * s * s
  let low = 0
  let high = 1
  for (let i = 0; i < 14; i++) {
    const middle = (low + high) / 2
    if (at(x1, x2, middle) < x) low = middle
    else high = middle
  }
  return at(y1, y2, (low + high) / 2)
}
const easeInOut = curve(0.42, 0, 0.58, 1)
const easeOut = curve(0, 0, 0.58, 1)

// Repeating values: one way, there and back at an even speed, and there and back slowing at both ends.
const loop = (from, to, seconds, time) => from + (to - from) * mod(time / seconds, 1)
const bounce = (from, to, seconds, time) => {
  const p = mod(time / seconds, 2)
  return from + (to - from) * (p > 1 ? 2 - p : p)
}
const sway = (from, to, seconds, time) => from + (to - from) * easeInOut(bounce(0, 1, seconds, time))

// A polyline with the length along it of each point, sampled at an even speed.
function measure (points) {
  const distances = [0]
  for (let i = 1; i < points.length; i++) {
    distances.push(distances[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y))
  }
  const length = distances[distances.length - 1]
  return {
    length,
    sample (fraction) {
      const target = mod(fraction, 1) * length
      let low = 1
      let high = points.length - 1
      while (low < high) {
        const middle = (low + high) >> 1
        if (distances[middle] < target) low = middle + 1
        else high = middle
      }
      const from = points[low - 1]
      const to = points[low]
      const span = Math.max(distances[low] - distances[low - 1], 0.0001)
      const s = Math.min(1, Math.max(0, (target - distances[low - 1]) / span))
      return { x: from.x + (to.x - from.x) * s, y: from.y + (to.y - from.y) * s, heading: Math.atan2(to.y - from.y, to.x - from.x) }
    }
  }
}

const bezier = (a, b, c, d, s) => {
  const u = 1 - s
  return u * u * u * a + 3 * u * u * s * b + 3 * u * s * s * c + s * s * s * d
}

const disc = (g, x, y, rx, ry = rx) => {
  g.beginPath()
  g.ellipse(x, y, rx, ry, 0, 0, TAU)
  g.fill()
}

const lines = (g, points) => {
  g.beginPath()
  points.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y))
}

// Bug Swarm

// A bug seen from above, heading towards +x, drawn around (0, 0); `size` is its length in the original.
function drawBug (g, kind, size) {
  g.scale(size / 22, size / 22)
  g.lineWidth = 1.5
  for (const side of [-1, 1]) {
    if (kind === 'ant') {
      lines(g, [[2, 1.5 * side], [5, 6 * side], [9, 8 * side]])
      g.stroke()
      lines(g, [[0.5, 1.5 * side], [0, 7 * side], [-1.5, 10 * side]])
      g.stroke()
      lines(g, [[-1, 1.5 * side], [-5, 6 * side], [-9.5, 9 * side]])
      g.stroke()
      lines(g, [[8, 1.5 * side], [11, 3 * side], [12.5, 6 * side]])
      g.stroke()
    } else {
      for (const [x, lean] of [[4.5, 3], [0, 0], [-4.5, -3]]) {
        lines(g, [[x, 6 * side], [x + lean, 11 * side]])
        g.stroke()
      }
      lines(g, [[8, 2 * side], [12, 4.5 * side]])
      g.stroke()
    }
  }
  if (kind === 'ant') {
    disc(g, 7, 0, 3.4, 3)
    disc(g, 1, 0, 3.2, 2.2)
    disc(g, -6.5, 0, 5.2, 4)
    return
  }
  disc(g, 7, 0, 4, 4.5)
  disc(g, -1.5, 0, 9, 8.5)
  g.globalCompositeOperation = 'destination-out'
  g.lineWidth = 1.2
  lines(g, [[-11, 0], [5, 0]])
  g.stroke()
  g.beginPath()
  g.arc(9.5, 0, 6.5, Math.PI * 0.62, Math.PI * 1.38)
  g.stroke()
  for (const side of [-1, 1]) {
    disc(g, 0.5, 4 * side, 1.7)
    disc(g, -5.5, 3.5 * side, 1.5)
  }
  g.globalCompositeOperation = 'source-over'
}

// The points of one crossing: from one edge to another (mostly the opposite one), swaying on the way.
function crossing (t) {
  const margin = 36
  const edge = (side, along) => {
    if (side === 0) return { x: along * t.width, y: t.height + margin }
    if (side === 1) return { x: t.width + margin, y: along * t.height }
    if (side === 2) return { x: along * t.width, y: -margin }
    return { x: -margin, y: along * t.height }
  }
  const startSide = t.int(4)
  const endSide = t.chance(0.7) ? (startSide + 2) % 4 : (startSide + (t.chance(0.5) ? 1 : 3)) % 4
  const start = edge(startSide, t.range(0.1, 0.9))
  const end = edge(endSide, t.range(0.1, 0.9))
  const dx = end.x - start.x
  const dy = end.y - start.y
  const length = Math.max(Math.hypot(dx, dy), 1)
  const inner = 4 + t.int(3)
  const points = [start]
  for (let step = 1; step <= inner; step++) {
    const s = step / (inner + 1)
    const off = t.range(-0.22, 0.22) * Math.min(t.width, t.height)
    points.push({ x: start.x + dx * s - dy / length * off, y: start.y + dy * s + dx / length * off })
  }
  points.push(end)
  return points
}

// Catmull-Rom through the points, as cubic Bezier pieces cut into short straight ones.
function smooth (points) {
  const point = i => points[Math.min(Math.max(i, 0), points.length - 1)]
  const result = [points[0]]
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = point(i - 1)
    const p1 = point(i)
    const p2 = point(i + 1)
    const p3 = point(i + 2)
    for (let step = 1; step <= 18; step++) {
      const s = step / 18
      result.push({
        x: bezier(p1.x, p1.x + (p2.x - p0.x) / 6, p2.x - (p3.x - p1.x) / 6, p2.x, s),
        y: bezier(p1.y, p1.y + (p2.y - p0.y) / 6, p2.y - (p3.y - p1.y) / 6, p2.y, s)
      })
    }
  }
  return result
}

function bugs (env) {
  const t = tools(env)
  const { ctx, colors } = t
  const count = Math.min(9, Math.max(3, Math.floor(t.width * t.height / 140000))) + Math.min(3, Math.max(0, DETAIL - 1))
  const tints = [colors.green, colors.cyan, colors.red]
  const pictures = new Map()
  const picture = (kind, size, tint) => {
    const key = `${kind}${size}${tint}`
    if (!pictures.has(key)) {
      const side = size * 1.3
      pictures.set(key, t.offscreen(side, side, g => {
        g.translate(side / 2, side / 2)
        g.fillStyle = g.strokeStyle = tints[tint]
        drawBug(g, kind, size)
      }))
    }
    return pictures.get(key)
  }

  const swarm = []
  for (let index = 0; index < count; index++) {
    // Every third colony is ladybugs.
    const ladybugs = index % 3 === 2
    const path = measure(smooth(crossing(t)))
    const speed = t.range(ladybugs ? 26 : 38, ladybugs ? 46 : 72)
    const seconds = path.length / speed
    const members = []
    if (ladybugs) {
      members.push({ kind: 'ladybug', lag: 0, size: 28 })
      if (t.chance(0.4)) members.push({ kind: 'ladybug', lag: t.range(1.5, 3), size: 24 })
    } else {
      // Ants march in a line, the same gap between them.
      const gap = t.range(30, 40)
      const followers = 2 + t.int(4)
      for (let i = 0; i <= followers; i++) members.push({ kind: 'ant', lag: i * gap / speed, size: 22 })
    }
    const phase = t.random()
    const tint = ladybugs ? 2 : t.int(2)
    for (const bug of members) {
      swarm.push({
        path,
        seconds,
        start: mod(phase - bug.lag / seconds, 1),
        side: bug.size * 1.3,
        legs: bug.kind === 'ant' ? 0.24 : 0.4,
        picture: picture(bug.kind, bug.size, tint)
      })
    }
  }
  const opacity = 0.85 * (env.dark ? 1 : 0.9)

  return upward(t, time => {
    for (const bug of swarm) {
      const at = bug.path.sample(bug.start + time / bug.seconds)
      ctx.save()
      ctx.translate(at.x, at.y)
      // A little sway, as legs make a body do.
      ctx.rotate(at.heading + sway(-0.14, 0.14, bug.legs, time + bug.start * 3))
      ctx.globalAlpha = opacity
      ctx.drawImage(bug.picture, -bug.side / 2, -bug.side / 2, bug.side, bug.side)
      ctx.restore()
    }
  })
}

// Orbit

function orbit (env) {
  const t = tools(env)
  const { ctx, width, height, colors, strength, alpha, tints, bright } = t
  const cx = width * 0.5
  const cy = height * 0.57
  const small = Math.min(width, height)
  const stars = Array.from({ length: 65 }, () => ({ x: t.random() * width, y: t.random() * height, radius: t.range(1, 2.8) }))
  const cos = Math.cos(-0.32)
  const sin = Math.sin(-0.32)
  const rings = Array.from({ length: 5 + Math.min(3, Math.max(0, DETAIL - 1)) }, (_, index) => {
    const radius = (index + 1) * small * 0.105
    const points = []
    for (let step = 0; step <= 180; step++) {
      const x = radius * 1.25 * Math.cos(step / 180 * TAU)
      const y = radius * 0.55 * Math.sin(step / 180 * TAU)
      points.push({ x: cx + x * cos - y * sin, y: cy + x * sin + y * cos })
    }
    return {
      radius,
      path: measure(points),
      stroke: alpha(tints[index % tints.length], 0.30 * strength),
      dash: index % 2 === 0 ? [3, 8] : [],
      tint: tints[index % tints.length],
      phase: t.random(),
      size: t.range(12, 21),
      seconds: 20 + index * 7
    }
  })
  const dot = alpha(bright, 0.9)

  return upward(t, time => {
    for (const star of stars) t.glow(bright, star.x, star.y, star.radius)
    t.glow(colors.purple, cx, cy, small * 0.19 * sway(0.75, 1.2, 8, time))
    ctx.lineWidth = 1
    for (const ring of rings) {
      ctx.strokeStyle = ring.stroke
      ctx.setLineDash(ring.dash)
      ctx.beginPath()
      ctx.ellipse(cx, cy, ring.radius * 1.25, ring.radius * 0.55, -0.32, 0, TAU)
      ctx.stroke()
      const at = ring.path.sample(ring.phase + time / ring.seconds)
      t.glow(ring.tint, at.x, at.y, ring.size)
      ctx.fillStyle = dot
      disc(ctx, at.x, at.y, 4)
    }
    ctx.setLineDash([])
  })
}

// Device Lab

function devices (env) {
  const t = tools(env)
  const { ctx, width, height, colors, strength, alpha, tints } = t
  const spacing = Math.max(40, Math.min(width, height) / 14)
  const grid = backdrop(t, width, g => {
    g.strokeStyle = alpha(colors.blue, 0.14 * strength)
    g.lineWidth = 1
    g.beginPath()
    for (let x = 0; x <= width; x += spacing) { g.moveTo(x, 0); g.lineTo(x, height) }
    for (let y = 0; y <= height; y += spacing) { g.moveTo(0, y); g.lineTo(width, y) }
    g.stroke()
  })

  const w = Math.min(150, Math.max(65, width * 0.13))
  const h = w * 1.95
  const cardHeight = (h - 75) / 4
  const shell = t.offscreen(w, h, g => {
    g.fillStyle = alpha(colors.blue, 0.07)
    g.strokeStyle = alpha(colors.cyan, 0.55 * strength)
    g.lineWidth = 1.5
    g.beginPath()
    g.roundRect(1, 1, w - 2, h - 2, w * 0.14)
    g.fill()
    g.stroke()
    // The picture is upright here and mirrored in the frame: the notch is near the top, at high y.
    g.fillStyle = alpha(colors.cyan, 0.6)
    g.beginPath()
    g.roundRect(w * 0.35, h - 14, w * 0.3, 4, 2)
    g.fill()
  })
  const positions = [[0.12, 0.3], [0.32, 0.78], [0.53, 0.25], [0.74, 0.72], [0.91, 0.32]]
  const phones = positions.map(([px, py], index) => ({
    x: px * width,
    y: py * height,
    seconds: t.range(4, 7),
    cards: [0, 1, 2, 3].map(row => ({
      y: 20 + row * (h - 55) / 4,
      stroke: alpha(tints[(row + index) % tints.length], 0.35)
    }))
  }))
  const cardFill = alpha(colors.blue, 0.08)

  return upward(t, time => {
    place(t, grid, 0, width)
    phones.forEach((phone, index) => {
      ctx.save()
      ctx.translate(phone.x - w / 2, sway(phone.y - 8, phone.y + 8, phone.seconds, time + index) - h / 2)
      ctx.drawImage(shell, 0, 0, w, h)
      ctx.lineWidth = 1
      ctx.fillStyle = cardFill
      phone.cards.forEach((card, row) => {
        ctx.globalAlpha = bounce(0.35, 1, 2.4, time + row * 0.6)
        ctx.strokeStyle = card.stroke
        ctx.beginPath()
        ctx.roundRect(12, card.y, w - 24, cardHeight, 5)
        ctx.fill()
        ctx.stroke()
      })
      ctx.globalAlpha = 1
      t.glow(colors.cyan, w / 2, bounce(16, h - 16, 4 + index, time + index), w * 0.65, 8, 0.6)
      ctx.restore()
    })
  })
}

// Circuit Flow

function circuit (env) {
  const t = tools(env)
  const { width, height, colors, strength, alpha, tints } = t
  const columns = Math.max(3, Math.min(8, Math.floor(width / 180)))
  const rows = Math.max(3, Math.min(6, Math.floor(height / 180)))
  const nodes = []
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      nodes.push({ x: (column + 0.5) * width / columns, y: (row + 0.5) * height / rows })
    }
  }
  const traces = []
  for (let index = 0; index < 12 + DETAIL * 3; index++) {
    const from = nodes[t.int(nodes.length)]
    const to = nodes[t.int(nodes.length)]
    if (from === to) continue
    const middle = (from.x + to.x) / 2 + t.range(-22, 22)
    const points = [from, { x: middle, y: from.y }, { x: middle, y: to.y }, to]
    traces.push({ points, path: measure(points), tint: tints[index % tints.length], phase: t.random(), seconds: t.range(3, 8) })
  }
  const board = backdrop(t, width, g => {
    g.lineWidth = 1
    for (const { x, y } of nodes) {
      g.strokeStyle = alpha(colors.blue, 0.3)
      g.beginPath()
      for (const offset of [-8, 0, 8]) {
        g.moveTo(x + offset, y - 20)
        g.lineTo(x + offset, y + 20)
        g.moveTo(x - 20, y + offset)
        g.lineTo(x + 20, y + offset)
      }
      g.stroke()
      g.strokeStyle = alpha(colors.cyan, 0.4)
      g.fillStyle = alpha(colors.bg, 0.75)
      g.beginPath()
      g.roundRect(x - 14, y - 14, 28, 28, 4)
      g.fill()
      g.stroke()
    }
    g.lineWidth = 1.5
    for (const trace of traces) {
      g.strokeStyle = alpha(trace.tint, 0.25 * strength)
      lines(g, trace.points.map(p => [p.x, p.y]))
      g.stroke()
    }
  })

  return upward(t, time => {
    place(t, board, 0, width)
    for (const trace of traces) {
      const at = trace.path.sample(trace.phase + time / trace.seconds)
      t.glow(trace.tint, at.x, at.y, 12)
    }
  })
}

// Code Garden

function garden (env) {
  const t = tools(env)
  const { ctx, width, height, colors, strength, alpha } = t
  const leafPicture = fill => t.offscreen(48, 40, g => {
    g.translate(4, 10)
    g.beginPath()
    g.moveTo(0, 0)
    g.quadraticCurveTo(5, 34, 40, 22)
    g.quadraticCurveTo(32, -8, 0, 0)
    g.fillStyle = alpha(fill, 0.16 * strength)
    g.strokeStyle = alpha(colors.green, 0.4)
    g.lineWidth = 1
    g.fill()
    g.stroke()
  })
  const greenLeaf = leafPicture(colors.green)
  const cyanLeaf = leafPicture(colors.cyan)

  const count = 9 + DETAIL
  const plants = Array.from({ length: count }, (_, index) => {
    const x = (index + 0.5) * width / count
    const top = height * t.range(0.25, 0.8)
    const bend = t.range(-50, 50)
    const grow = t.range(9, 15)
    const leaves = [1, 2, 3, 4, 5].map(branch => {
      const s = branch / 6
      const right = branch % 2 === 0
      return {
        x: bezier(x, x - 35, x + 35, x + bend, s),
        y: bezier(-10, top * 0.3, top * 0.7, top, s),
        from: right ? -0.1 : 2.4,
        to: right ? 0.35 : 2.85,
        seconds: t.range(3, 5),
        picture: branch % 3 === 0 ? cyanLeaf : greenLeaf
      }
    })
    return { x, top, bend, grow, leaves }
  })
  const spores = Array.from({ length: 25 }, () => ({
    x: t.random() * width,
    y: t.random() * height,
    radius: t.range(2, 5),
    seconds: t.range(4, 8),
    offset: t.range(0, 8)
  }))
  const stalk = alpha(colors.green, 0.55 * strength)

  return upward(t, time => {
    plants.forEach((plant, index) => {
      ctx.globalAlpha = sway(0.45, 1, plant.grow, time + index)
      ctx.strokeStyle = stalk
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(plant.x, -10)
      ctx.bezierCurveTo(plant.x - 35, plant.top * 0.3, plant.x + 35, plant.top * 0.7, plant.x + plant.bend, plant.top)
      ctx.stroke()
      ctx.globalAlpha = 1
      const unfurl = sway(0.75, 1.08, plant.grow, time + index)
      for (const leaf of plant.leaves) {
        ctx.save()
        ctx.translate(leaf.x, leaf.y)
        ctx.rotate(sway(leaf.from, leaf.to, leaf.seconds, time + index))
        ctx.scale(unfurl, unfurl)
        ctx.drawImage(leaf.picture, -4, -10, 48, 40)
        ctx.restore()
      }
      t.glow(colors.orange, plant.x + plant.bend, plant.top, 15, 15, bounce(0.3, 0.85, 3, time + index))
    })
    for (const spore of spores) {
      t.glow(colors.yellow, spore.x, bounce(spore.y - 30, spore.y + 30, spore.seconds, time + spore.offset), spore.radius)
    }
  })
}

// Launch

function launch (env) {
  const t = tools(env)
  const { ctx, width, height, colors, alpha, bright } = t
  const stars = Array.from({ length: 55 }, () => ({
    x: t.random() * width,
    y: t.random() * height,
    radius: t.range(1, 3),
    seconds: t.range(3, 6),
    offset: t.range(0, 6)
  }))
  const extra = Math.min(3, DETAIL)
  const rockets = Array.from({ length: 3 + extra }, (_, index) => {
    const phase = t.random()
    const x = (index + 1) / (4 + extra) * width - width * 0.08
    return { x, phase, seconds: t.range(17, 25) }
  })
  // One picture of the rocket: 44 x 104 around the original 40 x 100.
  const hull = t.offscreen(44, 104, g => {
    g.translate(2, 2)
    g.lineWidth = 1
    lines(g, [[0, 32], [12, 42], [28, 42], [40, 32], [32, 57]])
    g.fillStyle = alpha(colors.blue, 0.4)
    g.strokeStyle = alpha(colors.cyan, 0.7)
    g.fill()
    g.stroke()
    g.beginPath()
    g.moveTo(20, 96)
    g.bezierCurveTo(35, 80, 37, 55, 32, 42)
    g.lineTo(8, 42)
    g.bezierCurveTo(3, 55, 5, 80, 20, 96)
    g.closePath()
    g.fillStyle = alpha(bright, env.dark ? 0.25 : 0.1)
    g.strokeStyle = alpha(colors.cyan, 0.8)
    g.lineWidth = 1.5
    g.fill()
    g.stroke()
    g.beginPath()
    g.ellipse(20, 71, 6, 6, 0, 0, TAU)
    g.fillStyle = alpha(colors.blue, 0.5)
    g.strokeStyle = colors.cyan
    g.lineWidth = 1
    g.fill()
    g.stroke()
  })

  return upward(t, time => {
    for (const star of stars) {
      t.glow(bright, star.x, bounce(star.y + 35, star.y - 35, star.seconds, time + star.offset), star.radius)
    }
    for (const rocket of rockets) {
      const along = mod(rocket.phase + time / rocket.seconds, 1)
      ctx.save()
      ctx.translate(rocket.x + width * 0.16 * along, loop(-120, height + 120, 1, along))
      ctx.rotate(-0.13)
      ctx.translate(-20, -50)
      ctx.drawImage(hull, -2, -2, 44, 104)
      t.glow(colors.orange, 20, 29, 19, 27 * bounce(0.6, 1.3, 0.3, time + rocket.phase))
      ctx.restore()
    }
  })
}

// Git Flow

// A commit graph that drifts left. One tile as wide as the window is drawn twice side by side; the pair slides by
// exactly one tile and starts again, so the restart is invisible.
function gitflow (env) {
  const t = tools(env)
  const { ctx, width, height, colors, strength, alpha } = t
  const edge = 46
  const count = Math.min(5, Math.max(3, Math.floor(height / 150)))
  const main = Math.floor((count - 1) / 2)
  const spacing = Math.min(105, height * 0.7 / (count - 1))
  const laneY = lane => height / 2 + ((count - 1) / 2 - lane) * spacing
  const mainY = laneY(main)
  const branchTints = [colors.green, colors.purple, colors.orange, colors.cyan, colors.yellow]
  const tint = lane => lane === main ? colors.blue : branchTints[lane % branchTints.length]

  // Branches leave the main lane, run along their own lane and merge back. Each one stays inside the tile.
  const branches = []
  for (let lane = 0; lane < count; lane++) {
    if (lane === main) continue
    const slots = DETAIL >= 3 && width > 900 ? 2 : 1
    const slotWidth = (width - 2 * edge) / slots
    for (let slot = 0; slot < slots; slot++) {
      const start = edge + slot * slotWidth
      const a = start + slotWidth * t.range(0.02, 0.22)
      const b = start + slotWidth * t.range(0.78, 0.98)
      const r = Math.min(Math.abs(laneY(lane) - mainY) * 0.8 + 30, (b - a - 70) / 2)
      if (r >= 24) branches.push({ lane, a, b, r })
    }
  }

  const dots = []
  for (let x = edge + t.range(0, 24); x <= width - edge; x += DETAIL >= 3 ? t.range(44, 74) : t.range(58, 96)) {
    if (!branches.some(branch => Math.abs(branch.a - x) < 30 || Math.abs(branch.b - x) < 30)) dots.push({ x, lane: main })
  }
  for (const { lane, a, b, r } of branches) {
    dots.push({ x: a, lane: main }, { x: b, lane: main }, { x: a + r, lane }, { x: b - r, lane })
    for (let along = a + r + t.range(50, 80); along < b - r - 40; along += t.range(56, 96)) dots.push({ x: along, lane })
  }

  // Commits that send out a ring now and then, and the glow where a branch joins the main lane.
  const pings = []
  for (let i = 0; i < 4 + DETAIL * 2 && dots.length; i++) {
    const dot = dots[t.int(dots.length)]
    pings.push({ x: dot.x, y: laneY(dot.lane), stroke: alpha(tint(dot.lane), 0.8 * strength), seconds: t.range(3.2, 5.2), offset: t.range(0, 5) })
  }
  const flashes = branches.map(({ lane, b }) => ({ x: b, tint: tint(lane), seconds: t.range(5, 9), offset: t.range(0, 9) }))

  const tile = backdrop(t, width, g => {
    g.lineCap = 'butt'
    g.strokeStyle = alpha(colors.blue, 0.42 * strength)
    g.lineWidth = 2.2
    lines(g, [[0, mainY], [width, mainY]])
    g.stroke()
    g.lineCap = 'round'
    g.lineWidth = 1.7
    for (const { lane, a, b, r } of branches) {
      const y = laneY(lane)
      g.strokeStyle = alpha(tint(lane), 0.36 * strength)
      g.beginPath()
      g.moveTo(a, mainY)
      g.bezierCurveTo(a + r * 0.6, mainY, a + r * 0.4, y, a + r, y)
      g.lineTo(b - r, y)
      g.bezierCurveTo(b - r * 0.4, y, b - r * 0.6, mainY, b, mainY)
      g.stroke()
    }
    g.lineWidth = 1.8
    g.fillStyle = alpha(colors.bg, 0.95)
    for (const dot of dots) {
      g.strokeStyle = alpha(tint(dot.lane), 0.9 * strength)
      g.beginPath()
      g.arc(dot.x, laneY(dot.lane), 4.6, 0, TAU)
      g.fill()
      g.stroke()
    }
  })

  // 0 to a peak at 6% of the cycle, gone at 28%.
  const flashOpacity = s => s < 0.06 ? 0.95 * s / 0.06 : s < 0.28 ? 0.95 * (0.28 - s) / 0.22 : 0

  return upward(t, time => {
    const drift = mod(time * 26, width)
    for (let copy = 0; copy < 2; copy++) {
      const left = copy * width - drift
      place(t, tile, left, width)
      for (const flash of flashes) {
        const opacity = flashOpacity(mod((time + flash.offset) / flash.seconds, 1))
        if (opacity > 0) t.glow(flash.tint, left + flash.x, mainY, 24, 24, opacity)
      }
      ctx.lineWidth = 1.5
      for (const ping of pings) {
        const progress = easeOut(mod((time + ping.offset) / ping.seconds, 1))
        const size = 0.6 + 1.7 * progress
        ctx.globalAlpha = 0.9 * (1 - progress)
        ctx.strokeStyle = ping.stroke
        ctx.lineWidth = 1.5 * size
        ctx.beginPath()
        ctx.arc(left + ping.x, ping.y, 6 * size, 0, TAU)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }
  })
}

// A window too small for a scene stays empty, as in the original.
const scene = (id, name, make) => ({
  id,
  name,
  create: env => env.width >= 40 && env.height >= 40 ? make(env) : () => {}
})

export default [
  scene('bugs', 'Bug Swarm', bugs),
  scene('orbit', 'Orbit', orbit),
  scene('devices', 'Device Lab', devices),
  scene('circuit', 'Circuit Flow', circuit),
  scene('garden', 'Code Garden', garden),
  scene('launch', 'Launch', launch),
  scene('gitflow', 'Git Flow', gitflow)
]
