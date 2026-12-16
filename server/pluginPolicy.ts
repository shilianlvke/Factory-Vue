/**
 * 服务端插件策略环境变量解析。
 *
 * allowlist 既控制代码加载，也控制内容装配；未授权/失败插件的内容不会进入
 * 官方房间的 ContentIndex，也不会留在存档里。
 */
import type { PluginAllowlistEntry, PluginTrustMode, PluginTrustPolicy } from '@/plugins/trust'

export interface ServerPluginPolicy {
  allowlist: PluginAllowlistEntry[]
  allowlistIds: string[]
  trust: PluginTrustPolicy
  disabledPlugins: string[]
}

function splitIds(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean)
}

function parseAllowlist(raw: string | undefined): PluginAllowlistEntry[] {
  const value = (raw ?? '').trim()
  if (!value) return []
  if (value.startsWith('[')) {
    try {
      const parsed = JSON.parse(value) as unknown
      if (Array.isArray(parsed)) {
        return parsed
          .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
          .map(entry => ({
            id: String(entry.id ?? ''),
            version: entry.version === undefined ? undefined : String(entry.version),
            codeHash: entry.codeHash === undefined ? undefined : String(entry.codeHash),
            contentHash: entry.contentHash === undefined ? undefined : String(entry.contentHash),
            publisherKeyId: entry.publisherKeyId === undefined ? undefined : String(entry.publisherKeyId)
          }))
          .filter(entry => entry.id.length > 0)
      }
    } catch {
      // 回退到简单 id 列表，避免启动时因为格式错误整体崩溃。
    }
  }
  return splitIds(value)
    .map(item => {
      // id@version#codeHash#contentHash~publisherKeyId
      const publisherIndex = item.indexOf('~')
      const publisherKeyId = publisherIndex >= 0 ? item.slice(publisherIndex + 1) : undefined
      const body = publisherIndex >= 0 ? item.slice(0, publisherIndex) : item
      const hashIndex = body.indexOf('#')
      const beforeHashes = hashIndex >= 0 ? body.slice(0, hashIndex) : body
      const hashes = hashIndex >= 0 ? body.slice(hashIndex + 1).split('#') : []
      const atIndex = beforeHashes.indexOf('@')
      const id = atIndex >= 0 ? beforeHashes.slice(0, atIndex) : beforeHashes
      const version = atIndex >= 0 ? beforeHashes.slice(atIndex + 1) : undefined
      return {
        id,
        version: version || undefined,
        codeHash: hashes[0] || undefined,
        contentHash: hashes[1] || undefined,
        publisherKeyId: publisherKeyId || undefined
      }
    })
    .filter(entry => entry.id.length > 0)
}

function parseKeys(raw: string | undefined): Record<string, string> {
  const value = (raw ?? '').trim()
  if (!value) return {}
  try {
    const parsed = JSON.parse(value) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, string> = {}
    for (const [key, entry] of Object.entries(parsed)) {
      if (typeof entry === 'string') result[key] = entry
    }
    return result
  } catch {
    return {}
  }
}

export function parseServerPluginPolicy(
  env: NodeJS.ProcessEnv,
  extra: { disabledPlugins?: string[] } = {}
): ServerPluginPolicy {
  const allowlist = parseAllowlist(env.FACTORY_PLUGIN_ALLOWLIST)
  const mode = (env.FACTORY_PLUGIN_TRUST ?? (allowlist.length ? 'required' : 'optional')) as PluginTrustMode
  // 未配置时必须与客户端默认一致（allowUnsigned=true）：否则同一套插件在两端
  // 算出的 simHash 不同，任何未签名插件都会让所有玩家握手失败。
  // 要强制签名，显式设置 FACTORY_PLUGIN_TRUST=required 或 allowlist / FACTORY_ALLOW_UNSIGNED=0。
  const unsignedFlag = env.FACTORY_ALLOW_UNSIGNED ?? env.FACTORY_PLUGIN_ALLOW_UNSIGNED
  return {
    allowlist,
    allowlistIds: [...new Set(allowlist.map(entry => entry.id))],
    trust: {
      mode: mode === 'required' || mode === 'off' ? mode : 'optional',
      keys: parseKeys(env.FACTORY_PLUGIN_TRUST_KEYS),
      allowlist,
      allowUnsigned: unsignedFlag === undefined ? true : unsignedFlag === '1',
      revokedKeys: splitIds(env.FACTORY_PLUGIN_REVOKED_KEYS),
      revokedPublishers: splitIds(env.FACTORY_PLUGIN_REVOKED_PUBLISHERS)
    },
    disabledPlugins: [...new Set([...splitIds(env.FACTORY_DISABLED_PLUGINS), ...(extra.disabledPlugins ?? [])])]
  }
}
