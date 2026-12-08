/**
 * 后台控制台扩展冒烟测试
 *
 * 覆盖 DESIGN_ADMIN_CONSOLE.md 第一梯队里已落地的那部分：
 * 1. 态势感知：指标样本、告警规则读写、依赖健康；
 * 2. 配置：变更预演、写入、版本历史与回滚；
 * 3. 存档：体检报告与批量干跑（不落地执行）；
 * 4. 审计：条件检索与 CSV 导出；
 * 5. 全局搜索与事件流（SSE 首帧）。
 *
 * 运行：pnpm smoke:admin-console
 */
import './node-shims'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { startServer } from '../server/app'
import type { RunningServer } from '../server/app'
import { startAdminServer } from '../server/admin/adminServer'
import type { RunningAdminServer } from '../server/admin/adminServer'
import { AdminDomainService } from '../server/admin/adminDomain'
import { contentMetaOf, getActiveContent } from '@/content/active'

interface CallResult<T> {
  status: number
  json: T
  text: string
  headers: Headers
}

interface OverviewPayload {
  metrics: { sample: Record<string, number> }
  health: { checks: Array<{ id: string; state: string }> }
  alerts: unknown[]
  server: { metricsUrl: string }
}

interface MetricsPayload {
  prometheus: string
  prometheusSample: string
}

interface AlertsPayload {
  rules: Array<{ id: string }>
  metrics: Array<{ metric: string }>
  issues: string[]
}

interface PreviewPayload {
  rows: Array<{ key: string; affectsOnline: boolean; clamped?: unknown }>
}

interface ConfigWritePayload {
  changed: string[]
  version: string | null
}

interface HistoryPayload {
  versions: Array<{ note?: string }>
}

interface RollbackPayload {
  changed: string[]
  config: { gameSpeed: number }
}

interface AuditListPayload {
  entries: Array<{ type: string }>
}

interface SearchPayload {
  config: Array<{ key: string }>
}

interface BatchPayload {
  dryRun: boolean
  plan: { missing: string[] }
}

interface SaveAuditPayload {
  total: number
  issueMeta: unknown
}

const main = async (): Promise<void> => {
  const dataDir = mkdtempSync(join(tmpdir(), 'factory-admin-console-'))
  let server: RunningServer | null = null
  let admin: RunningAdminServer | null = null
  try {
    server = await startServer({
      port: 0,
      host: '127.0.0.1',
      staticDir: resolve('docs'),
      serveStatic: false,
      dataDir,
      tickMs: 3_600_000,
      autosaveMs: 3_600_000
    })
    admin = await startAdminServer({
      port: 0,
      host: '127.0.0.1',
      dataDir,
      adminPassword: 'admin-console-pass',
      trustedProxies: [],
      context: {
        dataDir,
        serverPort: server.port,
        startedAt: Date.now(),
        contentDir: resolve('mods'),
        domain: new AdminDomainService(server.room, server.room.accounts, server.room.state),
        config: server.config,
        content: () => contentMetaOf(getActiveContent()),
        plugins: () => null,
        pluginSimHash: () => null
      }
    })
    const base = `http://127.0.0.1:${admin.port}`

    // 登录并取会话
    const loginResponse = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'admin-console-pass' })
    })
    assert.equal(loginResponse.status, 200)
    const cookie = (loginResponse.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    assert.ok(cookie.startsWith('fv_admin='), '未拿到后台会话 Cookie')
    const session = (await (await fetch(`${base}/api/session`, { headers: { cookie } })).json()) as { csrf: string }
    const csrf = session.csrf
    assert.ok(csrf, '未拿到 CSRF token')

    const call = async <T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<CallResult<T>> => {
      const method = init.method ?? 'GET'
      const headers: Record<string, string> = { cookie, 'content-type': 'application/json' }
      if (method !== 'GET') headers['x-admin-csrf'] = csrf
      const response = await fetch(`${base}${path}`, {
        method,
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body)
      })
      const text = await response.text()
      let json: T | null = null
      try {
        json = JSON.parse(text) as T
      } catch {
        json = null
      }
      return { status: response.status, json: json as T, text, headers: response.headers }
    }

    // 1) 态势感知
    const overview = await call<OverviewPayload>('/api/overview')
    assert.equal(overview.status, 200)
    assert.ok(overview.json.metrics.sample, '总览缺少指标样本')
    assert.equal(typeof overview.json.metrics.sample.heapUsedMb, 'number')
    assert.ok(overview.json.health.checks.length >= 5, '依赖健康检查项过少')
    assert.ok(Array.isArray(overview.json.alerts), '总览缺少告警列表')
    assert.ok(overview.json.server.metricsUrl.includes('/metrics'), '总览缺少 Prometheus 地址')

    const metrics = await call<MetricsPayload>('/api/metrics')
    assert.equal(metrics.status, 200)
    assert.ok(metrics.text.includes('factory_online_players'), '指标快照缺少 Prometheus 行')
    assert.ok(metrics.json.prometheusSample.includes('factory_tick_duration_ms_p50'), '指标快照缺少 tick P50')

    const deps = await call<{ checks: Array<{ id: string }> }>('/api/health/deps')
    assert.equal(deps.status, 200)
    assert.ok(deps.json.checks.some(check => check.id === 'disk'))

    // 2) 告警规则
    const alertsBefore = await call<AlertsPayload>('/api/alerts')
    assert.equal(alertsBefore.status, 200)
    assert.ok(alertsBefore.json.rules.length >= 4, '默认告警规则缺失')
    assert.equal(alertsBefore.json.metrics.length, 8, '告警指标数量不对')

    const alertsPut = await call<AlertsPayload>('/api/alerts', {
      method: 'PUT',
      body: {
        rules: [
          { id: 'rule_tick_p95', metric: 'tickP95', op: 'gt', threshold: 150, severity: 'warn', enabled: true },
          { id: 'broken', metric: 'not_a_metric', op: 'gt', threshold: 1, severity: 'warn', enabled: true }
        ]
      }
    })
    assert.equal(alertsPut.status, 200)
    assert.equal(alertsPut.json.rules.length, 1, '无效规则没有被过滤')
    assert.equal(alertsPut.json.issues.length, 1, '无效规则没有回显原因')

    const alertsBad = await call<{ error?: string }>('/api/alerts', { method: 'PUT', body: { rules: 'nope' } })
    assert.equal(alertsBad.status, 400)

    // 3) 配置：预演 → 保存 → 版本 → 回滚
    const preview = await call<PreviewPayload>('/api/config/preview', {
      method: 'POST',
      body: { config: { gameSpeed: 4, maxDevicesPerAccount: 999 } }
    })
    assert.equal(preview.status, 200)
    const speedRow = preview.json.rows.find(row => row.key === 'gameSpeed')
    assert.ok(speedRow, '预演缺少游戏倍速差异')
    assert.equal(speedRow.affectsOnline, true)
    const deviceRow = preview.json.rows.find(row => row.key === 'maxDevicesPerAccount')
    assert.ok(deviceRow, '预演缺少设备上限差异')
    assert.equal(deviceRow.clamped, 32, '预演没有报告服务端收敛值')

    const put = await call<ConfigWritePayload>('/api/config', {
      method: 'PUT',
      body: { note: '冒烟测试', config: { gameSpeed: 4 } }
    })
    assert.equal(put.status, 200)
    assert.deepEqual(put.json.changed, ['gameSpeed'])
    assert.ok(put.json.version, '配置保存没有产生版本号')

    const history = await call<HistoryPayload>('/api/config/history')
    assert.equal(history.status, 200)
    assert.equal(history.json.versions[0].note, '冒烟测试')

    // 先再改一次，回滚到上一版本才有实际差异
    const put2 = await call<ConfigWritePayload>('/api/config', { method: 'PUT', body: { config: { gameSpeed: 2 } } })
    assert.equal(put2.status, 200)
    assert.deepEqual(put2.json.changed, ['gameSpeed'])

    const rollback = await call<RollbackPayload>('/api/config/rollback', {
      method: 'POST',
      body: { id: put.json.version }
    })
    assert.equal(rollback.status, 200)
    assert.deepEqual(rollback.json.changed, ['gameSpeed'])
    assert.equal(rollback.json.config.gameSpeed, 4, '回滚后配置值不对')

    const rollbackMissing = await call<{ error?: string }>('/api/config/rollback', {
      method: 'POST',
      body: { id: 'v_nope' }
    })
    assert.equal(rollbackMissing.status, 404)

    // 4) 存档体检与批量干跑
    const audit = await call<SaveAuditPayload>('/api/saves/audit', { method: 'POST', body: {} })
    assert.equal(audit.status, 200)
    assert.equal(typeof audit.json.total, 'number')
    assert.ok(audit.json.issueMeta, '体检缺少问题元信息')

    const batch = await call<BatchPayload>('/api/saves/batch', {
      method: 'POST',
      body: { action: 'backup', ids: ['ghost-player'], dryRun: true }
    })
    assert.equal(batch.status, 200)
    assert.equal(batch.json.dryRun, true)
    assert.deepEqual(batch.json.plan.missing, ['ghost-player'])

    const batchBad = await call<{ error?: string }>('/api/saves/batch', {
      method: 'POST',
      body: { action: 'nuke', ids: ['x'] }
    })
    assert.equal(batchBad.status, 400)
    const batchEmpty = await call<{ error?: string }>('/api/saves/batch', {
      method: 'POST',
      body: { action: 'backup', ids: [] }
    })
    assert.equal(batchEmpty.status, 400)

    // 5) 审计检索与导出
    const auditList = await call<AuditListPayload>('/api/audit?limit=50')
    assert.equal(auditList.status, 200)
    assert.ok(auditList.json.entries.length > 0, '审计没有任何记录')
    const filtered = await call<AuditListPayload>('/api/audit?type=admin.')
    assert.ok(filtered.json.entries.every(entry => entry.type.startsWith('admin.')))
    const csvResponse = await fetch(`${base}/api/audit/export`, { headers: { cookie } })
    assert.equal(csvResponse.status, 200)
    assert.ok(csvResponse.headers.get('content-type')?.includes('text/csv'))
    const csvBytes = new Uint8Array(await csvResponse.arrayBuffer())
    // BOM：Excel 直接打开不乱码（Response.text() 会把 BOM 吃掉，这里看原始字节）
    assert.equal(csvBytes[0], 0xef)
    assert.equal(csvBytes[1], 0xbb)
    assert.equal(csvBytes[2], 0xbf)
    const csvText = new TextDecoder('utf-8').decode(csvBytes)
    assert.ok(csvText.includes('时间,类型,操作者'), 'CSV 缺少表头')

    // 6) 全局搜索
    const search = await call<SearchPayload>(`/api/search?q=${encodeURIComponent('倍速')}`)
    assert.equal(search.status, 200)
    assert.equal(search.json.config.length, 1)
    assert.equal(search.json.config[0].key, 'gameSpeed')

    // 7) 事件流：SSE 首帧
    const stream = await fetch(`${base}/api/events/stream`, { headers: { cookie } })
    assert.equal(stream.status, 200)
    assert.ok(stream.headers.get('content-type')?.includes('text/event-stream'))
    const reader = stream.body!.getReader()
    const first = await reader.read()
    const chunk = new TextDecoder().decode(first.value)
    assert.ok(chunk.includes('"type":"hello"'), 'SSE 首帧不是 hello')
    assert.ok(chunk.includes('"alerts"'), 'SSE 首帧缺少告警快照')
    await reader.cancel()
    console.log('[admin-console] 态势感知 / 告警 / 配置预演与回滚 / 存档体检 / 审计检索 / 搜索 / 事件流 全部正常')
  } finally {
    if (admin) await admin.close()
    if (server) await server.close()
    rmSync(dataDir, { recursive: true, force: true })
  }

  console.log('✅ 后台控制台扩展冒烟测试通过')
}

main().catch(error => {
  console.error('[admin-console] 冒烟测试失败', error)
  process.exit(1)
})
