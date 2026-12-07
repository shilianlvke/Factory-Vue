import { describe, expect, it } from 'vitest'
import { checkAllowlist, normalizeTrustPolicy, verifyPluginTrust } from '@/plugins/trust'
import type { PluginManifest } from '@/plugins/schema'

const manifest = (overrides: Partial<PluginManifest> = {}): PluginManifest => ({
  id: 'demo-plugin',
  name: 'Demo',
  version: '1.0.0',
  apiVersion: 1,
  side: 'both',
  entry: 'plugin.wasm',
  capabilities: [],
  ...overrides
})

const CODE_HASH = 'a'.repeat(64)
const CONTENT_HASH = 'b'.repeat(64)

describe('plugin trust', () => {
  it('off 模式放行并标记 unverified', async () => {
    await expect(verifyPluginTrust(manifest(), CODE_HASH, CONTENT_HASH, { mode: 'off' })).resolves.toEqual({
      ok: true,
      trust: 'unverified'
    })
  })

  it('required 模式拒绝未签名插件', async () => {
    const result = await verifyPluginTrust(manifest(), CODE_HASH, CONTENT_HASH, { mode: 'required' })
    expect(result.ok).toBe(false)
    expect(result.trust).toBe('unsigned')
    expect(result.error).toContain('签名')
  })

  it('optional 模式按 allowUnsigned 决定是否接受未签名插件', async () => {
    await expect(
      verifyPluginTrust(manifest(), CODE_HASH, CONTENT_HASH, { mode: 'optional', allowUnsigned: true })
    ).resolves.toEqual({
      ok: true,
      trust: 'unsigned'
    })
    const rejected = await verifyPluginTrust(manifest(), CODE_HASH, CONTENT_HASH, {
      mode: 'optional',
      allowUnsigned: false
    })
    expect(rejected.ok).toBe(false)
  })

  it('缺失信任密钥时拒绝已签名声明', async () => {
    const signed = manifest({
      publisher: { id: 'acme', keyId: 'acme-key-1' },
      signature: { algorithm: 'ed25519', keyId: 'acme-key-1', value: 'AAAA' }
    })
    const result = await verifyPluginTrust(signed, CODE_HASH, CONTENT_HASH, { mode: 'required' })
    expect(result.ok).toBe(false)
    expect(result.error).toContain('未知发布者密钥')
  })

  it('allowlist 默认放行，按 id/版本/哈希锁定', () => {
    expect(checkAllowlist(manifest(), CODE_HASH, CONTENT_HASH, [])).toBeUndefined()
    expect(
      checkAllowlist(manifest(), CODE_HASH, CONTENT_HASH, [
        { id: 'demo-plugin', version: '1.0.0', codeHash: CODE_HASH, contentHash: CONTENT_HASH }
      ])
    ).toBeUndefined()
    expect(checkAllowlist(manifest(), CODE_HASH, CONTENT_HASH, [{ id: 'demo-plugin', version: '2.0.0' }])).toContain(
      'allowlist'
    )
    expect(checkAllowlist(manifest(), CODE_HASH, CONTENT_HASH, [{ id: 'other' }])).toContain('不在 allowlist')
  })

  it('默认策略为 optional 且允许未签名', () => {
    const policy = normalizeTrustPolicy()
    expect(policy.mode).toBe('optional')
    expect(policy.allowUnsigned).toBe(true)
    expect(policy.allowLegacyHashes).toBe(true)
  })
})
