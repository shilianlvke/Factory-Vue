/**
 * 阶段三信任链冒烟：Ed25519 签名、哈希 allowlist、吊销与未签名策略。
 * 使用示例插件真实 WASM/内容计算哈希，再动态生成开发密钥签名 manifest。
 */
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { loadServerContent } from '../server/contentNode'
import { readPluginDirectoryPackages } from '../server/pluginNode'
import { setActiveContent } from '@/content/active'
import { PluginSupervisor } from '@/plugins/supervisor'
import { hashBytes, hashText } from '@/plugins/hash'
import { pluginSignaturePayload, stableJson, type PluginTrustPolicy } from '@/plugins/trust'
import { parseServerPluginPolicy } from '../server/pluginPolicy'

const root = resolve(process.cwd())
const content = loadServerContent({ contentDir: join(root, 'mods') })
setActiveContent(content.index)
const base = readPluginDirectoryPackages(join(root, 'mods')).find(pkg => pkg.manifest.id === 'example-arc-furnace')!
assert.ok(base?.wasm, '示例插件应存在 WASM')

const codeHash = hashBytes(new Uint8Array(base.wasm!))
const contentHash = base.content ? hashText(stableJson(base.content)) : 'no-content'
const keys = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])
const publicKey = await crypto.subtle.exportKey('raw', keys.publicKey)
const privateKey = keys.privateKey
const keyId = 'dev-key-1'
const publicKeyText = base64url(new Uint8Array(publicKey))

const signedManifest = {
  ...base.manifest,
  publisher: { id: 'dev-publisher', keyId, publicKey: publicKeyText },
  codeHash,
  contentHash
} as typeof base.manifest
signedManifest.signature = {
  algorithm: 'ed25519',
  keyId,
  value: base64url(
    new Uint8Array(
      await crypto.subtle.sign(
        'Ed25519',
        privateKey,
        Uint8Array.from(pluginSignaturePayload({ manifest: signedManifest, codeHash, contentHash })).buffer
      )
    )
  )
}

const policy: PluginTrustPolicy = {
  mode: 'required',
  keys: { [keyId]: publicKeyText },
  allowlist: [{ id: base.manifest.id, version: base.manifest.version, codeHash, contentHash, publisherKeyId: keyId }],
  allowUnsigned: false,
  revokedKeys: [],
  revokedPublishers: []
}

const signed = await PluginSupervisor.create([{ ...base, manifest: signedManifest }], {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'trust-smoke',
  trust: policy
})
assert.equal(signed.diagnostics()[0]?.status, 'loaded', signed.errorsList().join('\n'))
assert.equal(signed.diagnostics()[0]?.trust, 'verified')
assert.equal(signed.diagnostics()[0]?.publisher, 'dev-publisher')

await expectTrustFail('allowlist 哈希不匹配', { ...policy, allowlist: [{ id: base.manifest.id, codeHash: '0000000000000000' }] })
await expectTrustFail('未知密钥', { ...policy, keys: {} })
await expectTrustFail('密钥吊销', { ...policy, revokedKeys: [keyId] })
await expectTrustFail('发布者吊销', { ...policy, revokedPublishers: ['dev-publisher'] })
await expectTrustFail('未签名在 required 模式被拒绝', { ...policy, mode: 'required' }, base.manifest)
await expectTrustFail(
  'manifest contentHash 被篡改',
  policy,
  { ...signedManifest, contentHash: '0000000000000000' }
)
await expectTrustFail(
  '发布者 id 被篡改',
  policy,
  { ...signedManifest, publisher: { ...signedManifest.publisher!, id: 'other-publisher' } }
)

const optional = await PluginSupervisor.create([base], {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'trust-smoke',
  trust: { mode: 'optional', allowUnsigned: true }
})
assert.equal(optional.diagnostics()[0]?.status, 'loaded', optional.errorsList().join('\n'))
assert.equal(optional.diagnostics()[0]?.trust, 'unsigned')

const strictUnsigned = await PluginSupervisor.create([base], {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'trust-smoke',
  trust: { mode: 'optional', allowUnsigned: false }
})
assert.equal(strictUnsigned.diagnostics()[0]?.status, 'error')
assert.match(strictUnsigned.diagnostics()[0]?.error ?? '', /签名/)

signed.dispose()
optional.dispose()
strictUnsigned.dispose()

const parsed = parseServerPluginPolicy({
  FACTORY_PLUGIN_ALLOWLIST: 'example-arc-furnace@1.0.0#2e1d546f9b1b45a8#no-content~dev-key-1,example',
  FACTORY_PLUGIN_TRUST_KEYS: JSON.stringify({ [keyId]: publicKeyText }),
  FACTORY_DISABLED_PLUGINS: 'legacy-pack',
  FACTORY_PLUGIN_CONTENT_POLICY: 'compat'
})
assert.equal(parsed.trust.mode, 'required', '有 allowlist 时默认 required')
assert.equal(parsed.allowlistIds.length, 2)
assert.deepEqual(parsed.allowlist[0], {
  id: 'example-arc-furnace',
  version: '1.0.0',
  codeHash: '2e1d546f9b1b45a8',
  contentHash: 'no-content',
  publisherKeyId: 'dev-key-1'
})
assert.equal(parsed.trust.keys[keyId], publicKeyText)
assert.deepEqual(parsed.disabledPlugins, ['legacy-pack'])
assert.equal(parsed.contentPolicy, 'compat')

console.log('[plugin-trust-smoke] 通过：Ed25519 签名、哈希 allowlist、吊销、篡改与未签名策略')

async function expectTrustFail(label: string, trust: Partial<PluginTrustPolicy>, manifest = signedManifest): Promise<void> {
  const supervisor = await PluginSupervisor.create([{ ...base, manifest }], {
    content: content.index,
    gameVersion: '2.0.0',
    source: 'trust-smoke',
    trust
  })
  const diagnostic = supervisor.diagnostics()[0]
  assert.equal(diagnostic?.status, 'error', `${label} 应失败`)
  assert.ok(diagnostic?.error, `${label} 应带错误信息`)
  supervisor.dispose()
}

function base64url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}
