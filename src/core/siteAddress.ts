const SITE_ADDRESS = /^[0-9a-f]{12}:[0-9a-f]{4}:[0-9a-f]{16}:[0-9a-f]{4}:[0-9a-f]{4}$/

/** 统一处理输入和服务器收到的联机地点地址。 */
export function normalizeSiteAddress(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 80) return null
  const address = value.trim().toLowerCase()
  return SITE_ADDRESS.test(address) ? address : null
}
