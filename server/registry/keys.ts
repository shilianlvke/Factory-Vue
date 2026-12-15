/**
 * 坐标密钥环。
 *
 * 星系与恒星系使用不同密钥，只存在服务端；环境变量优先于密钥文件。
 * 密钥轮换只影响新分配，历史记录通过 keyId 继续解析。
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface CoordinateKey {
  id: string
  galaxyKey: Buffer
  systemKey: Buffer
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
  const keys = Object.entries(secrets).map(([id, secret]) => {
    const digest = deriveKey(secret)
    return {
      id,
      galaxyKey: createHash('sha256').update(`galaxy:${digest.toString('hex')}`).digest(),
      systemKey: createHash('sha256').update(`system:${digest.toString('hex')}`).digest(),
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
  } catch {
    // 统一在下方抛出，不把文件系统细节暴露到业务层。
  }
  throw new Error('缺少坐标密钥：设置 COORD_KEY_<ID> 或 data/keys/coordinates.json')
}

/**
 * 启动入口：环境变量或密钥文件优先；都没有时为首个部署生成一套并落盘。
 *
 * 坐标密钥决定坐标签名与解签，生成后必须随数据目录一起备份：
 * 丢失后已注册的星系与恒星系无法再解析出原坐标。
 */
export const ensureCoordinateKeyRing = (
  env: NodeJS.ProcessEnv = process.env,
  filePath = 'data/keys/coordinates.json'
): CoordinateKeyRing => {
  try {
    return loadCoordinateKeyRing(env, filePath)
  } catch {
    // 首次部署：下面生成一套
  }
  const activeKeyId = 'k1'
  const secret = randomBytes(32).toString('hex')
  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, `${JSON.stringify({ activeKeyId, keys: { [activeKeyId]: secret } }, null, 2)}\n`, {
    mode: 0o600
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