// Server side of RFC 6455 for the single executor channel. Text messages, ping/pong and close only.
// The client side uses the WebSocket built into Node.
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
export const MAX_MESSAGE_BYTES = 4 * 1024 * 1024
const OP = { CONTINUATION: 0, TEXT: 1, CLOSE: 8, PING: 9, PONG: 10 }

export function acceptUpgrade (request, socket, head) {
  const key = request.headers['sec-websocket-key']
  if (request.headers.upgrade?.toLowerCase() !== 'websocket' ||
      request.headers['sec-websocket-version'] !== '13' || !key) {
    rejectUpgrade(socket, 400, 'Bad Request')
    return null
  }
  const accept = createHash('sha1').update(key + GUID).digest('base64')
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`)
  return new ServerSocket(socket, head)
}

export function rejectUpgrade (socket, status, reason) {
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
}

export function encodeFrame (opcode, payload) {
  const length = payload.length
  let header
  if (length < 126) header = Buffer.from([0x80 | opcode, length])
  else if (length < 65536) {
    header = Buffer.alloc(4)
    header.writeUInt16BE(length, 2)
    header[1] = 126
  } else {
    header = Buffer.alloc(10)
    header.writeBigUInt64BE(BigInt(length), 2)
    header[1] = 127
  }
  header[0] = 0x80 | opcode
  return Buffer.concat([header, payload])
}

/** Emits `message` (string) and `close` (once). */
class ServerSocket extends EventEmitter {
  #socket
  #buffer
  #fragments = []
  #fragmentBytes = 0
  #closed = false

  constructor (socket, head) {
    super()
    this.#socket = socket
    this.#buffer = head?.length ? Buffer.from(head) : Buffer.alloc(0)
    socket.setNoDelay(true)
    socket.on('data', chunk => {
      this.#buffer = Buffer.concat([this.#buffer, chunk])
      this.#drain()
    })
    socket.on('error', () => this.#finish())
    socket.on('close', () => this.#finish())
    if (this.#buffer.length) queueMicrotask(() => this.#drain())
  }

  send (text) {
    if (!this.#closed) this.#socket.write(encodeFrame(OP.TEXT, Buffer.from(text)))
  }

  ping () {
    if (!this.#closed) this.#socket.write(encodeFrame(OP.PING, Buffer.alloc(0)))
  }

  close (code = 1000, reason = '') {
    if (this.#closed) return
    const payload = Buffer.alloc(2 + Buffer.byteLength(reason))
    payload.writeUInt16BE(code, 0)
    payload.write(reason, 2)
    this.#socket.end(encodeFrame(OP.CLOSE, payload))
    this.#finish()
    setTimeout(() => this.#socket.destroy(), 1000).unref()
  }

  terminate () {
    this.#socket.destroy()
    this.#finish()
  }

  #finish () {
    if (this.#closed) return
    this.#closed = true
    this.emit('close')
  }

  #drain () {
    while (!this.#closed) {
      const buffer = this.#buffer
      if (buffer.length < 2) return
      const fin = (buffer[0] & 0x80) !== 0
      const opcode = buffer[0] & 0x0f
      let length = buffer[1] & 0x7f
      let offset = 2
      // Clients must mask. Extensions are not negotiated, so reserved bits must be clear.
      if ((buffer[0] & 0x70) !== 0 || (buffer[1] & 0x80) === 0) return this.close(1002, 'protocol error')
      if (length === 126) {
        if (buffer.length < 4) return
        length = buffer.readUInt16BE(2)
        offset = 4
      } else if (length === 127) {
        if (buffer.length < 10) return
        const big = buffer.readBigUInt64BE(2)
        if (big > BigInt(MAX_MESSAGE_BYTES)) return this.close(1009, 'too large')
        length = Number(big)
        offset = 10
      }
      if (length > MAX_MESSAGE_BYTES) return this.close(1009, 'too large')
      if (buffer.length < offset + 4 + length) return
      const mask = buffer.subarray(offset, offset + 4)
      const payload = Buffer.from(buffer.subarray(offset + 4, offset + 4 + length))
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3]
      this.#buffer = buffer.subarray(offset + 4 + length)
      this.#frame(fin, opcode, payload)
    }
  }

  #frame (fin, opcode, payload) {
    if (opcode >= 8) {
      if (!fin || payload.length > 125) return this.close(1002, 'protocol error')
      if (opcode === OP.PING) this.#socket.write(encodeFrame(OP.PONG, payload))
      else if (opcode === OP.PONG) this.emit('pong')
      else if (opcode === OP.CLOSE) this.close(1000)
      else this.close(1002, 'protocol error')
      return
    }
    const starting = this.#fragments.length === 0
    if ((opcode !== OP.TEXT && opcode !== OP.CONTINUATION) || starting !== (opcode === OP.TEXT)) {
      return this.close(1002, 'protocol error')
    }
    this.#fragments.push(payload)
    this.#fragmentBytes += payload.length
    if (this.#fragmentBytes > MAX_MESSAGE_BYTES) return this.close(1009, 'too large')
    if (!fin) return
    const message = Buffer.concat(this.#fragments).toString('utf8')
    this.#fragments = []
    this.#fragmentBytes = 0
    this.emit('message', message)
  }
}
