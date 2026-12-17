/**
 * 探索候选采样：以当前恒星系为球心，枚举 2–10 光年球壳内的星表单元。
 *
 * 候选只读星表，不写注册表；`candidateId` 由服务端星表密钥签名，
 * 认领时必须能通过同一密钥复算，避免客户端提交裸坐标。
 */

import { FIXED_GALAXY, type SiteCoordinate } from '@/core/coordinates'
import { sha256Hex } from '@/core/sha256'
import {
  type CellKey,
  catalogKeyOf,
  cellOfOrdinal,
  isValidStarCell,
  ordinalOfCell,
  type Point3,
  STAR_CELL_LY,
  systemFromOrdinal,
  systemOrdinal,
  systemPosition
} from '@/logic/starcatalog/cell'
import type { StarClass } from '@/logic/worldgen'

export const EXPLORE_MIN_LY = 2
export const EXPLORE_MAX_LY = 10
export const EXPLORE_TTL_MS = 15 * 60 * 1000
export const EXPLORE_REFRESH_MS = 5000

export interface ExploreCandidate {
  candidateId: string
  catalogKey: string
  system: bigint
  position: Point3
  distanceLy: number
  starClass: StarClass
  planetCount: number
}

export interface ExploreCandidateInput {
  universeId: string
  region: number
  anchor: SiteCoordinate
  catalogKey: CellKey
  visited: ReadonlySet<string>
  nonce: number
  now?: number
  /** 单跳射程；球壳上界取它与 10 光年的较小值。 */
  maxDistanceLy?: number
  /** 当前驱动器锁定的恒星颜色；缺省不限制。 */
  allowedStarClasses?: readonly StarClass[]
}

const keyHex = (key: CellKey): string => {
  if (typeof key === 'string') return key
  let out = ''
  for (const byte of key) out += byte.toString(16).padStart(2, '0')
  return out
}

const digestOf = (input: string): string => sha256Hex(input)

export const starPreviewOf = (ordinal: number): { starClass: StarClass; planetCount: number } => {
  const digest = digestOf(`factory:star-preview:${ordinal.toString(16)}`)
  const starRoll = Number.parseInt(digest.slice(0, 4), 16) % 100
  const starClass: StarClass =
    starRoll < 55 ? 'yellow' : starRoll < 78 ? 'red' : starRoll < 90 ? 'green' : starRoll < 96 ? 'white' : 'blue'
  const planetCount = 5 + (Number.parseInt(digest.slice(4, 8), 16) % 11)
  return { starClass, planetCount }
}

const signatureOf = (
  key: CellKey,
  universeId: string,
  region: number,
  anchorOrdinal: number,
  ordinal: number,
  nonce: number,
  expiresAt: number
): string =>
  digestOf(
    `factory:explore:${keyHex(key)}:${universeId}:${region.toString(16)}:${anchorOrdinal.toString(16)}:${ordinal.toString(16)}:${nonce}:${expiresAt}`
  )

export const exploreCandidateId = (
  key: CellKey,
  input: {
    universeId: string
    region: number
    anchorOrdinal: number
    ordinal: number
    nonce: number
    expiresAt: number
  }
): string => {
  const signature = signatureOf(
    key,
    input.universeId,
    input.region,
    input.anchorOrdinal,
    input.ordinal,
    input.nonce,
    input.expiresAt
  ).slice(0, 16)
  return `${input.ordinal.toString(36)}.${input.nonce.toString(36)}.${input.expiresAt.toString(36)}.${signature}`
}

export interface ParsedExploreCandidate {
  ordinal: number
  nonce: number
  expiresAt: number
}

export const parseExploreCandidateId = (candidateId: string): ParsedExploreCandidate | null => {
  const [ordinal, nonce, expiresAt] = candidateId.split('.')
  if (!ordinal || !nonce || !expiresAt) return null
  const ordinalValue = Number.parseInt(ordinal, 36)
  const nonceValue = Number.parseInt(nonce, 36)
  const expiresValue = Number.parseInt(expiresAt, 36)
  if (!Number.isSafeInteger(ordinalValue) || !Number.isSafeInteger(nonceValue) || !Number.isSafeInteger(expiresValue)) {
    return null
  }
  return { ordinal: ordinalValue, nonce: nonceValue, expiresAt: expiresValue }
}

export const verifyExploreCandidateId = (
  candidateId: string,
  key: CellKey,
  input: { universeId: string; region: number; anchorOrdinal: number }
): ParsedExploreCandidate | null => {
  const parsed = parseExploreCandidateId(candidateId)
  if (!parsed) return null
  const expected = exploreCandidateId(key, {
    universeId: input.universeId,
    region: input.region,
    anchorOrdinal: input.anchorOrdinal,
    ordinal: parsed.ordinal,
    nonce: parsed.nonce,
    expiresAt: parsed.expiresAt
  })
  return expected === candidateId ? parsed : null
}

export const sampleExploreCandidates = (input: ExploreCandidateInput): ExploreCandidate[] => {
  const now = input.now ?? Date.now()
  const expiresAt = now + EXPLORE_TTL_MS
  const anchorOrdinal = systemOrdinal(input.anchor.system)
  const anchorPosition = systemPosition(input.anchor.system, input.catalogKey, input.universeId, input.region)
  const anchorCell = cellOfOrdinal(anchorOrdinal, input.catalogKey)
  const maxDistanceLy = Math.min(EXPLORE_MAX_LY, input.maxDistanceLy ?? EXPLORE_MAX_LY)
  const radiusCells = Math.ceil(maxDistanceLy / STAR_CELL_LY)
  const found: ExploreCandidate[] = []

  for (let dx = -radiusCells; dx <= radiusCells; dx += 1) {
    for (let dy = -radiusCells; dy <= radiusCells; dy += 1) {
      for (let dz = -radiusCells; dz <= radiusCells; dz += 1) {
        const cell = { cx: anchorCell.cx + dx, cy: anchorCell.cy + dy, cz: anchorCell.cz + dz }
        if (!isValidStarCell(cell)) continue
        const ordinal = ordinalOfCell(cell, input.catalogKey)
        if (ordinal <= 0 || ordinal >= 0xffffffff) continue
        if (ordinal === anchorOrdinal) continue
        const system = systemFromOrdinal(ordinal)
        const catalogKey = catalogKeyOf(input.region, system)
        if (input.visited.has(catalogKey)) continue
        const position = systemPosition(system, input.catalogKey, input.universeId, input.region)
        const distanceLy = Math.hypot(
          position.x - anchorPosition.x,
          position.y - anchorPosition.y,
          position.z - anchorPosition.z
        )
        if (distanceLy < EXPLORE_MIN_LY || distanceLy > maxDistanceLy) continue
        const preview = starPreviewOf(ordinal)
        if (input.allowedStarClasses && !input.allowedStarClasses.includes(preview.starClass)) continue
        found.push({
          candidateId: exploreCandidateId(input.catalogKey, {
            universeId: input.universeId,
            region: input.region,
            anchorOrdinal,
            ordinal,
            nonce: input.nonce,
            expiresAt
          }),
          catalogKey,
          system,
          position,
          distanceLy,
          starClass: preview.starClass,
          planetCount: preview.planetCount
        })
      }
    }
  }

  found.sort((a, b) => a.distanceLy - b.distanceLy || (a.system < b.system ? -1 : 1))
  if (found.length <= 3) return found
  const take = 3 + ((input.nonce >>> 0) % 3)
  const offset = found.length > take ? (input.nonce >>> 0) % found.length : 0
  return [...found.slice(offset), ...found.slice(0, offset)].slice(0, take)
}

export const exploreSystemCoordinate = (universeId: string, region: number, system: bigint): SiteCoordinate => ({
  universeId,
  region,
  galaxy: FIXED_GALAXY,
  system,
  planet: 0,
  satellite: 0
})
