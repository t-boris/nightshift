// Science backdrops ported from MarkView (MIT, see web/NOTICES.txt): Molecular Diffusion, Wave
// Interference and Thermal Convection. Scene coordinates follow the original: the origin is the bottom
// left corner and y grows upwards. They are flipped only when drawn.

const TAU = Math.PI * 2
// The original runs every science animation at this speed.
const SPEED = 0.72
// Resolution of the offscreen caches.
const DENSITY = 2

const frac = value => value - Math.floor(value)
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
const range = (env, low, high) => low + (high - low) * env.random()
const channels = hex => {
  const value = parseInt(hex.slice(1), 16)
  return [value >> 16, (value >> 8) & 255, value & 255]
}

// Brightness of the whole scene: the original stage opacity times the host's strength.
const stageOpacity = env => env.dark ? 0.28 : 0.30

function offscreen (width, height, scale = 1) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(width * scale))
  canvas.height = Math.max(1, Math.ceil(height * scale))
  const ctx = canvas.getContext('2d')
  if (scale !== 1) ctx.scale(scale, scale)
  return { canvas, ctx }
}

// The diagonal two-colour wash. It is laid out in the unit square, as a Core Animation gradient is.
function createWash (env, ctx, top, bottom) {
  const gradient = ctx.createLinearGradient(0.2, 0, 0.8, 1)
  gradient.addColorStop(0, env.alpha(top, 0.36))
  gradient.addColorStop(0.53, env.alpha(top, 0.15))
  gradient.addColorStop(1, env.alpha(bottom, 0.31))
  return () => {
    ctx.save()
    ctx.scale(env.width, env.height)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 1, 1)
    ctx.restore()
  }
}

// Value of evenly spaced keyframes at a fraction of the cycle.
function keyframe (count, progress) {
  const position = progress * (count - 1)
  const index = Math.min(count - 2, Math.floor(position))
  return { index, mix: position - index }
}

const lerp = (a, b, mix) => a + (b - a) * mix
const lerpPoint = (track, at) => ({
  x: lerp(track[at.index].x, track[at.index + 1].x, at.mix),
  y: lerp(track[at.index].y, track[at.index + 1].y, at.mix)
})

// ---- Molecular Diffusion ----

// The easeInEaseOut timing curve of Core Animation: a cubic Bezier through (0.42, 0) and (0.58, 1).
function ease (value) {
  const bezier = (s, a, b) => 3 * s * (1 - s) * (1 - s) * a + 3 * s * s * (1 - s) * b + s * s * s
  let low = 0
  let high = 1
  for (let step = 0; step < 14; step++) {
    const middle = (low + high) / 2
    if (bezier(middle, 0.42, 0.58) < value) low = middle
    else high = middle
  }
  return bezier((low + high) / 2, 0, 1)
}

function gaussian (env, sigma) {
  const radius = sigma * Math.sqrt(-2 * Math.log(Math.max(env.random(), 1e-8)))
  const angle = range(env, 0, TAU)
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) }
}

function reflect (value, limit) {
  const cycle = ((value % (2 * limit)) + 2 * limit) % (2 * limit)
  return Math.min(cycle, 2 * limit - cycle)
}

// A Brownian bridge: it ends where it starts, so the playback loop has no seam.
function diffusionTrack (env, start, spread) {
  const steps = 60
  const sigma = spread / Math.sqrt(steps)
  const walk = [{ x: 0, y: 0 }]
  for (let step = 0; step < steps; step++) {
    const move = gaussian(env, sigma)
    walk.push({ x: walk[step].x + move.x, y: walk[step].y + move.y })
  }
  const end = walk[steps]
  return walk.map((point, index) => ({
    x: reflect(start.x + point.x - index / steps * end.x, env.width),
    y: reflect(start.y + point.y - index / steps * end.y, env.height)
  }))
}

// Overdamped relative diffusion in a short-range Morse potential, retraced to close the loop.
function associationTrack (env, angle) {
  const rest = 18
  const timeStep = 0.53
  const diffusivity = 5.7
  const inverseRange = 0.17
  const wellDepth = 1.85
  let x = Math.cos(angle) * 27
  let y = Math.sin(angle) * 27
  const track = [{ x, y }]
  for (let step = 0; step < 100; step++) {
    const distance = Math.max(4, Math.hypot(x, y))
    const tail = Math.exp(-inverseRange * (distance - rest))
    const force = clamp(2 * wellDepth * inverseRange * (tail * tail - tail), -2.1, 2.1)
    const drift = force * diffusivity * timeStep / distance
    const thermal = gaussian(env, Math.sqrt(2 * diffusivity * timeStep))
    x = x * (1 + drift) + thermal.x
    y = y * (1 + drift) + thermal.y
    const length = Math.hypot(x, y)
    if (length > 55) {
      const reflected = (110 - length) / length
      x *= reflected
      y *= reflected
    }
    track.push({ x, y })
  }
  return track.concat(track.slice(0, -1).reverse())
}

// One molecule drawn at full opacity; the sprite is faded as a whole.
function moleculeSprite (env, tint, scale, bent) {
  const { canvas, ctx } = offscreen(48, 40, DENSITY)
  const sites = bent
    ? [[24 - scale * 10, 20 + scale * 6], [24, 20], [24 + scale * 10, 20 + scale * 6]]
    : [[24 - scale * 8, 20], [24 + scale * 8, 20]]
  ctx.strokeStyle = env.alpha(tint, 0.82)
  ctx.lineWidth = 1.65 * scale
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  sites.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y))
  ctx.stroke()
  ctx.fillStyle = env.alpha(tint, 0.92)
  sites.forEach(([x, y], index) => {
    ctx.beginPath()
    ctx.arc(x, y, (bent && index === 1 ? 4.5 : 3.1) * scale, 0, TAU)
    ctx.fill()
  })
  return canvas
}

function createDiffusion (env) {
  const { ctx, width, height, colors } = env
  const opacity = stageOpacity(env)
  const wash = createWash(env, ctx, colors.blue, colors.orange)
  const spread = Math.min(96, Math.min(width, height) * 0.12)
  const molecules = []
  const pairs = []

  // Six bands of starting positions populate the whole window.
  for (let column = 0; column < 6; column++) {
    for (let row = 0; row < 4; row++) {
      const start = {
        x: (column + range(env, 0.16, 0.84)) / 6 * width,
        y: (row + range(env, 0.13, 0.87)) / 4 * height
      }
      const tint = column < 3 ? colors.cyan : colors.orange
      const sprite = moleculeSprite(env, tint, range(env, 0.8, 1.35), row % 2 === 0)
      const phase = env.random()
      const duration = range(env, 28, 44)
      molecules.push({ sprite, phase, duration, track: diffusionTrack(env, start, spread) })
    }
  }

  const blue = moleculeSprite(env, colors.blue, 0.82, true)
  const cyan = moleculeSprite(env, colors.cyan, 0.82, true)
  const heights = [0.76, 0.23, 0.73, 0.27]
  for (let column = 0; column < 4; column++) {
    const start = { x: width * (column + 0.5) / 4, y: height * heights[column] }
    const separation = associationTrack(env, column * 1.13 - 0.76)
    pairs.push({
      separation,
      duration: 46 + column * 4,
      phase: 0.19 * column,
      track: diffusionTrack(env, start, spread * 0.48)
    })
  }

  const link = env.alpha(colors.cyan, 0.79)
  const visibility = vector => clamp((24 - Math.hypot(vector.x, vector.y)) / 4, 0, 1)
  // Both ends of the link stop 5 points short of the centres of the two molecules.
  const halfLink = vector => {
    const distance = Math.hypot(vector.x, vector.y) || 1
    const share = Math.max(0, distance / 2 - 5) / distance
    return { x: vector.x * share, y: vector.y * share }
  }

  const draw = (sprite, x, y, angle) => {
    ctx.save()
    ctx.translate(x, height - y)
    ctx.rotate(-angle)
    ctx.drawImage(sprite, -24, -20, 48, 40)
    ctx.restore()
  }

  return time => {
    const local = time * SPEED
    ctx.save()
    ctx.globalAlpha = opacity
    wash()

    for (const molecule of molecules) {
      const { track, duration, phase } = molecule
      const point = lerpPoint(track, keyframe(track.length, frac(local / duration + phase)))
      // The rotation sways there and back, easing at both ends.
      const swing = (local + phase * duration) / (duration * 0.42) % 2
      const angle = -0.55 + 1.1 * ease(swing <= 1 ? swing : 2 - swing)
      draw(molecule.sprite, point.x, point.y, angle)
    }

    ctx.strokeStyle = link
    ctx.lineWidth = 1.4
    ctx.lineCap = 'round'
    ctx.setLineDash([2, 3])
    for (const pair of pairs) {
      const progress = frac(local / pair.duration + pair.phase)
      const center = lerpPoint(pair.track, keyframe(pair.track.length, progress))
      const at = keyframe(pair.separation.length, progress)
      const from = pair.separation[at.index]
      const to = pair.separation[at.index + 1]
      const shown = lerp(visibility(from), visibility(to), at.mix)
      if (shown > 0) {
        const a = halfLink(from)
        const b = halfLink(to)
        const x = lerp(a.x, b.x, at.mix)
        const y = lerp(a.y, b.y, at.mix)
        ctx.globalAlpha = opacity * shown
        ctx.beginPath()
        ctx.moveTo(center.x - x, height - (center.y - y))
        ctx.lineTo(center.x + x, height - (center.y + y))
        ctx.stroke()
        ctx.globalAlpha = opacity
      }
      const vector = lerpPoint(pair.separation, at)
      draw(blue, center.x - vector.x / 2, center.y - vector.y / 2, 0)
      draw(cyan, center.x + vector.x / 2, center.y + vector.y / 2, 0)
    }
    ctx.restore()
  }
}

// ---- Wave Interference ----

// Two coherent circular waves. The sine and cosine sums leave only the common time phase per frame.
function createWaves (env) {
  const { ctx, width, height, colors } = env
  const opacity = stageOpacity(env)
  const wash = createWash(env, ctx, colors.blue, colors.purple)
  const sources = [{ x: width * 0.18, y: height * 0.34 }, { x: width * 0.77, y: height * 0.68 }]

  const ratio = width / height
  const columns = Math.floor(clamp(180 * ratio, 48, 242))
  const rows = Math.floor(clamp(242 / ratio, 48, 204))
  const wavelength = Math.max(32, Math.min(width, height) * 0.16)
  const sines = new Float64Array(columns * rows)
  const cosines = new Float64Array(columns * rows)
  for (let row = 0; row < rows; row++) {
    const y = (1 - (row + 0.5) / rows) * height
    for (let column = 0; column < columns; column++) {
      const x = (column + 0.5) * width / columns
      const index = row * columns + column
      for (const source of sources) {
        const radius = Math.hypot(x - source.x, y - source.y)
        const angle = radius * TAU / wavelength
        const envelope = 0.54 / Math.sqrt(1 + radius / (wavelength * 2.75))
        sines[index] += Math.sin(angle) * envelope
        cosines[index] += Math.cos(angle) * envelope
      }
    }
  }

  const crest = channels(colors.cyan)
  const trough = channels(colors.blue)
  const fringe = env.dark ? 0.78 : 0.74
  const frames = []
  const count = 24
  // Each of the 24 pictures is computed when it is first shown.
  const picture = number => {
    if (frames[number]) return frames[number]
    const phase = number * TAU / count
    const cosine = Math.cos(phase)
    const sine = Math.sin(phase)
    const { canvas, ctx: target } = offscreen(columns, rows)
    const image = target.createImageData(columns, rows)
    for (let index = 0; index < columns * rows; index++) {
      const amplitude = sines[index] * cosine - cosines[index] * sine
      const shade = amplitude >= 0 ? crest : trough
      const magnitude = Math.min(1, Math.abs(amplitude))
      image.data[index * 4] = shade[0]
      image.data[index * 4 + 1] = shade[1]
      image.data[index * 4 + 2] = shade[2]
      image.data[index * 4 + 3] = magnitude * (0.38 + 0.62 * magnitude) * fringe * 255
    }
    target.putImageData(image, 0, 0)
    frames[number] = canvas
    return canvas
  }

  const glow = offscreen(44, 44, DENSITY)
  const gradient = glow.ctx.createRadialGradient(22, 22, 0, 22, 22, 22)
  // The original glow already includes the strength, which stageOpacity applies.
  gradient.addColorStop(0, env.alpha(colors.cyan, 0.8))
  gradient.addColorStop(1, env.alpha(colors.cyan, 0))
  glow.ctx.fillStyle = gradient
  glow.ctx.fillRect(0, 0, 44, 44)

  return time => {
    ctx.save()
    ctx.globalAlpha = opacity
    wash()
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(picture(Math.floor(frac(time * SPEED / 5.2) * count) % count), 0, 0, width, height)
    ctx.globalAlpha = opacity * 0.55
    for (const source of sources) ctx.drawImage(glow.canvas, source.x - 22, height - source.y - 22, 44, 44)
    ctx.restore()
  }
}

// ---- Thermal Convection ----

const COLUMNS = 100
const ROWS = 26
const ASPECT = 4

// A 2D Rayleigh-Benard flow in the Boussinesq approximation, with the model, the boundary conditions
// and the constants of MarkView's tools/science/generate-convection.cpp.
function createSimulation () {
  const size = COLUMNS * ROWS
  const spacing = 1 / (ROWS - 1)
  const dt = 0.015
  const viscosity = Math.sqrt(1.5 / 72000)
  const diffusivity = 1 / Math.sqrt(1.5 * 72000)
  let temperature = new Float64Array(size)
  let vorticity = new Float64Array(size)
  const stream = new Float64Array(size)
  const horizontal = new Float64Array(size)
  const vertical = new Float64Array(size)
  const west = new Int32Array(size)
  const east = new Int32Array(size)

  for (let y = 0; y < ROWS; y++) {
    const z = y * spacing
    for (let x = 0; x < COLUMNS; x++) {
      const i = y * COLUMNS + x
      west[i] = y * COLUMNS + (x + COLUMNS - 1) % COLUMNS
      east[i] = y * COLUMNS + (x + 1) % COLUMNS
      const angle = TAU * x / COLUMNS
      const perturbation = 0.060 * Math.cos(2 * angle) + 0.021 * Math.sin(3 * angle + 0.4) +
        0.012 * Math.cos(angle - 0.7)
      // A spatially uneven heater keeps the upwellings and the recirculating cells asymmetric.
      const hotPlate = 0.86 + 0.09 * Math.cos(angle + 0.2) + 0.05 * Math.sin(3 * angle - 0.9)
      temperature[i] = hotPlate * (1 - z) + Math.sin(Math.PI * z) * perturbation
    }
  }
  let nextTemperature = temperature.slice()
  let nextVorticity = new Float64Array(size)
  let remaining = 5900

  function updateVelocity () {
    // Periodic sides and impermeable free-slip plates, relaxed from the previous stream function.
    for (let sweep = 0; sweep < 16; sweep++) {
      for (let i = COLUMNS; i < size - COLUMNS; i++) {
        const target = (stream[west[i]] + stream[east[i]] + stream[i - COLUMNS] + stream[i + COLUMNS] +
          spacing * spacing * vorticity[i]) / 4
        stream[i] += 1.64 * (target - stream[i])
      }
    }
    for (let i = 0; i < size; i++) {
      const below = i < COLUMNS ? i : i - COLUMNS
      const above = i >= size - COLUMNS ? i : i + COLUMNS
      horizontal[i] = (stream[above] - stream[below]) / ((above - below) / COLUMNS * spacing)
      vertical[i] = (stream[west[i]] - stream[east[i]]) / (2 * spacing)
    }
  }

  const laplacian = (field, i) => (field[west[i]] + field[east[i]] + field[i - COLUMNS] +
    field[i + COLUMNS] - 4 * field[i]) / (spacing * spacing)
  const advection = (field, i, u, w) => (u * (u >= 0 ? field[i] - field[west[i]] : field[east[i]] - field[i]) +
    w * (w >= 0 ? field[i] - field[i - COLUMNS] : field[i + COLUMNS] - field[i])) / spacing

  function step () {
    updateVelocity()
    for (let i = COLUMNS; i < size - COLUMNS; i++) {
      const u = horizontal[i]
      const w = vertical[i]
      const buoyancy = (temperature[east[i]] - temperature[west[i]]) / (2 * spacing)
      nextVorticity[i] = vorticity[i] + dt * (buoyancy + viscosity * laplacian(vorticity, i) - advection(vorticity, i, u, w))
      nextTemperature[i] = temperature[i] + dt * (diffusivity * laplacian(temperature, i) - advection(temperature, i, u, w))
    }
    const oldTemperature = temperature
    temperature = nextTemperature
    nextTemperature = oldTemperature
    const oldVorticity = vorticity
    vorticity = nextVorticity
    nextVorticity = oldVorticity
  }

  let field = null
  // Runs up to `steps` time steps and returns the field once the run is complete, else null.
  return steps => {
    if (field) return field
    for (let count = Math.min(steps, remaining); count > 0; count--, remaining--) step()
    if (remaining > 0) return null
    updateVelocity()
    field = { horizontal, vertical, temperature }
    return field
  }
}

// The field does not depend on the window, so it is computed once.
let convectionField = null

function interpolate (values, x, y) {
  const column = ((x % ASPECT) + ASPECT) % ASPECT / ASPECT * COLUMNS
  const row = clamp(y, 0, 1) * (ROWS - 1)
  const left = Math.min(COLUMNS - 1, Math.floor(column))
  const right = (left + 1) % COLUMNS
  const bottom = Math.floor(row)
  const top = Math.min(ROWS - 1, bottom + 1)
  const xf = column - left
  const lower = lerp(values[bottom * COLUMNS + left], values[bottom * COLUMNS + right], xf)
  const upper = lerp(values[top * COLUMNS + left], values[top * COLUMNS + right], xf)
  return lerp(lower, upper, row - bottom)
}

function trace (field, startX, startY) {
  const step = 0.29
  let x = startX
  let y = startY
  const samples = []
  for (let count = 0; count < 98; count++) {
    if (x < 0 || x >= ASPECT || y <= 0 || y >= 1) break
    samples.push({ x, y, temperature: interpolate(field.temperature, x, y) })
    const u = interpolate(field.horizontal, x, y)
    const w = interpolate(field.vertical, x, y)
    const middleX = x + u * step / 2
    const middleY = y + w * step / 2
    x += interpolate(field.horizontal, middleX, middleY) * step
    y += interpolate(field.vertical, middleX, middleY) * step
    if (samples.length > 20 && Math.hypot(x - startX, y - startY) < 0.025) break
  }
  return samples
}

// The temperature deviation from pure conduction, warm and cool.
function heatMap (env, field) {
  const warm = channels(env.colors.orange)
  const cool = channels(env.colors.cyan)
  const { canvas, ctx } = offscreen(COLUMNS, ROWS)
  const image = ctx.createImageData(COLUMNS, ROWS)
  let offset = 0
  for (let row = ROWS - 1; row >= 0; row--) {
    for (let column = 0; column < COLUMNS; column++) {
      const conductive = 0.86 * (1 - row / (ROWS - 1))
      const deviation = field.temperature[row * COLUMNS + column] - conductive
      const t = clamp(0.5 + 2.5 * deviation, 0, 1)
      for (let channel = 0; channel < 3; channel++) image.data[offset++] = lerp(cool[channel], warm[channel], t)
      image.data[offset++] = (0.08 + Math.min(0.53, 1.7 * Math.abs(deviation))) * 255
    }
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

function createConvection (env) {
  const { ctx, width, height, colors } = env
  const opacity = stageOpacity(env)
  const wash = createWash(env, ctx, colors.cyan, colors.orange)
  const cool = channels(colors.cyan)
  const warm = channels(colors.orange)
  const tone = (temperature, alpha) => {
    const mixed = cool.map((value, index) => Math.round(lerp(value, warm[index], clamp(temperature, 0, 1))))
    return `rgba(${mixed.join(',')},${alpha})`
  }
  if (!convectionField) convectionField = createSimulation()
  let still = null
  const filaments = []

  const path = (target, points) => {
    target.beginPath()
    points.forEach((point, index) => index ? target.lineTo(point.x, point.y) : target.moveTo(point.x, point.y))
  }

  // Draws the wash, the temperature and the streamlines into one picture and sets up the moving filaments.
  function build (field) {
    const layer = offscreen(width, height, DENSITY)
    createWash(env, layer.ctx, colors.cyan, colors.orange)()
    layer.ctx.imageSmoothingEnabled = true
    layer.ctx.drawImage(heatMap(env, field), 0, 0, width, height)
    layer.ctx.lineCap = 'round'
    layer.ctx.lineJoin = 'round'
    for (let column = 0; column < 13; column++) {
      for (let row = 0; row < 7; row++) {
        const x = (column + range(env, 0.16, 0.84)) / 13 * ASPECT
        const y = (row + range(env, 0.14, 0.86)) / 7
        const flow = trace(field, x, y)
        if (flow.length < 20) continue
        const points = flow.map(sample => ({ x: sample.x * width / ASPECT, y: height - sample.y * height }))
        const lineWidth = range(env, 1.15, 4.1)
        const phase = env.random()
        layer.ctx.strokeStyle = tone(flow[Math.floor(flow.length / 3)].temperature, 0.19)
        layer.ctx.lineWidth = Math.max(0.75, lineWidth * 0.58)
        path(layer.ctx, points)
        layer.ctx.stroke()

        const lengths = [0]
        for (let index = 1; index < points.length; index++) {
          lengths.push(lengths[index - 1] + Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y))
        }
        const length = lengths[lengths.length - 1]
        if (!(length > 0)) continue
        filaments.push({
          points,
          lengths,
          phase,
          lineWidth,
          duration: Math.max(15, flow.length * 0.47),
          progress: lengths.map(value => value / length),
          shades: flow.map(sample => tone(sample.temperature, 0.84))
        })
      }
    }
    return layer.canvas
  }

  // The part of a filament between two arc lengths.
  function segment ({ points, lengths }, from, to) {
    const at = (index, distance) => {
      const mix = (distance - lengths[index - 1]) / ((lengths[index] - lengths[index - 1]) || 1)
      return lerpPoint(points, { index: index - 1, mix })
    }
    let index = 1
    while (index < lengths.length - 1 && lengths[index] <= from) index++
    const start = at(index, from)
    ctx.beginPath()
    ctx.moveTo(start.x, start.y)
    while (index < lengths.length - 1 && lengths[index] < to) {
      ctx.lineTo(points[index].x, points[index].y)
      index++
    }
    const end = at(index, to)
    ctx.lineTo(end.x, end.y)
    ctx.stroke()
  }

  return time => {
    ctx.save()
    ctx.globalAlpha = opacity
    // The simulation is spread over the first frames, so that choosing this scene does not stall.
    if (!still) {
      const field = convectionField(70)
      if (field) still = build(field)
    }
    if (!still) {
      wash()
      ctx.restore()
      return
    }
    ctx.drawImage(still, 0, 0, width, height)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const local = time * SPEED
    for (const filament of filaments) {
      const cycle = frac(local / filament.duration + filament.phase)
      const shown = 0.75 * clamp(Math.min(cycle / 0.12, (1 - cycle) / 0.13), 0, 1)
      // The samples are equal time steps apart, so the filament speeds up and slows down with the flow.
      const { progress, lengths, shades } = filament
      const at = keyframe(progress.length, cycle)
      const start = lerp(Math.max(0, progress[at.index] - 0.13), Math.max(0, progress[at.index + 1] - 0.13), at.mix)
      const end = lerp(Math.min(1, progress[at.index] + 0.05), Math.min(1, progress[at.index + 1] + 0.05), at.mix)
      if (shown <= 0 || end <= start) continue
      const length = lengths[lengths.length - 1]
      ctx.globalAlpha = opacity * shown
      ctx.strokeStyle = shades[at.mix < 0.5 ? at.index : at.index + 1]
      ctx.lineWidth = filament.lineWidth
      segment(filament, start * length, end * length)
    }
    ctx.restore()
  }
}

export default [
  { id: 'diffusion', name: 'Molecular Diffusion', create: createDiffusion },
  { id: 'waves', name: 'Wave Interference', create: createWaves },
  { id: 'convection', name: 'Thermal Convection', create: createConvection }
]
