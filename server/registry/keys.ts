/**
 * 坐标密钥环。
 *
 * 星系与恒星系使用不同密钥，只存在服务端；环境变量优先于密钥文件。
 * 密钥轮换只影响新分配，历史记录通过 keyId 继续解析。
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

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

/** 过渡期启动入口：没有密钥时返回 null，由调用方决定是否启用注册表。 */
export const tryLoadCoordinateKeyRing = (
  env: NodeJS.ProcessEnv = process.env,
  filePath = 'data/keys/coordinates.json'
): CoordinateKeyRing | null => {
  try {
    return loadCoordinateKeyRing(env, filePath)
  } catch {
    return null
  }
}