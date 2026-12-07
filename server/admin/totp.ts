/**
 * 可选 TOTP（RFC 6238）动态口令
 *
 * 仅在显式配置 `ADMIN_TOTP_SECRET`（base32）时启用；不生成二维码、不提供恢复码。
 * 恢复码 / 强制 2FA 仍属于待确认项（P-12），这里只实现登录校验原语。
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** 解码 base32（忽略空格、连字符与填充）；非法字符返回 null */
export const decodeBase32 = (input: string): Buffer | null => {
  const clean = input.replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase()
  if (!clean) return null
  let buffer = 0
  let bits = 0
  const out: number[] = []
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char)
    if (index < 0) return null
    buffer = (buffer << 5) | index
    bits += 5
    if (bits >= 8) {
      bits -= 8
      out.push((buffer >> bits) & 0xff)
    }
  }
  return out.length > 0 ? Buffer.from(out) : null
}

/** 生成指定时间步的 6 位动态码（默认 30 秒一步） */
export const generateTotp = (
  secretBase32: string,
  atMs: number = Date.now(),
  stepSeconds = 30,
  digits = 6
): string | null => {
  const secret = decodeBase32(secretBase32)
  if (!secret) return null
  const counter = Math.floor(atMs / 1000 / stepSeconds)
  const buffer = Buffer.alloc(8)
  buffer.writeBigUInt64BE(BigInt(counter))
  const digest = createHmac('sha1', secret).update(buffer).digest()
  const offset = digest[digest.length - 1]! & 0x0f
  const code =
    ((digest[offset]! & 0x7f) << 24) |
    ((digest[offset + 1]! & 0xff) << 16) |
    ((digest[offset + 2]! & 0xff) << 8) |
    (digest[offset + 3]! & 0xff)
  return String(code % 10 ** digits).padStart(digits, '0')
}

/** 校验动态码；允许 ±window 个时间步的时钟漂移 */
export const verifyTotp = (
  secretBase32: string,
  code: string,
  options: { now?: number; window?: number; stepSeconds?: number; digits?: number } = {}
): boolean => {
  const normalized = (code ?? '').replace(/\s/g, '')
  const digits = options.digits ?? 6
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) return false
  const now = options.now ?? Date.now()
  const window = Math.max(0, Math.floor(options.window ?? 1))
  const stepSeconds = options.stepSeconds ?? 30
  const candidate = Buffer.from(normalized)
  let matched = false
  for (let offset = -window; offset <= window; offset += 1) {
    const expected = generateTotp(secretBase32, now + offset * stepSeconds * 1000, stepSeconds, digits)
    if (!expected) return false
    const expectedBuffer = Buffer.from(expected)
    if (expectedBuffer.length === candidate.length && timingSafeEqual(expectedBuffer, candidate)) matched = true
  }
  return matched
}

/** 配置的密钥是否可用（启动时做一次校验，避免配置错误导致永久无法登录） */
export const isValidTotpSecret = (secret: string | undefined): boolean => Boolean(secret && decodeBase32(secret))
