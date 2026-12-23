/**
 * 坐标密钥环。
 *
 * 星表位置与编号混淆共用同一把服务端密钥；环境变量优先于密钥文件。
 * 密钥轮换只影响新分配，历史记录通过 `keyId` 继续解析。
 */
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface CoordinateKey {
  id: string
  catalogKey: Buffer
  createdAt: number
  retiredAt?: number
}

const deriveKey = (secret: string): Buffer => createHash('sha256').update(secret).digest()

export class CoordinateKeyRing {
  readonly activeKeyId: string
  private readonly keys: Map<string, CoordinateKey>

  constructor(keys: CoordinateKey[], activeKeyId?: string) {
    if (keys.length === 0) throw new Error('坐标密钥环不能为空')
    this.keys = new Map(keys.map(key => [key.id, key]))
    this.activeKeyId = activeKeyId ?? keys[0]!.id
    if (!this.keys.has(this.activeKeyId)) throw new Error(`激活坐标密钥不存在: ${this.activeKeyId}`)
  }

  get(keyId = this.activeKeyId): CoordinateKey {
    const key = this.keys.get(keyId)
    if (!key) throw new Error(`坐标密钥不存在: ${keyId}`)
    return key
  }

  list(): CoordinateKey[] {
    return [...this.keys.values()]
  }
}

/** 从 `{ id: secret }` 生成密钥环；secret 可以是任意字符串，派生为 32 字节。 */
export const createCoordinateKeyRing = (
  secrets: Record<string, string>,
  activeKeyId?: string,
  now = Date.now()
): CoordinateKeyRing => {
  if (typeof secrets !== 'object' || !secrets || Array.isArray(secrets)) throw new Error('坐标密钥格式错误')
  const keys = Object.entries(secrets).map(([id, secret]) => {
    if (!id.trim() || typeof secret !== 'string' || !secret.trim()) throw new Error('坐标密钥为空')
    const digest = deriveKey(secret)
    return {
      id,
      catalogKey: createHash('sha256')
        .update(`catalog:${digest.toString('hex')}`)
        .digest(),
      createdAt: now
    }
  })
  return new CoordinateKeyRing(keys, activeKeyId)
}

/** `COORD_KEY_<ID>` 优先；未配置时回退 `data/keys/coordinates.json`。 */
export const loadCoordinateKeyRing = (
  env: NodeJS.ProcessEnv = process.env,
  filePath = 'data/keys/coordinates.json'
): CoordinateKeyRing => {
  const envSecrets: Record<string, string> = {}
  for (const [name, value] of Object.entries(env)) {
    if (name.startsWith('COORD_KEY_') && value) envSecrets[name.slice('COORD_KEY_'.length)] = value
  }
  if (Object.keys(envSecrets).length > 0) {
    return createCoordinateKeyRing(envSecrets, env.COORD_ACTIVE_KEY_ID)
  }

  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as {
      activeKeyId?: string
      keys?: Record<string, string>
    }
    if (parsed.keys && Object.keys(parsed.keys).length > 0) {
      return createCoordinateKeyRing(parsed.keys, parsed.activeKeyId, Date.now())
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('坐标密钥无法读取或格式损坏，原文件未修改')
  }
  throw new Error('缺少坐标密钥：设置 COORD_KEY_<ID> 或 data/keys/coordinates.json')
}

/** 仅供显式创建新宇宙使用。损坏、无权限或并发创建时均禁止覆盖。 */
export const initializeCoordinateKeys = (env: NodeJS.ProcessEnv, filePath: string): CoordinateKeyRing => {
  if (existsSync(filePath) || Object.keys(env).some(name => name.startsWith('COORD_KEY_')) || env.COORD_ACTIVE_KEY_ID) {
    return loadCoordinateKeyRing(env, filePath)
  }
  const activeKeyId = 'k1'
  const secret = randomBytes(32).toString('hex')
  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, `${JSON.stringify({ activeKeyId, keys: { [activeKeyId]: secret } }, null, 2)}\n`, {
    mode: 0o600,
    flag: 'wx'
  })
  console.warn(`[registry] 已生成坐标密钥 ${filePath}；请随数据目录一起备份，丢失后历史坐标无法解析`)
  return createCoordinateKeyRing({ [activeKeyId]: secret }, activeKeyId)
}
/** 内存模式（测试、临时实例）：只在本进程生成，不落盘。 */
export const ephemeralCoordinateKeyRing = (env: NodeJS.ProcessEnv = process.env): CoordinateKeyRing => {
  try {
    return loadCoordinateKeyRing(env)
  } catch {
    return createCoordinateKeyRing({ k1: randomBytes(32).toString('hex') })
  }
}
