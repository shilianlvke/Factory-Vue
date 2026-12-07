import { describe, expect, it } from 'vitest'
import { satisfiesVersion } from '@/core/version'

describe('satisfiesVersion', () => {
  it('通配与缺省范围始终满足', () => {
    expect(satisfiesVersion('2.0.0')).toBe(true)
    expect(satisfiesVersion('2.0.0', '*')).toBe(true)
  })

  it('精确版本与比较运算符', () => {
    expect(satisfiesVersion('2.0.0', '2.0.0')).toBe(true)
    expect(satisfiesVersion('2.0.1', '2.0.0')).toBe(false)
    expect(satisfiesVersion('2.1.0', '>=2.0.0')).toBe(true)
    expect(satisfiesVersion('2.0.0', '>2.0.0')).toBe(false)
    expect(satisfiesVersion('1.9.9', '<2.0.0')).toBe(true)
    expect(satisfiesVersion('2.0.0', '<=2.0.0')).toBe(true)
  })

  it('^ 与 ~ 的主次版本约束', () => {
    expect(satisfiesVersion('2.4.0', '^2.0.0')).toBe(true)
    expect(satisfiesVersion('3.0.0', '^2.0.0')).toBe(false)
    expect(satisfiesVersion('2.0.9', '~2.0.0')).toBe(true)
    expect(satisfiesVersion('2.1.0', '~2.0.0')).toBe(false)
    expect(satisfiesVersion('1.0.0', '^2.0.0')).toBe(false)
  })

  it('多范围用 || 分隔', () => {
    expect(satisfiesVersion('1.5.0', '^1.0.0 || ^2.0.0')).toBe(true)
    expect(satisfiesVersion('2.5.0', '^1.0.0 || ^2.0.0')).toBe(true)
    expect(satisfiesVersion('3.0.0', '^1.0.0 || ^2.0.0')).toBe(false)
  })

  it('非法版本返回 false', () => {
    expect(satisfiesVersion('abc', '>=1.0.0')).toBe(false)
    expect(satisfiesVersion('2.0.0', 'not-a-range')).toBe(false)
  })
})
