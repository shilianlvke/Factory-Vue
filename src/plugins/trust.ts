/**
 * 插件信任策略：发布者签名、密钥库、哈希 allowlist 与吊销。
 *
 * 设计原则：
 * - 官方服务端 fail closed：require 模式下无签名、未知密钥、哈希不匹配都拒绝；
 * - 本地开发/单机可显式允许无签名，但不能把“没有签名”误认为“已验证”；
 * - 签名覆盖 manifest 的稳定字段和代码/内容哈希，allowlist 再按哈希锁定具体版本。
 */
import type { PluginManifest } from './schema'

export type PluginTrustMode = 'off' | 'optional' | 'required'
export type PluginUiTrustState = 'verified' | 'unsigned' | 'unverified'

export interface PluginAllowlistEntry {
  id: string
  version?: string
  codeHash?: string
  contentHash?: string
  publisherKeyId?: string
}

export interface PluginTrustPolicy {
  mode: PluginTrustMode
  /** keyId → base64url 编码的 Ed25519 原始 32 字节公钥 */
  keys: Record<string, string>
  allowlist: PluginAllowlistEntry[]
  /** 仅本地/单机显式开启；官方 required 模式忽略此项 */
  allowUnsigned: boolean
  revokedKeys: string[]
  revokedPublishers: string[]
  /**
   * 迁移期兼容：allowlist / manifest 仍使用旧版 64 位哈希时是否接受。
   * 默认开启；迁移窗口结束后可显式关闭。
   */
  allowLegacyHashes?: boolean
}

export const DEFAULT_PLUGIN_TRUST_POLICY: PluginTrustPolicy = {
  mode: 'optional',
  keys: {},
  allowlist: [],
  allowUnsigned: true,
  revokedKeys: [],
  revokedPublishers: [],
  allowLegacyHashes: true
}

export function normalizeTrustPolicy(input?: Partial<PluginTrustPolicy>): PluginTrustPolicy {
  return {
    mode: input?.mode ?? DEFAULT_PLUGIN_TRUST_POLICY.mode,
    keys: { ...(input?.keys ?? {}) },
    allowlist: (input?.allowlist ?? []).map(entry => ({ ...entry })),
    allowUnsigned: input?.allowUnsigned ?? DEFAULT_PLUGIN_TRUST_POLICY.allowUnsigned,
    revokedKeys: [...(input?.revokedKeys ?? [])],
    revokedPublishers: [...(input?.revokedPublishers ?? [])],
    allowLegacyHashes: input?.allowLegacyHashes ?? DEFAULT_PLUGIN_TRUST_POLICY.allowLegacyHashes
  }
}

/** 与插件包/内容哈希保持同一套稳定序列化口径。 */
export function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(item => stableJson(item)).join(',')}]`
  const record = value as Record<string, unknown>
  const fields = Object.keys(record)
    .sort()
    .filter(key => record[key] !== undefined)
    .map(key => `${JSON.stringify(key)}:${stableJson(record[key])}`)
  return `{${fields.join(',')}}`
}

export interface PluginSignaturePayloadInput {
  manifest: PluginManifest
  codeHash: string
  contentHash: string
}

/**
 * 签名覆盖的字段。发布者公钥本身不在签名里：公钥由 keyId 从受信任密钥库解析，
 * 否则攻击者可以替换公钥后重新签名。
 */
export function pluginSignaturePayload(input: PluginSignaturePayloadInput): Uint8Array {
  const manifest = input.manifest
  const payload = {
    id: manifest.id,
    version: manifest.version,
    apiVersion: manifest.apiVersion,
    codeHash: input.codeHash,
    contentHash: input.contentHash,
    capabilities: [...(manifest.capabilities ?? [])].sort(),
    dependencies: [...(manifest.dependencies ?? [])]
      .map(dep => ({ id: dep.id, version: dep.version ?? '' }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    publisherId: manifest.publisher?.id ?? '',
    publisherKeyId: manifest.publisher?.keyId ?? ''
  }
  return new TextEncoder().encode(stableJson(payload))
}

function decodeBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

export interface PluginTrustResult {
  ok: boolean
  error?: string
  trust: PluginUiTrustState
}

/** 旧版 64 位哈希：只用于迁移期双验，不作为新的信任锚 */
export interface LegacyPluginHashes {
  codeHash?: string
  contentHash?: string
}

/**
 * 校验 manifest 签名与 allowlist。
 *
 * 注意：`optional` 模式只代表“允许未签名”，不能把结果当成已验证；
 * 调用方应在诊断里区分 verified / unsigned / unverified。
 */
export async function verifyPluginTrust(
  manifest: PluginManifest,
  codeHash: string,
  contentHash: string,
  policyInput?: Partial<PluginTrustPolicy>,
  legacy?: LegacyPluginHashes
): Promise<PluginTrustResult> {
  const policy = normalizeTrustPolicy(policyInput)
  if (policy.mode === 'off') return { ok: true, trust: 'unverified' }
  const legacyAllowed = policy.allowLegacyHashes !== false

  const signature = manifest.signature
  const publisher = manifest.publisher
  if (!signature || !publisher) {
    if (policy.mode === 'required' || !policy.allowUnsigned) {
      return { ok: false, error: '插件缺少发布者签名', trust: 'unsigned' }
    }
    return { ok: true, trust: 'unsigned' }
  }
  if (signature.algorithm !== 'ed25519') {
    return { ok: false, error: `不支持的签名算法：${String(signature.algorithm)}`, trust: 'unverified' }
  }
  if (signature.keyId !== publisher.keyId) {
    return { ok: false, error: '签名 keyId 与发布者 keyId 不一致', trust: 'unverified' }
  }
  if (policy.revokedKeys.includes(signature.keyId) || policy.revokedPublishers.includes(publisher.id)) {
    return { ok: false, error: `发布者密钥或身份已吊销：${publisher.id}/${signature.keyId}`, trust: 'unverified' }
  }
  const trustedKey = policy.keys[signature.keyId]
  if (!trustedKey) {
    return { ok: false, error: `未知发布者密钥：${signature.keyId}`, trust: 'unverified' }
  }
  if (publisher.publicKey && publisher.publicKey !== trustedKey) {
    return { ok: false, error: `manifest 公钥与受信任密钥不一致：${signature.keyId}`, trust: 'unverified' }
  }
  const codeOk =
    !manifest.codeHash || manifest.codeHash === codeHash || (legacyAllowed && manifest.codeHash === legacy?.codeHash)
  if (manifest.codeHash && !codeOk) {
    return { ok: false, error: `manifest codeHash 与包内代码不一致`, trust: 'unverified' }
  }
  const contentOk =
    !manifest.contentHash ||
    manifest.contentHash === contentHash ||
    (legacyAllowed && manifest.contentHash === legacy?.contentHash)
  if (manifest.contentHash && !contentOk) {
    return { ok: false, error: `manifest contentHash 与包内容不一致`, trust: 'unverified' }
  }

  try {
    const key = await crypto.subtle.importKey(
      'raw',
      toArrayBuffer(decodeBase64Url(trustedKey)),
      { name: 'Ed25519' },
      false,
      ['verify']
    )
    const signatureBytes = toArrayBuffer(decodeBase64Url(signature.value))
    const verifyWith = async (hashes: { codeHash: string; contentHash: string }): Promise<boolean> =>
      crypto.subtle.verify(
        'Ed25519',
        key,
        signatureBytes,
        toArrayBuffer(pluginSignaturePayload({ manifest, ...hashes }))
      )
    let valid = await verifyWith({ codeHash, contentHash })
    // 迁移期：旧签名覆盖的是旧 64 位哈希；新哈希校验失败时再尝试旧 payload
    if (!valid && legacyAllowed && legacy && (legacy.codeHash || legacy.contentHash)) {
      valid = await verifyWith({
        codeHash: legacy.codeHash ?? codeHash,
        contentHash: legacy.contentHash ?? contentHash
      })
    }
    if (!valid) return { ok: false, error: '插件签名校验失败', trust: 'unverified' }
  } catch (error) {
    return {
      ok: false,
      error: `Ed25519 校验不可用或签名格式非法：${error instanceof Error ? error.message : String(error)}`,
      trust: 'unverified'
    }
  }

  const allowError = checkAllowlist(manifest, codeHash, contentHash, policy.allowlist, legacy, legacyAllowed)
  if (allowError) return { ok: false, error: allowError, trust: 'unverified' }
  return { ok: true, trust: 'verified' }
}

export function checkAllowlist(
  manifest: PluginManifest,
  codeHash: string,
  contentHash: string,
  allowlist: PluginAllowlistEntry[],
  legacy?: LegacyPluginHashes,
  legacyAllowed = true
): string | undefined {
  if (!allowlist.length) return undefined
  const candidates = allowlist.filter(entry => entry.id === manifest.id)
  if (!candidates.length) return `插件不在 allowlist：${manifest.id}`
  const matched = candidates.some(entry => {
    if (entry.version && entry.version !== manifest.version) return false
    if (entry.codeHash && entry.codeHash !== codeHash) {
      if (!legacyAllowed || !legacy?.codeHash || entry.codeHash !== legacy.codeHash) return false
    }
    if (entry.contentHash && entry.contentHash !== contentHash) {
      if (!legacyAllowed || !legacy?.contentHash || entry.contentHash !== legacy.contentHash) return false
    }
    if (entry.publisherKeyId && entry.publisherKeyId !== manifest.publisher?.keyId) return false
    return true
  })
  if (!matched) return `插件版本/代码/内容/发布者与 allowlist 不匹配：${manifest.id}@${manifest.version}`
  return undefined
}

/** 生成诊断中的简短信任标记，不暴露公钥。 */
export function trustLabel(trust: PluginUiTrustState | undefined): string {
  if (trust === 'verified') return '签名已验证'
  if (trust === 'unsigned') return '未签名'
  if (trust === 'unverified') return '未验证'
  return '未知'
}
