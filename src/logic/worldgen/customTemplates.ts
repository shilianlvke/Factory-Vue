/**
 * 玩家自制模板与分享码。
 *
 * 自制模板只保存不可变参数快照，不执行脚本；分享码只引用版本。
 */
import { sha256Hex } from '@/core/sha256'
import { configHash, normalizeConfig, validateTemplate } from './validate'
import { TemplateError, type CustomTemplate, type GenerationConfig, type SystemTemplate } from './types'
import {
  createShortCode,
  isValidShortCode,
  normalizeShortCode
} from '@/core/shortCode'

const SHARE_PREFIX = 'SHR-'

/** SHR-ABCD-EFGH-JKLM；输入忽略前缀/连字符/大小写。 */
export const createShareCode = (seed?: string): string => `SHR-${createShortCode(seed)}`

export const normalizeShareCode = (input: string): string => {
  try {
    return normalizeShortCode(input, SHARE_PREFIX)
  } catch {
    throw new TemplateError('SHARE_CODE_INVALID', '分享码格式非法')
  }
}

export const isValidShareCode = (input: string): boolean => isValidShortCode(input, SHARE_PREFIX)

const customId = (ownerAccountId: string, name: string, hash: string): string =>
  `custom_${sha256Hex(`${ownerAccountId}:${name}:${hash}`).slice(0, 12)}`

export interface CreateCustomTemplateInput {
  ownerAccountId: string
  name: string
  baseTemplate: SystemTemplate
  overrides?: Partial<GenerationConfig>
  createdAt?: number
}

export const createCustomTemplate = (input: CreateCustomTemplateInput): CustomTemplate => {
  const name = input.name.trim()
  if (!name || name.length > 32) throw new TemplateError('CUSTOM_TEMPLATE_INVALID', '模板名必须是 1–32 字符')
  validateTemplate(input.baseTemplate)
  const provisional = normalizeConfig(input.baseTemplate, input.overrides)
  const id = customId(input.ownerAccountId, name, configHash(provisional))
  const config = { ...provisional, templateId: id }
  const hash = configHash(config)
  return {
    id,
    ownerAccountId: input.ownerAccountId,
    name,
    baseTemplateId: input.baseTemplate.id,
    homeworldAllowed: input.baseTemplate.homeworldAllowed,
    config,
    configHash: hash,
    version: 1,
    visibility: 'private',
    createdAt: input.createdAt ?? Date.now()
  }
}

/** 导入分享码：克隆为当前账号的新模板，不沿用原作者 ID 或后续修改。 */
export const cloneCustomTemplate = (
  source: CustomTemplate,
  ownerAccountId: string,
  name = source.name,
  createdAt = Date.now()
): CustomTemplate => {
  const id = customId(ownerAccountId, name, source.configHash)
  const config = { ...source.config, templateId: id }
  return {
    ...source,
    id,
    ownerAccountId,
    name,
    config,
    configHash: configHash(config),
    version: 1,
    visibility: 'private',
    shareCode: undefined,
    shareExpiresAt: undefined,
    shareRevokedAt: undefined,
    createdAt
  }
}

export const DEFAULT_SHARE_TTL_MS = 30 * 24 * 60 * 60 * 1000

/** 签发分享码；只改分享状态，不改配置快照或版本。 */
export const issueShareCode = (template: CustomTemplate, now = Date.now()): CustomTemplate => ({
  ...template,
  visibility: 'share_code',
  shareCode: createShareCode(`${template.id}:${now}`),
  shareExpiresAt: now + DEFAULT_SHARE_TTL_MS,
  shareRevokedAt: undefined
})

/** 撤销分享码；已导入的克隆不受影响。 */
export const revokeShareCode = (template: CustomTemplate, now = Date.now()): CustomTemplate => ({
  ...template,
  visibility: 'private',
  shareCode: undefined,
  shareExpiresAt: undefined,
  shareRevokedAt: now
})

export const assertShareCodeUsable = (
  template: CustomTemplate,
  input: string,
  now = Date.now()
): void => {
  const compact = normalizeShareCode(input)
  if (template.shareRevokedAt) throw new TemplateError('SHARE_CODE_REVOKED', '分享码已撤销')
  if (!template.shareCode || normalizeShareCode(template.shareCode) !== compact) {
    throw new TemplateError('SHARE_CODE_INVALID', '分享码不属于该模板')
  }
  if (template.shareExpiresAt !== undefined && now > template.shareExpiresAt) {
    throw new TemplateError('SHARE_CODE_EXPIRED', '分享码已过期')
  }
}