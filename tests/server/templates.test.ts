import { describe, expect, it } from 'vitest'
import {
  deleteCustomTemplate,
  importSharedTemplate,
  listTemplatesFor,
  resolveTemplate,
  revokeCustomTemplateShare,
  saveCustomTemplate,
  shareCustomTemplate
} from '../../server/templates/service'
import { normalizeAccount, type Account } from '../../server/state'
import { getTemplate } from '@/logic/worldgen'

const account = (id: string): Account =>
  ({
    id,
    name: id,
    locale: 'zh-CN',
    createdAt: 1,
    lastSeenAt: 1
  }) as Account

describe('custom templates', () => {
  it('保存自制模板并按名称递增版本', () => {
    const owner = account('account-a')
    const first = saveCustomTemplate(owner, {
      name: '富矿带',
      baseTemplateId: 'richOre',
      config: { richness: 1.4 }
    })
    expect(first.custom).toBe(true)
    expect(first.version).toBe(1)
    const second = saveCustomTemplate(owner, {
      name: '富矿带',
      baseTemplateId: 'richOre',
      config: { richness: 1.8 }
    })
    expect(second.version).toBe(2)
    expect(owner.templates).toHaveLength(2)
  })

  it('母星目录过滤不可母星模板，库目录保留全部', () => {
    const owner = account('account-a')
    saveCustomTemplate(owner, { name: '温带改', baseTemplateId: 'temperate' })
    saveCustomTemplate(owner, { name: '熔岩改', baseTemplateId: 'lava' })
    expect(listTemplatesFor(owner, 'homeworld').some(template => template.name === '熔岩改')).toBe(false)
    expect(listTemplatesFor(owner, 'library').some(template => template.name === '熔岩改')).toBe(true)
  })

  it('解析自制模板时复用基础模板并带完整参数', () => {
    const owner = account('account-a')
    const saved = saveCustomTemplate(owner, {
      name: '冷海',
      baseTemplateId: 'ocean',
      config: { richness: 1.2 }
    })
    const resolved = resolveTemplate(owner, saved.id)!
    expect(resolved.template.id).toBe('ocean')
    expect(resolved.config?.richness).toBe(1.2)
    expect(resolved.summary.custom).toBe(true)
  })

  it('分享码可导入为接收者私有克隆，撤销后不可导入', () => {
    const owner = account('account-a')
    const receiver = account('account-b')
    const saved = saveCustomTemplate(owner, { name: '花园', baseTemplateId: 'garden' })
    const { code } = shareCustomTemplate(owner, saved.id, [owner, receiver])
    const imported = importSharedTemplate(receiver, code, [owner, receiver])
    expect(imported.custom).toBe(true)
    expect(receiver.templates).toHaveLength(1)
    expect(receiver.templates![0]!.ownerAccountId).toBe('account-b')
    expect(receiver.templates![0]!.shareCode).toBeUndefined()

    revokeCustomTemplateShare(owner, saved.id)
    expect(() => importSharedTemplate(receiver, code, [owner, receiver])).toThrowError(/撤销|失效/)
  })

  it('模板列表暴露当前分享码，撤销后立即消失', () => {
    const owner = account('account-a')
    const saved = saveCustomTemplate(owner, { name: '分享态', baseTemplateId: 'garden' })
    const { code } = shareCustomTemplate(owner, saved.id, [owner])
    const listed = listTemplatesFor(owner, 'homeworld').find(template => template.id === saved.id)!
    expect(listed.shareCode).toBe(code)
    expect(listed.shareExpiresAt).toBeGreaterThan(Date.now())
    revokeCustomTemplateShare(owner, saved.id)
    const revoked = listTemplatesFor(owner, 'homeworld').find(template => template.id === saved.id)!
    expect(revoked.shareCode).toBeUndefined()
  })

  it('非法分享码与删除不存在模板给出明确错误', () => {
    const owner = account('account-a')
    expect(() => importSharedTemplate(owner, 'SHR-AAAA-BBBB-CCCC', [owner])).toThrowError(/不存在|非法/)
    expect(() => deleteCustomTemplate(owner, 'custom_missing')).toThrowError(/不存在/)
  })

  it('存档边界保留本账号完整模板，丢弃不属于账号或结构不完整的模板', () => {
    const owner = account('account-a')
    const saved = saveCustomTemplate(owner, { name: '存档模板', baseTemplateId: 'temperate' })
    owner.templates!.push({
      id: 'custom_bad',
      ownerAccountId: 'account-b',
      name: 'bad',
      baseTemplateId: 'temperate'
    } as never)
    normalizeAccount(owner)
    expect(owner.templates).toHaveLength(1)
    expect(owner.templates![0]!.id).toBe(saved.id)
  })
})