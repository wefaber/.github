export type ImageFormat = 'png' | 'jpeg' | 'gif' | 'webp' | 'ico' | 'svg'

export interface ImageInfo {
  format: ImageFormat
  mime: string
  width: number | null
  height: number | null
}

const MIME: Record<ImageFormat, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
}

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  if (bytes.length < signature.length) return false
  return signature.every((value, index) => bytes[index] === value)
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end))
}

function pngInfo(view: DataView): ImageInfo | null {
  if (view.byteLength < 24) return null
  return {
    format: 'png',
    mime: MIME.png,
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
  }
}

function jpegInfo(view: DataView): ImageInfo | null {
  let offset = 2
  while (offset + 8 < view.byteLength) {
    if (view.getUint8(offset) !== 0xff) {
      offset += 1
      continue
    }
    const marker = view.getUint8(offset + 1)
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2
      continue
    }
    const isSof = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)
    if (isSof) {
      return {
        format: 'jpeg',
        mime: MIME.jpeg,
        height: view.getUint16(offset + 5, false),
        width: view.getUint16(offset + 7, false),
      }
    }
    const length = view.getUint16(offset + 2, false)
    if (length < 2) break
    offset += 2 + length
  }
  return { format: 'jpeg', mime: MIME.jpeg, width: null, height: null }
}

function uint24(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16)
}

function webpInfo(bytes: Uint8Array, view: DataView): ImageInfo {
  const chunk = ascii(bytes, 12, 16)
  if (chunk === 'VP8X' && bytes.length >= 30) {
    return {
      format: 'webp',
      mime: MIME.webp,
      width: 1 + uint24(bytes, 24),
      height: 1 + uint24(bytes, 27),
    }
  }
  if (chunk === 'VP8 ' && bytes.length >= 30) {
    return {
      format: 'webp',
      mime: MIME.webp,
      width: view.getUint16(26, true) & 0x3fff,
      height: view.getUint16(28, true) & 0x3fff,
    }
  }
  return { format: 'webp', mime: MIME.webp, width: null, height: null }
}

function numericSize(value: string | undefined): number | null {
  if (!value) return null
  const match = /^\s*([0-9.]+)(px)?\s*$/i.exec(value)
  if (!match) return null
  const parsed = Number.parseFloat(match[1])
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null
}

function svgInfo(bytes: Uint8Array): ImageInfo | null {
  const text = new TextDecoder().decode(bytes.subarray(0, 2048))
  const head = text.trimStart()
  if (!head.startsWith('<svg') && !(head.startsWith('<?xml') && /<svg[\s>]/i.test(head)))
    return null
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0] ?? ''
  const attr = (name: string) =>
    new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1]
  let width = numericSize(attr('width'))
  let height = numericSize(attr('height'))
  const viewBox = attr('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number)
  if ((!width || !height) && viewBox && viewBox.length === 4 && viewBox.every(Number.isFinite)) {
    width = Math.round(viewBox[2])
    height = Math.round(viewBox[3])
  }
  return { format: 'svg', mime: MIME.svg, width, height }
}

export function sniffImage(bytes: Uint8Array): ImageInfo | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return pngInfo(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength))
  }
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return jpegInfo(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength))
  }
  if (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a') {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return {
      format: 'gif',
      mime: MIME.gif,
      width: view.getUint16(6, true),
      height: view.getUint16(8, true),
    }
  }
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') {
    return webpInfo(bytes, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength))
  }
  if (startsWith(bytes, [0x00, 0x00, 0x01, 0x00]) && bytes.length >= 16) {
    const count = bytes[4] | (bytes[5] << 8)
    if (count < 1) return { format: 'ico', mime: MIME.ico, width: null, height: null }
    return {
      format: 'ico',
      mime: MIME.ico,
      width: bytes[6] === 0 ? 256 : bytes[6],
      height: bytes[7] === 0 ? 256 : bytes[7],
    }
  }
  return svgInfo(bytes)
}

/** True for the stock Vite template logo, by file name or by SVG content. */
export function looksLikeViteLogo(bytes: Uint8Array, fileName: string): boolean {
  if (/vite/i.test(fileName)) return true
  const text = new TextDecoder().decode(bytes.subarray(0, 4096))
  if (!/<svg[\s>]/i.test(text)) return false
  if (/\bvite\b/i.test(text)) return true
  return /viewBox\s*=\s*["']\s*0\s+0\s+410\s+404\s*["']/i.test(text)
}
