/**
 * C3 模组分发冒烟：
 * - /api/mods/manifest 与 zip 下载的哈希、版本、内容 hash 一致；
 * - 浏览器 zip 解析可安装插件包，并复现服务端内容 hash；
 * - 缺失/版本不一致/多余包生成正确的同步计划；
 * - 恶意包（路径穿越、codeHash 不符）被服务端与客户端拒绝；
 * - 后台暂存 → 启用 → 备份 → 回滚 → pin 流程可用。
 */
import './node-shims'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { zipSync, unzipSync } from 'fflate'
import { WebSocket } from 'ws'
import { PROTOCOL_VERSION } from '@/core/protocol'
import type { ServerMessage } from '@/core/protocol'
import { contentMetaOf } from '@/content/active'
import { startServer } from '../server/app'
import { loadServerContent } from '../server/contentNode'
import { readPluginDirectoryPackages } from '../server/pluginNode'
import { setActivePlugins } from '@/plugins/active'
import { PluginSupervisor } from '@/plugins/supervisor'
import { buildModManifest } from '../server/modDistribution'
import {
  enableStagedMod,
  listModBackups,
  readModArchive,
  rollbackMod,
  setModPin,
  stageModUpload
} from '../server/modAdmin'
import { setActiveContent } from '@/content/active'
import { parseContentPackZip } from '@/content/loaderBrowser'
import { createContentIndex } from '@/content/runtime'
import { planModSync, type LocalModState } from '@/content/modSync'

const root = resolve(process.cwd())
const modsDir = join(root, 'mods')
const content = loadServerContent({ contentDir: modsDir })
setActiveContent(content.index)
const supervisor = await PluginSupervisor.create(readPluginDirectoryPackages(modsDir), {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'mods-smoke'
})
setActivePlugins(supervisor)
assert.equal(supervisor.errorsList().length, 0, supervisor.errorsList().join('\n'))

const dataDir = mkdtempSync(join(tmpdir(), 'factory-mods-'))
const running = await startServer({
  requireEmailVerification: false,
  port: 0,
  host: '127.0.0.1',
  dataDir,
  contentDir: modsDir,
  staticDir: join(root, 'docs'),
  serveStatic: false,
  tickMs: 60_000
})

try {
  const base = `http://127.0.0.1:${running.port}`
  const manifest = (await fetch(`${base}/api/mods/manifest`).then(response => response.json())) as ReturnType<
    typeof buildModManifest
  >
  assert.equal(manifest.content.hash, content.index.hash, '清单内容 hash 应与服务端一致')
  assert.ok(manifest.warnings.length === 0, manifest.warnings.join('；'))
  const pluginPackage = manifest.packages.find(pkg => pkg.id === 'example-arc-furnace')
  assert.ok(pluginPackage, '清单应包含示例插件包')
  assert.equal(pluginPackage!.version, '1.0.0')
  assert.match(pluginPackage!.sha256, /^[0-9a-f]{64}$/)
  assert.ok(
    manifest.plugins.items.some(plugin => plugin.id === 'example-arc-furnace'),
    '清单应包含插件握手信息'
  )

  const download = await fetch(
    `${base}/api/mods/download?id=${encodeURIComponent(pluginPackage!.id)}&version=${encodeURIComponent(pluginPackage!.version)}`
  )
  assert.equal(download.status, 200)
  assert.equal(download.headers.get('X-Mod-Sha256'), pluginPackage!.sha256)
  const bytes = new Uint8Array(await download.arrayBuffer())
  const actualHash = createHash('sha256').update(bytes).digest('hex')
  assert.equal(actualHash, pluginPackage!.sha256, '下载包 SHA-256 应与清单一致')
  const entries = unzipSync(bytes)
  assert.ok(entries['pack.json'], '下载包应包含 pack.json')
  assert.ok(entries['manifest.json'], '下载包应包含 manifest.json')
  assert.ok(entries['plugin.wasm'], '下载包应包含插件 WASM')

  // 浏览器解析 + 内容装配：下载全部服务端包后应复现服务端内容 hash。
  const bundles = []
  let parsedPlugin: Awaited<ReturnType<typeof parseContentPackZip>> | null = null
  for (const pkg of manifest.packages) {
    const response = await fetch(
      `${base}/api/mods/download?id=${encodeURIComponent(pkg.id)}&version=${encodeURIComponent(pkg.version)}`
    )
    assert.equal(response.status, 200, `下载 ${pkg.id} 失败`)
    const zipBytes = new Uint8Array(await response.arrayBuffer())
    const parsed = await parseContentPackZip(new File([zipBytes], pkg.fileName, { type: 'application/zip' }))
    assert.equal(parsed.bundle.manifest.id, pkg.id)
    assert.equal(parsed.bundle.manifest.version, pkg.version)
    if (pkg.id === 'example-arc-furnace') parsedPlugin = parsed
    bundles.push(parsed.bundle)
  }
  assert.ok(parsedPlugin?.plugin?.wasm && parsedPlugin.plugin.wasm.byteLength > 0, '浏览器应解析出插件 WASM')
  const clientIndex = createContentIndex(bundles, { allowExternalBehaviors: true })
  assert.equal(clientIndex.hash, content.index.hash, '客户端安装后的内容 hash 应与服务端一致')

  // 两个客户端使用同步后的内容/插件握手，均应进入；缺插件客户端被明确拒绝。
  const clientSupervisor = await PluginSupervisor.create(
    [
      {
        manifest: parsedPlugin!.plugin!.manifest,
        wasm: parsedPlugin!.plugin!.wasm,
        panels: parsedPlugin!.plugin!.panels,
        source: 'file',
        content: parsedPlugin!.bundle
      }
    ],
    { content: clientIndex, gameVersion: '2.0.0' }
  )
  assert.equal(clientSupervisor.errorsList().length, 0, clientSupervisor.errorsList().join('\n'))
  assert.equal(clientSupervisor.simHash, supervisor.simHash, '客户端插件 simHash 应与服务端一致')

  const clientMeta = contentMetaOf(clientIndex)
  const joinClient = (name: string, deviceId: string, simHash: string): Promise<ServerMessage> =>
    new Promise((resolveJoin, rejectJoin) => {
      const socket = new WebSocket(`ws://127.0.0.1:${running.port}/ws`)
      const timer = setTimeout(() => rejectJoin(new Error(`${name} 握手超时`)), 5000)
      socket.once('open', () => {
        socket.send(
          JSON.stringify({
            t: 'hello',
            protocolVersion: PROTOCOL_VERSION,
            name,
            password: 'mods-smoke-pass',
            profile: {
              bio: '',
              avatarUrl: '',
              homeworld: { galaxy: 1, system: 1, orbit: name === 'ModClientA' ? 1 : 2, planetType: 'lush' }
            },
            deviceId,
            deviceLabel: 'Mods Smoke',
            contentHash: clientMeta.hash,
            contentPacks: clientMeta.packs,
            simHash,
            plugins: clientSupervisor.simulationPlugins()
          })
        )
      })
      socket.once('message', raw => {
        clearTimeout(timer)
        socket.close()
        resolveJoin(JSON.parse(String(raw)) as ServerMessage)
      })
      socket.once('error', error => {
        clearTimeout(timer)
        rejectJoin(error)
      })
    })
  const first = await joinClient('ModClientA', 'mods-smoke-device-a', clientSupervisor.simHash)
  const second = await joinClient('ModClientB', 'mods-smoke-device-b', clientSupervisor.simHash)
  assert.equal(first.t, 'welcome', JSON.stringify(first))
  assert.equal(second.t, 'welcome', JSON.stringify(second))
  const missing = await joinClient('ModClientC', 'mods-smoke-device-c', 'deadbeefdeadbeef')
  assert.equal(missing.t, 'error')
  assert.match((missing as { message: string }).message, /plugin mismatch/)
  clientSupervisor.dispose()

  // 同步计划：缺失 → 下载；版本不同 → 下载；本地多余 → 禁用；完全一致 → upToDate。
  const empty: LocalModState = { packs: [], plugins: [] }
  const needPlan = planModSync(manifest, empty)
  assert.equal(needPlan.upToDate, false)
  assert.ok(needPlan.need.some(pkg => pkg.id === 'example-arc-furnace'))
  assert.deepEqual(needPlan.unavailable, [])

  const exact: LocalModState = {
    packs: manifest.packages.map(pkg => ({ id: pkg.id, version: pkg.version, enabled: true })),
    plugins: manifest.plugins.items.map(plugin => ({
      id: plugin.id,
      version: plugin.version,
      codeHash: plugin.codeHash
    }))
  }
  assert.equal(planModSync(manifest, exact).upToDate, true, '完全一致时不应触发同步')

  const versionMismatch = planModSync(manifest, {
    ...exact,
    packs: [{ id: 'example-arc-furnace', version: '0.9.0', enabled: true }]
  })
  assert.ok(versionMismatch.need.some(pkg => pkg.id === 'example-arc-furnace'))

  const extra = planModSync(manifest, {
    ...exact,
    packs: [...exact.packs, { id: 'local-only', version: '1.0.0', enabled: true }]
  })
  assert.ok(
    extra.disable.some(pack => pack.id === 'local-only'),
    '本地多余包应提示禁用'
  )

  // 恶意包：路径穿越与 codeHash 不符都必须拒绝。
  const evilZip = zipSync({ '../evil.txt': new Uint8Array([1, 2, 3]) })
  assert.equal(readModArchive(evilZip).ok, false, '服务端应拒绝路径穿越 zip')
  await assert.rejects(() => parseContentPackZip(new File([evilZip], 'evil.zip')), /非法路径/)

  const badHash = zipSync({
    'manifest.json': new TextEncoder().encode(
      JSON.stringify({
        id: 'bad-hash-plugin',
        name: 'Bad Hash',
        version: '1.0.0',
        apiVersion: 1,
        side: 'simulation',
        entry: 'plugin.wasm',
        codeHash: 'f'.repeat(64)
      })
    ),
    'plugin.wasm': new Uint8Array([0x00, 0x61, 0x73, 0x6d])
  })
  assert.equal(readModArchive(badHash).ok, false, '服务端应拒绝 codeHash 不符的插件包')

  // 后台流程：暂存 → pin 拦截 → 启用 → 再次启用产生备份 → 回滚。
  const workDir = mkdtempSync(join(tmpdir(), 'factory-mods-admin-'))
  try {
    const contentDir = join(workDir, 'mods')
    mkdirSync(contentDir, { recursive: true })
    const staged = stageModUpload(workDir, bytes)
    assert.equal(staged.ok, true, staged.ok ? '' : staged.issues.join('；'))
    if (!staged.ok) throw new Error('stage failed')
    assert.equal(staged.staged.id, 'example-arc-furnace')
    assert.equal(listModBackups(workDir).length, 0)
    assert.equal(setModPin(workDir, 'example-arc-furnace', '9.9.9').ok, true)
    const blocked = enableStagedMod(workDir, contentDir, staged.staged.uploadId)
    assert.equal(blocked.ok, false)
    if (!blocked.ok) assert.equal(blocked.error, 'version_pinned')
    assert.equal(setModPin(workDir, 'example-arc-furnace', null).ok, true)
    const enabled = enableStagedMod(workDir, contentDir, staged.staged.uploadId)
    assert.equal(enabled.ok, true, enabled.ok ? '' : enabled.error)
    assert.ok(
      readFileSync(join(contentDir, 'example-arc-furnace', 'pack.json'), 'utf8').includes('example-arc-furnace')
    )
    const again = stageModUpload(workDir, bytes)
    assert.equal(again.ok, true)
    if (!again.ok) throw new Error('stage failed')
    const second = enableStagedMod(workDir, contentDir, again.staged.uploadId)
    assert.equal(second.ok, true, second.ok ? '' : second.error)
    if (second.ok) assert.ok(second.backupId, '覆盖旧版本时应自动备份')
    const backups = listModBackups(workDir, 'example-arc-furnace')
    assert.ok(backups.length >= 1, '应存在可回滚备份')
    const rollback = rollbackMod(workDir, contentDir, 'example-arc-furnace', backups[0]!.backupId)
    assert.equal(rollback.ok, true, rollback.ok ? '' : rollback.error)
    assert.ok(
      readFileSync(join(contentDir, 'example-arc-furnace', 'manifest.json'), 'utf8').includes('example-arc-furnace')
    )
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }

  // 确认压测/测试没有写到真实 mods 目录。
  assert.ok(statSync(modsDir).isDirectory())
  assert.equal(readdirSync(modsDir).includes('local-only'), false)
  console.log('[mods-smoke] 通过：清单/下载哈希、客户端装配、同步计划、恶意包拒绝、暂存/启用/回滚/pin')
} finally {
  await running.close()
  supervisor.dispose()
  rmSync(dataDir, { recursive: true, force: true })
}
