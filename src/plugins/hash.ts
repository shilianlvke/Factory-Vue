/** 插件哈希与不透明状态编码；浏览器/Node 必须得到完全一致的结果。 */
import { sha256Hex } from '@/core/sha256'

/** 内容/代码信任锚：SHA-256（64 位小写十六进制） */
export function hashText(input: string): string {
  return sha256Hex(input)
}

export function hashBytes(bytes: Uint8Array): string {
  return sha256Hex(bytes)
}

export function combineHashes(parts: string[]): string {
  return sha256Hex(parts.join('|'))
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export function bytesToBase64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!
    const b = bytes[i + 1]
    const c = bytes[i + 2]
    out += BASE64[a >> 2]
    out += BASE64[((a & 3) << 4) | ((b ?? 0) >> 4)]
    out += b === undefined ? '=' : BASE64[((b & 15) << 2) | ((c ?? 0) >> 6)]
    out += c === undefined ? '=' : BASE64[c & 63]
  }
  return out
}

export function base64ToBytes(value: string): Uint8Array {
  const clean = value.replace(/=+$/, '')
  const out: number[] = []
  let buffer = 0
  let bits = 0
  for (const char of clean) {
    const index = BASE64.indexOf(char)
    if (index < 0) continue
    buffer = (buffer << 6) | index
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((buffer >> bits) & 0xff)
    }
  }
  return new Uint8Array(out)
}
