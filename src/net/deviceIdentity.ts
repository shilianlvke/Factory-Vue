/**
 * 本机设备身份
 *
 * 只用于「每台设备只绑定一个账号」的联机约束，不采集任何硬件指纹：
 * - deviceId：随机 UUID，首次启动生成并持久化；
 * - deviceSecret：服务端首次绑定设备时下发，按服务器地址分别保存；
 * - deviceLabel：仅用于账号管理列表展示（系统 + 浏览器）。
 */
import { APP_ID } from '@/config/brand'

const DEVICE_ID_KEY = `${APP_ID}-device-id-v1`
const DEVICE_SECRET_PREFIX = `${APP_ID}-device-secret-v1:`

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

const secretKey = (serverUrl: string): string => {
  try {
    return `${DEVICE_SECRET_PREFIX}${new URL(serverUrl).origin}`
  } catch {
    return `${DEVICE_SECRET_PREFIX}${serverUrl}`
  }
}

export const getDeviceSecret = (serverUrl: string): string => {
  try {
    return storage()?.getItem(secretKey(serverUrl)) ?? ''
  } catch {
    return ''
  }
}

export const setDeviceSecret = (serverUrl: string, secret: string): void => {
  if (!secret) return
  try {
    storage()?.setItem(secretKey(serverUrl), secret)
  } catch {
    // ignore
  }
}

export const clearDeviceSecret = (serverUrl: string): void => {
  try {
    storage()?.removeItem(secretKey(serverUrl))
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
