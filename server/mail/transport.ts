/**
 * SMTP 传输层
 *
 * 只暴露两个动作：`verify`（连接 + 认证）与 `send`（投递一封信）。
 * 错误统一收敛成可读分类，后台据此给出排查建议。
 */
import nodemailer from 'nodemailer'
import type { MailConfig } from './mailConfig'

export type MailFailureKind =
  | 'not_configured'
  | 'connect_failed'
  | 'auth_failed'
  | 'sender_rejected'
  | 'recipient_rejected'
  | 'timeout'
  | 'unknown'

export interface MailFailure {
  ok: false
  error: MailFailureKind
  detail?: string
}

export interface MailSuccess {
  ok: true
  messageId?: string
}

export type MailResult = MailSuccess | MailFailure

export interface OutgoingMail {
  to: string
  subject: string
  text: string
  html: string
  replyTo?: string
}

const failure = (error: MailFailureKind, detail?: string): MailFailure => ({ ok: false, error, detail })

/** 从 nodemailer / 底层 socket 错误里提取可读分类 */
export const classifyMailError = (cause: unknown): MailFailure => {
  const error = (cause ?? {}) as {
    code?: unknown
    responseCode?: unknown
    command?: unknown
    message?: unknown
  }
  const code = typeof error.code === 'string' ? error.code : ''
  const response = typeof error.responseCode === 'number' ? error.responseCode : 0
  const command = typeof error.command === 'string' ? error.command.toUpperCase() : ''
  const detail = typeof error.message === 'string' ? error.message.slice(0, 300) : undefined

  if (code === 'EAUTH' || response === 535 || response === 534 || response === 530) {
    return failure('auth_failed', detail)
  }
  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT' || /timeout/i.test(detail ?? '')) {
    return failure('timeout', detail)
  }
  if (
    code === 'ECONNECTION' ||
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    code === 'EDNS' ||
    code === 'ESOCKET'
  ) {
    return failure('connect_failed', detail)
  }
  if (code === 'EENVELOPE' || response === 550 || response === 553 || response === 554) {
    return command.includes('RCPT') ? failure('recipient_rejected', detail) : failure('sender_rejected', detail)
  }
  return failure('unknown', detail)
}

const createTransport = (config: MailConfig) =>
  nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure === 'tls',
    requireTLS: config.secure === 'starttls',
    auth: config.user ? { user: config.user, pass: config.password } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    pool: false,
    tls: {
      servername: config.host,
      rejectUnauthorized: true
    }
  })

export const verifyMailTransport = async (config: MailConfig): Promise<MailResult> => {
  if (!config.host || !config.fromAddress) return failure('not_configured', '缺少 SMTP 主机或发件邮箱')
  try {
    await createTransport(config).verify()
    return { ok: true }
  } catch (error) {
    return classifyMailError(error)
  }
}

export const sendMailMessage = async (config: MailConfig, message: OutgoingMail): Promise<MailResult> => {
  if (!config.host || !config.fromAddress) return failure('not_configured', '缺少 SMTP 主机或发件邮箱')
  const transport = createTransport(config)
  try {
    const info = await transport.sendMail({
      from: { name: config.fromName || 'Factory Vue', address: config.fromAddress },
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      ...(config.replyTo || message.replyTo ? { replyTo: message.replyTo || config.replyTo } : {})
    })
    return { ok: true, messageId: typeof info.messageId === 'string' ? info.messageId : undefined }
  } catch (error) {
    return classifyMailError(error)
  } finally {
    transport.close()
  }
}

/** 后台与日志里展示用的中文说明 */
export const MAIL_ERROR_TEXT: Record<MailFailureKind, string> = {
  not_configured: '未配置 SMTP 主机或发件邮箱',
  connect_failed: '无法连接 SMTP 服务器，检查主机、端口与网络',
  auth_failed: '认证失败：QQ/163 请使用授权码，并确认用户名与发件邮箱一致',
  sender_rejected: '发件人被拒绝：确认发件邮箱与账号同域，且域名 SPF 未拦截',
  recipient_rejected: '收件人被拒绝：检查收件地址是否存在或是否被服务商屏蔽',
  timeout: '连接超时：检查端口是否被防火墙拦截',
  unknown: '发送失败，查看详情定位原因'
}
