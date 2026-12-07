/**
 * 哈希升级冒烟（R4 / A4）
 *
 * 覆盖：
 * 1. SHA-256 已知向量（空内容 / abc / 中文 / 二进制）；
 * 2. 浏览器与 Node 同一算法：纯 TS 实现与 node:crypto 输出一致；
 * 3. 插件哈希 API 输出 64 位十六进制；大小写敏感；
 * 4. 内容索引哈希为 SHA-256，握手元数据携带 hashAlgorithm。
 *
 * 运行：pnpm smoke:hash
 */
import './node-shims'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { sha256Hex } from '@/core/sha256'
import { combineHashes, hashBytes, hashText, legacyHashBytes, legacyHashText } from '@/plugins/hash'
import { contentMetaOf, getActiveContent } from '@/content/active'

const nodeSha256 = (input: string | Uint8Array): string => createHash('sha256').update(input).digest('hex')

const main = (): void => {
  // 1) 已知向量
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.equal(
    sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'
  )
  console.log('[hash] SHA-256 已知向量正确')

  // 2) 跨端一致：纯 TS 与 Node crypto 对同一输入输出一致
  const samples: Array<string | Uint8Array> = [
    '',
    'abc',
    '中文内容 / Emoji 🚀',
    '大小写 Sensitive',
    new Uint8Array([0, 1, 2, 255, 128, 64]),
    randomBytes(257)
  ]
  for (const sample of samples) {
    assert.equal(sha256Hex(sample), nodeSha256(sample), '纯 TS SHA-256 与 Node crypto 不一致')
  }
  console.log('[hash] 浏览器/Node 算法输出一致')

  // 3) 插件哈希 API
  const a = hashText('alpha')
  const b = hashText('Alpha')
  assert.ok(/^[0-9a-f]{64}$/.test(a), 'hashText 不是 64 位十六进制')
  assert.notEqual(a, b, '哈希未区分大小写')
  assert.equal(hashText('alpha'), a, '同一输入哈希不稳定')
  assert.ok(/^[0-9a-f]{64}$/.test(hashBytes(new Uint8Array([1, 2, 3]))), 'hashBytes 不是 64 位十六进制')
  assert.ok(/^[0-9a-f]{64}$/.test(combineHashes(['a', 'b'])), 'combineHashes 不是 64 位十六进制')
  // 旧版哈希仅保留为迁移兼容键
  assert.ok(/^[0-9a-f]{16}$/.test(legacyHashText('alpha')), '旧版哈希格式变化')
  assert.ok(/^[0-9a-f]{16}$/.test(legacyHashBytes(new Uint8Array([1, 2, 3]))), '旧版字节哈希格式变化')
  console.log('[hash] 插件哈希 API 输出 SHA-256')

  // 4) 内容索引 + 握手元数据
  const index = getActiveContent()
  assert.ok(/^[0-9a-f]{64}$/.test(index.hash), '内容索引哈希不是 SHA-256')
  const meta = contentMetaOf(index)
  assert.equal(meta.hashAlgorithm, 'sha256')
  assert.equal(meta.hash, index.hash)

  console.log('✅ 哈希升级冒烟测试通过')
}

main()
