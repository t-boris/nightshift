// Animated backdrops behind the panes, ported from MarkView (MIT, see web/NOTICES.txt).
// A scene module exports an array of { id, name, create }. create(env) is called again after every
// resize or theme change and returns frame(time, delta), both in seconds, which draws one picture.
// env: ctx (in CSS pixels, cleared before each frame), width, height, colors (hex strings: bg, text,
// textDim, accent, blue, green, orange, yellow, purple, red, cyan), dark, strength (multiply every
// opacity by it), random() and alpha(hex, opacity).

const FRAME_MS = 1000 / 30

const alpha = (hex, opacity) => {
  const value = parseInt(hex.slice(1), 16)
  return `rgba(${value >> 16},${(value >> 8) & 255},${value & 255},${Math.max(0, Math.min(1, opacity))})`
}

export function createHost (canvas) {
  const ctx = canvas.getContext('2d')
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  let scene = null
  let palette = null
  let frame = null
  let request = 0
  let started = 0
  let last = 0

  function paint (now) {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const time = (now - started) / 1000
    frame(time, Math.min(0.1, (now - last) / 1000))
    last = now
  }

  function loop (now) {
    request = requestAnimationFrame(loop)
    if (now - last >= FRAME_MS - 4) paint(now)
  }

  function restart () {
    cancelAnimationFrame(request)
    frame = null
    const scale = Math.min(2, devicePixelRatio || 1)
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    canvas.width = width * scale
    canvas.height = height * scale
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    if (!scene || !width || !height) return ctx.clearRect(0, 0, width, height)
    frame = scene.create({
      ctx, width, height, alpha, random: Math.random,
      colors: palette.colors, dark: palette.dark, strength: palette.dark ? 0.9 : 0.7
    })
    started = last = performance.now()
    // Reduce Motion keeps one still picture, taken a few seconds in.
    if (still.matches) {
      for (let step = 0; step < 90; step++) paint(started + step * FRAME_MS)
    } else request = requestAnimationFrame(loop)
  }

  let pending = 0
  addEventListener('resize', () => { clearTimeout(pending); pending = setTimeout(restart, 150) })
  still.addEventListener('change', restart)

  return {
    show (next, colors) {
      scene = next
      palette = colors
      restart()
    }
  }
}
