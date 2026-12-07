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

/* ------------------------------ 旧版 64 位哈希 ------------------------------ */
/*
 * 迁移期兼容：旧 allowlist、旧 manifest 与旧签名可能仍使用 16 位十六进制哈希。
 * 这些值只能作为兼容键使用，不能作为新的信任锚。
 */

export function legacyHashText(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i)
    h1 ^= code
    h1 = Math.imul(h1, 0x01000193) >>> 0
    h2 ^= code + i
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`
}

export function legacyHashBytes(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < bytes.length; i += 1) {
    const code = bytes[i]!
    h1 ^= code
    h1 = Math.imul(h1, 0x01000193) >>> 0
    h2 ^= code + (i & 0xff)
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0
  }
  // 把长度也纳入哈希，避免尾部零字节被忽略
  h2 ^= bytes.length
  h2 = Math.imul(h2, 0x85ebca6b) >>> 0
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`
}

export function legacyCombineHashes(parts: string[]): string {
  return legacyHashText(parts.join('|'))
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
