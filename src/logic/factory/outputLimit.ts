/** 库存上限只接受可精确换算为整数的数量。 */
export function parseOutputLimit(value: string): number | null | undefined {
  if (!value) return null
  const match = /^(\d+(?:\.\d+)?|\.\d+)([kmw])?$/i.exec(value)
  if (!match) return undefined
  const digits = match[1]!
  const suffix = match[2]?.toLowerCase()
  const exponent = suffix === 'k' ? 3 : suffix === 'm' ? 6 : suffix === 'w' ? 4 : 0
  const fraction = digits.split('.')[1]?.replace(/0+$/, '') ?? ''
  if ((!suffix && digits.includes('.')) || fraction.length > exponent) return undefined
  const amount = Number(digits + 'e' + exponent)
  return Number.isSafeInteger(amount) ? amount : undefined
}
