/**
 * 联机会话的公共类型。
 *
 * 单独抽出是为了让 SessionRegistry / CommandQueue / BroadcastService 等模块
 * 依赖类型而不是 Room 本体，避免循环依赖。
 */
import type { Locale } from '@/locales'
import type { EngineEvent } from '@/core/types'
import type { PatchState, ServerMessage } from '@/core/protocol'

/** 与具体 WebSocket 实现解耦的连接抽象 */
export interface ClientConnection {
  send(message: ServerMessage): void
  close(reason?: string): void
}

export interface Session {
  playerId: string
  locale: Locale
  connection: ClientConnection
  /** 当前连接使用的设备 ID（账号管理 / 解绑判断） */
  deviceId?: string
  patchState: PatchState
  events: EngineEvent[]
  /** 当前秒剩余可派发命令数（简单限流） */
  commandBudget: number
  budgetResetAt: number
  /** 主菜单/登录页暂停接收增量补丁，恢复时改发全量快照 */
  paused: boolean
  /** 当前打开的建筑；只为它下发槽位 progress */
  focusBuildingId?: string
}
