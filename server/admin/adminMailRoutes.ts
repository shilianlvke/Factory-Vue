/**
 * 后台「邮件」模块接口
 *
 * 只做四件事：读配置与状态、保存配置、测试发信、验证连接。
 * 密码永远不回显；写入留空表示保持原值。
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { normalizeEmail } from '../accounts'
import type { MailService } from '../mail/mailService'

export interface MailRouteDeps {
  mail: MailService
  /** 写审计：type + detail */
  audit: (type: string, detail?: string) => void
  json: (res: ServerResponse, status: number, payload: unknown) => void
  readBody: (req: IncomingMessage) => Promise<unknown>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const errorPayload = (mail: MailService, error: string, extras: Record<string, unknown> = {}) => ({
  ok: false,
  error,
  message: mail.errorText(error),
  ...extras
})

export const handleMailRoute = async (
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  method: string,
  deps: MailRouteDeps
): Promise<boolean> => {
  const { mail, json } = deps

  if (url.pathname === '/api/mail' && method === 'GET') {
    json(res, 200, {
      ok: true,
      config: mail.view(),
      status: mail.status(),
      logs: mail.recentLogs(50),
      fields: mail.fields()
    })
    return true
  }

  if (url.pathname === '/api/mail' && method === 'PUT') {
    let body: unknown
    try {
      body = await deps.readBody(req)
    } catch (error) {
      json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
      return true
    }
    const source = isRecord(body) && isRecord(body.config) ? body.config : body
    if (!isRecord(source)) {
      json(res, 400, { ok: false, error: 'invalid_body' })
      return true
    }
    // 先做「非空但非法」的显式报错：静默收敛成空值会让管理员以为保存成功
    const before = mail.view()
    const next = mail.config.update(source as Record<string, unknown> & { clearPassword?: boolean })
    if (typeof source.host === 'string' && source.host.trim() && !next.host) {
      json(res, 400, { ok: false, error: 'invalid_host', message: 'SMTP 主机格式不正确' })
      return true
    }
    if (typeof source.fromAddress === 'string' && source.fromAddress.trim() && !next.fromAddress) {
      json(res, 400, { ok: false, error: 'invalid_from_address', message: '发件邮箱格式不正确' })
      return true
    }
    if (typeof source.replyTo === 'string' && source.replyTo.trim() && !next.replyTo) {
      json(res, 400, { ok: false, error: 'invalid_reply_to', message: '回复地址格式不正确' })
      return true
    }
    const after = mail.view()
    const changed = Object.keys(after).filter(
      key => JSON.stringify(before[key as keyof typeof before]) !== JSON.stringify(after[key as keyof typeof after])
    )
    deps.audit(
      'admin.mail_config',
      `changed=${changed.join(',') || 'none'}；enabled=${next.enabled ? 'on' : 'off'}；host=${next.host || '-'}`
    )
    json(res, 200, { ok: true, config: after, status: mail.status(), changed })
    return true
  }

  if (url.pathname === '/api/mail/test' && method === 'POST') {
    let body: unknown
    try {
      body = await deps.readBody(req)
    } catch (error) {
      json(res, 400, { ok: false, error: error instanceof Error ? error.message : 'invalid_body' })
      return true
    }
    const raw = isRecord(body) && typeof body.to === 'string' ? body.to : ''
    const to = normalizeEmail(raw)
    if (!to) {
      json(res, 400, { ok: false, error: 'invalid_email', message: '收件邮箱格式不正确' })
      return true
    }
    const result = await mail.sendTest(to)
    deps.audit('admin.mail_test', `to=${to.replace(/^(.).*(@.*)$/, '$1***$2')}；ok=${result.ok}`)
    if (!result.ok) {
      json(res, result.error === 'rate_limited' ? 429 : 400, {
        ...errorPayload(mail, result.error, {
          ...(result.detail ? { detail: result.detail } : {}),
          ...(result.retryAfterSec ? { retryAfterSec: result.retryAfterSec } : {})
        }),
        status: mail.status()
      })
      return true
    }
    json(res, 200, { ok: true, status: mail.status() })
    return true
  }

  if (url.pathname === '/api/mail/verify' && method === 'POST') {
    const result = await mail.verifyConnection()
    deps.audit('admin.mail_verify', `ok=${result.ok}`)
    if (!result.ok) {
      json(res, result.error === 'rate_limited' ? 429 : 400, {
        ...errorPayload(mail, result.error, result.detail ? { detail: result.detail } : {}),
        status: mail.status()
      })
      return true
    }
    json(res, 200, { ok: true, status: mail.status() })
    return true
  }

  return false
}
