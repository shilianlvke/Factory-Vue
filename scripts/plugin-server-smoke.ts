/**
 * 阶段二联机握手冒烟：服务端加载插件后，simHash 不一致拒绝，一致时 welcome 带插件清单。
 */
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { WebSocket } from 'ws'
import { startServer } from '../server/app'
import { loadServerContent } from '../server/contentNode'
import { readPluginDirectoryPackages } from '../server/pluginNode'
import { setActiveContent } from '@/content/active'
import { setActivePlugins } from '@/plugins/active'
import { PluginSupervisor } from '@/plugins/supervisor'
import { contentMetaOf } from '@/content/active'
import type { ServerMessage } from '@/core/protocol'
import { PROTOCOL_VERSION } from '@/core/protocol'

const modsDir = resolve(process.cwd(), 'mods')
const content = loadServerContent({ contentDir: modsDir })
setActiveContent(content.index)
const supervisor = await PluginSupervisor.create(readPluginDirectoryPackages(modsDir), {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'server-smoke'
})
setActivePlugins(supervisor)

const running = await startServer({
  requireEmailVerification: false,
  staticDir: resolve(process.cwd(), 'docs'),
  serveStatic: false,
  tickMs: 1000,
  gameSpeed: 1
})

const base = `http://127.0.0.1:${running.port}`
const info = (await fetch(`${base}/api/info`).then(response => response.json())) as {
  simHash?: string
  plugins?: Array<{ id: string }>
}
assert.equal(info.simHash, supervisor.simHash, '/api/info 应返回当前 simHash')
assert.ok(
  info.plugins?.some(plugin => plugin.id === 'example-arc-furnace'),
  '/api/info 应包含示例插件'
)

function connect(): Promise<WebSocket> {
  return new Promise((resolveSocket, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${running.port}/ws`)
    socket.once('open', () => resolveSocket(socket))
    socket.once('error', reject)
  })
}

function nextMessage(socket: WebSocket): Promise<ServerMessage> {
  return new Promise((resolveMessage, reject) => {
    const timer = setTimeout(() => reject(new Error('等待服务端消息超时')), 3000)
    socket.once('message', raw => {
      clearTimeout(timer)
      resolveMessage(JSON.parse(String(raw)) as ServerMessage)
    })
  })
}

const meta = contentMetaOf(content.index)
const bad = await connect()
bad.send(
  JSON.stringify({
    t: 'hello',
    protocolVersion: PROTOCOL_VERSION,
    name: 'PluginMismatch',
    contentHash: meta.hash,
    contentPacks: meta.packs,
    simHash: 'deadbeefdeadbeef',
    plugins: []
  })
)
const badMessage = await nextMessage(bad)
assert.equal(badMessage.t, 'error')
assert.match((badMessage as { message: string }).message, /plugin mismatch/)
bad.close()

const good = await connect()
const helloMessage = {
  t: 'hello',
  protocolVersion: PROTOCOL_VERSION,
  name: 'PluginGood',
  password: 'test1234',
  contentHash: meta.hash,
  contentPacks: meta.packs,
  simHash: supervisor.simHash,
  uiHash: supervisor.uiHash,
  plugins: supervisor.simulationPlugins()
} as const
good.send(JSON.stringify(helloMessage))
let welcome = (await nextMessage(good)) as Extract<ServerMessage, { t: 'welcome' }>
if (welcome.t !== 'welcome') console.error('welcome failed', welcome)
assert.equal(welcome.t, 'welcome')
if (!welcome.snapshot) {
  const pendingToken = welcome.token
  const playerId = welcome.playerId
  const batch = running.room.requestCandidates(playerId, 'default', { templateId: 'temperate' })
  assert.ok(batch.ok, '候选批次应可生成')
  const candidate = batch.batch.candidates.find(item => item.planets.some(planet => planet.homeworldEligible))
  const planet = candidate?.planets.find(item => item.homeworldEligible)
  assert.ok(candidate && planet, '候选应包含可落户行星')
  const claimed = running.room.claimHomeworld(playerId, 'default', {
    candidateId: candidate!.candidateId,
    planetIndex: planet!.index,
    requestId: 2,
    claimId: 'plugin-server-smoke'
  })
  assert.ok(claimed.ok, '落位应成功')
  good.close()
  await new Promise(resolveSleep => setTimeout(resolveSleep, 80))
  const rejoined = await connect()
  rejoined.send(JSON.stringify({ ...helloMessage, password: undefined, token: pendingToken }))
  welcome = (await nextMessage(rejoined)) as Extract<ServerMessage, { t: 'welcome' }>
  assert.equal(welcome.t, 'welcome')
  rejoined.close()
}
assert.equal(welcome.plugins?.simHash, supervisor.simHash)
const progression = welcome.progression
assert.ok(progression, 'welcome 应带进度 Catalog')
assert.equal(progression.catalog.quests.length, 132)
assert.equal(progression.catalog.achievements.length, 12)
assert.match(progression.revision, /^[a-f0-9]{64}$/)
good.close()

await running.close()
console.log('[plugin-server-smoke] 通过：/api/info、simHash 拒绝、匹配后 welcome 插件清单')
