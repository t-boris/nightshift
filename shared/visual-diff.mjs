// Deterministic 8-bit sRGB RGBA PNG codec and pixel-level visual comparison.
// Visual diff algorithm ported from MarkView MarkView/Models/QA/QAVisualDiff.swift
// at commit 1f99a29956f132d3f1acf76708c2b69495e5ac4f (MIT License, Copyright (c) 2026 Boris).
// Pure Node 22 ESM using only built-in `node:zlib` (zero external dependencies).
import { deflateSync, inflateSync } from 'node:zlib'

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])

// Precomputed IEEE 802.3 CRC32 table for PNG chunks.
const CRC_TABLE = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
  CRC_TABLE[n] = c >>> 0
}

function crc32 (buf) {
  let c = 0xFFFFFFFF
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8)
  return (c ^ 0xFFFFFFFF) >>> 0
}

function chunk (type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crc])
}

/** Encode an 8-bit straight RGBA pixel buffer (`Uint8Array` of length width*height*4) into a valid PNG Buffer. */
export function encodePNG (width, height, rgba) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('Invalid PNG dimensions')
  }
  if (rgba.length !== width * height * 4) throw new Error('RGBA buffer size mismatch')
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type: RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0 // filter type None
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  }
  const idat = deflateSync(raw)
  return Buffer.concat([PNG_SIG, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))])
}

function paeth (a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

/** Decode a standard 8-bit PNG (RGB, RGBA, Grayscale, Grayscale+Alpha, Palette) into straight RGBA pixels. */
export function decodePNG (input) {
  const buf = Buffer.isBuffer(input) ? input : typeof input === 'string' ? Buffer.from(input, 'base64') : Buffer.from(input)
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) return null
  let offset = 8
  let width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0
  const idatParts = []
  let palette = null
  let trns = null

  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset)
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii')
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd + 4 > buf.length) return null
    const data = buf.subarray(dataStart, dataEnd)
    if (type === 'IHDR') {
      if (length < 13) return null
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      bitDepth = data[8]
      colorType = data[9]
      interlace = data[12]
      if (width <= 0 || height <= 0 || width > 8192 || height > 8192 || bitDepth !== 8 || interlace !== 0) return null
    } else if (type === 'PLTE') {
      palette = data
    } else if (type === 'tRNS') {
      trns = data
    } else if (type === 'IDAT') {
      idatParts.push(data)
    } else if (type === 'IEND') {
      break
    }
    offset = dataEnd + 4
  }

  if (!width || !height || !idatParts.length) return null
  const bpp = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType]
  if (!bpp) return null

  let inflated
  try { inflated = inflateSync(Buffer.concat(idatParts)) } catch { return null }
  const stride = width * bpp
  if (inflated.length < (stride + 1) * height) return null

  const unfilt = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (stride + 1)]
    const srcOff = y * (stride + 1) + 1
    const dstOff = y * stride
    for (let x = 0; x < stride; x++) {
      const raw = inflated[srcOff + x]
      const left = x >= bpp ? unfilt[dstOff + x - bpp] : 0
      const up = y > 0 ? unfilt[dstOff - stride + x] : 0
      const upLeft = (x >= bpp && y > 0) ? unfilt[dstOff - stride + x - bpp] : 0
      let val
      if (filter === 0) val = raw
      else if (filter === 1) val = (raw + left) & 0xFF
      else if (filter === 2) val = (raw + up) & 0xFF
      else if (filter === 3) val = (raw + ((left + up) >> 1)) & 0xFF
      else if (filter === 4) val = (raw + paeth(left, up, upLeft)) & 0xFF
      else return null
      unfilt[dstOff + x] = val
    }
  }

  const rgba = new Uint8Array(width * height * 4)
  for (let p = 0; p < width * height; p++) {
    const out = p * 4
    if (colorType === 6) {
      rgba[out] = unfilt[out]
      rgba[out + 1] = unfilt[out + 1]
      rgba[out + 2] = unfilt[out + 2]
      rgba[out + 3] = unfilt[out + 3]
    } else if (colorType === 2) {
      const src = p * 3
      rgba[out] = unfilt[src]
      rgba[out + 1] = unfilt[src + 1]
      rgba[out + 2] = unfilt[src + 2]
      rgba[out + 3] = 255
    } else if (colorType === 0) {
      const g = unfilt[p]
      rgba[out] = g; rgba[out + 1] = g; rgba[out + 2] = g; rgba[out + 3] = 255
    } else if (colorType === 4) {
      const g = unfilt[p * 2]
      rgba[out] = g; rgba[out + 1] = g; rgba[out + 2] = g; rgba[out + 3] = unfilt[p * 2 + 1]
    } else if (colorType === 3) {
      if (!palette) return null
      const idx = unfilt[p] * 3
      rgba[out] = palette[idx] ?? 0
      rgba[out + 1] = palette[idx + 1] ?? 0
      rgba[out + 2] = palette[idx + 2] ?? 0
      rgba[out + 3] = trns && unfilt[p] < trns.length ? trns[unfilt[p]] : 255
    }
  }
  return { width, height, bytes: rgba }
}

/** Generate a deterministic solid-or-banded PNG fixture image for UI/QA test snapshots. */
export function renderSolidPNG (width, height, [r, g, b, a = 255], accentRect = null) {
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const hit = accentRect && x >= accentRect.x && x < accentRect.x + accentRect.w && y >= accentRect.y && y < accentRect.y + accentRect.h
      const col = hit ? accentRect.color : [r, g, b, a]
      rgba[i] = col[0]; rgba[i + 1] = col[1]; rgba[i + 2] = col[2]; rgba[i + 3] = col[3] ?? 255
    }
  }
  return encodePNG(width, height, rgba)
}

/**
 * Compare two PNG buffers in normalized 8-bit sRGB RGBA pixel space (MarkView QAVisualDiff).
 * Produces a diff highlight PNG alongside matched/diffPixels/totalPixels/diffRatio/reason.
 */
export function comparePNG (actualPNG, referencePNG, tolerance = {}) {
  const threshold = typeof tolerance.threshold === 'number' ? tolerance.threshold : 0.05
  const maxDiffPixelRatio = typeof tolerance.maxDiffPixelRatio === 'number' ? tolerance.maxDiffPixelRatio : 0.01
  const maxDiffPixels = typeof tolerance.maxDiffPixels === 'number' ? tolerance.maxDiffPixels : null

  const actual = decodePNG(actualPNG)
  const reference = decodePNG(referencePNG)
  if (!actual) {
    return {
      matched: false, diffPixels: 0, totalPixels: 0, diffRatio: 1.0,
      actualWidth: 0, actualHeight: 0, referenceWidth: reference?.width ?? 0, referenceHeight: reference?.height ?? 0,
      diffPngBase64: null,
      reason: 'Could not decode captured screenshot PNG for visual comparison.'
    }
  }
  if (!reference) {
    return {
      matched: false, diffPixels: 0, totalPixels: 0, diffRatio: 1.0,
      actualWidth: actual.width, actualHeight: actual.height, referenceWidth: 0, referenceHeight: 0,
      diffPngBase64: null,
      reason: 'Could not decode approved reference screenshot PNG for visual comparison.'
    }
  }
  if (actual.width !== reference.width || actual.height !== reference.height) {
    const total = Math.max(actual.width * actual.height, reference.width * reference.height)
    return {
      matched: false, diffPixels: total, totalPixels: total, diffRatio: 1.0,
      actualWidth: actual.width, actualHeight: actual.height, referenceWidth: reference.width, referenceHeight: reference.height,
      diffPngBase64: null,
      reason: `Image dimensions differ: captured ${actual.width}x${actual.height} px vs reference ${reference.width}x${reference.height} px (${total} of ${total} pixels, diff ratio 1.0000).`
    }
  }

  const totalPixels = actual.width * actual.height
  const diffRgba = new Uint8Array(actual.bytes.length)
  let diffPixels = 0
  for (let i = 0; i < actual.bytes.length; i += 4) {
    const dr = Math.abs(actual.bytes[i] - reference.bytes[i])
    const dg = Math.abs(actual.bytes[i + 1] - reference.bytes[i + 1])
    const db = Math.abs(actual.bytes[i + 2] - reference.bytes[i + 2])
    const da = Math.abs(actual.bytes[i + 3] - reference.bytes[i + 3])
    const maxChannelDiff = Math.max(dr, dg, db, da) / 255.0
    if (maxChannelDiff > threshold) {
      diffPixels++
      diffRgba[i] = 229; diffRgba[i + 1] = 72; diffRgba[i + 2] = 77; diffRgba[i + 3] = 255 // red highlight
    } else {
      // Dimmed grayscale context of matching pixel
      const lum = Math.round(0.299 * actual.bytes[i] + 0.587 * actual.bytes[i + 1] + 0.114 * actual.bytes[i + 2])
      const muted = Math.round(lum * 0.45)
      diffRgba[i] = muted; diffRgba[i + 1] = muted; diffRgba[i + 2] = muted; diffRgba[i + 3] = 255
    }
  }

  const diffRatio = diffPixels / Math.max(1, totalPixels)
  const ratioAllowed = diffRatio <= maxDiffPixelRatio
  const countAllowed = maxDiffPixels === null ? true : diffPixels <= maxDiffPixels
  const matched = ratioAllowed && countAllowed
  const maxPixelsNote = maxDiffPixels === null ? '' : `, max ${maxDiffPixels} px`
  const reason = `${matched ? 'Visual match' : 'Visual mismatch'}: ${diffPixels} of ${totalPixels} pixels differed ` +
    `(diff ratio ${diffRatio.toFixed(4)}, allowed max ratio ${maxDiffPixelRatio.toFixed(4)}${maxPixelsNote}, channel threshold ${threshold.toFixed(2)}).`

  const diffPngBase64 = encodePNG(actual.width, actual.height, diffRgba).toString('base64')
  return {
    matched, diffPixels, totalPixels, diffRatio,
    actualWidth: actual.width, actualHeight: actual.height,
    referenceWidth: reference.width, referenceHeight: reference.height,
    diffPngBase64, reason
  }
}
