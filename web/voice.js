// Speaking to agents. The browser records and sends the sound in small pieces while the owner talks, so a phrase can
// be as long as it needs to be. The computer the agent works on turns it into text, and the text lands in the field.
import { icon } from './icons.js'

const PIECE_MS = 3000
const TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']
const RETRIES = 6

let ui
// The one recording there can be at a time: { key, computer, state, id, recorder, stream, pieces, queue, startedAt, ... }.
let current = null

export const setup = helpers => { ui = helpers }

/** Changes when the recording does, so that a region showing a microphone is drawn again. */
export const voiceState = () => current ? `${current.key}:${current.state}` : ''

const clock = ms => {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const changed = () => ui.refresh()

function release (state) {
  clearInterval(state.timer)
  state.stream?.getTracks().forEach(track => track.stop())
}

function problem (state, error) {
  release(state)
  if (state.recorder?.state === 'recording') {
    state.recorder.onstop = null
    state.recorder.stop()
  }
  if (state.id) ui.api(`/api/voice/${state.id}`, { method: 'DELETE' }).catch(() => {})
  if (current === state) current = null
  ui.notice(error?.name === 'NotAllowedError' ? 'The microphone is not allowed for this site. Allow it in the browser and try again.' : error.message)
  changed()
}

async function upload (state, n, blob) {
  for (let attempt = 0; ; attempt++) {
    if (state.cancelled) return
    try {
      const response = await fetch(`/api/voice/${state.id}/chunks/${n}`,
        { method: 'PUT', headers: { 'content-type': blob.type || 'application/octet-stream' }, body: blob })
      if (response.ok) return
      // A refusal does not get better by repeating it.
      if (response.status < 500 && response.status !== 429) {
        throw new Error((await response.json().catch(() => ({}))).error || `The sound was refused (${response.status})`)
      }
    } catch (error) {
      if (error.message && !/fetch|network|load failed/i.test(error.message)) throw error
    }
    if (attempt >= RETRIES) throw new Error('The sound could not be sent. Check the connection')
    await wait(Math.min(8000, 400 * 2 ** attempt))
  }
}

function insert (key, text) {
  const field = document.querySelector(`[data-keep="${CSS.escape(key)}"]`)
  if (!field) return ui.notice(`Heard: ${text}`)
  field.value = field.value && !/\s$/.test(field.value) ? `${field.value} ${text}` : `${field.value}${text}`
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.focus()
  field.setSelectionRange?.(field.value.length, field.value.length)
}

/** The recorder has stopped: wait for the last pieces to arrive, then for the text. */
async function finished (state) {
  release(state)
  if (state.cancelled) return
  state.state = 'writing'
  changed()
  try {
    await state.queue
    if (state.failed) throw state.failed
    await ui.api(`/api/voice/${state.id}/end`, { method: 'POST', body: { total: state.pieces } })
    for (;;) {
      await wait(700)
      if (state.cancelled) return
      const result = await ui.api(`/api/voice/${state.id}`)
      if (result.state === 'done') {
        current = null
        insert(state.key, result.text)
        return changed()
      }
      if (result.state === 'failed') throw new Error(result.error || 'Nothing was heard')
    }
  } catch (error) {
    problem(state, error)
  }
}

async function start (computer, key) {
  if (current) return
  const state = { key, computer: computer.id, state: 'starting', pieces: 0, queue: Promise.resolve(), failed: null }
  current = state
  changed()
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    const type = TYPES.find(t => MediaRecorder.isTypeSupported(t))
    state.recorder = new MediaRecorder(state.stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : {})
    const mime = state.recorder.mimeType || type || 'audio/webm'
    state.id = (await ui.api(`/api/computers/${computer.id}/voice`, { method: 'POST', body: { mime } })).id
    state.recorder.ondataavailable = event => {
      if (!event.data.size) return
      const n = state.pieces++
      // One after another, so that the computer gets them in order.
      state.queue = state.queue.then(() => state.failed || upload(state, n, event.data)).catch(error => { state.failed ??= error })
    }
    state.recorder.onstop = () => finished(state)
    state.recorder.start(PIECE_MS)
    state.startedAt = Date.now()
    state.state = 'recording'
    state.timer = setInterval(() => {
      for (const label of document.querySelectorAll('[data-mic-time]')) label.textContent = clock(Date.now() - state.startedAt)
      if (state.failed) { state.recorder.onstop = null; state.recorder.stop(); problem(state, state.failed) }
    }, 500)
  } catch (error) {
    return problem(state, error)
  }
  changed()
}

const stop = () => current?.recorder?.state === 'recording' && current.recorder.stop()

function discard () {
  const state = current
  if (!state) return
  state.cancelled = true
  release(state)
  if (state.recorder?.state === 'recording') {
    state.recorder.onstop = null
    state.recorder.stop()
  }
  if (state.id) ui.api(`/api/voice/${state.id}`, { method: 'DELETE' }).catch(() => {})
  current = null
  changed()
}

/**
 * The microphone for one message field (`key` is the field's data-keep name). It records for the computer the agent
 * works on, so what is said is turned into text there.
 */
export function microphone (computer, key) {
  const { el } = ui
  const button = (title, name, onclick, kind = '', disabled = false) =>
    el('button', { type: 'button', class: `ib ${kind}`.trim(), title, 'aria-label': title, disabled, onclick }, icon(name, 16))
  const voice = computer.stats?.voice
  const mine = current?.key === key
  if (mine && current.state === 'recording') {
    return el('span', { class: 'voice' },
      el('span', { class: 'mic-time', 'data-mic-time': '' }, clock(Date.now() - current.startedAt)),
      button('Stop and write it down', 'mic', stop, 'mic on'),
      button('Throw this recording away', 'x', discard))
  }
  if (mine) {
    return el('span', { class: 'voice' },
      button(current.state === 'starting' ? 'Starting the microphone' : 'The computer is writing it down', 'loader', null, 'mic busy', true),
      button('Throw this recording away', 'x', discard))
  }
  const why = !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder ? 'This browser cannot record sound'
    : !computer.online ? 'This computer is offline, so it cannot listen'
      : voice?.ready === false ? `This computer cannot turn speech into text: ${voice.why || 'no speech model'}`
        : current ? 'Another recording is in progress' : null
  return el('span', { class: 'voice' },
    button(why ?? 'Speak: this computer writes down what you say', 'mic', () => start(computer, key), 'mic', Boolean(why)))
}
