/**
 * 本机设备身份
 *
 * 设备 ID 只用于区分浏览器，不再把设备独占绑定到某一个账号：
 * - deviceId：随机 UUID，首次启动生成并持久化；
 * - deviceSecret：服务端首次绑定设备时下发，按「服务器地址 + 账号名」分别保存；
 * - deviceLabel：仅用于账号管理列表展示（系统 + 浏览器）。
 */
import { APP_ID } from '@/config/brand'

const DEVICE_ID_KEY = `${APP_ID}-device-id-v1`
/** v2：同一设备可登录多个账号，密钥按账号隔离 */
const DEVICE_SECRET_PREFIX = `${APP_ID}-device-secret-v2:`

const randomId = (): string => {
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes)
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

const storage = (): Storage | null => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

export interface DeviceIdentity {
  id: string
  label: string
}

const describePlatform = (): string => {
  if (typeof navigator === 'undefined') return '未知系统'
  const userAgentData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
  const platform = userAgentData?.platform || navigator.platform || '未知系统'
  const ua = navigator.userAgent
  let browser = '浏览器'
  if (/Edg\//.test(ua)) browser = 'Edge'
  else if (/OPR\//.test(ua)) browser = 'Opera'
  else if (/Firefox\//.test(ua)) browser = 'Firefox'
  else if (/Chrome\//.test(ua)) browser = 'Chrome'
  else if (/Safari\//.test(ua)) browser = 'Safari'
  const os = /Win/i.test(platform)
    ? 'Windows'
    : /Mac/i.test(platform)
      ? 'macOS'
      : /Linux/i.test(platform)
        ? 'Linux'
        : /Android/i.test(ua)
          ? 'Android'
          : /iPhone|iPad|iOS/i.test(ua)
            ? 'iOS'
            : platform
  return `${os} · ${browser}`
}

/** 读取（或首次生成）本机设备身份 */
export const getDeviceIdentity = (): DeviceIdentity => {
  const store = storage()
  let id = store?.getItem(DEVICE_ID_KEY) ?? ''
  if (!/^[a-zA-Z0-9:_-]{8,80}$/.test(id)) {
    id = `dev_${randomId()}`
    try {
      store?.setItem(DEVICE_ID_KEY, id)
    } catch {
      // 隐私模式下 localStorage 可能不可写；本次会话仍使用内存 ID
    }
  }
  return { id, label: describePlatform() }
}

const originOf = (serverUrl: string): string => {
  try {
    return new URL(serverUrl).origin
  } catch {
    return serverUrl
  }
}

const accountScope = (accountName?: string): string => {
  const name = (accountName ?? '').trim().toLowerCase()
  return name || '__default__'
}

const secretKey = (serverUrl: string, accountName?: string): string =>
  `${DEVICE_SECRET_PREFIX}${originOf(serverUrl)}:${accountScope(accountName)}`

/**
 * 读取指定账号在本服务器的设备密钥。密钥严格按账号隔离。
 */
export const getDeviceSecret = (serverUrl: string, accountName?: string): string => {
  try {
    return storage()?.getItem(secretKey(serverUrl, accountName)) ?? ''
  } catch {
    return ''
  }
}

export const setDeviceSecret = (serverUrl: string, secret: string, accountName?: string): void => {
  if (!secret) return
  try {
    storage()?.setItem(secretKey(serverUrl, accountName), secret)
  } catch {
    // ignore
  }
}

/**
 * 清除设备密钥。
 *
 * 指定账号时只清该账号的密钥；不指定账号时清掉该服务器下所有账号密钥。
 */
export const clearDeviceSecret = (serverUrl: string, accountName?: string): void => {
  try {
    const store = storage()
    if (!store) return
    if (accountName) {
      store.removeItem(secretKey(serverUrl, accountName))
      return
    }
    const prefix = `${DEVICE_SECRET_PREFIX}${originOf(serverUrl)}:`
    for (let index = store.length - 1; index >= 0; index -= 1) {
      const key = store.key(index)
      if (key && key.startsWith(prefix)) store.removeItem(key)
    }
  } catch {
    // ignore
  }
}

/** 清除所有账号的设备密钥（服务器更新重置本机登录态时使用）；保留设备 ID */
export const clearAllDeviceSecrets = (): void => {
  try {
    const store = storage()
    if (!store) return
    for (let index = store.length - 1; index >= 0; index -= 1) {
      const key = store.key(index)
      if (key && key.startsWith(DEVICE_SECRET_PREFIX)) store.removeItem(key)
    }
  } catch {
    // ignore
  }
}

/** 清除本机设备 ID（调试 / 设备移交）；下次连接会注册为新设备 */
export const resetDeviceIdentity = (): void => {
  try {
    storage()?.removeItem(DEVICE_ID_KEY)
  } catch {
    // ignore
  }
}
