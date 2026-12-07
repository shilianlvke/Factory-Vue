import { describe, expect, it } from 'vitest'
import { ContentValidationError, contentPackHash, createContentIndex, validateContentBundle } from '@/content/runtime'
import type { ContentPackBundle, ContentPackManifest } from '@/content/schema'

const makeBundle = (
  manifest: Partial<ContentPackManifest> = {},
  extra: Partial<ContentPackBundle> = {}
): ContentPackBundle => ({
  manifest: {
    id: 'test-pack',
    name: 'Test Pack',
    version: '1.0.0',
    schemaVersion: 1,
    gameVersion: '2.0.0',
    content: [],
    ...manifest
  },
  items: [],
  recipes: [],
  buildings: [],
  techs: [],
  categories: [],
  ...extra
})

const errorCode = (run: () => void): string | undefined => {
  try {
    run()
    return undefined
  } catch (error) {
    if (error instanceof ContentValidationError) {
      return error.issues.find(issue => issue.level === 'error')?.code
    }
    throw error
  }
}

describe('content runtime', () => {
  it('默认索引包含 core 且哈希为稳定 SHA-256', () => {
    const first = createContentIndex()
    const second = createContentIndex()
    expect(first.packs.some(pack => pack.id === 'core')).toBe(true)
    expect(first.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(first.hash).toBe(second.hash)
  })

  it('装配前深拷贝，外部修改不影响索引', () => {
    const bundle = makeBundle({}, { items: [{ id: 'widget', kind: 'material', name: 'Widget' }] })
    const index = createContentIndex([bundle])
    const id = Object.keys(index.items).find(key => key.endsWith(':widget'))
    expect(id).toBeTruthy()
    bundle.items[0]!.name = 'Mutated'
    expect(index.items[id!]?.name).toBe('Widget')
  })

  it('哈希 allowlist 命中时加载，缺失或哈希不符时拒绝', () => {
    const bundle = makeBundle()
    const hash = contentPackHash(bundle)
    expect(
      errorCode(() =>
        createContentIndex([bundle], { allowedPackHashes: [{ id: 'test-pack', version: '1.0.0', hash }] })
      )
    ).toBeUndefined()
    expect(errorCode(() => createContentIndex([bundle], { allowedPackHashes: [{ id: 'other-pack', hash }] }))).toBe(
      'PACK_NOT_ALLOWED'
    )
    expect(
      errorCode(() => createContentIndex([bundle], { allowedPackHashes: [{ id: 'test-pack', hash: '0'.repeat(64) }] }))
    ).toBe('PACK_HASH_MISMATCH')
  })

  it('依赖缺失与 gameVersion 不满足时拒绝', () => {
    expect(
      errorCode(() => createContentIndex([makeBundle({ dependencies: [{ id: 'missing-pack', version: '^1.0.0' }] })]))
    ).toBe('PACK_MISSING_DEP')
    expect(errorCode(() => createContentIndex([makeBundle({ gameVersion: '9.0.0' })], { gameVersion: '2.0.0' }))).toBe(
      'PACK_GAME_VERSION'
    )
  })

  it('内容 locale 缺失时逐 key 回退中文', () => {
    const bundle = makeBundle({}, { locales: { 'zh-CN': { hello: '你好' }, 'en-US': { bye: 'Bye' } } })
    const index = createContentIndex([bundle])
    expect(index.text('hello', 'en-US')).toBe('你好')
    expect(index.text('bye', 'en-US')).toBe('Bye')
  })

  it('外部资源默认告警，显式前缀放行', () => {
    const bundle = makeBundle(
      {},
      { assets: { base: 'https://cdn.example/pack/', files: [], urls: { logo: 'https://cdn.example/pack/logo.png' } } }
    )
    const blocked = validateContentBundle(bundle)
    expect(blocked.issues.some(issue => issue.code === 'ASSET_EXTERNAL' && issue.level === 'warning')).toBe(true)
    const allowed = validateContentBundle(bundle, ['core'], { allowedExternalAssets: ['https://cdn.example/'] })
    expect(allowed.issues.some(issue => issue.code === 'ASSET_EXTERNAL')).toBe(false)
  })
})
