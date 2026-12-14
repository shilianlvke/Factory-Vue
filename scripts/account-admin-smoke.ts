/**
 * 账号 / 设备绑定 / 后台管理冒烟
 *
 * 覆盖：
 * - 每台设备只能绑定一个账号；同名密码登录可换设备并替换旧设备
 * - 账号资料更新同步到玩家公开档案
 * - v2 存档迁移到 v3（设备表 / 账号资料）
 * - 独立后台登录、CSRF、总览、联机配置、在线存档备份/重置/恢复
 * - 禁用账号后令牌登录被拒绝
 */
import './node-shims'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import WebSocket from 'ws'
import type { ClientMessage, ServerMessage } from '@/core/protocol'
import { PROTOCOL_VERSION } from '@/core/protocol'
import { contentMetaOf, getActiveContent } from '@/content/active'
import { startServer } from '../server/app'
import type { RunningServer } from '../server/app'
import { startAdminServer } from '../server/admin/adminServer'
import type { RunningAdminServer } from '../server/admin/adminServer'
import { AdminDomainService } from '../server/admin/adminDomain'
import { AdminAuth } from '../server/admin/adminAuth'
import { sanitizeName } from '../server/accounts'
import { parseState, STATE_VERSION } from '../server/state'
import { playerShardPath, saveWorld } from '../server/persist'

class TestClient {
  readonly ws: WebSocket
  readonly closed: Promise<{ code: number; reason: string }>
  private readonly buffered: ServerMessage[] = []
  private readonly waiters: Array<{ predicate: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }> =
    []

  constructor(url: string) {
    this.ws = new WebSocket(url)
    this.closed = new Promise(resolveClose => {
      this.ws.on('close', (code: number, reason: Buffer) => resolveClose({ code, reason: reason.toString() }))
    })
    this.ws.on('message', data => {
      const message = JSON.parse(data.toString()) as ServerMessage
      const index = this.waiters.findIndex(waiter => waiter.predicate(message))
      if (index >= 0) {
        const [waiter] = this.waiters.splice(index, 1)
        waiter.resolve(message)
      } else {
        this.buffered.push(message)
      }
    })
  }

  ready(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return Promise.resolve()
    return new Promise((resolveReady, rejectReady) => {
      this.ws.once('open', () => resolveReady())
      this.ws.once('error', rejectReady)
    })
  }

  send(message: ClientMessage): void {
    this.ws.send(JSON.stringify(message))
  }

  next(predicate: (m: ServerMessage) => boolean, timeoutMs = 5000, label = 'message'): Promise<ServerMessage> {
    const index = this.buffered.findIndex(predicate)
    if (index >= 0) {
      const [message] = this.buffered.splice(index, 1)
      return Promise.resolve(message)
    }
    return new Promise((resolveNext, rejectNext) => {
      const timer = setTimeout(() => {
        const at = this.waiters.findIndex(waiter => waiter.resolve === wrappedResolve)
        if (at >= 0) this.waiters.splice(at, 1)
        rejectNext(new Error(`等待 ${label} 超时`))
      }, timeoutMs)
      const wrappedResolve = (message: ServerMessage): void => {
        clearTimeout(timer)
        resolveNext(message)
      }
      this.waiters.push({ predicate, resolve: wrappedResolve })
    })
  }

  close(): void {
    this.ws.close()
  }
}

let spawnSlot = 0

const hello = (name: string, deviceId: string, password?: string, token?: string): ClientMessage => {
  const content = contentMetaOf(getActiveContent())
  const slot = spawnSlot++
  return {
    t: 'hello',
    protocolVersion: PROTOCOL_VERSION,
    name,
    password,
    token,
    deviceId,
    deviceLabel: '账号冒烟设备',
    profile: {
      bio: '',
      avatarUrl: '',
      homeworld: {
        galaxy: 1,
        system: 1 + Math.floor(slot / 10),
        orbit: 1 + (slot % 10),
        planetType: 'lush'
      }
    },
    contentHash: content.hash,
    contentPacks: content.packs
  }
}

const connectPlayer = async (
  port: number,
  name: string,
  deviceId: string,
  options: { password?: string; token?: string } = {}
): Promise<{ client: TestClient; welcome: Extract<ServerMessage, { t: 'welcome' }> }> => {
  const client = new TestClient(`ws://127.0.0.1:${port}/ws`)
  await client.ready()
  client.send(hello(name, deviceId, options.password, options.token))
  const welcome = (await client.next(m => m.t === 'welcome', 5000, `${name} welcome`)) as Extract<
    ServerMessage,
    { t: 'welcome' }
  >
  return { client, welcome }
}

const main = async (): Promise<void> => {
  const dataDir = mkdtempSync(join(tmpdir(), 'factorio-account-'))
  // 首次部署没有环境变量和 admin.json 时，必须生成随机强密码（不得使用 123456），且落盘后再次启动沿用文件
  {
    const defaultAdminDir = mkdtempSync(join(tmpdir(), 'factorio-admin-default-'))
    try {
      const first = new AdminAuth(defaultAdminDir)
      const initialized = first.init()
      assert.equal(initialized.source, 'default')
      assert.ok(
        initialized.generatedPassword && initialized.generatedPassword.length >= 12,
        '首次启动未生成随机后台密码'
      )
      assert.notEqual(initialized.generatedPassword, '123456', '默认后台密码不能是 123456')
      assert.equal(first.login(initialized.generatedPassword!, '127.0.0.1').ok, true)
      assert.equal(first.login('123456', '127.0.0.1').ok, false, '旧默认密码仍可登录')

      const second = new AdminAuth(defaultAdminDir)
      const reloaded = second.init()
      assert.equal(reloaded.source, 'file')
      assert.equal(reloaded.generatedPassword, undefined)
      assert.equal(second.login(initialized.generatedPassword!, '127.0.0.1').ok, true)
    } finally {
      rmSync(defaultAdminDir, { recursive: true, force: true })
    }
  }
  // v2 存档迁移：账号没有 tokens/profile/devices，读入后必须补全
  {
    const legacy = {
      version: 2,
      createdAt: 1,
      gameSpeed: 1,
      locale: 'zh-CN',
      accounts: {
        p_legacy: {
          id: 'p_legacy',
          name: 'Legacy',
          token: 'legacy-token',
          locale: 'zh-CN',
          createdAt: 1,
          lastSeenAt: 2
        }
      },
      players: {},
      planets: {},
      debrisFields: {}
    }
    const migrated = parseState(JSON.stringify(legacy))
    assert.ok(migrated, 'v2 存档迁移失败')
    assert.equal(migrated!.version, STATE_VERSION, `v2 存档版本未升级到 ${STATE_VERSION}`)
    assert.ok(migrated!.accounts.p_legacy!.profile, '旧账号没有补齐资料')
    assert.equal(migrated!.accounts.p_legacy!.profile!.bio, '')
    assert.deepEqual(migrated!.devices, {}, 'v4 旧全局设备表应为空')
    assert.ok(migrated!.accounts.p_legacy!.tokens, '旧账号没有补齐设备令牌表')
  }

  let server: RunningServer | null = null
  let admin: RunningAdminServer | null = null
  const clients: TestClient[] = []
  try {
    server = await startServer({
  requireEmailVerification: false,
      port: 0,
      host: '127.0.0.1',
      staticDir: resolve('docs'),
      serveStatic: false,
      dataDir,
      visibility: 'public',
      tickMs: 3_600_000,
      autosaveMs: 3_600_000
    })
    const gameBase = `http://127.0.0.1:${server.port}`
    admin = await startAdminServer({
      port: 0,
      host: '127.0.0.1',
      dataDir,
      adminPassword: 'admin-test-pass',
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
    const adminBase = `http://127.0.0.1:${admin.port}`

    // 独立后台首页
    const page = await fetch(`${adminBase}/`)
    assert.equal(page.status, 200, '后台首页不可访问')
    const html = await page.text()
    assert.ok(html.includes('联机设置') && html.includes('在线存档'), '后台首页缺少管理模块')
    assert.ok(html.includes('存档迁移') && html.includes('合并账号'), '后台首页缺少存档迁移 / 账号合并界面')
    assert.ok(html.includes('</script>'), '后台首页脚本标签未闭合')
    assert.ok(!html.includes('<\\/script>'), '后台首页脚本闭合标签被构建转义')

    // 登录 + CSRF
    const unauthorized = await fetch(`${adminBase}/api/overview`)
    assert.equal(unauthorized.status, 401, '未登录访问后台接口应 401')
    const badLogin = await fetch(`${adminBase}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'wrong' })
    })
    assert.equal(badLogin.status, 401, '错误后台密码未被拒绝')

    const login = await fetch(`${adminBase}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'admin-test-pass' })
    })
    assert.equal(login.status, 200, '后台登录失败')
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!
    const loginBody = (await login.json()) as { csrf: string }
    assert.ok(cookie.startsWith('fv_admin='), '后台没有下发会话 Cookie')
    assert.ok(loginBody.csrf, '后台没有返回 CSRF token')

    const adminJson = async (
      path: string,
      init: { method?: string; body?: unknown } = {}
    ): Promise<{ status: number; body: Record<string, unknown> }> => {
      const method = init.method ?? 'GET'
      const response = await fetch(`${adminBase}${path}`, {
        method,
        headers: {
          cookie,
          ...(method === 'GET' ? {} : { 'x-admin-csrf': loginBody.csrf, 'content-type': 'application/json' })
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body)
      })
      return { status: response.status, body: (await response.json()) as Record<string, unknown> }
    }

    const overview = await adminJson('/api/overview')
    assert.equal(overview.status, 200, '后台总览接口失败')
    assert.equal((overview.body.server as { port: number }).port, server.port, '后台总览游戏端口不正确')

    const mods = await adminJson('/api/mods')
    assert.equal(mods.status, 200, '后台模组接口失败')
    assert.ok(Array.isArray(mods.body.packs), '后台模组接口缺少内容包列表')
    assert.ok(Array.isArray(mods.body.plugins), '后台模组接口缺少插件列表')

    const accountLogin = async (identifier: string, password: string) => {
      const response = await fetch(`http://127.0.0.1:${server!.port}/api/account/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password })
      })
      return { status: response.status, body: (await response.json()) as Record<string, unknown> }
    }

    // 同一台设备可以注册多个账号；设备替换只影响当前账号
    const alice = await connectPlayer(server.port, 'Alice', 'device-alpha-0001', { password: 'alice-pass' })
    clients.push(alice.client)
    assert.equal(alice.welcome.device?.id, 'device-alpha-0001')
    assert.ok(alice.welcome.device?.secret, '登录没有下发设备密钥')
    assert.equal(alice.welcome.account?.name, 'Alice')

    // 新设备登录只校验账号密码，不应绑定设备或踢掉现有连接
    const aliceBindingsBefore = Object.keys(
      server.room.state.accounts[alice.welcome.playerId]?.deviceBindings ?? {}
    ).length
    const loginOk = await accountLogin('Alice', 'alice-pass')
    assert.equal(loginOk.status, 200, '账号恢复接口拒绝了正确密码')
    assert.equal((loginOk.body.account as { name: string }).name, 'Alice')
    assert.deepEqual((loginOk.body.account as { devices: unknown[] }).devices, [], '账号恢复接口泄露了设备列表')
    assert.equal(
      Object.keys(server.room.state.accounts[alice.welcome.playerId]?.deviceBindings ?? {}).length,
      aliceBindingsBefore,
      '账号恢复接口不应绑定新设备'
    )
    const loginBad = await accountLogin('Alice', 'wrong-pass')
    assert.equal(loginBad.status, 401, '账号恢复接口没有拒绝错误密码')
    assert.equal(loginBad.body.error, 'invalid_credentials')
    const loginMissing = await accountLogin('NoSuchPilot', 'whatever')
    assert.equal(loginMissing.body.error, 'invalid_credentials', '不存在的账号泄露了存在性')

    const bobShared = await connectPlayer(server.port, 'Bob', 'device-alpha-0001', { password: 'bob-pass' })
    clients.push(bobShared.client)
    assert.notEqual(bobShared.welcome.playerId, alice.welcome.playerId, '同一设备注册第二个账号没有创建独立玩家')
    assert.equal(bobShared.welcome.account?.name, 'Bob')
    assert.equal(
      server.room.state.accounts[bobShared.welcome.playerId]?.deviceBindings?.['device-alpha-0001']?.accountId,
      bobShared.welcome.playerId,
      '第二个账号没有拿到独立设备绑定'
    )

    // 同名密码换设备：默认设备上限 1，只替换 Alice 在旧设备上的绑定
    const aliceSecond = await connectPlayer(server.port, 'Alice', 'device-alpha-0002', { password: 'alice-pass' })
    clients.push(aliceSecond.client)
    assert.equal(aliceSecond.welcome.playerId, alice.welcome.playerId, '换设备登录没有回到同一玩家')
    assert.equal(aliceSecond.welcome.device?.replaced?.id, 'device-alpha-0001', '未自动解绑旧设备')
    const oldClosed = await alice.client.closed
    assert.equal(oldClosed.reason, 'device_replaced', '旧设备连接未被断开')
    // 同一设备上的 Bob 不应被 Alice 的设备替换误踢
    const bobClosed = await Promise.race([
      bobShared.client.closed.then(() => true),
      new Promise<boolean>(resolve => setTimeout(() => resolve(false), 200))
    ])
    assert.equal(bobClosed, false, '同设备其它账号被设备替换误踢')

    // 账号资料：昵称 + 简介 + 头像同步到玩家档案
    aliceSecond.client.send({
      t: 'account',
      requestId: 'profile-1',
      action: 'profile',
      nickname: 'Alice Prime',
      bio: '联机测试档案',
      avatarUrl: 'data:image/png;base64,AAAA'
    })
    const profileResult = (await aliceSecond.client.next(
      m => m.t === 'account' && m.requestId === 'profile-1',
      5000,
      '资料更新'
    )) as Extract<ServerMessage, { t: 'account' }>
    assert.equal(profileResult.ok, true, `资料更新失败：${profileResult.error}`)
    assert.equal(profileResult.account?.name, 'Alice Prime')
    assert.equal(profileResult.account?.profile.bio, '联机测试档案')
    assert.equal(server.room.profileOf(alice.welcome.playerId)?.name, 'Alice Prime', '玩家档案昵称未同步')
    assert.equal(server.room.profileOf(alice.welcome.playerId)?.profile?.bio, '联机测试档案', '玩家档案简介未同步')

    // 后台账号列表
    const accounts = await adminJson('/api/accounts')
    const listed = (accounts.body.accounts as Array<{ id: string; name: string; devices: unknown[] }>).find(
      item => item.id === alice.welcome.playerId
    )
    assert.ok(listed, '后台账号列表缺少 Alice')
    assert.equal(listed!.name, 'Alice Prime')
    assert.equal(listed!.devices.length, 1, '账号设备数不正确')

    // 设备上限热更新：放宽后允许第二台设备，收紧后立即解绑最早设备
    const widen = await adminJson('/api/config', { method: 'PUT', body: { maxDevicesPerAccount: 2 } })
    assert.equal(widen.status, 200, '放宽设备上限失败')
    const aliceThird = await connectPlayer(server.port, 'Alice Prime', 'device-alpha-0003', { password: 'alice-pass' })
    clients.push(aliceThird.client)
    let devicesNow = (await adminJson('/api/accounts')).body.accounts as Array<{ id: string; devices: unknown[] }>
    assert.equal(
      devicesNow.find(item => item.id === alice.welcome.playerId)!.devices.length,
      2,
      '放宽设备上限后没有保留两台设备'
    )
    const tighten = await adminJson('/api/config', { method: 'PUT', body: { maxDevicesPerAccount: 1 } })
    assert.equal(tighten.status, 200, '收紧设备上限失败')
    devicesNow = (await adminJson('/api/accounts')).body.accounts as Array<{ id: string; devices: unknown[] }>
    assert.equal(
      devicesNow.find(item => item.id === alice.welcome.playerId)!.devices.length,
      1,
      '收紧设备上限后没有立即解绑多余设备'
    )

    // 在线存档：列表 / 备份 / 重置 / 恢复
    const saves = await adminJson('/api/saves')
    assert.equal(saves.status, 200, '后台存档列表失败')
    const save = (saves.body.saves as Array<{ id: string; online: boolean }>).find(
      item => item.id === alice.welcome.playerId
    )
    assert.ok(save, '后台存档列表缺少 Alice 的在线存档')
    assert.equal(save!.online, true, 'Alice 在线状态不正确')
    const beforeFactory = JSON.stringify(server.room.state.players[alice.welcome.playerId]!.factory)

    const backup = await adminJson(`/api/saves/${alice.welcome.playerId}/backup`, { method: 'POST', body: {} })
    assert.equal(backup.status, 200, `备份失败：${JSON.stringify(backup.body)}`)
    const backupId = (backup.body.backup as { id: string }).id

    const reset = await adminJson(`/api/saves/${alice.welcome.playerId}/reset`, { method: 'POST', body: {} })
    assert.equal(reset.status, 200, '重置存档失败')
    assert.equal(reset.body.wasOnline, true, '重置在线存档未报告在线状态')

    const restore = await adminJson(`/api/saves/${alice.welcome.playerId}/restore`, {
      method: 'POST',
      body: { backupId }
    })
    assert.equal(restore.status, 200, `恢复存档失败：${JSON.stringify(restore.body)}`)
    assert.equal(restore.body.ok, true, '恢复存档未成功')
    assert.equal(restore.body.saved, true, '恢复后没有立即写回玩家分片')
    const restoredPlayer = server.room.state.players[alice.welcome.playerId]!
    assert.equal(JSON.stringify(restoredPlayer.factory), beforeFactory, '恢复后的工厂数据与备份不一致')

    // 导入存档：覆盖指定账号，导入前自动备份
    const imported = structuredClone(restoredPlayer)
    imported.points = 654
    const importResult = await adminJson('/api/saves/import', {
      method: 'POST',
      body: { player: imported, targetId: alice.welcome.playerId, note: 'smoke import' }
    })
    assert.equal(importResult.status, 200, `导入存档失败：${JSON.stringify(importResult.body)}`)
    assert.equal(importResult.body.ok, true, '导入存档未成功')
    assert.equal(importResult.body.saved, true, '导入后没有立即写回玩家分片')
    assert.equal(
      (importResult.body.backup as { reason: string }).reason,
      'before_import',
      '导入前没有自动备份目标存档'
    )
    assert.equal(server.room.state.players[alice.welcome.playerId]!.points, 654, '导入后目标进度不正确')

    // 存档迁移 / 复制：目标保留账号身份与母星，只接管游戏进度
    const bob = await connectPlayer(server.port, 'Bob', 'device-bob-0001', { password: 'bob-pass' })
    clients.push(bob.client)
    const aliceHomePlanet = server.room.state.players[alice.welcome.playerId]!.planets[0]!.id
    server.room.state.players[bob.welcome.playerId]!.points = 456
    const copyMigration = await adminJson(`/api/saves/${alice.welcome.playerId}/migrate`, {
      method: 'POST',
      body: { sourceId: bob.welcome.playerId, mode: 'copy' }
    })
    assert.equal(copyMigration.status, 200, `复制存档失败：${JSON.stringify(copyMigration.body)}`)
    assert.equal(copyMigration.body.ok, true, '复制存档未成功')
    assert.ok((copyMigration.body.backup as { id: string }).id, '复制前没有备份目标存档')
    assert.equal(server.room.state.players[alice.welcome.playerId]!.points, 456, '复制后目标进度不正确')
    assert.ok(server.room.state.players[bob.welcome.playerId], '复制模式不应删除源存档')
    assert.equal(server.room.state.players[alice.welcome.playerId]!.name, 'Alice Prime', '复制后目标昵称被覆盖')
    assert.equal(
      server.room.state.players[alice.welcome.playerId]!.planets[0]!.id,
      aliceHomePlanet,
      '复制后目标母星被替换'
    )

    // 迁移模式：源玩家存档从世界与分片移除，账号保留
    const carol = await connectPlayer(server.port, 'Carol', 'device-carol-0001', { password: 'carol-pass' })
    clients.push(carol.client)
    server.room.state.players[carol.welcome.playerId]!.points = 789
    const carolShard = playerShardPath(dataDir, carol.welcome.playerId)
    saveWorld(join(dataDir, 'world.json'), server.room.state, [carol.welcome.playerId])
    assert.equal(existsSync(carolShard), true, '迁移前源分片不存在')
    const moveMigration = await adminJson(`/api/saves/${bob.welcome.playerId}/migrate`, {
      method: 'POST',
      body: { sourceId: carol.welcome.playerId, mode: 'move' }
    })
    assert.equal(moveMigration.status, 200, `迁移存档失败：${JSON.stringify(moveMigration.body)}`)
    assert.equal(moveMigration.body.ok, true, '迁移存档未成功')
    assert.ok((moveMigration.body.sourceBackup as { id: string }).id, '迁移模式没有备份源存档')
    assert.equal(server.room.state.players[bob.welcome.playerId]!.points, 789, '迁移后目标进度不正确')
    assert.equal(server.room.state.players[carol.welcome.playerId], undefined, '迁移后源玩家仍然存在')
    assert.ok(server.room.state.accounts[carol.welcome.playerId], '迁移后源账号不应被删除')
    assert.equal(existsSync(carolShard), false, '迁移后源分片仍然存在')

    // 重复 / 孤儿存档标记
    assert.equal(sanitizeName('Ssss\u200b '), 'Ssss', '昵称清洗没有去掉零宽字符 / 首尾空格')
    const bobAccount = server.room.state.accounts[bob.welcome.playerId]!
    server.room.state.accounts['p_legacy_space'] = {
      ...bobAccount,
      id: 'p_legacy_space',
      name: 'Ssss\u200b ',
      tokens: {}
    }
    try {
      assert.equal(server.room.accounts.findByName('Ssss')?.id, 'p_legacy_space', '历史昵称的不可见字符绕过了查重')
    } finally {
      delete server.room.state.accounts['p_legacy_space']
    }
    server.room.state.accounts['p_dupe_bob'] = {
      ...bobAccount,
      id: 'p_dupe_bob',
      tokens: {}
    }
    try {
      const savesWithDupe = await adminJson('/api/saves')
      const bobSave = (
        savesWithDupe.body.saves as Array<{ id: string; duplicateName: boolean; accountExists: boolean }>
      ).find(item => item.id === bob.welcome.playerId)
      assert.equal(bobSave?.duplicateName, true, '同名存档没有被标记')
      assert.equal(bobSave?.accountExists, true, '有账号的存档被误判为孤儿')

      const accountsWithDupe = await adminJson('/api/accounts')
      const dupeAccount = (
        accountsWithDupe.body.accounts as Array<{
          id: string
          duplicateName: boolean
          duplicateIds: string[]
        }>
      ).find(item => item.id === bob.welcome.playerId)
      assert.equal(dupeAccount?.duplicateName, true, '同名账号没有被标记')
      assert.deepEqual(dupeAccount?.duplicateIds, ['p_dupe_bob'], '同名账号 ID 列表不正确')

      const orphan = structuredClone(server.room.state.players[bob.welcome.playerId]!)
      orphan.id = 'p_orphan_save'
      orphan.name = 'Orphan'
      server.room.state.players['p_orphan_save'] = orphan
      const savesWithOrphan = await adminJson('/api/saves')
      const orphanSave = (savesWithOrphan.body.saves as Array<{ id: string; accountExists: boolean }>).find(
        item => item.id === 'p_orphan_save'
      )
      assert.equal(orphanSave?.accountExists, false, '没有账号的存档没有被标记为孤儿')
    } finally {
      delete server.room.state.accounts['p_dupe_bob']
      delete server.room.state.players['p_orphan_save']
    }

    // 账号合并：设备与存档迁移到保留账号，被合并账号删除
    const erin = await connectPlayer(server.port, 'Erin', 'device-erin-0001', { password: 'erin-pass' })
    clients.push(erin.client)
    const frank = await connectPlayer(server.port, 'Frank', 'device-frank-0001', { password: 'frank-pass' })
    clients.push(frank.client)
    server.room.state.players[frank.welcome.playerId]!.points = 321
    const mergeResult = await adminJson(`/api/accounts/${erin.welcome.playerId}/merge`, {
      method: 'POST',
      body: { mergeId: frank.welcome.playerId, saveMode: 'merge' }
    })
    assert.equal(mergeResult.status, 200, `合并账号失败：${JSON.stringify(mergeResult.body)}`)
    assert.equal(mergeResult.body.ok, true, '合并账号未成功')
    assert.equal(mergeResult.body.devicesMoved, 1, '合并后转移的设备数不正确')
    assert.equal(server.room.state.accounts[frank.welcome.playerId], undefined, '被合并账号仍然存在')
    assert.equal(server.room.state.players[frank.welcome.playerId], undefined, '被合并账号的存档仍然存在')
    assert.equal(server.room.state.players[erin.welcome.playerId]!.points, 321, '合并后保留账号没有接管被合并存档')
    assert.equal(server.room.state.players[erin.welcome.playerId]!.name, 'Erin', '合并后保留账号昵称被覆盖')
    assert.equal(
      server.room.state.accounts[erin.welcome.playerId]?.deviceBindings?.['device-frank-0001']?.accountId,
      erin.welcome.playerId,
      '被合并账号的设备没有转移'
    )
    assert.equal(
      server.room.state.accounts[erin.welcome.playerId]?.deviceBindings?.['device-erin-0001']?.accountId,
      erin.welcome.playerId,
      '保留账号的原设备丢失'
    )

    // 合并时保留当前账号存档：被合并账号的进度丢弃，但设备仍转移
    const gina = await connectPlayer(server.port, 'Gina', 'device-gina-0001', { password: 'gina-pass' })
    clients.push(gina.client)
    const hank = await connectPlayer(server.port, 'Hank', 'device-hank-0001', { password: 'hank-pass' })
    clients.push(hank.client)
    server.room.state.players[gina.welcome.playerId]!.points = 111
    server.room.state.players[hank.welcome.playerId]!.points = 222
    const keepMerge = await adminJson(`/api/accounts/${gina.welcome.playerId}/merge`, {
      method: 'POST',
      body: { mergeId: hank.welcome.playerId, saveMode: 'keep' }
    })
    assert.equal(keepMerge.status, 200, `保留存档合并失败：${JSON.stringify(keepMerge.body)}`)
    assert.equal(server.room.state.players[gina.welcome.playerId]!.points, 111, '保留存档模式不应覆盖当前进度')
    assert.equal(server.room.state.players[hank.welcome.playerId], undefined, '保留存档模式没有删除被合并存档')
    assert.equal(
      server.room.state.accounts[gina.welcome.playerId]?.deviceBindings?.['device-hank-0001']?.accountId,
      gina.welcome.playerId,
      '保留存档模式没有转移设备'
    )

    // 联机配置：关闭注册后新账号被拒绝
    const configUpdate = await adminJson('/api/config', {
      method: 'PUT',
      body: { registrationMode: 'closed', motd: '后台维护公告' }
    })
    assert.equal(configUpdate.status, 200, '联机配置更新失败')
    assert.ok((configUpdate.body.changed as string[]).includes('registrationMode'), '配置更新未报告变更字段')
    assert.equal((configUpdate.body.config as { motd: string }).motd, '后台维护公告')

    const charlie = new TestClient(`ws://127.0.0.1:${server.port}/ws`)
    clients.push(charlie)
    await charlie.ready()
    charlie.send(hello('Charlie', 'device-charlie-0001', 'charlie-pass'))
    const closedRegistration = (await charlie.next(m => m.t === 'error', 3000, '关闭注册')) as Extract<
      ServerMessage,
      { t: 'error' }
    >
    assert.equal(closedRegistration.message, 'auth:registration_closed', '关闭注册后仍可注册')

    // 禁用账号：即使持有旧令牌也不能登录
    const disable = await adminJson(`/api/accounts/${alice.welcome.playerId}/status`, {
      method: 'POST',
      body: { status: 'disabled' }
    })
    assert.equal(disable.status, 200, '禁用账号失败')
    const disabledLogin = new TestClient(`ws://127.0.0.1:${server.port}/ws`)
    clients.push(disabledLogin)
    await disabledLogin.ready()
    disabledLogin.send(hello('Alice Prime', 'device-alpha-0002', undefined, aliceThird.welcome.token))
    const disabledError = (await disabledLogin.next(m => m.t === 'error', 3000, '禁用账号登录')) as Extract<
      ServerMessage,
      { t: 'error' }
    >
    assert.equal(disabledError.message, 'auth:account_disabled', '禁用账号仍可用旧令牌登录')

    // 恢复启用，便于后续手动使用测试服
    await adminJson(`/api/accounts/${alice.welcome.playerId}/status`, {
      method: 'POST',
      body: { status: 'active' }
    })

    // 自助注销：账号、设备与玩家分片都要删除，避免重启后“复活”
    await adminJson('/api/config', { method: 'PUT', body: { registrationMode: 'open' } })
    const dave = await connectPlayer(server.port, 'Dave', 'device-dave-0001', { password: 'dave-pass' })
    clients.push(dave.client)
    const daveShard = playerShardPath(dataDir, dave.welcome.playerId)
    saveWorld(join(dataDir, 'world.json'), server.room.state, [dave.welcome.playerId])
    assert.equal(existsSync(daveShard), true, '注销前玩家分片不存在')
    dave.client.send({ t: 'account', requestId: 'delete-dave', action: 'delete', password: 'dave-pass' })
    const deleted = (await dave.client.next(
      m => m.t === 'account' && m.requestId === 'delete-dave',
      5000,
      '注销账号'
    )) as Extract<ServerMessage, { t: 'account' }>
    assert.equal(deleted.ok, true, `注销账号失败：${deleted.error}`)
    assert.equal(existsSync(daveShard), false, '注销后玩家分片仍然存在')
    assert.equal(server.room.state.accounts[dave.welcome.playerId], undefined, '注销后账号仍然存在')

    // 修改后台密码后旧会话必须失效
    const passwordChange = await adminJson('/api/admin-password', {
      method: 'POST',
      body: { current: 'admin-test-pass', next: 'admin-test-pass-2' }
    })
    assert.equal(passwordChange.status, 200, '修改后台密码失败')
    const oldSession = await fetch(`${adminBase}/api/overview`, { headers: { cookie } })
    assert.equal(oldSession.status, 401, '修改后台密码后旧会话仍然有效')
    const relogin = await fetch(`${adminBase}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'admin-test-pass-2' })
    })
    assert.equal(relogin.status, 200, '新后台密码无法登录')

    const health = (await fetch(`${gameBase}/health`).then(response => response.json())) as { ok: boolean }
    assert.equal(health.ok, true, '游戏服务健康检查失败')
    console.log('[account-admin] 同设备多账号 / 换设备 / 资料 / 存档 / 导入 / 配置 / 账号禁用 全部正常')
  } finally {
    for (const client of clients) client.close()
    if (admin) await admin.close()
    if (server) await server.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
}

main().catch(error => {
  console.error('❌ 账号 / 后台冒烟失败', error)
  process.exit(1)
})
