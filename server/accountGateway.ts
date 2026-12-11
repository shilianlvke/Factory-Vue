/**
 * 登录后的账号管理请求：资料、密码、解绑、注销、全部下线。
 *
 * 与 Room 解耦，便于单独测试；世界数据删除通过 host.removePlayerData 完成。
 */
import type { AccountRequestMessage, AccountResultMessage } from '@/core/protocol'
import type { AccountService } from './accounts'
import type { ServerState } from './state'
import type { SessionRegistry } from './sessionRegistry'

export interface AccountGatewayHost {
  readonly state: ServerState
  readonly accounts: AccountService
  readonly sessions: SessionRegistry
  isTicking(): boolean
  markDirty(): void
  broadcast(now: number): void
  persistNow(): boolean
  removePlayerData(playerId: string): void
}

export class AccountGateway {
  private readonly host: AccountGatewayHost

  constructor(host: AccountGatewayHost) {
    this.host = host
  }

  /**
   * 处理登录后的账号管理请求。
   *
   * @returns `disconnect` 为 true 时，调用方在发送结果后关闭连接（解绑当前设备 / 注销）。
   */
  handle(playerId: string, request: AccountRequestMessage): { result: AccountResultMessage; disconnect: boolean } {
    const account = this.host.state.accounts[playerId]
    const session = this.host.sessions.get(playerId)
    if (!account || !session) {
      return {
        result: { t: 'account', requestId: request.requestId, action: request.action, ok: false, error: 'not_found' },
        disconnect: false
      }
    }
    const currentDeviceId = session.deviceId

    const respond = (
      result: Omit<AccountResultMessage, 't' | 'action' | 'requestId'>
    ): { result: AccountResultMessage; disconnect: boolean } => ({
      result: { t: 'account', requestId: request.requestId, action: request.action, ...result },
      disconnect: false
    })

    switch (request.action) {
      case 'get':
        return respond({ ok: true, account: this.host.accounts.summary(account, currentDeviceId) })

      case 'profile': {
        const updated = this.host.accounts.updateProfile(
          account.id,
          {
            nickname: request.nickname,
            email: request.email,
            bio: request.bio,
            avatarUrl: request.avatarUrl,
            displayName: request.displayName,
            faction: request.faction,
            homeworld: request.homeworld
          },
          currentDeviceId
        )
        if (!updated.ok) return respond({ ok: false, error: updated.error })
        // 昵称 / 头像会进入公开玩家档案，立即广播
        this.host.markDirty()
        if (!this.host.isTicking()) this.host.broadcast(Date.now())
        this.host.persistNow()
        return respond({ ok: true, account: updated.account, message: '资料已更新' })
      }

      case 'password': {
        const updated = this.host.accounts.changePassword(
          account.id,
          request.current ?? '',
          request.next ?? '',
          currentDeviceId
        )
        if (!updated.ok) return respond({ ok: false, error: updated.error })
        this.host.persistNow()
        return respond({ ok: true, account: updated.account, message: '密码已更新' })
      }

      case 'logout_all': {
        const updated = this.host.accounts.revokeOtherTokens(account.id, request.password ?? '', currentDeviceId)
        if (!updated.ok) return respond({ ok: false, error: updated.error })
        this.host.persistNow()
        return respond({ ok: true, account: updated.account, message: '其他设备已全部下线' })
      }

      case 'unbind': {
        const target = request.deviceId || currentDeviceId
        if (!target) return respond({ ok: false, error: 'device_not_found' })
        const updated = this.host.accounts.unbindDevice(account.id, target, request.password ?? '', {}, currentDeviceId)
        if (!updated.ok) return respond({ ok: false, error: updated.error })
        const disconnect = target === currentDeviceId
        if (!disconnect && session.deviceId === target) {
          this.host.sessions.delete(playerId)
          session.connection.close('device_unbound')
        }
        this.host.persistNow()
        return {
          result: {
            t: 'account',
            requestId: request.requestId,
            action: request.action,
            ok: true,
            account: updated.account,
            message: disconnect ? '已解绑当前设备，连接即将关闭' : '设备已解绑'
          },
          disconnect
        }
      }

      case 'delete': {
        const removed = this.host.accounts.deleteAccount(account.id, request.password ?? '')
        if (!removed.ok) return respond({ ok: false, error: removed.error })
        this.host.sessions.delete(playerId)
        this.host.removePlayerData(playerId)
        this.host.persistNow()
        this.host.broadcast(Date.now())
        return {
          result: {
            t: 'account',
            requestId: request.requestId,
            action: request.action,
            ok: true,
            message: '账号与在线存档已删除'
          },
          disconnect: true
        }
      }

      default:
        return respond({ ok: false, error: 'not_found' })
    }
  }
}
