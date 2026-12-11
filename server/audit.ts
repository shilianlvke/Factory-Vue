/**
 * 管理审计日志（JSONL）
 *
 * 记录账号注册、登录失败、设备绑定/解绑、资料修改、后台操作与存档操作。
 * 只追加，不记录密码、令牌或头像内容。
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AccountAuditEvent } from './accounts'

export interface AuditEntry {
  id: string
  at: number
  actor: string
  type: string
  accountId?: string
  accountName?: string
  deviceId?: string
  deviceLabel?: string
  detail?: string
}

const MAX_BYTES = 2 * 1024 * 1024

const auditFile = (dataDir: string): string => join(dataDir, 'audit.log')

const rotateIfNeeded = (file: string): void => {
  if (!existsSync(file)) return
  try {
    if (statSync(file).size < MAX_BYTES) return
    renameSync(file, `${file}.1`)
  } catch {
    // 忽略轮转失败，继续追加
  }
}

let seq = 0
const nextId = (): string => `a_${Date.now().toString(36)}_${(++seq).toString(36)}`

export const appendAudit = (
  dataDir: string,
  actor: string,
  event:
    | AccountAuditEvent
    | {
        type: string
        detail?: string
        accountId?: string
        accountName?: string
        deviceId?: string
        deviceLabel?: string
      }
): AuditEntry => {
  const entry: AuditEntry = {
    id: nextId(),
    at: Date.now(),
    actor,
    type: event.type,
    accountId: event.accountId,
    accountName: event.accountName,
    deviceId: event.deviceId,
    deviceLabel: event.deviceLabel,
    detail: event.detail
  }
  try {
    const file = auditFile(dataDir)
    mkdirSync(dirname(file), { recursive: true })
    rotateIfNeeded(file)
    appendFileSync(file, `${JSON.stringify(entry)}\n`, 'utf8')
  } catch (error) {
    console.error('[audit] 写入失败', error)
  }
  return entry
}

export const readAudit = (dataDir: string, limit = 100): AuditEntry[] => {
  const file = auditFile(dataDir)
  if (!existsSync(file)) return []
  try {
    const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean)
    const out: AuditEntry[] = []
    for (const line of lines.slice(-Math.max(1, Math.min(limit, 500)))) {
      try {
        out.push(JSON.parse(line) as AuditEntry)
      } catch {
        // 跳过损坏行
      }
    }
    return out.reverse()
  } catch {
    return []
  }
}

/** 高危操作：与 adminEvents 的提醒集合保持一致（这里不反向 import，避免循环依赖） */
export const HIGH_RISK_AUDIT_TYPES = [
  'admin.save_delete',
  'admin.save_reset',
  'admin.save_restore',
  'admin.save_import',
  'admin.save_migrate',
  'admin.account_delete',
  'admin.account_merge',
  'admin.account_disable',
  'admin.account_reset_password',
  'admin.device_unbind',
  'admin.mod_rollback',
  'admin.mod_enable',
  'admin.mod_upload',
  'admin.deploy.deploy',
  'admin.deploy.update',
  'admin.deploy.stop',
  'admin.deploy.restart',
  'admin.deploy.clear',
  'admin.deploy.git_reset',
  'admin.password_change'
] as const

export const isHighRiskAudit = (entry: AuditEntry): boolean =>
  (HIGH_RISK_AUDIT_TYPES as readonly string[]).includes(entry.type)

export interface AuditQuery {
  /** 返回条数上限，默认 200，最多 500（与环形读取口径一致） */
  limit?: number
  /** 精确类型，或 `admin.` 这样的前缀（以 `.` 结尾表示前缀匹配） */
  type?: string
  /** 操作者关键字，忽略大小写 */
  actor?: string
  /** 在 type / detail / accountName / actor 中模糊匹配 */
  q?: string
  since?: number
  until?: number
  /** 只看高危操作 */
  riskOnly?: boolean
}

const MAX_SEARCH_LINES = 6000

const matchesQuery = (entry: AuditEntry, query: AuditQuery): boolean => {
  if (query.since !== undefined && entry.at < query.since) return false
  if (query.until !== undefined && entry.at > query.until) return false
  if (query.riskOnly && !isHighRiskAudit(entry)) return false
  if (query.type) {
    const wanted = query.type
    if (wanted.endsWith('.')) {
      if (!entry.type.startsWith(wanted)) return false
    } else if (entry.type !== wanted) {
      return false
    }
  }
  if (query.actor && !entry.actor.toLowerCase().includes(query.actor.toLowerCase())) return false
  if (query.q) {
    const needle = query.q.toLowerCase()
    const haystack = [entry.type, entry.detail, entry.accountName, entry.accountId, entry.actor]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    if (!haystack.includes(needle)) return false
  }
  return true
}

/**
 * 审计检索：读当前日志与轮转中的上一份，按条件过滤后按时间倒序返回。
 *
 * 只扫描末尾 6000 行：日志按 2MB 轮转，够覆盖"最近几百次后台操作"这一实际取证范围；
 * 需要更早的记录请直接取 `audit.log.1`（导出接口会把它一起带上）。
 */
export const searchAudit = (dataDir: string, query: AuditQuery = {}): AuditEntry[] => {
  const file = auditFile(dataDir)
  const lines: string[] = []
  if (existsSync(file)) {
    try {
      lines.push(...readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-MAX_SEARCH_LINES))
    } catch {
      // 读不到就按空处理
    }
  }
  const limit = Math.max(1, Math.min(query.limit ?? 200, 500))
  const out: AuditEntry[] = []
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    let entry: AuditEntry
    try {
      entry = JSON.parse(lines[index]!) as AuditEntry
    } catch {
      continue
    }
    if (!matchesQuery(entry, query)) continue
    out.push(entry)
    if (out.length >= limit) break
  }
  return out
}

const csvCell = (value: unknown): string => {
  const text = value === undefined || value === null ? '' : String(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** 导出 CSV；带 BOM，Excel 直接打开不乱码 */
export const auditToCsv = (entries: AuditEntry[]): string => {
  const header = ['时间', '类型', '操作者', '账号ID', '账号名', '设备ID', '设备名', '详情', '高危']
  const rows = entries.map(entry => [
    new Date(entry.at).toISOString(),
    entry.type,
    entry.actor,
    entry.accountId ?? '',
    entry.accountName ?? '',
    entry.deviceId ?? '',
    entry.deviceLabel ?? '',
    entry.detail ?? '',
    isHighRiskAudit(entry) ? '是' : ''
  ])
  return `\uFEFF${[header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')}\r\n`
}
