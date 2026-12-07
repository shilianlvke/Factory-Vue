import { describe, expect, it } from 'vitest'
import { detectBrowserLocale, isLocale, loadLocale, mergeLocale } from '@/locales'
import zhCN from '@/locales/zh-CN'
import { configFromEnv } from '../../server/config'

describe('locale registry', () => {
  it('en-US 覆盖核心文案并对缺失 key 回退中文', async () => {
    const en = await loadLocale('en-US')
    expect(en.home.startGame).toBe('Start game')
    expect(en.common.cancel).toBe('Cancel')
    expect(en.errors.insufficientResources).toBe('Insufficient resources')
    // 未翻译的区块保留中文
    expect(en.baseHints.resourcesEnough).toBe(zhCN.baseHints.resourcesEnough)
  })

  it('语言代码校验与浏览器探测', () => {
    expect(isLocale('en-US')).toBe(true)
    expect(isLocale('zh-CN')).toBe(true)
    expect(isLocale('fr-FR')).toBe(false)
    expect(detectBrowserLocale()).toBe('zh-CN')
  })

  it('mergeLocale 深合并且不覆盖未提供的 key', () => {
    const merged = mergeLocale(zhCN, { home: { startGame: 'Play' }, common: undefined })
    expect(merged.home.startGame).toBe('Play')
    expect(merged.home.modeSingle).toBe(zhCN.home.modeSingle)
    expect(merged.common.cancel).toBe(zhCN.common.cancel)
  })

  it('服务端 FACTORY_LOCALE 支持中英并安全回退', () => {
    expect(configFromEnv({ FACTORY_LOCALE: 'en-US' }).locale).toBe('en-US')
    expect(configFromEnv({ FACTORY_LOCALE: 'fr-FR' }).locale).toBe('zh-CN')
    expect(configFromEnv({}).locale).toBe('zh-CN')
  })
})
