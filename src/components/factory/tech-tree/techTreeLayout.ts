import { INFINITE_RESEARCH, LAYER_PACKS, TECHS } from '@/config/factory/techs'
import type { MaterialId, TechDef, TechId } from '@/types/factory'

/**
 * 科技树几何布局。
 *
 * 只负责坐标与连线路径，不依赖 Vue / Pinia：
 * - 第 N 层占一列，列内按配置顺序自上而下排列；
 * - 无限研究单独占最右一列；
 * - 前置连线沿用“列间弧线 / 行间走廊”的走线方式，避免压住中间节点。
 */

export const TECH_LAYER_COUNT = 6
export const TECH_NODE_WIDTH = 184
export const TECH_NODE_HEIGHT = 58
/** 泳道底板比节点列左右各外扩的像素 */
export const TECH_LANE_INSET = 10

const ROW_GAP = 18
const COL_GAP = 76
const BOARD_PADDING = 10
const LANE_HEADER_HEIGHT = 52
const ROW_PITCH = TECH_NODE_HEIGHT + ROW_GAP
const COL_PITCH = TECH_NODE_WIDTH + COL_GAP

export interface Point {
  x: number
  y: number
}

export interface TechNodePlacement {
  key: TechId
  tech: TechDef
  x: number
  y: number
}

export interface InfiniteNodePlacement {
  key: string
  meta: (typeof INFINITE_RESEARCH)[number]
  x: number
  y: number
}

export interface TechLanePlacement {
  key: string
  label: string
  x: number
  count: number
  packs: MaterialId[]
  infinite: boolean
}

function packsOf(layer: number): MaterialId[] {
  return (LAYER_PACKS[layer] ?? []) as MaterialId[]
}

// ---------------------------------------------------------------- 节点位置

const nextRowByLayer = new Map<number, number>()

export const TECH_NODE_PLACEMENTS: TechNodePlacement[] = TECHS.map(tech => {
  const row = nextRowByLayer.get(tech.layer) ?? 0
  nextRowByLayer.set(tech.layer, row + 1)
  return {
    key: tech.id,
    tech,
    x: BOARD_PADDING + (tech.layer - 1) * COL_PITCH,
    y: BOARD_PADDING + LANE_HEADER_HEIGHT + row * ROW_PITCH
  }
})

export const INFINITE_NODE_PLACEMENTS: InfiniteNodePlacement[] = INFINITE_RESEARCH.map((meta, index) => ({
  key: `infinite:${meta.id}`,
  meta,
  x: BOARD_PADDING + TECH_LAYER_COUNT * COL_PITCH,
  y: BOARD_PADDING + LANE_HEADER_HEIGHT + index * ROW_PITCH
}))

const MAX_ROWS = Math.max(
  ...Array.from({ length: TECH_LAYER_COUNT }, (_, index) => TECHS.filter(tech => tech.layer === index + 1).length)
)

export const TECH_BOARD_WIDTH = BOARD_PADDING * 2 + TECH_LAYER_COUNT * COL_PITCH + TECH_NODE_WIDTH
export const TECH_BOARD_HEIGHT = BOARD_PADDING * 2 + LANE_HEADER_HEIGHT + (MAX_ROWS - 1) * ROW_PITCH + TECH_NODE_HEIGHT

export const TECH_LANES: TechLanePlacement[] = [
  ...Array.from({ length: TECH_LAYER_COUNT }, (_, index) => {
    const layer = index + 1
    return {
      key: `lane-${layer}`,
      label: `第 ${layer} 层`,
      x: BOARD_PADDING + index * COL_PITCH,
      count: TECHS.filter(tech => tech.layer === layer).length,
      packs: packsOf(layer),
      infinite: false
    }
  }),
  {
    key: 'lane-infinite',
    label: '无限研究',
    x: BOARD_PADDING + TECH_LAYER_COUNT * COL_PITCH,
    count: INFINITE_RESEARCH.length,
    packs: packsOf(TECH_LAYER_COUNT),
    infinite: true
  }
]

/** 节点中心坐标，供“定位到研究中节点”使用 */
export const TECH_NODE_POSITIONS = new Map<string, Point>([
  ...TECH_NODE_PLACEMENTS.map(node => [node.key, { x: node.x, y: node.y }] as const),
  ...INFINITE_NODE_PLACEMENTS.map(node => [node.key, { x: node.x, y: node.y }] as const)
])

// ---------------------------------------------------------------- 连线走线

function roundedPolyline(points: Point[], radius = 8): string {
  if (points.length < 2) return ''
  const first = points[0]!
  let d = `M ${first.x} ${first.y}`
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1]!
    const curr = points[i]!
    const next = points[i + 1]!
    const inX = curr.x - prev.x
    const inY = curr.y - prev.y
    const outX = next.x - curr.x
    const outY = next.y - curr.y
    const inLen = Math.hypot(inX, inY)
    const outLen = Math.hypot(outX, outY)
    if (inLen === 0 || outLen === 0) {
      d += ` L ${curr.x} ${curr.y}`
      continue
    }
    const r = Math.min(radius, inLen / 2, outLen / 2)
    const beforeX = curr.x - (inX / inLen) * r
    const beforeY = curr.y - (inY / inLen) * r
    const afterX = curr.x + (outX / outLen) * r
    const afterY = curr.y + (outY / outLen) * r
    d += ` L ${beforeX} ${beforeY} Q ${curr.x} ${curr.y} ${afterX} ${afterY}`
  }
  const last = points[points.length - 1]!
  d += ` L ${last.x} ${last.y}`
  return d
}

/**
 * 计算一条前置连线的路径。
 * @param a 起点节点左上角
 * @param b 终点节点左上角
 * @param order 同批连线的序号，用于错开并行走廊
 */
export function routeTechEdge(a: Point, b: Point, order: number): string {
  const colA = Math.round((a.x - BOARD_PADDING) / COL_PITCH)
  const colB = Math.round((b.x - BOARD_PADDING) / COL_PITCH)
  const rowA = Math.round((a.y - BOARD_PADDING - LANE_HEADER_HEIGHT) / ROW_PITCH)
  const rowB = Math.round((b.y - BOARD_PADDING - LANE_HEADER_HEIGHT) / ROW_PITCH)

  // 同列前置：相邻行用柔和弧线，跨多行走右侧空档，避免压住中间节点
  if (colA === colB) {
    const centerX = a.x + TECH_NODE_WIDTH / 2
    if (Math.abs(rowB - rowA) <= 1) {
      const startY = a.y + TECH_NODE_HEIGHT
      const endY = b.y
      const bow = TECH_NODE_WIDTH / 2 + 22
      return `M ${centerX} ${startY} C ${centerX + bow} ${startY + 10}, ${centerX + bow} ${endY - 10}, ${centerX} ${endY}`
    }
    const trackX = a.x + TECH_NODE_WIDTH + COL_GAP / 2 + ((order % 4) - 1.5) * 8
    const exitY = a.y + TECH_NODE_HEIGHT + ROW_GAP / 2
    const entryY = b.y - ROW_GAP / 2
    return roundedPolyline(
      [
        { x: centerX, y: a.y + TECH_NODE_HEIGHT },
        { x: centerX, y: exitY },
        { x: trackX, y: exitY },
        { x: trackX, y: entryY },
        { x: centerX, y: entryY },
        { x: centerX, y: b.y }
      ],
      6
    )
  }

  const xStart = a.x + TECH_NODE_WIDTH
  const yStart = a.y + TECH_NODE_HEIGHT / 2
  const xEnd = b.x
  const yEnd = b.y + TECH_NODE_HEIGHT / 2

  // 相邻列：贝塞尔控制在列间空档内
  if (colB - colA === 1) {
    const bend = Math.min(160, Math.max(44, (xEnd - xStart) * 0.42))
    return `M ${xStart} ${yStart} C ${xStart + bend} ${yStart}, ${xEnd - bend} ${yEnd}, ${xEnd} ${yEnd}`
  }

  // 跨列：沿目标行的行间走廊横穿中间列，避免连线被中间节点遮住
  const aboveY = b.y - ROW_GAP / 2
  const belowY = b.y + TECH_NODE_HEIGHT + ROW_GAP / 2
  let corridorBase = aboveY
  if (rowB <= 0) corridorBase = belowY
  else if (rowB >= MAX_ROWS - 1) corridorBase = aboveY
  else corridorBase = Math.abs(aboveY - yStart) <= Math.abs(belowY - yStart) ? aboveY : belowY

  const corridorY = corridorBase + ((order % 5) - 2) * 2
  const trackOffset = ((order % 4) - 1.5) * 8
  const xTurn = xStart + COL_GAP / 2 + trackOffset
  const xEntry = xEnd - COL_GAP / 2 + trackOffset

  return roundedPolyline(
    [
      { x: xStart, y: yStart },
      { x: xTurn, y: yStart },
      { x: xTurn, y: corridorY },
      { x: xEntry, y: corridorY },
      { x: xEntry, y: yEnd },
      { x: xEnd, y: yEnd }
    ],
    8
  )
}

// ---------------------------------------------------------------- 边集合

export interface TechEdgeSpec {
  id: string
  from: string
  to: string
  kind: 'tech' | 'infinite'
  path: string
}

interface RawEdge {
  id: string
  from: string
  to: string
  kind: 'tech' | 'infinite'
  source: Point
  target: Point
}

function buildRawEdges(): RawEdge[] {
  const placements = new Map<string, TechNodePlacement>(TECH_NODE_PLACEMENTS.map(node => [node.key, node]))
  const raw: RawEdge[] = []

  for (const node of TECH_NODE_PLACEMENTS) {
    for (const required of node.tech.requires) {
      const source = placements.get(required)
      if (!source) continue
      raw.push({
        id: `${required}->${node.tech.id}`,
        from: required,
        to: node.tech.id,
        kind: 'tech',
        source,
        target: node
      })
    }
  }

  const infiniteSource = placements.get('infiniteResearch')
  if (infiniteSource) {
    for (const node of INFINITE_NODE_PLACEMENTS) {
      raw.push({
        id: `infiniteResearch->${node.key}`,
        from: 'infiniteResearch',
        to: node.key,
        kind: 'infinite',
        source: infiniteSource,
        target: node
      })
    }
  }

  return raw
}

export const TECH_EDGES: TechEdgeSpec[] = buildRawEdges().map((edge, index) => ({
  id: edge.id,
  from: edge.from,
  to: edge.to,
  kind: edge.kind,
  path: routeTechEdge(edge.source, edge.target, index)
}))

export const TECH_EDGE_MAP = new Map(TECH_EDGES.map(edge => [edge.id, edge]))

export type TechEdgeVisual = 'idle' | 'dim' | 'active' | 'done' | 'researching' | 'available' | 'infinite'
