/**
 * 后台告警规则引擎
 *
 * 只做"无人值守时把异常吼出来"这一件事：规则是 `指标 + 比较 + 阈值` 的纯数据，
 * 评估是纯函数，状态（触发时间）留在内存里，规则本身落 `data/admin-alerts.json`。
 *
 * 只支持仪表类指标（gauge）。累计计数器（命令拒绝数、存档失败数）不参与告警：
 * 它们的值单调递增，一旦越过阈值就永久触发，需要的是速率而不是阈值。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export type AlertMetric =
  | 'tickP95'
  | 'tickAvg'
  | 'saveAvg'
  | 'online'
  | 'queueDepth'
  | 'pluginErrors'
  | 'heapUsedMb'
  | 'diskFreeMb'

export type AlertSeverity = 'info' | 'warn' | 'crit'
export type AlertOp = 'gt' | 'lt'

export interface AlertRule {
  id: string
  metric: AlertMetric
  op: AlertOp
  threshold: number
  severity: AlertSeverity
  enabled: boolean
  note?: string
}

/** 一次评估用的指标样本 */
export type AlertSample = Record<AlertMetric, number>

export interface ActiveAlert {
  ruleId: string
  metric: AlertMetric
  op: AlertOp
  severity: AlertSeverity
  threshold: number
  value: number
  /** 首次触发时间；恢复正常后清零 */
  since: number
  note?: string
  /** 指标中文名与文案：服务端算好，界面不再维护第二份标签表 */
  label: string
  text: string
}

export interface AlertEvaluation {
  active: ActiveAlert[]
  /** 本次评估相对上次，触发集合是否变化（用于决定是否推送事件） */
  changed: boolean
  /** 新触发 / 恢复的规则 ID，便于事件文案区分 */
  fired: ActiveAlert[]
  cleared: ActiveAlert[]
  at: number
}

export interface AlertMetricMeta {
  metric: AlertMetric
  label: string
  unit: string
  /** 该指标"越高越危险"还是"越低越危险"，仅用于界面文案与默认比较方向 */
  direction: 'high' | 'low'
  hint: string
}

export const ALERT_METRICS: readonly AlertMetricMeta[] = [
  { metric: 'tickP95', label: 'Tick P95', unit: 'ms', direction: 'high', hint: '最近 300 次 tick 的 95 分位耗时' },
  { metric: 'tickAvg', label: 'Tick 均值', unit: 'ms', direction: 'high', hint: '最近 300 次 tick 的平均耗时' },
  { metric: 'saveAvg', label: '存档耗时均值', unit: 'ms', direction: 'high', hint: '最近 300 次落盘的平均耗时' },
  { metric: 'online', label: '在线人数', unit: '人', direction: 'high', hint: '当前连接中的玩家数' },
  { metric: 'queueDepth', label: '命令队列深度', unit: '条', direction: 'high', hint: '等待在 tick 边界结算的命令数' },
  { metric: 'pluginErrors', label: '插件错误数', unit: '个', direction: 'high', hint: '处于 error 状态的插件数量' },
  { metric: 'heapUsedMb', label: '堆内存占用', unit: 'MB', direction: 'high', hint: '进程 heapUsed，不含外部内存' },
  { metric: 'diskFreeMb', label: '磁盘可用', unit: 'MB', direction: 'low', hint: '数据目录所在分区剩余空间' }
]

export const ALERT_METRIC_LABEL: Record<AlertMetric, string> = Object.fromEntries(
  ALERT_METRICS.map(item => [item.metric, item.label])
) as Record<AlertMetric, string>

export const ALERT_METRIC_UNIT: Record<AlertMetric, string> = Object.fromEntries(
  ALERT_METRICS.map(item => [item.metric, item.unit])
) as Record<AlertMetric, string>

export const SEVERITY_LABEL: Record<AlertSeverity, string> = {
  info: '提示',
  warn: '警告',
  crit: '严重'
}

/**
 * 默认规则：只覆盖"出了事必须有人看"的四条。
 * tick P95 200ms 对应 observability 的 slowTick 口径；磁盘低于 2GB 是存档写失败的先兆。
 */
export const DEFAULT_ALERT_RULES: readonly AlertRule[] = [
  {
    id: 'rule_tick_p95',
    metric: 'tickP95',
    op: 'gt',
    threshold: 200,
    severity: 'warn',
    enabled: true,
    note: '超过 200ms 记为慢 tick，先看插件与实体数'
  },
  {
    id: 'rule_tick_p95_crit',
    metric: 'tickP95',
    op: 'gt',
    threshold: 500,
    severity: 'crit',
    enabled: true,
    note: '半个 tick 预算已被吃掉，玩家会明显卡顿'
  },
  {
    id: 'rule_plugin_errors',
    metric: 'pluginErrors',
    op: 'gt',
    threshold: 0,
    severity: 'crit',
    enabled: true,
    note: '任何插件进入 error 都要立刻处理'
  },
  {
    id: 'rule_disk_free',
    metric: 'diskFreeMb',
    op: 'lt',
    threshold: 2048,
    severity: 'warn',
    enabled: true,
    note: '低于 2GB 时存档可能写失败'
  }
]

const MAX_RULES = 32

const clampRule = (raw: Partial<AlertRule>, index: number): AlertRule | null => {
  const metric = ALERT_METRICS.find(item => item.metric === raw.metric)?.metric
  if (!metric) return null
  const threshold = Number(raw.threshold)
  if (!Number.isFinite(threshold)) return null
  const severity: AlertSeverity = raw.severity === 'crit' || raw.severity === 'info' ? raw.severity : 'warn'
  const op: AlertOp = raw.op === 'lt' ? 'lt' : 'gt'
  const id = typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{3,40}$/.test(raw.id) ? raw.id : `rule_${index}_${metric}`
  return {
    id,
    metric,
    op,
    threshold,
    severity,
    enabled: raw.enabled !== false,
    note: typeof raw.note === 'string' ? raw.note.slice(0, 120) : undefined
  }
}

/** 规则校验：返回有效规则与逐条问题，供 PUT /api/alerts 回显 */
export const normalizeRules = (raw: unknown): { rules: AlertRule[]; issues: string[] } => {
  const issues: string[] = []
  if (!Array.isArray(raw)) return { rules: [], issues: ['规则必须是数组'] }
  const out: AlertRule[] = []
  const seen = new Set<string>()
  raw.slice(0, MAX_RULES).forEach((item, index) => {
    if (!item || typeof item !== 'object') {
      issues.push(`第 ${index + 1} 条不是对象`)
      return
    }
    const rule = clampRule(item as Partial<AlertRule>, index)
    if (!rule) {
      issues.push(`第 ${index + 1} 条指标或阈值无效`)
      return
    }
    if (seen.has(rule.id)) {
      issues.push(`规则 ID 重复：${rule.id}`)
      return
    }
    seen.add(rule.id)
    out.push(rule)
  })
  if (raw.length > MAX_RULES) issues.push(`规则数量超过上限 ${MAX_RULES}，多余的已忽略`)
  return { rules: out, issues }
}

export const matches = (rule: AlertRule, value: number): boolean =>
  rule.op === 'gt' ? value > rule.threshold : value < rule.threshold

/** 告警文案：供事件流与界面共用，避免两处各写一套 */
export const formatAlertText = (metric: AlertMetric, op: AlertOp, value: number, threshold: number): string =>
  `${ALERT_METRIC_LABEL[metric]} ${Number(value.toFixed(1))}${ALERT_METRIC_UNIT[metric]}` +
  (op === 'gt' ? ` > ${threshold}` : ` < ${threshold}`)

/** 告警文案：供事件流与界面共用，避免两处各写一套 */
export const alertText = (alert: Pick<ActiveAlert, 'metric' | 'op' | 'value' | 'threshold'>): string =>
  formatAlertText(alert.metric, alert.op, alert.value, alert.threshold)

export interface AlertEngineOptions {
  /** 覆盖默认规则（测试用） */
  rules?: readonly AlertRule[]
  /** 注入时钟，便于测试 */
  now?: () => number
}

/**
 * 告警引擎：保存规则、维护触发时间、按样本评估。
 * 评估本身无副作用，只有 `since` 记录留在实例里。
 */
export class AlertEngine {
  private rules: AlertRule[]
  private readonly since = new Map<string, number>()
  private readonly now: () => number
  private lastActiveKey = ''

  constructor(rules: readonly AlertRule[] = DEFAULT_ALERT_RULES, options: AlertEngineOptions = {}) {
    this.rules = rules.map(rule => ({ ...rule }))
    this.now = options.now ?? (() => Date.now())
  }

  listRules(): AlertRule[] {
    return this.rules.map(rule => ({ ...rule }))
  }

  setRules(rules: AlertRule[]): void {
    this.rules = rules.map(rule => ({ ...rule }))
    // 规则被删掉时清掉残留的触发时间
    const alive = new Set(this.rules.map(rule => rule.id))
    for (const id of [...this.since.keys()]) if (!alive.has(id)) this.since.delete(id)
  }

  evaluate(sample: AlertSample): AlertEvaluation {
    const at = this.now()
    const active: ActiveAlert[] = []
    for (const rule of this.rules) {
      if (!rule.enabled) continue
      const value = Number(sample[rule.metric])
      if (!Number.isFinite(value)) continue
      if (!matches(rule, value)) {
        this.since.delete(rule.id)
        continue
      }
      const since = this.since.get(rule.id) ?? at
      this.since.set(rule.id, since)
      active.push({
        ruleId: rule.id,
        metric: rule.metric,
        op: rule.op,
        severity: rule.severity,
        threshold: rule.threshold,
        value,
        since,
        note: rule.note,
        label: ALERT_METRIC_LABEL[rule.metric],
        text: formatAlertText(rule.metric, rule.op, value, rule.threshold)
      })
    }
    const key = active
      .map(item => item.ruleId)
      .sort()
      .join('|')
    const changed = key !== this.lastActiveKey
    const previous = new Set(this.lastActiveKey ? this.lastActiveKey.split('|') : [])
    const current = new Set(active.map(item => item.ruleId))
    const fired = active.filter(item => !previous.has(item.ruleId))
    const cleared: ActiveAlert[] = []
    for (const ruleId of previous) {
      if (current.has(ruleId)) continue
      const rule = this.rules.find(item => item.id === ruleId)
      if (!rule) continue
      const value = Number(sample[rule.metric]) || 0
      cleared.push({
        ruleId,
        metric: rule.metric,
        op: rule.op,
        severity: rule.severity,
        threshold: rule.threshold,
        value,
        since: at,
        note: rule.note,
        label: ALERT_METRIC_LABEL[rule.metric],
        text: formatAlertText(rule.metric, rule.op, value, rule.threshold)
      })
    }
    this.lastActiveKey = key
    return { active, changed, fired, cleared, at }
  }
}

/** 规则文件：`data/admin-alerts.json` */
export const alertRulesFile = (dataDir: string): string => join(dataDir, 'admin-alerts.json')

export const loadAlertRules = (dataDir: string): AlertRule[] => {
  const file = alertRulesFile(dataDir)
  if (!existsSync(file)) return [...DEFAULT_ALERT_RULES]
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown
    const raw = Array.isArray(parsed) ? parsed : (parsed as { rules?: unknown })?.rules
    const { rules } = normalizeRules(raw)
    return rules.length ? rules : [...DEFAULT_ALERT_RULES]
  } catch {
    return [...DEFAULT_ALERT_RULES]
  }
}

export const saveAlertRules = (dataDir: string, rules: AlertRule[]): boolean => {
  const file = alertRulesFile(dataDir)
  try {
    mkdirSync(dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    writeFileSync(tmp, JSON.stringify({ rules }, null, 2), 'utf8')
    renameSync(tmp, file)
    return true
  } catch {
    return false
  }
}
