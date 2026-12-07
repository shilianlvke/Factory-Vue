/**
 * 内容包硬化冒烟（R7 / B5）
 *
 * 覆盖：
 * 1. 装配补丁只作用于克隆，失败/取消安装不污染模块级 core；
 * 2. 补丁目标缺失、依赖版本、gameVersion 校验生效；
 * 3. 外部 http(s) 资源默认拒绝，显式前缀可放行；
 * 4. 内容包哈希 allowlist：未列出 / 版本或哈希不符被拒绝；
 * 5. 重复装配结果稳定。
 *
 * 运行：pnpm smoke:content-hardening
 */
import './node-shims'
import assert from 'node:assert/strict'
import {
  ContentValidationError,
  contentPackHash,
  createContentIndex,
  getCoreContentBundle,
  type ContentPackBundle,
  type ContentPatch
} from '@/content/runtime'

const minimalBundle = (id: string, manifest: Partial<ContentPackBundle['manifest']> = {}): ContentPackBundle => ({
  manifest: {
    id,
    name: id,
    version: '1.0.0',
    schemaVersion: 1,
    content: [],
    ...manifest
  },
  items: [],
  recipes: [],
  buildings: [],
  techs: [],
  categories: [],
  patches: [],
  assets: { base: 'icons/', files: [], urls: {} },
  locales: {}
})

const expectIssue = (label: string, run: () => unknown, code: string): void => {
  try {
    run()
  } catch (error) {
    if (error instanceof ContentValidationError) {
      const codes = error.issues.map(issue => issue.code)
      assert.ok(codes.includes(code), `${label}：缺少 ${code}，实际 ${codes.join(',')}`)
      return
    }
    throw error
  }
  assert.fail(`${label}：应抛出 ${code}`)
}

const main = (): void => {
  const core = getCoreContentBundle()
  const coreItem = core.items[0]!
  const coreItemSnapshot = JSON.stringify(coreItem)

  // 1) 补丁只作用于克隆
  const patchedBundle = minimalBundle('test.patch', { gameVersion: '>=2.0.0' })
  patchedBundle.patches = [
    {
      target: 'item',
      id: coreItem.id,
      op: 'replace',
      value: { ...coreItem, name: 'MUTATED_BY_PATCH' }
    } satisfies ContentPatch
  ]
  const patched = createContentIndex([patchedBundle])
  const patchedItem = patched.itemById(coreItem.id) ?? patched.itemById(`core:${coreItem.id}`)
  assert.equal(patchedItem?.name, 'MUTATED_BY_PATCH', '补丁没有应用到装配结果')
  assert.equal(JSON.stringify(getCoreContentBundle().items[0]), coreItemSnapshot, '装配补丁污染了模块级 core')
  console.log('[content] 补丁只作用于克隆，core 未被污染')

  // 2) 补丁目标缺失
  const missingPatch = minimalBundle('test.missing-patch')
  missingPatch.patches = [
    { target: 'item', id: 'ghost-item', op: 'merge', value: { name: 'ghost' } } satisfies ContentPatch
  ]
  expectIssue('补丁目标缺失', () => createContentIndex([missingPatch]), 'PATCH_TARGET_NOT_FOUND')
  console.log('[content] 补丁目标缺失被拒绝')

  // 3) 版本校验
  const badDep = minimalBundle('test.bad-dep', { dependencies: [{ id: 'core', version: '>=99.0.0' }] })
  expectIssue('依赖版本不满足', () => createContentIndex([badDep]), 'PACK_DEP_VERSION')
  const missingDep = minimalBundle('test.missing-dep', { dependencies: [{ id: 'ghost', version: '1.0.0' }] })
  expectIssue('依赖缺失', () => createContentIndex([missingDep]), 'PACK_MISSING_DEP')
  const badGameVersion = minimalBundle('test.bad-game', { gameVersion: '>=99.0.0' })
  expectIssue('游戏版本不满足', () => createContentIndex([badGameVersion]), 'PACK_GAME_VERSION')
  console.log('[content] 依赖版本与 gameVersion 校验生效')

  // 4) 外部资源默认拒绝
  const external = minimalBundle('test.external')
  external.assets = {
    base: 'icons/',
    files: [],
    urls: {
      local: 'icons/local.png',
      remote: 'https://evil.example/logo.png'
    }
  }
  const externalIndex = createContentIndex([external])
  assert.equal(externalIndex.assetUrl('local'), 'icons/local.png', '包内相对资源被误拒')
  assert.equal(externalIndex.assetUrl('remote'), undefined, '外部资源未被拒绝')

  const allowedPack = minimalBundle('test.allowed-assets')
  allowedPack.assets = { base: 'icons/', files: [], urls: { remote: 'https://cdn.example/logo.png' } }
  const allowedIndex = createContentIndex([allowedPack], { allowedExternalAssets: ['https://cdn.example/'] })
  assert.equal(allowedIndex.assetUrl('remote'), 'https://cdn.example/logo.png', '显式 allowlist 未被放行')
  console.log('[content] 外部资源默认拒绝，allowlist 前缀可放行')

  // 5) 哈希 allowlist
  const trusted = minimalBundle('test.trusted')
  const hash = contentPackHash(trusted)
  const okIndex = createContentIndex([trusted], {
    allowedPackHashes: [{ id: 'test.trusted', version: '1.0.0', hash }]
  })
  assert.ok(okIndex.hash, '哈希 allowlist 匹配时装配失败')
  expectIssue(
    '哈希不匹配',
    () => createContentIndex([trusted], { allowedPackHashes: [{ id: 'test.trusted', hash: 'f'.repeat(64) }] }),
    'PACK_HASH_MISMATCH'
  )
  expectIssue(
    '未列入 allowlist',
    () => createContentIndex([trusted], { allowedPackHashes: [{ id: 'other.pack', hash: 'f'.repeat(64) }] }),
    'PACK_NOT_ALLOWED'
  )
  console.log('[content] 内容包哈希 allowlist 生效')

  // 6) 重复装配稳定
  const first = createContentIndex([trusted])
  const second = createContentIndex([trusted])
  assert.equal(first.hash, second.hash, '重复装配哈希不稳定')
  const bare = createContentIndex([])
  const bareAgain = createContentIndex([])
  assert.equal(bare.hash, bareAgain.hash, '重复装配 core 哈希不稳定')
  assert.equal(JSON.stringify(getCoreContentBundle().items[0]), coreItemSnapshot, '重复装配污染 core')
  console.log('[content] 重复装配结果稳定')

  console.log('✅ 内容包硬化冒烟测试通过')
}

main()
