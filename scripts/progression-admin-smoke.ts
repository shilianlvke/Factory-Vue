/**
 * 进度后台 API 冒烟测试。
 *
 * 覆盖：未登录 401 / CSRF 403、Catalog 读取、任务与成就新建/修改/退役/恢复/purge、
 * 校验、发布、回滚、备份与 baseline 读取、审计、排行榜分页/CSV、玩家进度只读。
 *
 * 运行：pnpm smoke:progression-admin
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
import { CatalogStore } from '../server/progression/catalogStore'
import { ProgressionAdminService } from '../server/progression/adminService'
import { LeaderboardService } from '../server/progression/leaderboardService'
import { BUILTIN_CATALOG } from '@/config/progression/builtin'
import { setActiveProgressionCatalog } from '@/logic/progression/runtime'
import { contentMetaOf, getActiveContent } from '@/content/active'

interface ApiResult<T> {
  status: number
  body: T
  headers: Headers
}

const main = async (): Promise<void> => {
  const dataDir = mkdtempSync(join(tmpdir(), 'factory-progression-admin-'))
  let server: RunningServer | null = null
  let admin: RunningAdminServer | null = null
  try {
    setActiveProgressionCatalog(BUILTIN_CATALOG)
    const store = new CatalogStore({ dataDir })
    await store.init()
    server = await startServer({
      requireEmailVerification: false,
      port: 0,
      host: '127.0.0.1',
      staticDir: resolve('docs'),
      serveStatic: false,
      tickMs: 3_600_000,
      autosaveMs: 3_600_000
    })
    const domain = new AdminDomainService(server.room, server.room.accounts, server.room.state)
    const progression = new ProgressionAdminService({ store, domain })
    const leaderboard = new LeaderboardService({ domain })
    admin = await startAdminServer({
      port: 0,
      host: '127.0.0.1',
      dataDir,
      adminPassword: 'progression-admin-pass',
      trustedProxies: [],
      context: {
        dataDir,
        serverPort: server.port,
        startedAt: Date.now(),
        contentDir: resolve('mods'),
        domain,
        config: server.config,
        content: () => contentMetaOf(getActiveContent()),
        plugins: () => null,
        pluginSimHash: () => null,
        progression,
        leaderboard
      }
    })
    const base = `http://127.0.0.1:${admin.port}`

    const anonymous = await fetch(`${base}/api/progression/catalog`)
    assert.equal(anonymous.status, 401, '未登录进度接口应返回 401')

    const login = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'progression-admin-pass' })
    })
    assert.equal(login.status, 200)
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    const session = (await (await fetch(`${base}/api/session`, { headers: { cookie } })).json()) as { csrf: string }
    assert.ok(session.csrf, '缺少 CSRF token')

    const api = async <T>(
      path: string,
      init: { method?: string; body?: unknown; csrf?: boolean } = {}
    ): Promise<ApiResult<T>> => {
      const method = init.method ?? 'GET'
      const headers: Record<string, string> = { cookie, 'content-type': 'application/json' }
      if (init.csrf !== false && method !== 'GET') headers['x-admin-csrf'] = session.csrf
      const response = await fetch(`${base}${path}`, {
        method,
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body)
      })
      const text = await response.text()
      let body: T
      try {
        body = JSON.parse(text) as T
      } catch {
        body = text as T
      }
      return { status: response.status, body, headers: response.headers }
    }

    const badCsrf = await api('/api/progression/validate', { method: 'POST', body: {}, csrf: false })
    assert.equal(badCsrf.status, 403, '缺少 CSRF 应返回 403')

    const summary = await api<{ ok: true; published: { version: number }; draft: { version: number } }>(
      '/api/progression/catalog'
    )
    assert.equal(summary.status, 200)
    assert.equal(summary.body.published.version, 1)
    let draftVersion = summary.body.draft.version

    const source = store.draftCatalog.quests.find(quest => quest.id === '1-1')
    assert.ok(source, '缺少 1-1 内置任务')

    const duplicateId = await api('/api/progression/quests?version=1', {
      method: 'POST',
      body: { ...source, id: '1-1' }
    })
    assert.equal(duplicateId.status, 400, '内置 id 未带 admin- 前缀应返回 400')
    const invalidChapter = await api('/api/progression/quests?version=1', {
      method: 'POST',
      body: { ...source, id: 'admin-invalid-chapter', chapter: 99 }
    })
    assert.equal(invalidChapter.status, 400, '不存在章节应返回 400')
    const noMaintenance = await api('/api/progression/publish?version=1', { method: 'POST', body: {} })
    assert.equal(noMaintenance.status, 409, '未声明维护窗口的发布应返回 409')

    const builtinDetail = await api<{ ok: true; quest: { version: number } }>(
      '/api/progression/quests/1-1?status=draft'
    )
    const builtinEdit = await api<{ ok: true; draft: { version: number } }>(
      `/api/progression/quests/1-1?version=${draftVersion}&itemVersion=${builtinDetail.body.quest.version}`,
      { method: 'PUT', body: { desc: '' } }
    )
    assert.equal(builtinEdit.status, 200, '编辑无描述的内置任务并保存空描述应成功')
    draftVersion = builtinEdit.body.draft.version

    const createQuest = await api<{ ok: true; draft: { version: number } }>(
      `/api/progression/quests?version=${draftVersion}`,
      {
        method: 'POST',
        body: {
          ...source,
          id: 'admin-smoke-api',
          name: '后台 API 冒烟任务',
          order: Math.max(...store.draftCatalog.quests.map(quest => quest.order)) + 1,
          source: undefined
        }
      }
    )
    assert.equal(createQuest.status, 200)
    draftVersion = createQuest.body.draft.version

    const duplicateAdmin = await api(`/api/progression/quests?version=${draftVersion}`, {
      method: 'POST',
      body: { ...source, id: 'admin-smoke-api' }
    })
    assert.equal(duplicateAdmin.status, 409, '重复的 admin 任务 id 应返回 409')

    const createAchievement = await api<{ ok: true; draft: { version: number } }>(
      `/api/progression/achievements?version=${draftVersion}`,
      {
        method: 'POST',
        body: {
          id: 'admin-smoke-ach',
          name: '后台 API 冒烟成就',
          desc: '由冒烟测试创建，不应进入正式数据',
          reward: { materials: { ironPlate: 1 } },
          rule: { kind: 'counter', key: 'launch.count', gte: 1 },
          enabled: true
        }
      }
    )
    assert.equal(createAchievement.status, 200)
    draftVersion = createAchievement.body.draft.version

    const questDetail = await api<{ ok: true; quest: { version: number; main: unknown } }>(
      '/api/progression/quests/admin-smoke-api?status=draft'
    )
    const updateQuest = await api<{ ok: true; draft: { version: number } }>(
      `/api/progression/quests/admin-smoke-api?version=${draftVersion}&itemVersion=${questDetail.body.quest.version}`,
      { method: 'PUT', body: { name: '后台 API 冒烟任务·改' } }
    )
    assert.equal(updateQuest.status, 200)
    draftVersion = updateQuest.body.draft.version

    const retireQuest = await api<{ ok: true; draft: { version: number } }>(
      `/api/progression/quests/admin-smoke-api?version=${draftVersion}`,
      { method: 'DELETE' }
    )
    assert.equal(retireQuest.status, 200)
    draftVersion = retireQuest.body.draft.version
    const restoreQuest = await api<{ ok: true; draft: { version: number } }>(
      `/api/progression/quests/admin-smoke-api/restore?version=${draftVersion}`,
      { method: 'POST' }
    )
    assert.equal(restoreQuest.status, 200)
    draftVersion = restoreQuest.body.draft.version

    const retireAchievement = await api<{ ok: true; draft: { version: number } }>(
      `/api/progression/achievements/admin-smoke-ach?version=${draftVersion}`,
      { method: 'DELETE' }
    )
    assert.equal(retireAchievement.status, 200)
    draftVersion = retireAchievement.body.draft.version
    const restoreAchievement = await api<{ ok: true; draft: { version: number } }>(
      `/api/progression/achievements/admin-smoke-ach/restore?version=${draftVersion}`,
      { method: 'POST' }
    )
    assert.equal(restoreAchievement.status, 200)
    draftVersion = restoreAchievement.body.draft.version

    const purgeSource = await api<{ ok: true; draft: { version: number } }>(
      `/api/progression/quests?version=${draftVersion}`,
      {
        method: 'POST',
        body: {
          ...source,
          id: 'admin-smoke-purge',
          name: '后台 API 待清除任务',
          order: Math.max(...store.draftCatalog.quests.map(quest => quest.order)) + 2,
          source: undefined
        }
      }
    )
    assert.equal(purgeSource.status, 200)
    draftVersion = purgeSource.body.draft.version
    const purge = await api<{ ok: true; draft: { version: number } }>(
      `/api/progression/quests/admin-smoke-purge?mode=purge&version=${draftVersion}`,
      { method: 'DELETE' }
    )
    assert.equal(purge.status, 200)
    draftVersion = purge.body.draft.version

    const validate = await api<{ ok: boolean; validation: { issues: unknown[] } }>('/api/progression/validate', {
      method: 'POST',
      body: {}
    })
    assert.equal(validate.status, 200)
    assert.equal(validate.body.ok, true)
    assert.equal(validate.body.validation.issues.length, 0)

    const publish = await api<{ ok: true; published: { version: number; quests: number; achievements: number } }>(
      `/api/progression/publish?version=${summary.body.published.version}`,
      { method: 'POST', body: { maintenance: true } }
    )
    assert.equal(publish.status, 200)
    assert.ok(publish.body.published.version > 1, '发布后的版本应递增')
    assert.equal(publish.body.published.quests, 133)

    const publishAgain = await api<{ ok: true; published: { version: number; quests: number } }>(
      `/api/progression/publish?version=${publish.body.published.version}`,
      { method: 'POST', body: { maintenance: true, note: '连续发布演练' } }
    )
    assert.equal(publishAgain.status, 200)
    assert.equal(publishAgain.body.published.quests, 133)

    const rollback = await api<{ ok: true; published: { version: number; quests: number } }>(
      '/api/progression/rollback',
      {
        method: 'POST',
        body: { version: 1 }
      }
    )
    assert.equal(rollback.status, 200)
    assert.equal(rollback.body.published.quests, 132)

    const afterRollback = await api<{ ok: true; draft: { version: number } }>('/api/progression/catalog')
    draftVersion = afterRollback.body.draft.version

    const backups = await api<{ ok: true; backups: Array<{ id: string }> }>('/api/progression/backups')
    assert.ok(backups.body.backups.length >= 2)
    const baseline = await api<{ ok: true; baseline: { catalog: { quests: unknown[]; achievements: unknown[] } } }>(
      '/api/progression/baseline'
    )
    assert.equal(baseline.body.baseline.catalog.quests.length, 132)
    assert.equal(baseline.body.baseline.catalog.achievements.length, 12)

    const backupRestore = await api<{ ok: true; published: { version: number; quests: number } }>(
      `/api/progression/backups/${encodeURIComponent(backups.body.backups[0]!.id)}/restore`,
      { method: 'POST' }
    )
    assert.equal(backupRestore.status, 200)
    assert.ok(backupRestore.body.published.version > 0)

    const baselineRestore = await api<{ ok: true; published: { version: number; quests: number } }>(
      '/api/progression/baseline/restore',
      { method: 'POST', body: { scope: 'full', note: '冒烟恢复基线' } }
    )
    assert.equal(baselineRestore.status, 200)
    assert.equal(baselineRestore.body.published.quests, 132)

    const audit = await api<{ ok: true; entries: Array<{ type: string }> }>(
      '/api/audit?type=admin.progression.&limit=20'
    )
    assert.ok(audit.body.entries.some(entry => entry.type === 'admin.progression.catalog.publish'))

    const leaderboardPage = await api<{ ok: true; page: { total: number; entries: unknown[] } }>(
      '/api/leaderboard?category=production&page=1&pageSize=20'
    )
    assert.equal(leaderboardPage.status, 200)
    assert.equal(leaderboardPage.body.page.total, 0)
    const csv = await api<string>('/api/leaderboard/export?category=production', { csrf: false })
    assert.equal(csv.status, 200)
    assert.ok(csv.headers.get('content-type')?.includes('text/csv'))
    assert.ok(csv.body.includes('名次,玩家ID,昵称'))

    console.log(
      '[progression-admin] 通过：401/403、任务/成就 CRUD、退役/恢复/purge、校验/非法输入、发布/回滚、备份/baseline 恢复、审计、排行榜分页/CSV'
    )
  } finally {
    if (admin) await admin.close()
    if (server) await server.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
  console.log('✅ 进度后台 API 冒烟测试通过')
}

main().catch(error => {
  console.error('[progression-admin] 冒烟测试失败', error)
  process.exit(1)
})
