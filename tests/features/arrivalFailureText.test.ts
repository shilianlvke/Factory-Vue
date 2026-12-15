import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 开局失败提示守卫。
 *
 * 链路失败曾经统一成“候选生成失败，请检查网络后重试”，把真正的错误码和原因
 * 全部吞掉，用户与服务端日志对不上。这里保证失败结果一定带机器码 + 原因，
 * 界面一定把它们展示出来。
 */

const root = resolve(__dirname, '../..')
const bridge = readFileSync(resolve(root, 'src/features/arrival/bridge.ts'), 'utf8')
const candidates = readFileSync(resolve(root, 'src/features/arrival/app/ui/candidates.ts'), 'utf8')

describe('开局失败诊断', () => {
  it('桥接层返回错误码与可读原因', () => {
    expect(bridge).toContain('function failureOf(')
    expect(bridge).toContain('function noReplyOf(')
    expect(bridge).not.toContain("return { ok: false, error: String((error as Error)?.message || 'network') }")
  })

  it('候选页展示错误码与真实原因', () => {
    expect(candidates).toContain('const showFailure = (')
    expect(candidates).toContain('${kicker} · ${code.toUpperCase()}')
    expect(candidates).not.toContain('候选生成失败，请检查网络后重试。')
  })
})
