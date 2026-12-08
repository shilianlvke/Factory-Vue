/**
 * 服务端可观测性：结构化日志 + 轻量指标注册表。
 *
 * 约束：
 * - 日志只记录排障必需字段，密码/令牌/密钥/头像等敏感键统一脱敏；
 * - 指标全部在进程内聚合，不引入第三方依赖；`/metrics` 输出 Prometheus 文本格式；
 * - 环形缓冲只保留最近 300 个样本，避免长时间运行内存增长。
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

const SENSITIVE_KEY = /(password|token|secret|avatar|authorization|cookie)/i
const MAX_SAMPLES = 300

const redactValue = (key: string, value: unknown): unknown => {
  if (SENSITIVE_KEY.test(key)) return '[redacted]'
  return value
}

/** 输出一行结构化 JSON 日志；敏感字段自动脱敏 */
export const logEvent = (level: LogLevel, event: string, fields: Record<string, unknown> = {}): void => {
  const payload: Record<string, unknown> = {
    time: new Date().toISOString(),
    level,
    event
  }
  for (const [key, value] of Object.entries(fields)) payload[key] = redactValue(key, value)
  const line = JSON.stringify(payload)
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.log(line)
}

const pushSample = (samples: number[], value: number): void => {
  samples.push(value)
  if (samples.length > MAX_SAMPLES) samples.splice(0, samples.length - MAX_SAMPLES)
}

const percentile = (samples: number[], ratio: number): number => {
  if (samples.length === 0) return 0
  const sorted = [...samples].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1))
  return sorted[index]!
}

const average = (samples: number[]): number => {
  if (samples.length === 0) return 0
  return samples.reduce((sum, value) => sum + value, 0) / samples.length
}

export interface MetricsSnapshot {
  counters: Record<string, number>
  tick: { count: number; avg: number; p50: number; p95: number; max: number }
  market: { avg: number }
  save: { avg: number; p50: number; p95: number }
}

/** 进程内指标注册表 */
export class MetricsRegistry {
  private readonly counters = new Map<string, number>()
  private readonly tickDurations: number[] = []
  private readonly marketDurations: number[] = []
  private readonly saveDurations: number[] = []
  private tickCount = 0

  inc(name: string, by = 1): void {
    if (!Number.isFinite(by) || by === 0) return
    this.counters.set(name, (this.counters.get(name) ?? 0) + by)
  }

  observeTick(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return
    this.tickCount += 1
    pushSample(this.tickDurations, ms)
    if (ms >= 200) this.inc('slowTick')
  }

  observeMarket(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return
    pushSample(this.marketDurations, ms)
  }

  observeSave(ok: boolean, ms: number): void {
    this.inc('saves')
    if (!ok) this.inc('saveFailures')
    if (Number.isFinite(ms) && ms >= 0) pushSample(this.saveDurations, ms)
  }

  counter(name: string): number {
    return this.counters.get(name) ?? 0
  }

  snapshot(): MetricsSnapshot {
    return {
      counters: Object.fromEntries(this.counters),
      tick: {
        count: this.tickCount,
        avg: average(this.tickDurations),
        p50: percentile(this.tickDurations, 0.5),
        p95: percentile(this.tickDurations, 0.95),
        max: this.tickDurations.length ? Math.max(...this.tickDurations) : 0
      },
      market: { avg: average(this.marketDurations) },
      save: {
        avg: average(this.saveDurations),
        p50: percentile(this.saveDurations, 0.5),
        p95: percentile(this.saveDurations, 0.95)
      }
    }
  }
}

/** 进程级指标实例：只承载观测数据，不参与游戏状态 */
export const metrics = new MetricsRegistry()

export interface MetricsGauges {
  online: number
  players: number
  tick: number
  uptimeSeconds: number
  pluginErrors: number
  pluginTimeouts: number
  /** 因全局 tick 预算被跳过的插件 tick 次数 */
  pluginBudgetSkips?: number
  /** 因连续慢调用被熔断的插件数 */
  pluginCircuitBreaks?: number
}

const line = (name: string, value: number, help?: string): string =>
  `${help ? `# HELP ${name} ${help}\n# TYPE ${name} gauge\n` : ''}${name} ${Number.isFinite(value) ? value : 0}`

/** 渲染 Prometheus 文本格式 */
export const renderMetrics = (gauges: MetricsGauges): string => {
  const snapshot = metrics.snapshot()
  const counters = snapshot.counters
  const rows = [
    line('factory_uptime_seconds', gauges.uptimeSeconds, 'Server uptime in seconds'),
    line('factory_worlds', 1, 'Worlds hosted by this process (single-world build)'),
    line('factory_rooms', 1, 'Rooms hosted by this process (single-room build)'),
    line('factory_online_players', gauges.online, 'Currently connected players'),
    line('factory_players', gauges.players, 'Total player saves'),
    line('factory_tick', gauges.tick, 'Monotonic tick counter'),
    line('factory_tick_count', snapshot.tick.count, 'Observed tick samples'),
    line('factory_tick_duration_ms_avg', snapshot.tick.avg, 'Average tick duration (ms)'),
    line('factory_tick_duration_ms_p50', snapshot.tick.p50, 'P50 tick duration (ms)'),
    line('factory_tick_duration_ms_p95', snapshot.tick.p95, 'P95 tick duration (ms)'),
    line('factory_tick_duration_ms_max', snapshot.tick.max, 'Max tick duration (ms)'),
    line('factory_slow_tick_total', counters.slowTick ?? 0, 'Ticks slower than 200ms'),
    line('factory_command_rejects_total', counters.commandRejects ?? 0, 'Rejected commands'),
    line('factory_saves_total', counters.saves ?? 0, 'Save attempts'),
    line('factory_save_failures_total', counters.saveFailures ?? 0, 'Failed save attempts'),
    line('factory_save_duration_ms_avg', snapshot.save.avg, 'Average save duration (ms)'),
    line('factory_save_duration_ms_p95', snapshot.save.p95, 'P95 save duration (ms)'),
    line('factory_market_match_duration_ms_avg', snapshot.market.avg, 'Average market match duration (ms)'),
    line('factory_plugin_errors', gauges.pluginErrors, 'Plugins currently in error state'),
    line('factory_plugin_timeouts', gauges.pluginTimeouts, 'Plugins terminated by hard timeout'),
    line(
      'factory_plugin_budget_skips',
      gauges.pluginBudgetSkips ?? 0,
      'Plugin ticks skipped by the global tick budget'
    ),
    line(
      'factory_plugin_circuit_breaks',
      gauges.pluginCircuitBreaks ?? 0,
      'Plugins disabled by slow-tick circuit breaker'
    ),
    line('factory_plugin_runtime_errors_total', counters.pluginRuntimeErrors ?? 0, 'Runtime plugin failures'),
    line('factory_plugin_startup_errors_total', counters.pluginStartupErrors ?? 0, 'Plugin load errors at startup')
  ]
  return `${rows.join('\n')}\n`
}
