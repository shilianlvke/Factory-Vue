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
