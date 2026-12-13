/**
 * 后台诊断：依赖健康、存档体检、批量操作计划
 *
 * 三个都是纯函数：输入是已经采集好的行数据，输出是可以直接渲染/核对的结构。
 * 放在这里而不是塞进 adminServer，是因为它们是"判断规则"，需要能单独测。
 */

/* ------------------------------ 存档体检 ------------------------------ */

export type SaveIssueCode =
  | 'orphan'
  | 'shard_missing'
  | 'content_drift'
  | 'missing_mods'
  | 'no_meta'
  | 'duplicate_name'
  | 'stale'
  | 'oversize'
  | 'online'

export type IssueLevel = 'info' | 'warn' | 'crit'

export interface SaveAuditRow {
  id: string
  name: string
  accountId: string
  accountName: string
  accountExists: boolean
  online: boolean
  sizeBytes: number
  fileExists: boolean
  lastSeenAt?: number
  metaPending: boolean
  contentOk: boolean | null
  duplicateName: boolean
  missingMods: string[]
  mods: Array<{ id: string }>
}

export interface SaveIssue {
  code: SaveIssueCode
  level: IssueLevel
  detail: string
}

export interface SaveDiagnosis {
  id: string
  name: string
  accountName: string
  sizeBytes: number
  online: boolean
  level: IssueLevel | 'ok'
  issues: SaveIssue[]
}

export interface SaveAuditReport {
  scannedAt: number
  total: number
  healthy: number
  /** 按问题类型计数，用于界面顶部的分布条 */
  byCode: Record<SaveIssueCode, number>
  /** 只包含有问题的存档 */
  items: SaveDiagnosis[]
  /** 账号存在但没有存档的账号 ID（下次登录会新建档，属提示级） */
  accountsWithoutSave: string[]
}

/** 超过 30 天未上线的存档视为"冷档" */
export const STALE_DAYS = 30
/** 单档超过 8MB 视为异常体积 */
export const OVERSIZE_BYTES = 8 * 1024 * 1024

export const SAVE_ISSUE_META: Record<SaveIssueCode, { label: string; level: IssueLevel; fix: string }> = {
  orphan: { label: '无账号', level: 'crit', fix: '账号已注销但存档残留，可删除或迁移到其它账号' },
  shard_missing: { label: '文件缺失', level: 'crit', fix: '分片文件不在磁盘上，只能靠备份恢复' },
  content_drift: { label: '内容不一致', level: 'warn', fix: '存档内容 hash 与当前内容包不同，升级后需确认兼容性' },
  missing_mods: { label: '缺模组', level: 'warn', fix: '存档引用的内容包或插件当前未加载，登录前先补齐' },
  no_meta: { label: '旧档无元信息', level: 'info', fix: '上线一次即可写入内容 hash 与模组清单' },
  duplicate_name: { label: '重名', level: 'warn', fix: '与其它玩家或账号重名，排查"谁的档被覆盖"时先看这里' },
  stale: { label: '长期未上线', level: 'info', fix: '可归档释放磁盘，恢复时从备份取回' },
  oversize: { label: '体积异常', level: 'info', fix: '检查是否存在实体泄漏或异常产线' },
  online: { label: '在线中', level: 'info', fix: '破坏性操作会先断开该玩家' }
}

const ISSUE_ORDER: Record<IssueLevel, number> = { crit: 0, warn: 1, info: 2 }

const worstLevel = (issues: SaveIssue[]): IssueLevel | 'ok' => {
  if (!issues.length) return 'ok'
  return issues.reduce<IssueLevel>(
    (worst, issue) => (ISSUE_ORDER[issue.level] < ISSUE_ORDER[worst] ? issue.level : worst),
    'info'
  )
}

export const diagnoseSave = (row: SaveAuditRow, now = Date.now()): SaveDiagnosis => {
  const issues: SaveIssue[] = []
  if (!row.accountExists) {
    issues.push({ code: 'orphan', level: 'crit', detail: `账号 ${row.accountId} 不存在` })
  }
  if (!row.fileExists) {
    issues.push({ code: 'shard_missing', level: 'crit', detail: '分片文件缺失，需要从备份恢复' })
  }
  if (row.contentOk === false) {
    issues.push({ code: 'content_drift', level: 'warn', detail: '存档内容 hash 与运行中内容包不一致' })
  }
  if (row.missingMods.length) {
    issues.push({ code: 'missing_mods', level: 'warn', detail: `缺少 ${row.missingMods.join('、')}` })
  }
  if (row.metaPending) {
    issues.push({ code: 'no_meta', level: 'info', detail: '尚未写入内容 hash 与模组清单' })
  }
  if (row.duplicateName) {
    issues.push({ code: 'duplicate_name', level: 'warn', detail: '与其它玩家或账号重名' })
  }
  if (row.lastSeenAt && now - row.lastSeenAt > STALE_DAYS * 86_400_000) {
    const days = Math.floor((now - row.lastSeenAt) / 86_400_000)
    issues.push({ code: 'stale', level: 'info', detail: `${days} 天未上线` })
  }
  if (row.sizeBytes > OVERSIZE_BYTES) {
    issues.push({
      code: 'oversize',
      level: 'info',
      detail: `${(row.sizeBytes / 1024 / 1024).toFixed(1)}MB 超出常规体积`
    })
  }
  if (row.online) {
    issues.push({ code: 'online', level: 'info', detail: '玩家在线，破坏性操作会先断开' })
  }
  return {
    id: row.id,
    name: row.name,
    accountName: row.accountName,
    sizeBytes: row.sizeBytes,
    online: row.online,
    level: worstLevel(issues),
    issues
  }
}

export const auditSaves = (rows: SaveAuditRow[], accountsWithoutSave: string[], now = Date.now()): SaveAuditReport => {
  const byCode = Object.fromEntries(Object.keys(SAVE_ISSUE_META).map(code => [code, 0])) as Record<
    SaveIssueCode,
    number
  >
  const items: SaveDiagnosis[] = []
  for (const row of rows) {
    const diagnosis = diagnoseSave(row, now)
    if (diagnosis.issues.length === 0) continue
    for (const issue of diagnosis.issues) byCode[issue.code] += 1
    items.push(diagnosis)
  }
  items.sort((a, b) => ISSUE_ORDER[levelRank(a.level)] - ISSUE_ORDER[levelRank(b.level)])
  return {
    scannedAt: now,
    total: rows.length,
    healthy: rows.length - items.length,
    byCode,
    items,
    accountsWithoutSave
  }
}

const levelRank = (level: IssueLevel | 'ok'): IssueLevel => (level === 'ok' ? 'info' : level)

/* ------------------------------ 批量操作 ------------------------------ */

export type BatchAction = 'backup' | 'reset' | 'delete'

export const BATCH_ACTION_META: Record<BatchAction, { label: string; danger: boolean; verb: string }> = {
  backup: { label: '批量备份', danger: false, verb: '备份' },
  reset: { label: '批量重置', danger: true, verb: '重置' },
  delete: { label: '批量删除', danger: true, verb: '删除' }
}

export interface BatchStep {
  id: string
  name: string
  /** 该步骤会先自动备份 */
  backupFirst: boolean
  /** 阻断执行的原因；非空时该条被跳过 */
  blocked: boolean
  reason?: string
  warnings: string[]
}

export interface BatchPlan {
  action: BatchAction
  steps: BatchStep[]
  executable: number
  blocked: number
  missing: string[]
  totalBytes: number
}

/**
 * 批量计划：先算出"会发生什么、哪些不能做"，再让运维确认。
 * 阻断规则只针对"做了一定出事"的情况：存档不存在、二次删除。
 */
export const buildBatchPlan = (rows: SaveAuditRow[], action: BatchAction, ids: string[]): BatchPlan => {
  const byId = new Map(rows.map(row => [row.id, row]))
  const steps: BatchStep[] = []
  const missing: string[] = []
  let totalBytes = 0
  for (const id of ids) {
    const row = byId.get(id)
    if (!row) {
      missing.push(id)
      continue
    }
    totalBytes += row.sizeBytes
    const warnings: string[] = []
    if (row.online) warnings.push('玩家在线，执行前会先断开')
    if (row.missingMods.length) warnings.push(`缺模组：${row.missingMods.join('、')}`)
    if (!row.accountExists) warnings.push('账号不存在，删除后无法再关联')
    steps.push({
      id: row.id,
      name: row.name,
      backupFirst: action !== 'backup',
      blocked: !row.fileExists && action === 'backup',
      reason: !row.fileExists && action === 'backup' ? '分片文件缺失，无法备份' : undefined,
      warnings
    })
  }
  return {
    action,
    steps,
    executable: steps.filter(step => !step.blocked).length,
    blocked: steps.filter(step => step.blocked).length,
    missing,
    totalBytes
  }
}

/* ------------------------------ 依赖健康 ------------------------------ */

export type HealthState = 'ok' | 'warn' | 'crit'

export interface DependencyCheck {
  id: string
  label: string
  state: HealthState
  detail: string
}

export interface DependencyHealth {
  ok: boolean
  checks: DependencyCheck[]
}

export interface DependencyInput {
  contentHash: string
  packs: string[]
  pluginSimHash: string | null
  pluginLoaded: number
  pluginTotal: number
  pluginErrors: number
  pins: Record<string, string>
  modIds: string[]
  diskFreeMb: number
  diskTotalMb: number
  metaPendingSaves: number
  contentDrift: number
  totalSaves: number
}

export const buildDependencyHealth = (input: DependencyInput): DependencyHealth => {
  const checks: DependencyCheck[] = []
  const packSet = new Set([...input.packs, ...input.modIds])
  const pinnedMissing = Object.keys(input.pins).filter(id => !packSet.has(id))

  checks.push({
    id: 'content',
    label: '内容 hash',
    state: input.contentHash ? 'ok' : 'crit',
    detail: input.contentHash ? `${input.contentHash.slice(0, 12)} · ${input.packs.length} 个内容包` : '尚未加载内容包'
  })
  checks.push({
    id: 'plugins',
    label: '插件 simHash',
    state: input.pluginErrors > 0 ? 'crit' : input.pluginSimHash ? 'ok' : 'warn',
    detail:
      input.pluginErrors > 0
        ? `${input.pluginErrors} 个插件处于 error`
        : input.pluginSimHash
          ? `${input.pluginSimHash.slice(0, 12)} · 已加载 ${input.pluginLoaded}/${input.pluginTotal}`
          : '未加载插件运行时'
  })
  checks.push({
    id: 'pins',
    label: '模组 pin',
    state: pinnedMissing.length ? 'warn' : 'ok',
    detail: pinnedMissing.length
      ? `pin 指向不存在的包：${pinnedMissing.join('、')}`
      : Object.keys(input.pins).length
        ? Object.entries(input.pins)
            .map(([id, version]) => `${id}@${version}`)
            .join(' · ')
        : '未设置 pin'
  })
  const diskState: HealthState = input.diskFreeMb < 512 ? 'crit' : input.diskFreeMb < 2048 ? 'warn' : 'ok'
  checks.push({
    id: 'disk',
    label: '磁盘余量',
    state: diskState,
    detail: `${input.diskFreeMb} MB 可用 / ${input.diskTotalMb} MB`
  })
  checks.push({
    id: 'meta',
    label: '存档元信息',
    state: input.metaPendingSaves > 0 ? 'warn' : 'ok',
    detail: input.metaPendingSaves > 0 ? `${input.metaPendingSaves}/${input.totalSaves} 份存档尚未写入元信息` : '全部已写入'
  })
  checks.push({
    id: 'drift',
    label: '存档内容一致性',
    state: input.contentDrift > 0 ? 'warn' : 'ok',
    detail: input.contentDrift > 0 ? `${input.contentDrift} 份存档内容 hash 不一致` : '与当前内容包一致'
  })
  return { ok: checks.every(check => check.state === 'ok'), checks }
}
