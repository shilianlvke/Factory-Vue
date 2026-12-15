/**
 * 短码：Crockford Base32、11 位数据 + 1 位校验。
 *
 * 模板分享码与邀请码共用同一套编码；前缀只用于区分命名空间。
 */
import { sha256Hex } from './sha256'

export const SHORT_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

const randomSeed = (): string =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}-${Math.random()}`

export const encodeBase32 = (value: bigint, length: number): string => {
  let cursor = value
  let output = ''
  for (let index = 0; index < length; index += 1) {
    output = SHORT_CODE_ALPHABET[Number(cursor & 31n)]! + output
    cursor >>= 5n
  }
  return output
}

export const shortCodeChecksum = (data: string): string => {
  let sum = 0
  for (const char of data) sum = (sum * 33 + SHORT_CODE_ALPHABET.indexOf(char)) % 32
  return SHORT_CODE_ALPHABET[sum]!
}

const format = (compact: string): string =>
  `${compact.slice(0, 4)}-${compact.slice(4, 8)}-${compact.slice(8, 12)}`

/** 生成 12 位短码（含校验位），返回 4-4-4 分组显示。 */
export const createShortCode = (seed: string = randomSeed()): string => {
  const data = encodeBase32(BigInt(`0x${sha256Hex(`factory:short-code:${seed}`).slice(0, 16)}`), 11)
  return format(`${data}${shortCodeChecksum(data)}`)
}

/** 只保留字母数字并转大写；`prefix` 存在时允许带或不带前缀。 */
export const compactShortCode = (input: string, prefix?: string): string => {
  const upper = input.trim().toUpperCase()
  const withoutPrefix = prefix && upper.startsWith(prefix) ? upper.slice(prefix.length) : upper
  return withoutPrefix.replace(/-/g, '')
}

export const normalizeShortCode = (input: string, prefix?: string): string => {
  const compact = compactShortCode(input, prefix)
  if (compact.length !== 12 || ![...compact].every(char => SHORT_CODE_ALPHABET.includes(char))) {
    throw new Error('SHORT_CODE_INVALID')
  }
  return compact
}

export const isValidShortCode = (input: string, prefix?: string): boolean => {
  try {
    const compact = normalizeShortCode(input, prefix)
    return shortCodeChecksum(compact.slice(0, 11)) === compact.slice(11)
  } catch {
    return false
  }
}

export const shortCodeData = (code: string, prefix?: string): string =>
  normalizeShortCode(code, prefix).slice(0, 11)