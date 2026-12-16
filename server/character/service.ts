/**
 * 在线角色删除：清掉账号在本宇宙的角色痕迹，账号本体与账号级模板保留。
 *
 * - 母星行星在坐标注册表里**释放归属**（可被后来者重新落户），不退休、不写墓表；
 * - 清空 `spawns[universeId]` 与账号级母星选择，下次进入指挥甲板会重新走开局候选；
 * - 市场挂单、邀请码等跨房间数据在这里逐项清理；
 * - 玩家分片、星球前哨记录与在线连接由调用方（Room / SaveAdminFacade）负责。
 */
import { formatAligned } from '@/core/coordinates'
import type { ServerState } from '../state'

export interface CharacterTraces {
  /** 被释放归属的母星地址；没有母星时为空数组。 */
  releasedPlanets: string[]
  /** 移除的市场挂单数量。 */
  orders: number
  /** 移除的邀请码数量。 */
  invites: number
}

/** 角色是否存在：有 spawn 或还有玩家存档都算。 */
export function hasCharacter(state: ServerState, accountId: string, universeId: string): boolean {
  const spawn = state.accounts[accountId]?.profile?.spawns?.[universeId]
  return Boolean(spawn) || Boolean(state.players[accountId])
}

export function clearCharacterTraces(
  state: ServerState,
  accountId: string,
  universeId: string
): CharacterTraces {
  const releasedPlanets: string[] = []
  const registry = state.coordinateRegistry
  if (registry) {
    const body = registry.findOwnedPlanet(universeId, accountId)
    if (body) {
      try {
        registry.releaseBodyOwner(body.coordinate, 'character_deleted')
        releasedPlanets.push(formatAligned(body.coordinate))
      } catch {
        // 归属已被其它流程改写时跳过；角色痕迹仍按下面步骤清理
      }
    }
  }

  const profile = state.accounts[accountId]?.profile
  if (profile?.spawns?.[universeId]) delete profile.spawns[universeId]
  // 母星选择属于账号级出生偏好，角色删除后一并归零，避免档案里留下已不存在的母星
  if (profile) delete profile.homeworld

  let orders = 0
  const market = state.globalMarket
  if (market?.orders?.length) {
    const before = market.orders.length
    market.orders = market.orders.filter(order => order.ownerId !== accountId)
    orders = before - market.orders.length
  }

  let invites = 0
  if (state.invites?.length) {
    const before = state.invites.length
    state.invites = state.invites.filter(record => record.inviterId !== accountId)
    invites = before - state.invites.length
  }

  // 星门归属按玩家 id 记录：角色删除后回到中立，避免出现没有主人的占领状态
  for (const gate of Object.values(state.gates ?? {})) {
    if (gate.owner !== accountId) continue
    gate.owner = 'neutral'
    gate.control = 0
    gate.blockaded = false
  }

  return { releasedPlanets, orders, invites }
}
