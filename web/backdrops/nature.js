// Deep Sea, Warp, Living Cell and Crystal Growth, ported from MarkView (MIT, see web/NOTICES.txt).
// Every scene is drawn in Core Animation's coordinates (y grows upwards), so numbers and angles match the source.

const TAU = Math.PI * 2

// Animation clocks

const bezier = (t, a, b) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t

// A cubic timing curve as a lookup table.
function timing (x1, y1, x2, y2) {
  const table = []
  for (let step = 0; step <= 256; step++) {
    let low = 0
    let high = 1
    for (let i = 0; i < 24; i++) {
      const middle = (low + high) / 2
      if (bezier(middle, x1, x2) < step / 256) low = middle
      else high = middle
    }
    table.push(bezier((low + high) / 2, y1, y2))
  }
  return time => {
    const at = Math.max(0, Math.min(1, time)) * 256
    const i = Math.min(255, Math.floor(at))
    return table[i] + (table[i + 1] - table[i]) * (at - i)
  }
}

const ease = timing(0.42, 0, 0.58, 1)
const warpCurve = timing(0.3, 0.05, 0.75, 0.45)

const frac = value => value - Math.floor(value)
const mix = (from, to, part) => from + (to - from) * part

// There and back, slowing down at both ends.
const sway = (time, from, to, seconds, offset = 0) => {
  const p = frac((time + offset) / (2 * seconds)) * 2
  return mix(from, to, ease(p > 1 ? 2 - p : p))
}

const keyframes = (at, times, values) => {
  for (let i = 1; i < times.length; i++) {
    if (at <= times[i]) {
      const span = times[i] - times[i - 1]
      return span > 0 ? mix(values[i - 1], values[i], (at - times[i - 1]) / span) : values[i]
    }
  }
  return values[values.length - 1]
}

// Drawing helpers

const between = (env, low, high) => low + (high - low) * env.random()

const blend = (hex, part, other) => {
  const a = parseInt(hex.slice(1), 16)
  const b = parseInt(other.slice(1), 16)
  const channel = shift => Math.round(mix((a >> shift) & 255, (b >> shift) & 255, part))
  return '#' + ((1 << 24) | (channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).slice(1)
}

function offscreen (width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(width))
  canvas.height = Math.max(1, Math.ceil(height))
  return [canvas, canvas.getContext('2d')]
}

// A round radial gradient as an image, 128 pixels across.
function radialSprite (stops) {
  const [canvas, ctx] = offscreen(128, 128)
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [at, color] of stops) gradient.addColorStop(at, color)
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 128, 128)
  return canvas
}

const glowSprite = (env, tint) => radialSprite([
  [0, env.alpha(tint, 0.8 * env.strength)],
  [1, env.alpha(tint, 0)]
])

const stamp = (ctx, sprite, x, y, radius) => ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2)

const circle = (ctx, x, y, radius) => {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, TAU)
}

const paint = (ctx, fill, stroke, width) => {
  if (fill) {
    ctx.fillStyle = fill
    ctx.fill()
  }
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = width
    ctx.stroke()
  }
}

const disc = (ctx, x, y, radius, fill) => {
  circle(ctx, x, y, radius)
  paint(ctx, fill)
}

// Runs draw with the y axis pointing up.
function upright (ctx, height, draw) {
  ctx.save()
  ctx.translate(0, height)
  ctx.scale(1, -1)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  draw()
  ctx.restore()
}

// Deep Sea

function seaShaftImage (tint) {
  const width = 48
  const height = 192
  const [canvas, ctx] = offscreen(width, height)
  const value = parseInt(tint.slice(1), 16)
  const image = ctx.createImageData(width, height)
  for (let row = 0; row < height; row++) {
    const fade = Math.pow(1 - row / height, 1.8)
    for (let column = 0; column < width; column++) {
      const across = Math.abs(column / (width - 1) * 2 - 1)
      const edge = Math.pow(Math.max(0, 1 - across), 1.5)
      const i = (row * width + column) * 4
      image.data[i] = value >> 16
      image.data[i + 1] = (value >> 8) & 255
      image.data[i + 2] = value & 255
      image.data[i + 3] = edge * fade * 0.95 * 255
    }
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

function createSea (env) {
  const { ctx, width, height, colors, dark, strength, alpha } = env
  const rand = (low, high) => between(env, low, high)

  const water = ctx.createLinearGradient(0, height, 0, 0)
  water.addColorStop(0, alpha(colors.cyan, 0.2 * strength))
  water.addColorStop(0.32, alpha(colors.blue, 0.08 * strength))
  water.addColorStop(0.66, alpha(colors.purple, 0))
  water.addColorStop(1, alpha(colors.purple, 0.08 * strength))

  const images = [colors.cyan, colors.blue].map(seaShaftImage)
  const shafts = Array.from({ length: 5 }, (_, index) => ({
    x: (index + rand(0.1, 0.9)) / 5 * width * 1.15 - width * 0.05,
    width: Math.min(190, Math.max(56, width * rand(0.05, 0.12))),
    height: height * rand(0.7, 1),
    image: images[index % images.length],
    angle: -0.2 + rand(-0.1, 0.1),
    level: strength * rand(0.6, 1) * (dark ? 0.9 : 0.75),
    swaySeconds: rand(14, 24),
    swayOffset: rand(0, 20),
    breathSeconds: rand(6, 11),
    breathOffset: rand(0, 10)
  }))

  const depth = Math.min(90, Math.max(36, height * 0.07))
  const waves = [0, 1, 2].map(index => {
    const half = Math.max(70, width / 11) * (1 + index * 0.18)
    return {
      baseline: height - depth + index * depth * 0.22,
      amplitude: depth * (0.2 - index * 0.04),
      half,
      count: Math.ceil((width + 2 * half) / half),
      stroke: alpha(index === 2 ? colors.text : colors.cyan, (0.3 - index * 0.07) * strength),
      fill: alpha(index === 1 ? colors.blue : colors.cyan, (0.09 - index * 0.02) * strength),
      seconds: rand(5, 9),
      offset: rand(0, 8)
    }
  })

  const bubbleStroke = alpha(dark ? colors.text : colors.blue, 0.4 * strength)
  const bubbleFill = alpha(colors.cyan, 0.07 * strength)
  const bubbles = Array.from({ length: 25 }, () => {
    const diameter = rand(5, 17)
    const x = rand(0.03, 0.97) * width
    const speed = rand(22, 46) * Math.sqrt(diameter / 10)
    return {
      diameter,
      x,
      seconds: (height + 2 * diameter) / speed,
      phase: env.random(),
      sway: rand(5, 14),
      swaySeconds: rand(2.5, 5.5),
      swayOffset: rand(0, 6)
    }
  })

  const tints = [colors.cyan, colors.purple, colors.blue]
  const jellies = tints.map((tint, index) => {
    const size = Math.min(Math.max(Math.min(width, height) * 0.11, 48), 112) * rand(0.8, 1.25)
    const tentacle = size * rand(1.1, 1.6)
    return {
      width: size,
      bell: size * 0.72,
      tentacle,
      x: ((index + 0.5) / tints.length + rand(-0.05, 0.05)) * width,
      y: rand(0.25, 0.72) * height,
      tentacleStroke: alpha(tint, 0.42 * strength),
      bellStroke: alpha(tint, 0.62 * strength),
      bellFill: alpha(tint, 0.13 * strength),
      core: glowSprite(env, tint),
      trail: [rand(2.2, 3.6), rand(0, 4)],
      pulse: [rand(1.9, 2.7), rand(0, 3)],
      lift: [rand(18, 34), rand(6, 10), rand(0, 10)],
      side: [rand(10, 22), rand(9, 14), rand(0, 14)],
      tilt: [rand(0.04, 0.09), rand(7, 12), rand(0, 12)]
    }
  })

  const drift = (time, [reach, seconds, offset]) => sway(time, -reach, reach, seconds, offset)

  const lengths = [0.85, 1, 0.7, 1, 0.8]
  const tentacles = (jelly, flip) => {
    const length = jelly.tentacle
    ctx.beginPath()
    lengths.forEach((part, strand) => {
      const x = jelly.width * (0.14 + 0.18 * strand)
      const bend = jelly.width * 0.1 * flip * (strand % 2 === 0 ? 1 : -1)
      const bottom = length * (1 - part)
      const span = length - bottom
      ctx.moveTo(x, length)
      ctx.bezierCurveTo(x + bend * 1.6, length * 0.9, x - bend * 1.2, bottom + span * 0.62, x + bend, bottom + span * 0.5)
      ctx.bezierCurveTo(x + bend * 1.3, bottom + span * 0.38, x - bend * 1.8, bottom + span * 0.18, x - bend * 0.6, bottom)
    })
    paint(ctx, null, jelly.tentacleStroke, 1.2)
  }

  return time => upright(ctx, height, () => {
    ctx.fillStyle = water
    ctx.fillRect(0, 0, width, height)

    for (const ray of shafts) {
      ctx.save()
      ctx.translate(ray.x, height + 8)
      ctx.rotate(sway(time, ray.angle - 0.05, ray.angle + 0.05, ray.swaySeconds, ray.swayOffset))
      ctx.scale(1, -1)
      ctx.globalAlpha = sway(time, ray.level * 0.45, ray.level, ray.breathSeconds, ray.breathOffset)
      ctx.drawImage(ray.image, -ray.width / 2, 0, ray.width, ray.height)
      ctx.restore()
    }

    for (const wave of waves) {
      const flip = sway(time, 1, -1, wave.seconds, wave.offset)
      const { baseline, half } = wave
      ctx.beginPath()
      ctx.moveTo(-half, baseline)
      for (let i = 0; i < wave.count; i++) {
        const x = -half + i * half
        const sign = (i % 2 === 0 ? 1 : -1) * flip
        ctx.quadraticCurveTo(x + half / 2, baseline + sign * wave.amplitude * 2, x + half, baseline)
      }
      ctx.lineTo(-half + wave.count * half, height + 40)
      ctx.lineTo(-half, height + 40)
      ctx.closePath()
      paint(ctx, wave.fill, wave.stroke, 1.2)
    }

    for (const bubble of bubbles) {
      const { diameter } = bubble
      const y = mix(-diameter, height + diameter, frac(time / bubble.seconds + bubble.phase))
      const x = sway(time, bubble.x - bubble.sway, bubble.x + bubble.sway, bubble.swaySeconds, bubble.swayOffset)
      circle(ctx, x, y, (diameter - 1) / 2)
      paint(ctx, bubbleFill, bubbleStroke, 1)
    }

    for (const jelly of jellies) {
      const { width: size, bell, tentacle } = jelly
      ctx.save()
      ctx.translate(jelly.x + drift(time, jelly.side), jelly.y + drift(time, jelly.lift))
      ctx.rotate(drift(time, jelly.tilt))
      ctx.translate(-size / 2, -(bell + tentacle) / 2)
      tentacles(jelly, sway(time, 1, -1, ...jelly.trail))
      ctx.translate(size / 2, tentacle)
      ctx.scale(sway(time, 1.07, 0.97, ...jelly.pulse), sway(time, 0.84, 1, ...jelly.pulse))
      ctx.translate(-size / 2, 0)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.bezierCurveTo(0, bell * 1.34, size, bell * 1.34, size, 0)
      ctx.quadraticCurveTo(size / 2, bell * 0.2, 0, 0)
      paint(ctx, jelly.bellFill, jelly.bellStroke, 1.3)
      ctx.globalAlpha = 0.5
      stamp(ctx, jelly.core, size / 2, bell * 0.42, size * 0.62)
      ctx.restore()
    }
  })
}

// Warp

// A streak of light: clear at the tail, full colour at the head.
function streakSprite (env, tint) {
  const [canvas, ctx] = offscreen(128, 4)
  const gradient = ctx.createLinearGradient(0, 0, 128, 0)
  gradient.addColorStop(0, env.alpha(tint, 0))
  gradient.addColorStop(1, tint)
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 128, 4)
  return canvas
}

function createWarp (env) {
  const { ctx, width, height, colors, dark, strength, alpha } = env
  const rand = (low, high) => between(env, low, high)
  const short = Math.min(width, height)

  const starTints = (dark ? [colors.text, colors.cyan, colors.purple] : [colors.blue, colors.purple, colors.cyan])
    .map(tint => glowSprite(env, tint))
  const stars = Array.from({ length: 34 }, (_, index) => ({
    x: env.random() * width,
    y: env.random() * height,
    radius: rand(0.9, 2),
    sprite: starTints[index % starTints.length],
    twinkle: [rand(2, 5), rand(0, 5)],
    drift: rand(6, 11),
    driftSeconds: rand(9, 16),
    driftOffset: rand(0, 16)
  }))

  const vx = width * 0.46
  const vy = height * 0.56
  const reach = short * 0.035
  const glowRadius = short * 0.2
  const haze = radialSprite([0.8, 0.32, 0.09, 0.02, 0].map((level, i) =>
    [[0, 0.35, 0.65, 0.85, 1][i], alpha(colors.blue, level * strength)]))
  const core = glowSprite(env, dark ? colors.text : colors.purple)

  const tints = (dark
    ? [colors.text, colors.text, colors.cyan, colors.blue, colors.purple]
    : [colors.blue, colors.purple, colors.cyan, colors.blue, colors.text]).map(tint => streakSprite(env, tint))
  const farthest = Math.hypot(Math.max(vx, width - vx), Math.max(vy, height - vy))
  const startRadius = short * 0.03
  const streaks = Array.from({ length: 102 }, (_, index) => {
    const angle = index * 2.399963 + rand(-0.06, 0.06)
    const length = rand(70, 190)
    return {
      angle,
      length,
      thickness: rand(1, 2.1),
      end: farthest + length + 20,
      seconds: rand(7, 14),
      phase: (index * 0.754878 + rand(0, 0.1)) % 1,
      peak: rand(0.3, 0.7) * strength,
      sprite: tints[Math.floor(env.random() * tints.length)]
    }
  })

  return time => upright(ctx, height, () => {
    for (const star of stars) {
      ctx.globalAlpha = sway(time, 0.25, 1, ...star.twinkle)
      stamp(ctx, star.sprite, sway(time, star.x - star.drift, star.x + star.drift, star.driftSeconds, star.driftOffset), star.y, star.radius)
    }

    ctx.translate(sway(time, -reach, reach, 23, 5), sway(time, -reach * 0.7, reach * 0.7, 31, 11))
    ctx.globalAlpha = 0.45
    stamp(ctx, haze, vx, vy, glowRadius * sway(time, 0.9, 1.15, 9))
    ctx.globalAlpha = sway(time, 0.18, 0.38, 7, 2)
    stamp(ctx, core, vx, vy, glowRadius * 0.4)

    for (const streak of streaks) {
      // The distance, the length and the fade all follow the same curve of the time.
      const progress = warpCurve(frac(time / streak.seconds + streak.phase))
      const level = keyframes(progress, [0, 0.1, 0.82, 1], [0, 1, 1, 0])
      if (level <= 0) continue
      ctx.save()
      ctx.translate(vx, vy)
      ctx.rotate(streak.angle)
      ctx.globalAlpha = streak.peak * level
      ctx.drawImage(streak.sprite, mix(startRadius, streak.end, progress), -streak.thickness / 2,
        mix(6, streak.length, progress), streak.thickness)
      ctx.restore()
    }
  })
}

// Common frame of the science scenes

// The whole stage is composed first and then faded as one picture, and its clock runs slower.
function scienceStage (env, top, bottom, draw) {
  const { ctx, width, height, dark, alpha } = env
  const scale = (ctx.getTransform && ctx.getTransform().a) || 1
  const [canvas, stage] = offscreen(width * scale, height * scale)

  // In unit space, so the slant follows the window as a Core Animation gradient does.
  const wash = stage.createLinearGradient(0.2, 1, 0.8, 0)
  wash.addColorStop(0, alpha(top, 0.36))
  wash.addColorStop(0.53, alpha(top, 0.15))
  wash.addColorStop(1, alpha(bottom, 0.31))

  return time => {
    stage.setTransform(scale, 0, 0, scale, 0, 0)
    stage.clearRect(0, 0, width, height)
    upright(stage, height, () => {
      stage.save()
      stage.scale(width, height)
      stage.fillStyle = wash
      stage.fillRect(0, 0, 1, 1)
      stage.restore()
      draw(stage, time * 0.72)
    })
    ctx.save()
    ctx.globalAlpha = dark ? 0.28 : 0.3
    ctx.drawImage(canvas, 0, 0, width, height)
    ctx.restore()
  }
}

// Places the 680 x 460 drawing space of a motif in the window.
function motif (ctx, env, x, y, fraction, angle) {
  const scale = Math.min(env.width / 560, env.height / 365) * fraction
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.scale(scale, scale)
  ctx.translate(-340, -230)
}

// Living Cell

const line = (ctx, points) => {
  ctx.beginPath()
  ctx.moveTo(points[0][0], points[0][1])
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1])
}

// A closed Catmull-Rom spline.
const outline = (ctx, points) => {
  const count = points.length
  ctx.beginPath()
  ctx.moveTo(points[0][0], points[0][1])
  for (let i = 0; i < count; i++) {
    const previous = points[(i + count - 1) % count]
    const start = points[i]
    const end = points[(i + 1) % count]
    const next = points[(i + 2) % count]
    ctx.bezierCurveTo(start[0] + (end[0] - previous[0]) / 6, start[1] + (end[1] - previous[1]) / 6,
      end[0] - (next[0] - start[0]) / 6, end[1] - (next[1] - start[1]) / 6, end[0], end[1])
  }
  ctx.closePath()
}

const catmull = (a, b, c, d, t) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)

// The four poses of the membrane for one inset.
const membranePoses = inset => [0, 1, 2, 3].map(pose => Array.from({ length: 16 }, (_, index) => {
  const angle = index * Math.PI / 8
  const fold = 1 + 0.045 * Math.sin(3 * angle + 0.7) + 0.033 * Math.cos(5 * angle - pose * Math.PI / 2)
  return [340 + (279 - inset) * fold * Math.cos(angle), 230 + (172 - inset) * fold * Math.sin(angle)]
}))

// A cubic vesicle route, sampled by length so cargo keeps an even speed.
function cargoRoute (name, points, tint, motorSpeed) {
  const at = t => {
    const u = 1 - t
    const weights = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
    return [0, 1].map(axis => weights.reduce((sum, weight, i) => sum + weight * points[i][axis], 0))
  }
  const track = Array.from({ length: 65 }, (_, i) => at(i / 64))
  const lengths = [0]
  for (let i = 1; i < track.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(track[i][0] - track[i - 1][0], track[i][1] - track[i - 1][1]))
  }
  const total = lengths[64]
  return {
    name,
    points,
    tint,
    // The membrane's reference diameter is 20 um. Motor speeds are in um/s.
    seconds: total * (20 / 558) / motorSpeed,
    place (part) {
      const target = part * total
      let i = 1
      while (i < 64 && lengths[i] < target) i++
      const within = (target - lengths[i - 1]) / (lengths[i] - lengths[i - 1])
      return [mix(track[i - 1][0], track[i][0], within), mix(track[i - 1][1], track[i][1], within)]
    }
  }
}

function createCell (env) {
  const { colors, dark, alpha, width, height } = env
  const rand = (low, high) => between(env, low, high)
  const gold = dark ? colors.yellow : blend(colors.yellow, 0.26, colors.text)

  const membranes = [0, 6].map(inset => ({
    poses: membranePoses(inset),
    stroke: alpha(colors.cyan, inset === 0 ? 0.84 : 0.46),
    fill: inset === 0 ? alpha(colors.cyan, dark ? 0.14 : 0.12) : null,
    width: inset === 0 ? 3.8 : 1.3
  }))

  const ribosomes = Array.from({ length: 58 }, () => {
    const angle = rand(0, TAU)
    const distance = Math.sqrt(env.random())
    return {
      x: 340 + 245 * distance * Math.cos(angle),
      y: 230 + 145 * distance * Math.sin(angle),
      radius: rand(1.1, 2.5),
      seconds: rand(1.8, 3.8),
      offset: rand(0, 4)
    }
  })

  const roughER = [0, 1, 2, 3].map(row => Array.from({ length: 39 }, (_, i) => {
    const t = i / 38
    return [140 + 207 * t + row * 9, 216 - 49 * Math.sin(t * Math.PI * 0.77) + 7 * Math.sin(t * 3 * Math.PI) - row * 11]
  }))

  const mitochondria = [[198, 315, -0.32, 115, 0.2], [466, 337, 0.35, 105, 0.6], [349, 111, -0.12, 108, 0.8]]
    .map(([x, y, angle, length, phase]) => ({
      x,
      y,
      angle,
      length,
      phase,
      body: [[1, 18], [length * 0.18, 36], [length * 0.5, 36], [length * 0.86, 40], [length - 1, 23],
        [length * 0.81, 5], [length * 0.5, 9], [length * 0.16, 3]],
      folds: Array.from({ length: 49 }, (_, i) => {
        const t = i / 48
        return [10 + (length - 20) * t, 21 + 8 * Math.sin(t * Math.PI * 12) * Math.sin(t * Math.PI)]
      })
    }))

  const compartments = [[523, 149, 22, colors.green], [326, 351, 17, colors.cyan], [540, 279, 19, colors.blue]]

  const routes = [
    cargoRoute('ER-to-Golgi', [[337, 155], [375, 145], [397, 166], [420, 218]], colors.blue, 0.66),
    cargoRoute('Golgi-to-membrane', [[499, 229], [544, 236], [586, 266], [617, 241]], colors.orange, 0.78),
    cargoRoute('endocytosis', [[659, 302], [631, 296], [578, 289], [540, 279]], colors.blue, 0.58)
  ]

  function membrane (ctx, time) {
    const at = frac(time / 13) * 4
    const i = Math.floor(at)
    const t = at - i
    for (const layer of membranes) {
      const [a, b, c, d] = [3, 0, 1, 2].map(step => layer.poses[(i + step) % 4])
      outline(ctx, b.map((point, k) => [
        catmull(a[k][0], point[0], c[k][0], d[k][0], t),
        catmull(a[k][1], point[1], c[k][1], d[k][1], t)
      ]))
      paint(ctx, layer.fill, layer.stroke, layer.width)
    }
  }

  function cytoskeleton (ctx, time) {
    for (let i = 0; i < 18; i++) {
      const angle = i * Math.PI / 9
      ctx.beginPath()
      ctx.moveTo(397, 290)
      ctx.quadraticCurveTo(390 + 115 * Math.cos(angle + 0.25), 242 + 84 * Math.sin(angle + 0.25),
        340 + 254 * Math.cos(angle), 230 + 151 * Math.sin(angle))
      paint(ctx, null, alpha(colors.cyan, 0.19), 1.15)
    }
    for (const angle of [-0.24, 1.3]) {
      ctx.save()
      ctx.translate(397, 290)
      ctx.rotate(angle)
      ctx.fillStyle = alpha(colors.yellow, 0.22)
      ctx.fillRect(-9, -3.5, 18, 7)
      ctx.strokeStyle = alpha(colors.yellow, 0.86)
      ctx.lineWidth = 1.3
      ctx.strokeRect(-8.35, -2.85, 16.7, 5.7)
      ctx.restore()
    }
    const fill = alpha(colors.cyan, 0.43)
    for (const dot of ribosomes) disc(ctx, dot.x, sway(time, dot.y - 2, dot.y + 2, dot.seconds, dot.offset), dot.radius, fill)
  }

  function reticulum (ctx) {
    const bound = alpha(colors.text, 0.7)
    for (const points of roughER) {
      line(ctx, points)
      paint(ctx, null, alpha(colors.blue, 0.7), 5.6)
      for (let i = 2; i <= 35; i += 3) disc(ctx, points[i][0], points[i][1] + 3.5, 1.85, bound)
    }
    for (let turn = 0; turn < 4; turn++) {
      ctx.beginPath()
      ctx.moveTo(157, 216 + turn * 5)
      ctx.bezierCurveTo(60 + turn * 26, 249, 176 - turn * 9, 259 + turn * 12, 132 + turn * 12, 302 + turn * 4)
      paint(ctx, null, alpha(colors.blue, 0.61), 3.8)
    }
  }

  function nucleus (ctx, time, opacity) {
    ctx.save()
    ctx.translate(292 - 83, sway(time, 242, 248, 5.2) - 68)
    ctx.beginPath()
    ctx.ellipse(83, 68, 79, 61, 0, 0, TAU)
    paint(ctx, alpha(colors.purple, dark ? 0.38 : 0.25), colors.purple, 3.9)
    ctx.beginPath()
    ctx.ellipse(83, 68, 73, 55, 0, 0, TAU)
    paint(ctx, null, alpha(colors.purple, 0.59), 1.2)
    const pore = alpha(colors.text, 0.7)
    for (let i = 0; i < 20; i++) {
      const angle = i * Math.PI / 10
      disc(ctx, 83 + 76 * Math.cos(angle), 68 + 58 * Math.sin(angle), 2, pore)
    }
    for (let i = 0; i < 5; i++) {
      const y = 41 + i * 11
      ctx.globalAlpha = opacity * sway(time, 0.52, 1, 2.7, i * 0.5)
      ctx.beginPath()
      ctx.moveTo(29 + Math.abs(2 - i) * 7, y)
      ctx.bezierCurveTo(102, y + 34, 62, y - 32, 134 - Math.abs(2 - i) * 6, y + 8)
      paint(ctx, null, alpha(colors.purple, 0.78), 1.8)
    }
    ctx.globalAlpha = opacity
    const scale = sway(time, 0.92, 1.07, 4)
    disc(ctx, 96, 80, 18 * scale, alpha(colors.purple, 0.92))
    circle(ctx, 96, 80, 17 * scale)
    paint(ctx, null, alpha(colors.text, 0.55), 2 * scale)
    ctx.restore()
  }

  function golgi (ctx, time) {
    for (let stack = 0; stack < 6; stack++) {
      const x = 419 + stack * 13 + sway(time, -1.8, 1.8, 2.7, stack * 0.31)
      const inset = Math.abs(2 - stack) * 5
      ctx.beginPath()
      ctx.moveTo(x - 1, 177 + inset)
      ctx.bezierCurveTo(x + 27, 193, x + 26, 256, x - 9, 267 - inset)
      paint(ctx, null, alpha(colors.orange, 0.86 - stack * 0.055), 6.2)
    }
  }

  function mitochondrion (ctx, time, opacity, item) {
    ctx.save()
    ctx.translate(item.x, item.y)
    ctx.rotate(item.angle)
    ctx.translate(-item.length / 2, -21)
    outline(ctx, item.body)
    paint(ctx, alpha(colors.orange, 0.24), alpha(gold, 0.86), 2.8)
    ctx.globalAlpha = opacity * sway(time, 0.46, 1, 2.1, item.phase)
    line(ctx, item.folds)
    paint(ctx, null, alpha(gold, 0.83), 2.6)
    for (let i = 0; i < 3; i++) {
      const at = frac(time / 3.5 + item.phase + i / 3)
      const times = [0, 1 / 3, 2 / 3, 1]
      ctx.globalAlpha = opacity * keyframes(at, times, [0, 1, 0.8, 0])
      disc(ctx, item.length * (0.36 + i * 0.18), keyframes(at, times, [25, 34, 50, 61]), 2.8, gold)
    }
    ctx.restore()
  }

  function compartment (ctx, time, [x, y, radius, color]) {
    ctx.save()
    ctx.translate(x, y)
    const scale = sway(time, 0.88, 1.11, 3.5, radius / 6)
    ctx.scale(scale, scale)
    disc(ctx, 0, 0, radius, alpha(color, 0.23))
    const dot = alpha(color, 0.8)
    for (let i = 0; i < 6; i++) {
      const angle = i * 1.7
      const distance = radius * (i % 2 === 0 ? 0.49 : 0.28)
      disc(ctx, distance * Math.cos(angle), distance * Math.sin(angle), 2.3, dot)
    }
    circle(ctx, 0, 0, radius - 1.1)
    paint(ctx, null, alpha(color, 0.92), 2.2)
    ctx.restore()
  }

  function cargo (ctx, time, opacity, route) {
    const { points, tint } = route
    ctx.beginPath()
    ctx.moveTo(points[0][0], points[0][1])
    ctx.bezierCurveTo(...points[1], ...points[2], ...points[3])
    paint(ctx, null, alpha(tint, 0.22), 1.1)
    const fill = alpha(tint, 0.5)
    for (let i = 0; i < 3; i++) {
      const at = frac(time / route.seconds + i / 3)
      const [x, y] = route.place(at)
      ctx.globalAlpha = opacity * keyframes(at, [0, 0.13, 0.82, 1], [0, 1, 0.88, 0])
      disc(ctx, x, y, 5.8, fill)
      circle(ctx, x, y, 4.95)
      paint(ctx, null, tint, 1.7)
    }
    ctx.globalAlpha = opacity
  }

  const placements = [[0.77, 0.62, 0.52, -0.21, 1], [0.17, 0.3, 0.37, 0.29, 0.83], [0.23, 0.85, 0.25, -0.48, 0.58]]

  return scienceStage(env, colors.blue, colors.purple, (ctx, time) => {
    placements.forEach(([x, y, fraction, angle, opacity], index) => {
      const phase = index * 2.7
      ctx.save()
      motif(ctx, env, x * width, sway(time, y * height - 7, y * height + 7, 15 + index * 2, index * 6), fraction, angle)
      ctx.translate(sway(time, -6, 6, 9, phase), sway(time, -5, 5, 12, phase))
      ctx.globalAlpha = opacity
      membrane(ctx, time)
      cytoskeleton(ctx, time)
      reticulum(ctx)
      nucleus(ctx, time, opacity)
      golgi(ctx, time)
      for (const item of mitochondria) mitochondrion(ctx, time, opacity, item)
      for (const item of compartments) compartment(ctx, time, item)
      for (const route of routes) cargo(ctx, time, opacity, route)
      ctx.restore()
    })
  })
}

// Crystal Growth

const siteKey = (row, column) => `${row},${column}`

const crystalSite = (row, column) => [340 + 34 * (column - row), 230 + 20.5 * (column + row)]

// A kinetic lattice model. Attachment favors sites with more exposed neighbors,
// dissolution favors less coordinated ions. Waiting times are exponentially distributed.
function saltEvents (env, sites, occupied, attaching) {
  const remaining = sites.filter(site => site.row !== 0 || site.column !== 0)
  if (!attaching) remaining.reverse()
  const events = []
  let elapsed = 0
  while (remaining.length) {
    const rates = remaining.map(({ row, column }) => {
      const neighbors = [[row - 1, column], [row + 1, column], [row, column - 1], [row, column + 1]]
        .filter(([r, c]) => occupied.has(siteKey(r, c))).length
      if (attaching) return neighbors > 0 ? Math.exp(0.54 * (neighbors - 1)) : 0
      return neighbors < 4 ? Math.exp(0.72 * (3 - neighbors)) : 0
    })
    const total = rates.reduce((sum, rate) => sum + rate, 0)
    if (total <= 0) break
    elapsed += -Math.log(Math.max(env.random(), 1e-8)) / total
    let threshold = env.random() * total
    let index = rates.findIndex(rate => {
      threshold -= rate
      return threshold < 0
    })
    if (index < 0) index = remaining.length - 1
    const [site] = remaining.splice(index, 1)
    const key = siteKey(site.row, site.column)
    if (attaching) occupied.add(key)
    else occupied.delete(key)
    events.push({ key, time: elapsed })
  }
  return events
}

function buildCrystal (env, radius) {
  const rand = (low, high) => between(env, low, high)
  const sites = []
  for (let row = -radius; row <= radius; row++) {
    for (let column = -radius; column <= radius; column++) sites.push({ row, column })
  }
  const seed = siteKey(0, 0)
  const growth = saltEvents(env, sites, new Set([seed]), true)
  const dissolution = saltEvents(env, sites, new Set(sites.map(site => siteKey(site.row, site.column))), false)
  const timeline = (events, initial, from, span) => {
    const last = events.length ? events[events.length - 1].time : 1
    return new Map([[seed, initial], ...events.map(event => [event.key, from + span * event.time / last])])
  }
  const arrival = timeline(growth, 0, 0.15, 0.39)
  const departure = timeline(dissolution, 1, 0.62, 0.26)

  const ties = []
  const ions = []
  for (const { row, column } of sites) {
    const key = siteKey(row, column)
    const point = crystalSite(row, column)
    const entered = arrival.get(key)
    const left = departure.get(key)
    if (entered === undefined || left === undefined) continue

    for (const [r, c] of [[row - 1, column], [row, column - 1]]) {
      const adjacent = siteKey(r, c)
      if (!arrival.has(adjacent) || !departure.has(adjacent)) continue
      const connects = Math.max(arrival.get(adjacent), entered)
      const disconnects = Math.min(departure.get(adjacent), left)
      ties.push({
        from: point,
        to: crystalSite(r, c),
        times: [0, connects, connects + 0.014, disconnects - 0.012, disconnects, 1]
      })
    }

    const ion = { point, chloride: (row + column) % 2 === 0 }
    ions.push(ion)
    if (key === seed) continue

    const angle = Math.atan2(point[1] - 230, point[0] - 340) + rand(-0.42, 0.42)
    const proximity = rand(17, 28)
    const start = [point[0] + Math.cos(angle) * rand(42, 79), point[1] + Math.sin(angle) * rand(42, 79)]
    const near = [point[0] + Math.cos(angle) * proximity, point[1] + Math.sin(angle) * proximity]
    const wake = [near[0] - Math.sin(angle) * 12, near[1] + Math.cos(angle) * 12]
    const end = [start[0] - Math.sin(angle) * 26, start[1] + Math.cos(angle) * 26]
    const path = [start, start, near, point, point, wake, end, end]
    ion.xs = path.map(p => p[0])
    ion.ys = path.map(p => p[1])
    ion.moves = [0, entered - 0.1, entered - 0.035, entered, left, left + 0.034, left + 0.1, 1]
    ion.fades = [0, entered - 0.1, entered - 0.059, entered, left, left + 0.035, left + 0.1, 1]
  }
  return { ties, ions }
}

function ionSprite (env, color) {
  const size = 128
  const [canvas, ctx] = offscreen(size, size)
  // The highlight sits up and to the left once the sprite is drawn with the y axis pointing up.
  ctx.save()
  ctx.scale(size, size)
  ctx.translate(0.36, 0.64)
  ctx.scale(0.64, 0.6)
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  gradient.addColorStop(0, blend(color, 0.57, env.colors.text))
  gradient.addColorStop(0.47, color)
  gradient.addColorStop(1, env.alpha(color, 0.58))
  ctx.restore()
  circle(ctx, size / 2, size / 2, size / 2)
  ctx.save()
  ctx.scale(size, size)
  ctx.translate(0.36, 0.64)
  ctx.scale(0.64, 0.6)
  ctx.fillStyle = gradient
  ctx.fill()
  ctx.restore()
  return canvas
}

function createCrystal (env) {
  const { colors, alpha, width, height } = env
  const rand = (low, high) => between(env, low, high)

  const dissolved = Array.from({ length: 72 }, (_, index) => ({
    x: (index % 12 + env.random()) * width / 12,
    y: (Math.floor(index / 12) + env.random()) * height / 6,
    color: alpha(index % 2 === 0 ? colors.green : colors.purple, 0.51),
    radius: rand(1.3, 3.9),
    xSeconds: rand(9, 18),
    ySeconds: rand(11, 21),
    offset: index
  }))

  const crystals = [
    [0.16, 0.31, 0.64, 0.12, 3, 96, 0.27],
    [0.79, 0.62, 0.62, -0.21, 4, 112, 0.05],
    [0.44, 0.83, 0.53, 0.49, 2, 82, 0.69],
    [0.57, 0.16, 0.47, -0.12, 2, 90, 0.45]
  ].map(([x, y, fraction, angle, radius, duration, phase]) =>
    ({ x, y, fraction, angle, duration, phase, ...buildCrystal(env, radius) }))

  const sprites = [
    { image: ionSprite(env, colors.green), radius: 12.2, border: alpha(colors.green, 0.87) },
    { image: ionSprite(env, colors.purple), radius: 8.3, border: alpha(colors.purple, 0.87) }
  ]
  const tieStroke = alpha(colors.cyan, 0.53)

  return scienceStage(env, colors.purple, colors.green, (ctx, time) => {
    for (const ion of dissolved) {
      disc(ctx, sway(time, ion.x - 9, ion.x + 9, ion.xSeconds, ion.offset),
        sway(time, ion.y - 7, ion.y + 7, ion.ySeconds, ion.offset), ion.radius, ion.color)
    }

    for (const crystal of crystals) {
      const at = frac(time / crystal.duration + crystal.phase)
      ctx.save()
      motif(ctx, env, crystal.x * width, crystal.y * height, crystal.fraction, crystal.angle)
      for (const tie of crystal.ties) {
        const opacity = keyframes(at, tie.times, [0, 0, 1, 1, 0, 0])
        if (opacity <= 0) continue
        ctx.globalAlpha = opacity
        line(ctx, [tie.from, tie.to])
        paint(ctx, null, tieStroke, 1.65)
      }
      for (const ion of crystal.ions) {
        let [x, y] = ion.point
        let opacity = 1
        if (ion.moves) {
          opacity = keyframes(at, ion.fades, [0, 0, 0.52, 1, 1, 0.55, 0, 0])
          if (opacity <= 0) continue
          x = keyframes(at, ion.moves, ion.xs)
          y = keyframes(at, ion.moves, ion.ys)
        }
        const sprite = sprites[ion.chloride ? 0 : 1]
        ctx.globalAlpha = opacity
        stamp(ctx, sprite.image, x, y, sprite.radius)
        circle(ctx, x, y, sprite.radius - 0.45)
        paint(ctx, null, sprite.border, 0.9)
      }
      ctx.restore()
    }
  })
}

export default [
  { id: 'sea', name: 'Deep Sea', create: createSea },
  { id: 'warp', name: 'Warp', create: createWarp },
  { id: 'cell', name: 'Living Cell', create: createCell },
  { id: 'crystal', name: 'Crystal Growth', create: createCrystal }
]
