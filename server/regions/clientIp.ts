/**
 * 注册请求的真实客户端地址解析。
 *
 * 规则（计划第 2 节）：
 * - 优先使用 TCP socket 地址，并按实际地址族解析；
 * - 只有来自已知反向代理的连接才采信 `X-Forwarded-For`；
 * - 从右向左跳过已知代理，取第一个公网地址；
 * - IPv4-mapped IPv6 统一归一化为 IPv4；私网/回环/链路本地不用于 GeoIP。
 */
import { isIP } from 'node:net'
import type { RegionFallbackReason, RegionIpFamily } from './types'

export interface ClientAddress {
  ip: string
  family: RegionIpFamily
  /** 可公网路由（CGNAT 视作可按国家级解析） */
  public: boolean
}

/** 传给账号注册的地址候选；IPv4 优先，失败时可用 IPv6 兜底。 */
export interface RegistrationIpInput {
  ipv4?: ClientAddress
  ipv6?: ClientAddress
  /** 没有公网地址时保留的第一个私网/回环地址，用于回退原因与审计 */
  fallback?: ClientAddress
  /** 无候选地址时的明确回退原因（例如可信代理未提供 X-Forwarded-For） */
  fallbackReason?: RegionFallbackReason
}

export interface ResolvedClientAddresses extends RegistrationIpInput {
  chain: ClientAddress[]
  trustedProxyUsed: boolean
}

export interface ResolveClientAddressesOptions {
  socketAddress?: string
  forwardedFor?: string | string[]
  trustedProxies?: readonly string[]
}

export interface NormalizedIp {
  ip: string
  family: RegionIpFamily
}

const IPV4_MAPPED_DOTTED_RE = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i
const IPV4_MAPPED_HEX_RE = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i
const IPV4_WITH_PORT_RE = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/

const stripBrackets = (value: string): string => {
  const trimmed = value.trim()
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) return trimmed.slice(1, -1)
  return trimmed
}

const stripZone = (value: string): string => {
  const index = value.indexOf('%')
  return index >= 0 ? value.slice(0, index) : value
}

const ipv4FromMappedHex = (high: string, low: string): string => {
  const hi = Number.parseInt(high, 16)
  const lo = Number.parseInt(low, 16)
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`
}

/** 归一化 IP；IPv4-mapped IPv6 返回点分 IPv4，但保留原始地址族。 */
export const normalizeIp = (value: unknown): NormalizedIp | undefined => {
  if (typeof value !== 'string') return undefined
  let raw = stripZone(stripBrackets(value))
  if (!raw) return undefined

  const withPort = IPV4_WITH_PORT_RE.exec(raw)
  if (withPort) raw = withPort[1]!

  const mappedDotted = IPV4_MAPPED_DOTTED_RE.exec(raw)
  if (mappedDotted) {
    const ip = mappedDotted[1]!
    return isIP(ip) === 4 ? { ip, family: 'ipv4_mapped_ipv6' } : undefined
  }
  const mappedHex = IPV4_MAPPED_HEX_RE.exec(raw)
  if (mappedHex) {
    const ip = ipv4FromMappedHex(mappedHex[1]!, mappedHex[2]!)
    return isIP(ip) === 4 ? { ip, family: 'ipv4_mapped_ipv6' } : undefined
  }

  const version = isIP(raw)
  if (version === 4) return { ip: raw, family: 'ipv4' }
  if (version === 6) return { ip: raw.toLowerCase(), family: 'ipv6' }
  return undefined
}

export const isIpv4Family = (family: RegionIpFamily): boolean => family === 'ipv4' || family === 'ipv4_mapped_ipv6'

const parseIpv4ToInt = (ip: string): number | undefined => {
  const parts = ip.split('.')
  if (parts.length !== 4) return undefined
  let value = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return undefined
    const octet = Number(part)
    if (octet < 0 || octet > 255) return undefined
    value = value * 256 + octet
  }
  return value
}

/** 把 IPv6 展开为 8 个 16 位分组；支持 `::` 与末尾 IPv4。 */
const expandIpv6 = (ip: string): number[] | undefined => {
  let value = ip.toLowerCase()
  if (value.includes('%')) value = value.slice(0, value.indexOf('%'))

  const halves = value.split('::')
  if (halves.length > 2) return undefined

  const parseGroups = (part: string): number[] | undefined => {
    if (!part) return []
    const groups: number[] = []
    for (const rawGroup of part.split(':')) {
      if (!rawGroup) return undefined
      if (rawGroup.includes('.')) {
        const octets = rawGroup.split('.')
        if (octets.length !== 4) return undefined
        const numbers = octets.map(octet => (/^\d{1,3}$/.test(octet) ? Number(octet) : NaN))
        if (numbers.some(number => !Number.isInteger(number) || number < 0 || number > 255)) return undefined
        groups.push((numbers[0]! << 8) | numbers[1]!)
        groups.push((numbers[2]! << 8) | numbers[3]!)
        continue
      }
      if (!/^[0-9a-f]{1,4}$/.test(rawGroup)) return undefined
      groups.push(Number.parseInt(rawGroup, 16))
    }
    return groups
  }

  const left = parseGroups(halves[0] ?? '')
  if (!left) return undefined
  if (halves.length === 1) return left.length === 8 ? left : undefined

  const right = parseGroups(halves[1] ?? '')
  if (!right) return undefined
  const missing = 8 - left.length - right.length
  if (missing < 1) return undefined
  return [...left, ...Array.from<number>({ length: missing }).fill(0), ...right]
}

const parseIpv6ToBigInt = (ip: string): bigint | undefined => {
  const groups = expandIpv6(ip)
  if (groups?.length !== 8) return undefined
  let value = 0n
  for (const group of groups) value = (value << 16n) + BigInt(group)
  return value
}

const ipv4CidrMatch = (ip: string, network: string, prefix: number): boolean => {
  if (prefix < 0 || prefix > 32) return false
  const ipValue = parseIpv4ToInt(ip)
  const networkValue = parseIpv4ToInt(network)
  if (ipValue === undefined || networkValue === undefined) return false
  if (prefix === 0) return true
  const blockSize = 2 ** (32 - prefix)
  return Math.floor(ipValue / blockSize) === Math.floor(networkValue / blockSize)
}

const ipv6CidrMatch = (ip: string, network: string, prefix: number): boolean => {
  if (prefix < 0 || prefix > 128) return false
  const ipValue = parseIpv6ToBigInt(ip)
  const networkValue = parseIpv6ToBigInt(network)
  if (ipValue === undefined || networkValue === undefined) return false
  if (prefix === 0) return true
  const shift = BigInt(128 - prefix)
  return ipValue >> shift === networkValue >> shift
}

interface TrustedProxyRule {
  exact?: NormalizedIp
  cidr?: { family: 4 | 6; network: string; prefix: number }
}

const parseTrustedProxyRule = (raw: string): TrustedProxyRule | undefined => {
  const value = raw.trim()
  if (!value) return undefined
  const slash = value.indexOf('/')
  if (slash < 0) {
    const exact = normalizeIp(value)
    return exact ? { exact } : undefined
  }
  const address = normalizeIp(value.slice(0, slash))
  const prefixText = value.slice(slash + 1).trim()
  if (!address || !prefixText) return undefined
  const prefix = Number(prefixText)
  if (!Number.isInteger(prefix)) return undefined
  if (isIpv4Family(address.family)) {
    return { cidr: { family: 4, network: address.ip, prefix } }
  }
  return { cidr: { family: 6, network: address.ip, prefix } }
}

const isTrustedByRules = (address: NormalizedIp, rules: readonly TrustedProxyRule[]): boolean => {
  for (const rule of rules) {
    if (rule.exact) {
      if (rule.exact.ip === address.ip) return true
      continue
    }
    if (!rule.cidr) continue
    if (rule.cidr.family === 4 && isIpv4Family(address.family)) {
      if (ipv4CidrMatch(address.ip, rule.cidr.network, rule.cidr.prefix)) return true
    } else if (rule.cidr.family === 6 && address.family === 'ipv6') {
      if (ipv6CidrMatch(address.ip, rule.cidr.network, rule.cidr.prefix)) return true
    }
  }
  return false
}

const ipv4InRange = (value: number, start: string, prefix: number): boolean => {
  const startValue = parseIpv4ToInt(start)
  if (startValue === undefined) return false
  const size = 2 ** (32 - prefix)
  return value >= startValue && value < startValue + size
}

const isNonRoutableIpv4 = (ip: string): boolean => {
  const value = parseIpv4ToInt(ip)
  if (value === undefined) return true
  return (
    ipv4InRange(value, '0.0.0.0', 8) ||
    ipv4InRange(value, '10.0.0.0', 8) ||
    ipv4InRange(value, '127.0.0.0', 8) ||
    ipv4InRange(value, '169.254.0.0', 16) ||
    ipv4InRange(value, '172.16.0.0', 12) ||
    ipv4InRange(value, '192.0.0.0', 24) ||
    ipv4InRange(value, '192.0.2.0', 24) ||
    ipv4InRange(value, '192.168.0.0', 16) ||
    ipv4InRange(value, '198.18.0.0', 15) ||
    ipv4InRange(value, '198.51.100.0', 24) ||
    ipv4InRange(value, '203.0.113.0', 24) ||
    ipv4InRange(value, '224.0.0.0', 4) ||
    ipv4InRange(value, '240.0.0.0', 4)
  )
}

const isNonRoutableIpv6 = (ip: string): boolean => {
  const value = parseIpv6ToBigInt(ip)
  if (value === undefined) return true
  const inRange = (network: string, prefix: number): boolean => {
    const networkValue = parseIpv6ToBigInt(network)
    if (networkValue === undefined) return false
    if (prefix === 0) return true
    const shift = BigInt(128 - prefix)
    return value >> shift === networkValue >> shift
  }
  return (
    value === 0n ||
    value === 1n ||
    inRange('fc00::', 7) ||
    inRange('fe80::', 10) ||
    inRange('ff00::', 8) ||
    inRange('100::', 64) ||
    inRange('2001:db8::', 32) ||
    inRange('2001:10::', 28) ||
    inRange('2001:20::', 28)
  )
}

/** 私网/回环/链路本地/保留地址不作为 GeoIP 依据；CGNAT 允许按国家级解析。 */
export const isPublicAddress = (address: NormalizedIp): boolean => {
  if (isIpv4Family(address.family)) return !isNonRoutableIpv4(address.ip)
  return !isNonRoutableIpv6(address.ip)
}

const toClientAddress = (address: NormalizedIp): ClientAddress => ({
  ip: address.ip,
  family: address.family,
  public: isPublicAddress(address)
})

const parseForwardedFor = (value: string | string[] | undefined): string[] => {
  if (!value) return []
  const text = Array.isArray(value) ? value.join(',') : value
  return text
    .split(',')
    .map(part => part.trim())
    .filter(Boolean)
}

/**
 * 解析注册请求的地址候选。
 *
 * socket 不是已知代理时，无论请求头写了什么，都只使用 socket 地址；
 * socket 是已知代理时，按 X-Forwarded-For 从右向左跳过代理，收集非代理地址。
 */
export const resolveClientAddresses = (options: ResolveClientAddressesOptions): ResolvedClientAddresses => {
  const rules = (options.trustedProxies ?? [])
    .map(parseTrustedProxyRule)
    .filter((rule): rule is TrustedProxyRule => Boolean(rule))

  const socket = normalizeIp(options.socketAddress)
  if (!socket) return { chain: [], trustedProxyUsed: false }

  const socketTrusted = isTrustedByRules(socket, rules)
  const candidates: NormalizedIp[] = []

  if (socketTrusted && rules.length > 0) {
    const forwarded = parseForwardedFor(options.forwardedFor)
      .map(normalizeIp)
      .filter((address): address is NormalizedIp => Boolean(address))
    const chain = [...forwarded, socket]
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      const address = chain[index]!
      if (isTrustedByRules(address, rules)) continue
      candidates.push(address)
    }
    if (candidates.length === 0) {
      // 可信代理没有给出可用的 X-Forwarded-For 时，不能把代理自身当成玩家出口 IP。
      return {
        chain: [toClientAddress(socket)],
        trustedProxyUsed: true,
        fallbackReason: 'proxy_no_forwarded'
      }
    }
  } else {
    // socket 不是已知代理：忽略客户端自报的转发头。
    candidates.push(socket)
  }

  const seen = new Set<string>()
  const chain: ClientAddress[] = []
  for (const address of candidates) {
    const key = `${address.family}:${address.ip}`
    if (seen.has(key)) continue
    seen.add(key)
    chain.push(toClientAddress(address))
  }

  const ipv4 = chain.find(address => isIpv4Family(address.family) && address.public)
  const ipv6 = chain.find(address => address.family === 'ipv6' && address.public)
  const fallback = chain.find(address => !address.public) ?? chain[0]

  return {
    chain,
    trustedProxyUsed: socketTrusted && rules.length > 0,
    ...(ipv4 ? { ipv4 } : {}),
    ...(ipv6 ? { ipv6 } : {}),
    ...(fallback ? { fallback } : {})
  }
}
