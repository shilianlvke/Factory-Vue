import { INFINITE_RESEARCH, TECHS } from '@/config/legacyGameConfig'
import type { TechDef } from '@/types/factory'

/**
 * 分支式科技树布局。
 *
 * 设计目标：
 * - 以依赖深度为纵向层级，每个节点只跟随一条“主前置”向下生长；
 * - 主前置取深度最大的一项，保证每条主线都只跨一层，避免长距离折线；
 * - 同层按深度优先序固定，再做 40 轮横坐标松弛，得到零交叉的树；
 * - 其余前置默认隐藏为支线，选中节点时再显示；
 * - 不依赖 Vue / Pinia，画布与节点组件只消费这里的结果。
 */

export const TECH_NODE_WIDTH = 150
export const TECH_NODE_HEIGHT = 40

const ROW_PITCH = TECH_NODE_HEIGHT + 8
const COL_GAP = 20
const BOARD_PADDING = 28
const CENTER_X = 600

export type TechBranchId = 'energy' | 'logistics' | 'materials' | 'engineering' | 'military' | 'space'

export const TECH_BRANCHES: Record<TechBranchId, { label: string; color: string; order: number }> = {
  energy: { label: '能源', color: '#f59e0b', order: 0 },
  logistics: { label: '物流', color: '#38bdf8', order: 1 },
  materials: { label: '材料', color: '#34d399', order: 2 },
  engineering: { label: '工程', color: '#a78bfa', order: 3 },
  military: { label: '军事', color: '#fb7185', order: 4 },
  space: { label: '航天', color: '#22d3ee', order: 5 }
}

const TECH_BRANCH: Record<string, TechBranchId> = {
  power: 'energy',
  automation: 'energy',
  mechanics: 'energy',
  assembly: 'energy',
  solarPower: 'energy',
  smeltingOptimization: 'energy',
  miningEfficiency: 'energy',
  logistics: 'logistics',
  logisticsTower: 'logistics',
  advancedLogistics: 'logistics',
  radarTech: 'logistics',
  steelSmelting: 'materials',
  chemical: 'materials',
  refining: 'materials',
  plasticTech: 'materials',
  sulfurTech: 'materials',
  advancedRefining: 'materials',
  ventValve: 'materials',
  batteryTech: 'materials',
  engineEngineering: 'engineering',
  advancedCircuit: 'engineering',
  processingUnit: 'engineering',
  modules: 'engineering',
  electricEngine: 'engineering',
  precision: 'engineering',
  productivityModule: 'engineering',
  advancedAssembly: 'engineering',
  speedModuleTech: 'engineering',
  shipWeapons: 'engineering',
  robotLogistics: 'engineering',
  basicMilitary: 'military',
  ballistics: 'military',
  armour: 'military',
  turretUpgrade: 'military',
  piercingAmmo: 'military',
  explosionTech: 'military',
  artillery: 'military',
  wallFortify: 'military',
  nuclear: 'space',
  kovarex: 'space',
  nuclearReprocessing: 'space',
  rocketTech: 'space',
  silo: 'space',
  infiniteResearch: 'space'
}

export function branchOfKey(key: string): TechBranchId {
  if (key.startsWith('infinite:')) return 'space'
  return TECH_BRANCH[key] ?? 'space'
}

export interface Point {
  x: number
  y: number
}

export interface TechNodePlacement {
  key: string
  tech: TechDef
  x: number
  y: number
  depth: number
  branch: TechBranchId
  primaryParent?: string
}

export interface InfiniteNodePlacement {
  key: string
  meta: (typeof INFINITE_RESEARCH)[number]
  x: number
  y: number
  depth: number
  branch: TechBranchId
}

interface LayoutNode {
  key: string
  tech?: TechDef
  meta?: (typeof INFINITE_RESEARCH)[number]
  depth: number
  branch: TechBranchId
  requires: string[]
  primaryParent?: string
}

// ---------------------------------------------------------------- 依赖关系

const NODE_BY_KEY = new Map<string, LayoutNode>()

for (const tech of TECHS) {
  NODE_BY_KEY.set(tech.id, {
    key: tech.id,
    tech,
    depth: 0,
    branch: branchOfKey(tech.id),
    requires: tech.requires.filter(required => tech.id !== required)
  })
}

for (const meta of INFINITE_RESEARCH) {
  const key = `infinite:${meta.id}`
  NODE_BY_KEY.set(key, {
    key,
    meta,
    depth: 0,
    branch: 'space',
    requires: ['infiniteResearch']
  })
}

function resolveDepth(node: LayoutNode, stack = new Set<string>()): number {
  if (node.depth > 0 || node.requires.length === 0) return node.depth
  if (stack.has(node.key)) return 0
  stack.add(node.key)
  let depth = 0
  for (const required of node.requires) {
    const parent = NODE_BY_KEY.get(required)
    if (!parent) continue
    depth = Math.max(depth, resolveDepth(parent, stack) + 1)
  }
  node.depth = depth
  return depth
}

for (const node of NODE_BY_KEY.values()) resolveDepth(node)

for (const node of NODE_BY_KEY.values()) {
  const parents = node.requires
    .map(key => NODE_BY_KEY.get(key))
    .filter((parent): parent is LayoutNode => Boolean(parent))
  if (!parents.length) continue
  // 取深度最大的前置作为主线父节点：这样主线永远只跨一层，天然不会穿过中间节点。
  parents.sort((a, b) => b.depth - a.depth || node.requires.indexOf(a.key) - node.requires.indexOf(b.key))
  node.primaryParent = parents[0]!.key
}

const CHILDREN = new Map<string, string[]>()
for (const node of NODE_BY_KEY.values()) CHILDREN.set(node.key, [])
for (const node of NODE_BY_KEY.values()) {
  if (node.primaryParent) CHILDREN.get(node.primaryParent)?.push(node.key)
}

const DFS_ORDER: string[] = []
const VISITED = new Set<string>()
function visit(key: string) {
  if (VISITED.has(key)) return
  const node = NODE_BY_KEY.get(key)
  if (!node) return
  VISITED.add(key)
  DFS_ORDER.push(key)
  for (const child of CHILDREN.get(key) ?? []) visit(child)
}
visit('power')
for (const tech of TECHS) visit(tech.id)
for (const meta of INFINITE_RESEARCH) visit(`infinite:${meta.id}`)

const ORDER_INDEX = new Map(DFS_ORDER.map((key, index) => [key, index]))

const MAX_DEPTH = Math.max(...Array.from(NODE_BY_KEY.values(), node => node.depth))
const RANKS: string[][] = Array.from({ length: MAX_DEPTH + 1 }, () => [])
for (const node of NODE_BY_KEY.values()) RANKS[node.depth]!.push(node.key)
for (const rank of RANKS) {
  rank.sort((a, b) => (ORDER_INDEX.get(a) ?? 0) - (ORDER_INDEX.get(b) ?? 0))
}

// ---------------------------------------------------------------- 横坐标

const X_BY_KEY = new Map<string, number>()

for (const rank of RANKS) {
  rank.forEach((key, index) => X_BY_KEY.set(key, index * (TECH_NODE_WIDTH + COL_GAP)))
}

for (let iteration = 0; iteration < 40; iteration += 1) {
  for (const rank of RANKS) {
    const desired = rank.map(key => {
      const children = CHILDREN.get(key) ?? []
      if (!children.length) return X_BY_KEY.get(key) ?? 0
      return children.reduce((sum, child) => sum + (X_BY_KEY.get(child) ?? 0), 0) / children.length
    })
    rank.forEach((key, index) => X_BY_KEY.set(key, desired[index]!))
    // 顺序固定，只做“向右推开”的间距约束，避免重心调整把兄弟节点换序。
    for (let index = 1; index < rank.length; index += 1) {
      const key = rank[index]!
      const previous = rank[index - 1]!
      X_BY_KEY.set(key, Math.max(X_BY_KEY.get(key) ?? 0, (X_BY_KEY.get(previous) ?? 0) + TECH_NODE_WIDTH + COL_GAP))
    }
    const middle = ((X_BY_KEY.get(rank[0]!) ?? 0) + (X_BY_KEY.get(rank[rank.length - 1]!) ?? 0)) / 2
    for (const key of rank) X_BY_KEY.set(key, (X_BY_KEY.get(key) ?? 0) + CENTER_X - middle)
  }
}

// 横向压缩：保持顺序与分支形态不变，把整棵树收进 1440 视口，节点仍保持 150px 可读宽度。
const COMPACT_X = 0.78
for (const [key, x] of X_BY_KEY) X_BY_KEY.set(key, CENTER_X + (x - CENTER_X) * COMPACT_X)
for (const rank of RANKS) {
  for (let index = 1; index < rank.length; index += 1) {
    const key = rank[index]!
    const previous = rank[index - 1]!
    X_BY_KEY.set(key, Math.max(X_BY_KEY.get(key) ?? 0, (X_BY_KEY.get(previous) ?? 0) + TECH_NODE_WIDTH + COL_GAP))
  }
}

const MIN_X = Math.min(...Array.from(X_BY_KEY.values(), x => x - TECH_NODE_WIDTH / 2))
for (const [key, x] of X_BY_KEY) X_BY_KEY.set(key, x + BOARD_PADDING - MIN_X)
function positionOf(key: string): Point {
  const node = NODE_BY_KEY.get(key)!
  return {
    x: (X_BY_KEY.get(key) ?? 0) - TECH_NODE_WIDTH / 2,
    y: BOARD_PADDING + node.depth * ROW_PITCH
  }
}

export const TECH_NODE_PLACEMENTS: TechNodePlacement[] = TECHS.map(tech => {
  const node = NODE_BY_KEY.get(tech.id)!
  const position = positionOf(tech.id)
  return {
    key: tech.id,
    tech,
    x: position.x,
    y: position.y,
    depth: node.depth,
    branch: node.branch,
    primaryParent: node.primaryParent
  }
})

export const INFINITE_NODE_PLACEMENTS: InfiniteNodePlacement[] = INFINITE_RESEARCH.map(meta => {
  const key = `infinite:${meta.id}`
  const node = NODE_BY_KEY.get(key)!
  const position = positionOf(key)
  return {
    key,
    meta,
    x: position.x,
    y: position.y,
    depth: node.depth,
    branch: 'space'
  }
})

export const TECH_NODE_POSITIONS = new Map<string, Point>([
  ...TECH_NODE_PLACEMENTS.map(node => [node.key, { x: node.x, y: node.y }] as const),
  ...INFINITE_NODE_PLACEMENTS.map(node => [node.key, { x: node.x, y: node.y }] as const)
])

export const TECH_BOARD_WIDTH = Math.max(...Array.from(X_BY_KEY.values(), x => x + TECH_NODE_WIDTH / 2)) + BOARD_PADDING
export const TECH_BOARD_HEIGHT = BOARD_PADDING * 2 + MAX_DEPTH * ROW_PITCH + TECH_NODE_HEIGHT

// ---------------------------------------------------------------- 连线

export interface TechEdgeSpec {
  id: string
  from: string
  to: string
  kind: 'tech' | 'infinite'
  primary: boolean
  branch: TechBranchId
  path: string
}

function curvePath(source: Point, target: Point): string {
  const startX = source.x + TECH_NODE_WIDTH / 2
  const startY = source.y + TECH_NODE_HEIGHT
  const endX = target.x + TECH_NODE_WIDTH / 2
  const endY = target.y
  const middleY = (startY + endY) / 2
  return `M ${startX} ${startY} C ${startX} ${middleY}, ${endX} ${middleY}, ${endX} ${endY}`
}

function buildEdges(): TechEdgeSpec[] {
  const edges: TechEdgeSpec[] = []
  for (const node of NODE_BY_KEY.values()) {
    for (const required of node.requires) {
      const parent = NODE_BY_KEY.get(required)
      if (!parent) continue
      const source = positionOf(parent.key)
      const target = positionOf(node.key)
      edges.push({
        id: `${parent.key}->${node.key}`,
        from: parent.key,
        to: node.key,
        kind: node.key.startsWith('infinite:') ? 'infinite' : 'tech',
        primary: node.primaryParent === parent.key,
        branch: node.branch,
        path: curvePath(source, target)
      })
    }
  }
  return edges
}

export const TECH_EDGES = buildEdges()
export const TECH_EDGE_MAP = new Map(TECH_EDGES.map(edge => [edge.id, edge]))

export type TechEdgeVisual =
  | 'idle'
  | 'dim'
  | 'hidden'
  | 'active'
  | 'done'
  | 'researching'
  | 'available'
  | 'infinite'
  | 'secondary'
