/**
 * 后台控制台扩展的纯逻辑单测
 *
 * 覆盖告警评估、配置预演与版本历史、存档体检与批量计划、审计检索与导出。
 * 这些规则是"出事时怎么判断"的核心，改动后必须能在这里立刻回退。
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AlertSample } from '../../server/admin/adminAlerts'
import { AlertEngine, alertText, DEFAULT_ALERT_RULES, normalizeRules } from '../../server/admin/adminAlerts'
import { ConfigHistory } from '../../server/admin/adminConfigHistory'
import { diffConfig } from '../../server/admin/adminConfigMeta'
import type { SaveAuditRow } from '../../server/admin/adminDiagnostics'
import { auditSaves, buildBatchPlan, buildDependencyHealth, diagnoseSave } from '../../server/admin/adminDiagnostics'
import { AdminEventBus, isHighRiskAuditType } from '../../server/admin/adminEvents'
import { appendAudit, auditToCsv, isHighRiskAudit, searchAudit } from '../../server/audit'
import type { OnlineConfig } from '../../server/config'
import { ONLINE_CONFIG_DEFAULTS } from '../../server/config'

const sample = (patch: Partial<AlertSample> = {}): AlertSample => ({
  tickP95: 10,
  tickAvg: 5,
  saveAvg: 20,
  online: 2,
  queueDepth: 0,
  pluginErrors: 0,
  heapUsedMb: 128,
  diskFreeMb: 80_000,
  ...patch
})

const row = (patch: Partial<SaveAuditRow> = {}): SaveAuditRow => ({
  id: 'p1',
  name: 'Player',
  accountId: 'p1',
  accountName: 'Player',
  accountExists: true,
  online: false,
  sizeBytes: 1024,
  fileExists: true,
  lastSeenAt: Date.now(),
  metaPending: false,
  contentOk: true,
  duplicateName: false,
  missingMods: [],
  mods: [],
  ...patch
})

describe('告警规则', () => {
  it('默认规则只在越线时触发，并在恢复后清零', () => {
    let clock = 1_000
    const engine = new AlertEngine(DEFAULT_ALERT_RULES, { now: () => clock })
    const healthy = engine.evaluate(sample())
    expect(healthy.active).toHaveLength(0)
    // 空 → 空 不算变化，避免启动时误推一条"告警恢复"
    expect(healthy.changed).toBe(false)

    clock = 2_000
    const slow = engine.evaluate(sample({ tickP95: 320 }))
    expect(slow.active.map(item => item.ruleId)).toEqual(['rule_tick_p95'])
    expect(slow.fired).toHaveLength(1)
    expect(slow.fired[0]!.since).toBe(2_000)
    expect(slow.changed).toBe(true)

    // 同一阈值继续越线：不再算"变化"，since 也不刷新
    clock = 3_000
    const still = engine.evaluate(sample({ tickP95: 340 }))
    expect(still.changed).toBe(false)
    expect(still.active[0]!.since).toBe(2_000)
    expect(still.active[0]!.value).toBe(340)

    clock = 4_000
    const recovered = engine.evaluate(sample())
    expect(recovered.active).toHaveLength(0)
    expect(recovered.changed).toBe(true)
    expect(recovered.cleared.map(item => item.ruleId)).toEqual(['rule_tick_p95'])
  })

  it('支持"低于阈值"（磁盘余量）与同指标多档', () => {
    const engine = new AlertEngine(DEFAULT_ALERT_RULES, { now: () => 1 })
    const critical = engine.evaluate(sample({ tickP95: 900, diskFreeMb: 100 }))
    expect(critical.active.map(item => item.ruleId).sort()).toEqual([
      'rule_disk_free',
      'rule_tick_p95',
      'rule_tick_p95_crit'
    ])
  })

  it('禁用规则不参与评估', () => {
    const engine = new AlertEngine(
      [{ id: 'r1', metric: 'online', op: 'gt', threshold: 0, severity: 'info', enabled: false }],
      { now: () => 1 }
    )
    expect(engine.evaluate(sample()).active).toHaveLength(0)
  })

  it('规则校验会丢弃无效项并给出原因', () => {
    const { rules, issues } = normalizeRules([
      { id: 'ok_1', metric: 'tickP95', op: 'gt', threshold: 100, severity: 'warn', enabled: true },
      { id: 'bad', metric: 'not_a_metric', threshold: 1 },
      { id: 'ok_1', metric: 'saveAvg', op: 'gt', threshold: 5 },
      'nonsense'
    ])
    expect(rules.map(item => item.id)).toEqual(['ok_1'])
    expect(issues.length).toBe(3)
  })

  it('告警文案带单位与比较方向', () => {
    expect(alertText({ metric: 'diskFreeMb', op: 'lt', threshold: 2048, value: 1024 })).toBe('磁盘可用 1024MB < 2048')
    expect(alertText({ metric: 'tickP95', op: 'gt', threshold: 200, value: 320.4 })).toBe('Tick P95 320.4ms > 200')
  })
})

describe('配置预演与版本历史', () => {
  it('只比较有变化的字段，并标出影响面', () => {
    const before: OnlineConfig = { ...ONLINE_CONFIG_DEFAULTS }
    const after: OnlineConfig = { ...ONLINE_CONFIG_DEFAULTS, gameSpeed: 2, tickMs: 500 }
    const rows = diffConfig(before, after)
    expect(rows.map(item => item.key).sort()).toEqual(['gameSpeed', 'tickMs'])
    expect(rows.find(item => item.key === 'gameSpeed')!.affectsOnline).toBe(true)
    expect(rows.find(item => item.key === 'tickMs')!.impact).toBe('restart')
  })

  it('提交值被服务端收敛时给出 clamped', () => {
    const before: OnlineConfig = { ...ONLINE_CONFIG_DEFAULTS }
    const after: OnlineConfig = { ...ONLINE_CONFIG_DEFAULTS, maxDevicesPerAccount: 32 }
    const rows = diffConfig(before, after, { maxDevicesPerAccount: 99 })
    expect(rows[0]!.clamped).toBe(32)
  })

  it('版本历史可追加、倒序读取、按 ID 取快照', () => {
    const dir = mkdtempSync(join(tmpdir(), 'admin-history-'))
    try {
      const history = new ConfigHistory(dir)
      expect(history.count()).toBe(0)
      expect(
        history.record({ actor: 'admin', config: { ...ONLINE_CONFIG_DEFAULTS }, changed: [], restartRequired: [] })
      ).toBe(null)
      const first = history.record({
        actor: 'admin',
        config: { ...ONLINE_CONFIG_DEFAULTS, gameSpeed: 2 },
        changed: ['gameSpeed'],
        restartRequired: [],
        note: '活动开场'
      })
      const second = history.record({
        actor: 'admin',
        config: { ...ONLINE_CONFIG_DEFAULTS, gameSpeed: 3 },
        changed: ['gameSpeed'],
        restartRequired: []
      })
      expect(first && second).toBeTruthy()
      const list = history.list()
      expect(list.map(item => item.id)).toEqual([second!.id, first!.id])
      expect(history.get(first!.id)!.config.gameSpeed).toBe(2)
      expect(history.latest()!.id).toBe(second!.id)

      // 重新打开应读回同一份历史
      const reopened = new ConfigHistory(dir)
      expect(reopened.count()).toBe(2)
      expect(JSON.parse(readFileSync(join(dir, 'admin-config-history.json'), 'utf8')).versions).toHaveLength(2)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('存档体检与批量计划', () => {
  it('识别无账号、文件缺失、内容漂移、缺模组、重名、旧档、冷档与超体积', () => {
    const now = Date.now()
    const diagnosis = diagnoseSave(
      row({
        accountExists: false,
        fileExists: false,
        contentOk: false,
        missingMods: ['pack-x'],
        metaPending: true,
        duplicateName: true,
        lastSeenAt: now - 40 * 86_400_000,
        sizeBytes: 9 * 1024 * 1024
      }),
      now
    )
    expect(diagnosis.level).toBe('crit')
    expect(diagnosis.issues.map(item => item.code).sort()).toEqual([
      'content_drift',
      'duplicate_name',
      'missing_mods',
      'no_meta',
      'orphan',
      'oversize',
      'shard_missing',
      'stale'
    ])
  })

  it('健康存档不产生问题，报告按严重度排序', () => {
    const report = auditSaves(
      [row(), row({ id: 'p2', contentOk: false }), row({ id: 'p3', accountExists: false })],
      ['p9']
    )
    expect(report.total).toBe(3)
    expect(report.healthy).toBe(1)
    expect(report.items[0]!.level).toBe('crit')
    expect(report.byCode.orphan).toBe(1)
    expect(report.byCode.content_drift).toBe(1)
    expect(report.accountsWithoutSave).toEqual(['p9'])
  })

  it('批量计划标出阻断与警告，缺失目标单独列出', () => {
    const plan = buildBatchPlan(
      [row(), row({ id: 'p2', fileExists: false }), row({ id: 'p3', online: true, missingMods: ['pack-x'] })],
      'backup',
      ['p1', 'p2', 'p3', 'ghost']
    )
    expect(plan.executable).toBe(2)
    expect(plan.blocked).toBe(1)
    expect(plan.missing).toEqual(['ghost'])
    expect(plan.steps.find(item => item.id === 'p2')!.blocked).toBe(true)
    expect(plan.steps.find(item => item.id === 'p3')!.warnings[0]).toContain('在线')
  })

  it('破坏性批量默认先备份', () => {
    const plan = buildBatchPlan([row()], 'delete', ['p1'])
    expect(plan.steps[0]!.backupFirst).toBe(true)
    expect(buildBatchPlan([row()], 'backup', ['p1']).steps[0]!.backupFirst).toBe(false)
  })

  it('依赖健康汇总五类一致性检查', () => {
    const health = buildDependencyHealth({
      contentHash: 'abc',
      packs: ['core'],
      pluginSimHash: 'sim',
      pluginLoaded: 1,
      pluginTotal: 1,
      pluginErrors: 0,
      pins: { 'pack-x': '1.0.0' },
      modIds: ['core'],
      diskFreeMb: 100,
      diskTotalMb: 1000,
      metaPendingSaves: 1,
      contentDrift: 0,
      totalSaves: 4
    })
    expect(health.ok).toBe(false)
    expect(health.checks.find(item => item.id === 'pins')!.state).toBe('warn')
    expect(health.checks.find(item => item.id === 'disk')!.state).toBe('crit')
    expect(health.checks.find(item => item.id === 'meta')!.detail).toContain('1/4')
  })
})

describe('审计检索与导出', () => {
  let dir = ''
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'admin-audit-'))
    appendAudit(dir, 'admin:127.0.0.1', { type: 'admin.login' })
    appendAudit(dir, 'admin:127.0.0.1', {
      type: 'admin.save_delete',
      accountId: 'p1',
      accountName: '张三',
      detail: 'backup=b1'
    })
    appendAudit(dir, 'player:dev1', { type: 'account.login_failed', detail: 'wrong_password' })
    appendAudit(dir, 'admin:10.0.0.2', { type: 'admin.save_backup', accountId: 'p1', detail: 'manual' })
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('按类型前缀、操作者、关键词与高危筛选', () => {
    expect(searchAudit(dir, { type: 'admin.' })).toHaveLength(3)
    expect(searchAudit(dir, { type: 'admin.save_delete' })).toHaveLength(1)
    expect(searchAudit(dir, { actor: '10.0.0' })).toHaveLength(1)
    expect(searchAudit(dir, { q: '张三' })).toHaveLength(1)
    expect(searchAudit(dir, { riskOnly: true }).map(entry => entry.type)).toEqual(['admin.save_delete'])
    expect(searchAudit(dir, { since: Date.now() + 60_000 })).toHaveLength(0)
    expect(searchAudit(dir, { limit: 2 })).toHaveLength(2)
  })

  it('结果按时间倒序，最新一条在前', () => {
    const entries = searchAudit(dir, { limit: 10 })
    for (let index = 1; index < entries.length; index += 1) {
      expect(entries[index - 1]!.at).toBeGreaterThanOrEqual(entries[index]!.at)
    }
  })

  it('CSV 带 BOM、表头且正确转义引号与逗号', () => {
    const csv = auditToCsv([
      {
        id: 'a1',
        at: 0,
        actor: 'admin:1.2.3.4',
        type: 'admin.save_delete',
        detail: 'backup=b1, reason="误删"'
      }
    ])
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv.split('\r\n')[0]).toContain('时间,类型,操作者')
    expect(csv).toContain('"backup=b1, reason=""误删"""')
  })

  it('高危类型集合与事件提醒一致', () => {
    expect(isHighRiskAudit({ id: 'a', at: 0, actor: 'x', type: 'admin.account_merge' })).toBe(true)
    expect(isHighRiskAudit({ id: 'a', at: 0, actor: 'x', type: 'account.login' })).toBe(false)
    expect(isHighRiskAuditType('admin.save_delete')).toBe(true)
    expect(isHighRiskAuditType('admin.config')).toBe(false)
  })
})

describe('事件总线', () => {
  it('环形缓冲只保留最近 200 条，订阅可取消', () => {
    const bus = new AdminEventBus()
    const seen: string[] = []
    const off = bus.subscribe(event => seen.push(event.title))
    for (let index = 0; index < 205; index += 1) {
      bus.publish({ kind: 'system', level: 'info', title: `e${index}` })
    }
    expect(bus.recent(500)).toHaveLength(200)
    expect(bus.recent(1)[0]!.title).toBe('e204')
    expect(seen).toHaveLength(205)
    off()
    bus.publish({ kind: 'system', level: 'info', title: 'after' })
    expect(seen).toHaveLength(205)
    expect(bus.subscriberCount()).toBe(0)
  })
})
