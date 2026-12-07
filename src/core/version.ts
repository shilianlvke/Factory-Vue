/**
 * 语义化版本范围判断（插件依赖 / 内容包依赖 / gameVersion 共用）。
 *
 * 只支持项目实际需要的写法：`>=`、`<=`、`>`、`<`、`=`、`^`、`~`、`*`，
 * 多个范围用 `||` 分隔。版本必须是 `major.minor.patch` 前缀。
 */

/** 当前游戏版本；内容包 gameVersion 校验的默认基准 */
export const GAME_VERSION = '2.0.0'

export function satisfiesVersion(version: string, range?: string): boolean {
  if (!range || range === '*') return true
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)/)
  if (!match) return false
  const current = match.slice(1).map(Number) as [number, number, number]
  const compare = (target: [number, number, number]): number => {
    for (let i = 0; i < 3; i += 1) {
      if (current[i]! !== target[i]!) return current[i]! - target[i]!
    }
    return 0
  }
  for (const part of range
    .split('||')
    .map(value => value.trim())
    .filter(Boolean)) {
    const operator = part.match(/^(>=|<=|>|<|=|\^|~)?\s*(.+)$/)
    if (!operator) continue
    const targetMatch = operator[2]!.match(/^(\d+)\.(\d+)\.(\d+)/)
    if (!targetMatch) continue
    const target = targetMatch.slice(1).map(Number) as [number, number, number]
    const cmp = compare(target)
    const op = operator[1] ?? '='
    if (op === '>=' && cmp >= 0) return true
    if (op === '<=' && cmp <= 0) return true
    if (op === '>' && cmp > 0) return true
    if (op === '<' && cmp < 0) return true
    if (op === '=' && cmp === 0) return true
    if (op === '^' && cmp >= 0 && current[0] === target[0]) return true
    if (op === '~' && cmp >= 0 && current[0] === target[0] && current[1] === target[1]) return true
  }
  return false
}
