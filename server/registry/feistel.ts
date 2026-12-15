/**
 * 48/56 位坐标编号的 Feistel 排列。
 *
 * 分配顺序号先按序递增，再经排列得到看得见的编号；排列可逆，便于审计和
 * 历史记录解析。密钥只存在服务端。
 */
import { createHmac } from 'node:crypto'

export type CoordinateBits = 48 | 56

const HALF_BITS: Record<CoordinateBits, number> = { 48: 24, 56: 28 }
const ROUNDS = 6

const maskOf = (bits: number): bigint => (1n << BigInt(bits)) - 1n

const roundFunction = (key: Buffer, domain: string, round: number, half: bigint, bits: number): bigint => {
  const digest = createHmac('sha256', key)
    .update(`${domain}:${round}:${half.toString(16)}`)
    .digest()
  return BigInt(digest.readUInt32BE(0)) & maskOf(bits)
}

export const permuteCoordinate = (value: bigint, bits: CoordinateBits, key: Buffer, domain: string): bigint => {
  const halfBits = HALF_BITS[bits]
  const mask = maskOf(halfBits)
  if (value < 0n || value >= 1n << BigInt(bits)) throw new RangeError('坐标编号超出位宽')
  let left = value >> BigInt(halfBits)
  let right = value & mask
  for (let round = 1; round <= ROUNDS; round += 1) {
    const nextLeft = right
    const nextRight = left ^ roundFunction(key, domain, round, right, halfBits)
    left = nextLeft
    right = nextRight
  }
  return (left << BigInt(halfBits)) | right
}

export const unpermuteCoordinate = (value: bigint, bits: CoordinateBits, key: Buffer, domain: string): bigint => {
  const halfBits = HALF_BITS[bits]
  const mask = maskOf(halfBits)
  if (value < 0n || value >= 1n << BigInt(bits)) throw new RangeError('坐标编号超出位宽')
  let left = value >> BigInt(halfBits)
  let right = value & mask
  for (let round = ROUNDS; round >= 1; round -= 1) {
    const previousRight = left
    const previousLeft = right ^ roundFunction(key, domain, round, left, halfBits)
    left = previousLeft
    right = previousRight
  }
  return (left << BigInt(halfBits)) | right
}