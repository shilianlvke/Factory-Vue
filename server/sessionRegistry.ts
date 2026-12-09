/**
 * 会话注册表：连接、事件缓冲、暂停/焦点状态与设备级断开。
 *
 * 只负责「谁在线」与会话内缓冲，不构建快照/补丁（那是 BroadcastService）。
 */
import type { EngineEvent } from '@/core/types'
import type { Session } from './session'

export class SessionRegistry {
  private readonly sessions = new Map<string, Session>()
  private readonly maxEvents: number

  constructor(maxEvents = 200) {
    this.maxEvents = Math.max(1, Math.floor(maxEvents))
  }

  get size(): number {
    return this.sessions.size
  }

  get(playerId: string): Session | undefined {
    return this.sessions.get(playerId)
  }

  has(playerId: string): boolean {
    return this.sessions.has(playerId)
  }

  set(session: Session): void {
    this.sessions.set(session.playerId, session)
  }

  delete(playerId: string): boolean {
    return this.sessions.delete(playerId)
  }

  keys(): string[] {
    return [...this.sessions.keys()]
  }

  values(): Session[] {
    return [...this.sessions.values()]
  }

  entries(): Array<[string, Session]> {
    return [...this.sessions.entries()]
  }

  /** 把事件投递到玩家会话；超出上限时丢弃最旧的事件 */
  pushEvent(playerId: string, event: EngineEvent): void {
    const session = this.sessions.get(playerId)
    if (!session) return
    session.events.push(event)
    const overflow = session.events.length - this.maxEvents
    if (overflow > 0) session.events.splice(0, overflow)
  }

  /** 取走并清空会话事件 */
  takeEvents(session: Session): EngineEvent[] {
    return session.events.splice(0, session.events.length)
  }

  clearEvents(playerId: string): void {
    const session = this.sessions.get(playerId)
    if (session) session.events.length = 0
  }

  /** 踢下线；返回是否真的断开了会话 */
  close(playerId: string, reason: string): boolean {
    const session = this.sessions.get(playerId)
    if (!session) return false
    this.sessions.delete(playerId)
    session.connection.close(reason)
    return true
  }

  /**
   * 断开指定设备上的会话。
   *
   * v4 起同一台设备可以登录多个账号；设备上限替换/解绑只应影响当前账号，
   * 因此可选 `accountId` 过滤，避免把同设备上的其它账号一起踢下线。
   */
  closeByDevice(deviceId: string, reason: string, accountId?: string): void {
    for (const [playerId, session] of this.sessions) {
      if (session.deviceId !== deviceId) continue
      if (accountId && playerId !== accountId) continue
      this.sessions.delete(playerId)
      session.connection.close(reason)
    }
  }

  /** 关闭所有会话（插件模拟哈希变化等全局事件） */
  closeAll(reason: string): void {
    for (const session of this.sessions.values()) session.connection.close(reason)
  }

  markPaused(playerId: string, paused: boolean): void {
    const session = this.sessions.get(playerId)
    if (session) session.paused = paused
  }

  setFocus(playerId: string, buildingId?: string): void {
    const session = this.sessions.get(playerId)
    if (!session) return
    session.focusBuildingId = buildingId && buildingId.length <= 128 ? buildingId : undefined
  }
}
