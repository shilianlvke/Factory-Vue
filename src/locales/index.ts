// 语言注册表：zh-CN 为参考语言，en-US 为阶段性英文包（缺失 key 回退中文）。
import zhCN from './zh-CN'
import enUS from './en-US'

export type Locale = 'zh-CN' | 'en-US'

export type TranslationSchema = typeof zhCN

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Record<string, unknown> ? DeepPartial<T[K]> : T[K]
}

/** 深合并语言包：override 未提供的 key 保留 base（回退语义）。 */
export const mergeLocale = (base: TranslationSchema, override: DeepPartial<TranslationSchema>): TranslationSchema => {
  const out: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue
    const current = out[key]
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      current &&
      typeof current === 'object' &&
      !Array.isArray(current)
    ) {
      out[key] = mergeLocale(current as TranslationSchema, value as DeepPartial<TranslationSchema>)
    } else {
      out[key] = value
    }
  }
  return out as TranslationSchema
}

type LocaleModule = { default: TranslationSchema }
const english = mergeLocale(zhCN, enUS)
const localeLoaders: Record<Locale, () => Promise<LocaleModule>> = {
  'zh-CN': () => Promise.resolve({ default: zhCN }),
  'en-US': () => Promise.resolve({ default: english })
}

const loadedLocales: Partial<Record<Locale, TranslationSchema>> = {
  'zh-CN': zhCN
}

export const loadLocale = async (locale: Locale): Promise<TranslationSchema> => {
  if (loadedLocales[locale]) return loadedLocales[locale]!
  const loader = localeLoaders[locale]
  if (!loader) return zhCN
  try {
    const module = await loader()
    loadedLocales[locale] = module.default
    return module.default
  } catch {
    return zhCN
  }
}

export const getLocale = (locale: Locale): TranslationSchema => loadedLocales[locale] || zhCN

export const isLocaleLoaded = (locale: Locale): boolean => locale in loadedLocales

export const localeNames: Record<Locale, string> = {
  'zh-CN': '简体中文',
  'en-US': 'English'
}

export const LOCALES: Locale[] = ['zh-CN', 'en-US']

export const isLocale = (value: unknown): value is Locale => value === 'zh-CN' || value === 'en-US'

/** 浏览器语言探测：中文用 zh-CN，其余语言先落到 en-US。 */
export const detectBrowserLocale = (): Locale => {
  if (typeof navigator === 'undefined') return 'zh-CN'
  const language = (navigator.language || '').toLowerCase()
  return language.startsWith('zh') ? 'zh-CN' : 'en-US'
}
