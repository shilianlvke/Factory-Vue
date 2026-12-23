/**
 * 登录后的账号管理请求：资料、密码、注销、退出登录。
 *
 * 与 Room 解耦，便于单独测试；世界数据删除通过 host.removePlayerData 完成。
 */
import type { AccountRequestMessage, AccountResultMessage } from '@/core/protocol'
import type { AccountService } from './accounts'
import { normalizeEmail } from './accounts'
import type { ServerState } from './state'
import type { SessionRegistry } from './sessionRegistry'
import type { MailService } from './mail/mailService'

export interface AccountGatewayHost {
  readonly state: ServerState
  readonly accounts: AccountService
  readonly sessions: SessionRegistry
  readonly mail: MailService | null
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
   * @returns `disconnect` 为 true 时，调用方在发送结果后关闭连接（退出登录 / 注销）。
   */
  async handle(
    playerId: string,
    request: AccountRequestMessage
  ): Promise<{ result: AccountResultMessage; disconnect: boolean }> {
    const account = this.host.state.accounts[playerId]
    const session = this.host.sessions.get(playerId)
    if (!account || !session) {
      return {
        result: { t: 'account', requestId: request.requestId, action: request.action, ok: false, error: 'not_found' },
        disconnect: false
      }
    }
    const respond = (
      result: Omit<AccountResultMessage, 't' | 'action' | 'requestId'>
    ): { result: AccountResultMessage; disconnect: boolean } => ({
      result: { t: 'account', requestId: request.requestId, action: request.action, ...result },
      disconnect: false
    })

    switch (request.action) {
      case 'email_code':
      case 'email':
        return this.handleEmailAction(account.id, request, respond)
      default:
        break
    }

    switch (request.action) {
      case 'get':
        return respond({ ok: true, account: this.host.accounts.summary(account) })

      case 'profile': {
        const updated = this.host.accounts.updateProfile(account.id, {
          nickname: request.nickname,
          email: request.email,
          bio: request.bio,
          avatarUrl: request.avatarUrl,
          displayName: request.displayName,
          faction: request.faction,
          homeworld: request.homeworld
        })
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
          await this.host.accounts.credentialsFor(account)
        )
        if (!updated.ok) return respond({ ok: false, error: updated.error })
        this.host.persistNow()
        return respond({ ok: true, account: updated.account, message: '密码已更新' })
      }

      case 'logout': {
        const updated = this.host.accounts.revokeSession(
          account.id,
          request.password ?? '',
          await this.host.accounts.credentialsFor(account)
        )
        if (!updated.ok) return respond({ ok: false, error: updated.error })
        this.host.sessions.delete(playerId)
        this.host.persistNow()
        return {
          result: {
            t: 'account',
            requestId: request.requestId,
            action: request.action,
            ok: true,
            message: '已退出登录'
          },
          disconnect: true
        }
      }

      case 'delete': {
        const removed = this.host.accounts.deleteAccount(
          account.id,
          request.password ?? '',
          await this.host.accounts.credentialsFor(account)
        )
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

  /** 账号页的「补验 / 换绑」：发码需要真实投递，因此单独走异步分支 */
  private async handleEmailAction(
    accountId: string,
    request: AccountRequestMessage,
    respond: (result: Omit<AccountResultMessage, 't' | 'action' | 'requestId'>) => {
      result: AccountResultMessage
      disconnect: boolean
    }
  ): Promise<{ result: AccountResultMessage; disconnect: boolean }> {
    const account = this.host.state.accounts[accountId]
    if (!account) return respond({ ok: false, error: 'not_found' })
    const email = normalizeEmail(request.email)
    if (!email) return respond({ ok: false, error: 'email_invalid' })

    if (request.action === 'email_code') {
      const mail = this.host.mail
      if (!mail) return respond({ ok: false, error: 'email_verification_unavailable' })
      const owner = this.host.accounts.findByEmail(email)
      if (owner && owner.id !== account.id) return respond({ ok: false, error: 'email_taken' })
      const delivered = await mail.requestAccountCode({
        accountId: account.id,
        email,
        currentEmail: account.email,
        locale: account.locale
      })
      if (!delivered.ok) return respond({ ok: false, error: delivered.error })
      return respond({
        ok: true,
        message: `验证码已发送至 ${delivered.maskedEmail}`,
        emailDelivery: {
          maskedEmail: delivered.maskedEmail,
          cooldownSec: delivered.cooldownSec,
          expiresInSec: delivered.expiresInSec
        }
      })
    }

    const updated = await this.host.accounts.changeEmail(accountId, email, request.code ?? '')
    if (!updated.ok) return respond({ ok: false, error: updated.error })
    this.host.markDirty()
    this.host.persistNow()
    return respond({ ok: true, account: updated.account, message: '邮箱已更新' })
  }
}
