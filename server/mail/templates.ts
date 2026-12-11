/**
 * 邮件模板
 *
 * 只做纯文本 + 内联样式 HTML：邮件客户端对 <style> 支持参差，
 * 所有用户输入必须先转义，避免把邮箱/呼号拼进正文时引入注入。
 */
import type { Locale } from '@/locales'

export type MailTemplateKind = 'code' | 'password_changed' | 'email_changed'

export type MailCodePurpose = 'register' | 'reset' | 'bind' | 'change'

export interface RenderedMail {
  subject: string
  text: string
  html: string
}

const BRAND = 'Factory Vue'
const SITE_LABEL = '联机控制台'

export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

/** 收件人掩码：a***@qq.com；日志与后台只出现掩码 */
export const maskEmail = (email: string): string => {
  const at = email.indexOf('@')
  if (at <= 0) return '***'
  const name = email.slice(0, at)
  const domain = email.slice(at)
  const head = name.slice(0, 1)
  return `${head}***${domain}`
}

const formatTime = (timestamp: number, locale: Locale): string => {
  const date = new Date(timestamp)
  try {
    return new Intl.DateTimeFormat(locale === 'en-US' ? 'en-US' : 'zh-CN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Shanghai'
    }).format(date)
  } catch {
    return date.toISOString()
  }
}

const purposeLabel = (purpose: MailCodePurpose, locale: Locale): string => {
  const zh: Record<MailCodePurpose, string> = {
    register: '注册账号',
    reset: '重置密码',
    bind: '验证邮箱',
    change: '更换邮箱'
  }
  const en: Record<MailCodePurpose, string> = {
    register: 'account registration',
    reset: 'password reset',
    bind: 'email verification',
    change: 'email change'
  }
  return locale === 'en-US' ? en[purpose] : zh[purpose]
}

const wrapHtml = (title: string, body: string, footer: string): string => `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px;background:#f2f4f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif;color:#1f2430;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e3e7ee;border-radius:14px;overflow:hidden;">
    <tr><td style="padding:22px 26px;border-bottom:1px solid #eef1f6;background:#0f1524;color:#e8eefc;">
      <div style="font-size:12px;letter-spacing:3px;color:#8fa4c8;">${escapeHtml(BRAND.toUpperCase())}</div>
      <div style="font-size:13px;margin-top:4px;color:#c9d6ee;">${escapeHtml(SITE_LABEL)}</div>
    </td></tr>
    <tr><td style="padding:26px;">
      <h1 style="margin:0 0 14px;font-size:19px;line-height:1.4;color:#111827;">${escapeHtml(title)}</h1>
      ${body}
    </td></tr>
    <tr><td style="padding:16px 26px;border-top:1px solid #eef1f6;background:#fafbfd;color:#7b8494;font-size:12px;line-height:1.7;">
      ${footer}
    </td></tr>
  </table>
</body></html>`

const codeCell = (code: string): string =>
  `<div style="margin:18px 0;padding:16px 20px;border:1px dashed #c8d2e4;border-radius:10px;background:#f7f9fd;text-align:center;">
    <div style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:30px;letter-spacing:8px;font-weight:700;color:#16233d;">${escapeHtml(code)}</div>
  </div>`

export const renderCodeMail = (input: {
  code: string
  purpose: MailCodePurpose
  expiresMinutes: number
  locale: Locale
}): RenderedMail => {
  const { code, purpose, expiresMinutes, locale } = input
  const zh = locale !== 'en-US'
  const action = purposeLabel(purpose, locale)
  const subject = zh
    ? `【${BRAND}】${action}验证码 ${code}`
    : `[${BRAND}] ${action} code ${code}`
  const title = zh ? `${action}验证码` : `Your ${action} code`
  const intro = zh
    ? `你正在${action}。请在页面中输入下面的 6 位验证码，${expiresMinutes} 分钟内有效。`
    : `You are ${action}. Enter the 6-digit code below within ${expiresMinutes} minutes.`
  const ignore = zh
    ? '如果不是你本人操作，请忽略这封邮件，不要向任何人转发验证码。'
    : 'If this was not you, ignore this email and never share the code with anyone.'
  const body = `<p style="margin:0 0 6px;font-size:14px;line-height:1.8;color:#3b4354;">${escapeHtml(intro)}</p>
    ${codeCell(code)}
    <p style="margin:0;font-size:13px;line-height:1.8;color:#7b8494;">${escapeHtml(ignore)}</p>`
  const text = `${title}\n\n${intro}\n\n${code}\n\n${ignore}\n\n— ${BRAND} ${SITE_LABEL}`
  return {
    subject,
    text,
    html: wrapHtml(
      title,
      body,
      zh ? `本邮件由系统自动发送，请勿直接回复。<br>${escapeHtml(BRAND)} · ${escapeHtml(SITE_LABEL)}` : `Automated message, please do not reply.<br>${escapeHtml(BRAND)} · ${SITE_LABEL}`
    )
  }
}

export const renderPasswordChangedMail = (input: {
  name: string
  at: number
  locale: Locale
}): RenderedMail => {
  const zh = input.locale !== 'en-US'
  const subject = zh ? `【${BRAND}】账号密码已重置` : `[${BRAND}] Your password was reset`
  const title = zh ? '账号密码已重置' : 'Your password was reset'
  const bodyText = zh
    ? `${input.name}，你的账号密码已于 ${formatTime(input.at, input.locale)} 重置，其它设备上的登录已全部失效。`
    : `${input.name}, your password was reset at ${formatTime(input.at, input.locale)}. All other sessions have been signed out.`
  const warn = zh
    ? '如果这不是你本人操作，请立即使用「忘记密码」重新设置，并检查邮箱安全。'
    : 'If this was not you, reset your password immediately and review your mailbox security.'
  const html = `<p style="margin:0 0 10px;font-size:14px;line-height:1.8;color:#3b4354;">${escapeHtml(bodyText)}</p>
    <p style="margin:0;font-size:13px;line-height:1.8;color:#b23b3b;">${escapeHtml(warn)}</p>`
  return {
    subject,
    text: `${title}\n\n${bodyText}\n\n${warn}`,
    html: wrapHtml(title, html, zh ? `${escapeHtml(BRAND)} · ${escapeHtml(SITE_LABEL)}` : `${BRAND} · ${SITE_LABEL}`)
  }
}

export const renderEmailChangedMail = (input: {
  name: string
  oldEmail: string
  newEmailMasked: string
  at: number
  locale: Locale
}): RenderedMail => {
  const zh = input.locale !== 'en-US'
  const subject = zh ? `【${BRAND}】账号邮箱已变更` : `[${BRAND}] Your account email was changed`
  const title = zh ? '账号邮箱已变更' : 'Your account email was changed'
  const bodyText = zh
    ? `${input.name}，你的账号邮箱已于 ${formatTime(input.at, input.locale)} 从 ${maskEmail(input.oldEmail)} 变更为 ${input.newEmailMasked}。`
    : `${input.name}, your account email was changed at ${formatTime(input.at, input.locale)} to ${input.newEmailMasked}.`
  const warn = zh
    ? '此后密码找回将发送到新邮箱。如果这不是你本人操作，请立即联系服务器管理员冻结账号。'
    : 'Password recovery will now use the new address. If this was not you, contact the server administrator immediately.'
  const html = `<p style="margin:0 0 10px;font-size:14px;line-height:1.8;color:#3b4354;">${escapeHtml(bodyText)}</p>
    <p style="margin:0;font-size:13px;line-height:1.8;color:#b23b3b;">${escapeHtml(warn)}</p>`
  return {
    subject,
    text: `${title}\n\n${bodyText}\n\n${warn}`,
    html: wrapHtml(title, html, zh ? `${escapeHtml(BRAND)} · ${escapeHtml(SITE_LABEL)}` : `${BRAND} · ${SITE_LABEL}`)
  }
}
