/** 账号级自制模板与分享码；只操作账号内的不可变参数快照。 */
import {
  cloneCustomTemplate,
  createCustomTemplate,
  issueShareCode,
  revokeShareCode,
  assertShareCodeUsable,
  TemplateError,
  type CustomTemplate,
  type GenerationConfig,
  type SystemTemplate
} from '@/logic/worldgen'
import { BUILTIN_TEMPLATES, getTemplate, listHomeworldTemplates, summarizeCustomTemplate, summarizeTemplate } from '@/logic/worldgen'
import type { TemplateScope, TemplateSummary } from '@/logic/worldgen'
import type { Account } from '../state'

export const MAX_CUSTOM_TEMPLATES = 64

export interface ResolvedTemplate {
  id: string
  version: number
  template: SystemTemplate
  config?: GenerationConfig
  summary: TemplateSummary
}

const ownedTemplates = (account: Account): CustomTemplate[] => account.templates ?? []

const baseOf = (custom: CustomTemplate): SystemTemplate | undefined =>
  getTemplate(custom.baseTemplateId)

export const resolveTemplate = (account: Account, templateId: string): ResolvedTemplate | undefined => {
  const builtin = getTemplate(templateId)
  if (builtin) {
    return {
      id: builtin.id,
      version: builtin.version,
      template: builtin,
      summary: summarizeTemplate(builtin)
    }
  }
  const custom = ownedTemplates(account).find(template => template.id === templateId)
  if (!custom) return undefined
  const base = baseOf(custom)
  if (!base) return undefined
  return {
    id: custom.id,
    version: custom.version,
    template: base,
    config: custom.config,
    summary: summarizeCustomTemplate(custom, base)
  }
}

export const listTemplatesFor = (account: Account, scope: TemplateScope): TemplateSummary[] => {
  const builtins = (scope === 'library' ? BUILTIN_TEMPLATES : listHomeworldTemplates()).map(summarizeTemplate)
  const customs = ownedTemplates(account)
    .filter(custom => scope === 'library' || custom.homeworldAllowed)
    .flatMap(custom => {
      const base = baseOf(custom)
      return base ? [summarizeCustomTemplate(custom, base)] : []
    })
  return [...builtins, ...customs]
}

export const saveCustomTemplate = (
  account: Account,
  input: { name: string; baseTemplateId: string; config?: Partial<GenerationConfig> }
): TemplateSummary => {
  const base = getTemplate(input.baseTemplateId)
  if (!base) throw new TemplateError('TEMPLATE_NOT_FOUND', '基础模板不存在')
  const templates = ownedTemplates(account)
  if (templates.length >= MAX_CUSTOM_TEMPLATES) {
    throw new TemplateError('CUSTOM_TEMPLATE_INVALID', `最多保存 ${MAX_CUSTOM_TEMPLATES} 个自制模板`)
  }
  const created = createCustomTemplate({
    ownerAccountId: account.id,
    name: input.name,
    baseTemplate: base,
    overrides: input.config
  })
  const existing = templates.find(template => template.id === created.id)
  if (existing) return summarizeCustomTemplate(existing, base)
  const sameName = templates.filter(template => template.name === created.name)
  const version = sameName.length > 0 ? Math.max(...sameName.map(template => template.version)) + 1 : 1
  const saved = { ...created, version }
  account.templates = [...templates, saved]
  return summarizeCustomTemplate(saved, base)
}

export const deleteCustomTemplate = (account: Account, templateId: string): void => {
  const templates = ownedTemplates(account)
  const next = templates.filter(template => template.id !== templateId)
  if (next.length === templates.length) throw new TemplateError('TEMPLATE_NOT_FOUND', '自制模板不存在')
  account.templates = next
}

export const shareCustomTemplate = (
  account: Account,
  templateId: string,
  allAccounts: Account[],
  now = Date.now()
): { code: string; expiresAt: number } => {
  const templates = ownedTemplates(account)
  const index = templates.findIndex(template => template.id === templateId)
  if (index < 0) throw new TemplateError('TEMPLATE_NOT_FOUND', '自制模板不存在')
  const template = templates[index]!
  if (!template.homeworldAllowed) throw new TemplateError('TEMPLATE_NOT_SETTLEABLE', '该模板不可作为母星')
  let shared = issueShareCode(template, now)
  const usedCodes = new Set(
    allAccounts.flatMap(other =>
      ownedTemplates(other)
        .map(item => item.shareCode)
        .filter((code): code is string => Boolean(code))
    )
  )
  for (let attempt = 0; usedCodes.has(shared.shareCode ?? '') && attempt < 3; attempt += 1) {
    shared = issueShareCode(template, now + attempt + 1)
  }
  const next = [...templates]
  next[index] = shared
  account.templates = next
  return { code: shared.shareCode!, expiresAt: shared.shareExpiresAt! }
}

export const revokeCustomTemplateShare = (account: Account, templateId: string, now = Date.now()): void => {
  const templates = ownedTemplates(account)
  const index = templates.findIndex(template => template.id === templateId)
  if (index < 0) throw new TemplateError('TEMPLATE_NOT_FOUND', '自制模板不存在')
  const next = [...templates]
  next[index] = revokeShareCode(templates[index]!, now)
  account.templates = next
}

export const importSharedTemplate = (
  account: Account,
  code: string,
  allAccounts: Account[],
  name?: string,
  now = Date.now()
): TemplateSummary => {
  if (ownedTemplates(account).length >= MAX_CUSTOM_TEMPLATES) {
    throw new TemplateError('CUSTOM_TEMPLATE_INVALID', `最多保存 ${MAX_CUSTOM_TEMPLATES} 个自制模板`)
  }
  for (const owner of allAccounts) {
    for (const template of ownedTemplates(owner)) {
      if (!template.shareCode) continue
      try {
        assertShareCodeUsable(template, code, now)
      } catch (error) {
        if (error instanceof TemplateError && error.code === 'SHARE_CODE_INVALID') continue
        throw error
      }
      const base = baseOf(template)
      if (!base) throw new TemplateError('TEMPLATE_NOT_FOUND', '基础模板不存在')
      const cloned = cloneCustomTemplate(template, account.id, name ?? template.name, now)
      account.templates = [...ownedTemplates(account), cloned]
      return summarizeCustomTemplate(cloned, base)
    }
  }
  throw new TemplateError('SHARE_CODE_INVALID', '分享码不存在或已失效')
}