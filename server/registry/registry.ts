/**
 * 宇宙内坐标注册表（内存核心）。
 *
 * 记录以宇宙为作用域；调用方负责把本类序列化进各自的世界快照。
 * 这里不依赖 ServerState，也不直接处理 HTTP 协议。
 */
import { randomBytes } from 'node:crypto'
import {
  assertGalaxy,
  assertRegion,
  assertSystem,
  systemKey as coordinateSystemKey,
  FIXED_GALAXY,
  formatFixed,
  type SiteCoordinate,
  SYSTEM_ORDINAL_MAX,
  siteKey,
  systemFromOrdinal
} from '@/core/coordinates'
import { generateSystem, type SystemRecord } from '@/logic/worldgen'
import { type AllocationAudit, CoordinateAllocator } from './allocator'
import type { CoordinateKeyRing } from './keys'
import {
  type BodyEntry,
  type GalaxyRecord,
  type RegisterGalaxyInput,
  type RegisterSystemInput,
  type RegistryClaim,
  RegistryError,
  type RegistrySnapshot,
  type SystemEntry,
  type Tombstone
} from './types'

const hex = (value: number | bigint, width: number): string => value.toString(16).padStart(width, '0')

const galaxyKeyOf = (universeId: string, region: number, galaxy: bigint): string =>
  `${universeId}:${hex(region, 4)}:${hex(galaxy, 12)}`

const tombstoneKey = (
  tombstone: Pick<Tombstone, 'universeId' | 'region' | 'galaxy' | 'system' | 'planet' | 'satellite'>
): string =>
  [
    tombstone.universeId,
    hex(tombstone.region, 4),
    hex(tombstone.galaxy, 12),
    tombstone.system === undefined ? '*' : hex(tombstone.system, 14),
    tombstone.planet === undefined ? '*' : String(tombstone.planet),
    tombstone.satellite === undefined ? '*' : String(tombstone.satellite)
  ].join(':')

export class CoordinateRegistry {
  private readonly keys: CoordinateKeyRing
  private readonly allocator: CoordinateAllocator
  private readonly galaxies = new Map<string, GalaxyRecord>()
  private readonly systems = new Map<string, SystemEntry>()
  private readonly bodies = new Map<string, BodyEntry>()
  private readonly tombstones = new Map<string, Tombstone>()
  private readonly claims = new Map<string, RegistryClaim>()

  constructor(keys: CoordinateKeyRing, audit?: (event: AllocationAudit) => void) {
    this.keys = keys
    this.allocator = new CoordinateAllocator(new Map(), audit)
  }

  /** 当前星表密钥；候选生成与距离计算必须与服务端分配使用同一把。 */
  catalogKey(keyId = this.keys.activeKeyId): Buffer {
    return this.keys.get(keyId).catalogKey
  }

  /**
   * 注册发行区的唯一固定星系。
   *
   * 同一 `universeId + region` 只有一个星系；重复注册返回已有记录，
   * 已退休时拒绝，不再允许显式指定其他星系。
   */
  registerGalaxy(input: RegisterGalaxyInput): GalaxyRecord {
    assertRegion(input.region)
    if (!input.universeId || input.universeId.includes(':')) {
      throw new RegistryError('UNIVERSE_CONTEXT_REQUIRED', 'universeId 非法')
    }
    if (input.galaxy !== undefined) assertGalaxy(input.galaxy)
    const key = galaxyKeyOf(input.universeId, input.region, FIXED_GALAXY)
    const existing = this.galaxies.get(key)
    if (existing) {
      if (existing.status === 'retired') throw new RegistryError('COORDINATE_TAKEN', '该发行区星系已退役')
      return existing
    }
    if (this.isTombstoned({ universeId: input.universeId, region: input.region, galaxy: FIXED_GALAXY })) {
      throw new RegistryError('COORDINATE_TAKEN', '该发行区星系已退役')
    }
    const record: GalaxyRecord = {
      universeId: input.universeId,
      region: input.region,
      galaxy: FIXED_GALAXY,
      keyId: input.keyId ?? this.keys.activeKeyId,
      seed: input.seed ?? randomBytes(8).toString('hex'),
      status: 'active',
      createdAt: Date.now()
    }
    this.galaxies.set(key, record)
    return record
  }

  findGalaxy(universeId: string, region: number, galaxy: bigint): GalaxyRecord | undefined {
    return this.galaxies.get(galaxyKeyOf(universeId, region, galaxy))
  }

  registerSystem(input: RegisterSystemInput): SystemEntry {
    const galaxy = this.findGalaxy(input.universeId, input.region, input.galaxy)
    if (galaxy?.status !== 'active') {
      throw new RegistryError('PARENT_NOT_REGISTERED', '恒星系必须先注册所属星系')
    }
    const scope = `${input.universeId}:${hex(input.region, 4)}`
    let systemValue: bigint
    let keyId: string
    if (input.system !== undefined) {
      assertSystem(input.system)
      const key = coordinateSystemKey({
        universeId: input.universeId,
        region: input.region,
        galaxy: input.galaxy,
        system: input.system
      })
      if (
        this.systems.has(key) ||
        this.isTombstoned({
          universeId: input.universeId,
          region: input.region,
          galaxy: input.galaxy,
          system: input.system
        })
      ) {
        throw new RegistryError('COORDINATE_TAKEN', '恒星系坐标已被占用或退役')
      }
      systemValue = input.system
      keyId = input.keyId ?? this.keys.activeKeyId
    } else {
      const allocation = this.allocator.allocate({
        scope,
        limit: SYSTEM_ORDINAL_MAX,
        isUsed: value => {
          const system = systemFromOrdinal(Number(value))
          const key = coordinateSystemKey({
            universeId: input.universeId,
            region: input.region,
            galaxy: input.galaxy,
            system
          })
          return (
            this.systems.has(key) ||
            this.isTombstoned({
              universeId: input.universeId,
              region: input.region,
              galaxy: input.galaxy,
              system
            })
          )
        }
      })
      systemValue = systemFromOrdinal(Number(allocation.value))
      keyId = input.keyId ?? this.keys.activeKeyId
    }
    const record = generateSystem(
      {
        universeId: input.universeId,
        region: input.region,
        galaxy: input.galaxy,
        system: systemValue
      },
      input.template,
      input.config
    )
    const entry: SystemEntry = {
      record,
      keyId,
      status: 'active',
      createdAt: Date.now()
    }
    this.systems.set(
      coordinateSystemKey({
        universeId: input.universeId,
        region: input.region,
        galaxy: input.galaxy,
        system: systemValue
      }),
      entry
    )
    return entry
  }

  findSystem(universeId: string, region: number, galaxy: bigint, system: bigint): SystemEntry | undefined {
    return this.systems.get(coordinateSystemKey({ universeId, region, galaxy, system }))
  }

  /** 候选生成只过滤已注册或已退役编号；不写注册表。 */
  isSystemUsed(universeId: string, region: number, galaxy: bigint, system: bigint): boolean {
    const coordinate = { universeId, region, galaxy, system }
    return this.systems.has(coordinateSystemKey(coordinate)) || this.isTombstoned(coordinate)
  }

  /** 物化行星；只有行星本体可以带 owner/base。 */
  materializePlanet(input: {
    universeId: string
    region: number
    galaxy: bigint
    system: bigint
    planet: number
    ownerId: string
    baseId?: string
    name?: string
  }): BodyEntry {
    const entry = this.findSystem(input.universeId, input.region, input.galaxy, input.system)
    if (entry?.status !== 'active') throw new RegistryError('PARENT_NOT_REGISTERED', '恒星系不存在')
    const planet = entry.record.planets.find(item => item.index === input.planet)
    if (!planet) throw new RegistryError('PLANET_NOT_FOUND', '行星编号不存在')
    if (!planet.homeworldEligible) throw new RegistryError('PLANET_NOT_FOUND', '该行星不可作为基地/母星')
    if (!input.ownerId) throw new RegistryError('INVALID_BODY', '行星归属不能为空')

    const coordinate: SiteCoordinate = {
      universeId: input.universeId,
      region: input.region,
      galaxy: input.galaxy,
      system: input.system,
      planet: input.planet,
      satellite: 0
    }
    const key = siteKey(coordinate)
    const existing = this.bodies.get(key)
    if (existing) {
      if (existing.ownerId && existing.ownerId !== input.ownerId) {
        throw new RegistryError('PLANET_OCCUPIED', '该行星已有其他玩家')
      }
      if (existing.status === 'retired') throw new RegistryError('BODY_NOT_FOUND', '该行星已退休')
      // 运营释放过的行星仍可用：重新落户时重新写入归属，不新建记录。
      if (!existing.ownerId) {
        existing.ownerId = input.ownerId
        existing.baseId = input.baseId
        if (input.name) existing.name = input.name
        existing.releasedAt = undefined
        existing.releaseReason = undefined
        entry.record.settlerCount += 1
        entry.record.firstSettledAt ??= Date.now()
      }
      return existing
    }
    if (
      this.isTombstoned({
        universeId: input.universeId,
        region: input.region,
        galaxy: input.galaxy,
        system: input.system,
        planet: input.planet,
        satellite: 0
      })
    ) {
      throw new RegistryError('BODY_NOT_FOUND', '该行星已退休')
    }

    const body: BodyEntry = {
      coordinate,
      kind: 'planet',
      name: input.name,
      ownerId: input.ownerId,
      baseId: input.baseId,
      status: 'active',
      createdAt: Date.now()
    }
    this.bodies.set(key, body)
    entry.record.settlerCount += 1
    entry.record.firstSettledAt ??= body.createdAt
    return body
  }

  /** 物化卫星；不写入 owner/base，卫星永远不能成为玩家基地。 */
  materializeSatellite(input: {
    universeId: string
    region: number
    galaxy: bigint
    system: bigint
    planet: number
    satellite: number
  }): BodyEntry {
    const entry = this.findSystem(input.universeId, input.region, input.galaxy, input.system)
    if (entry?.status !== 'active') throw new RegistryError('PARENT_NOT_REGISTERED', '恒星系不存在')
    const planet = entry.record.planets.find(item => item.index === input.planet)
    if (!planet) throw new RegistryError('PLANET_NOT_FOUND', '行星编号不存在')
    if (input.satellite < 1 || input.satellite > planet.satelliteCount) {
      throw new RegistryError('SATELLITE_NOT_FOUND', '卫星编号不存在')
    }
    const coordinate: SiteCoordinate = {
      universeId: input.universeId,
      region: input.region,
      galaxy: input.galaxy,
      system: input.system,
      planet: input.planet,
      satellite: input.satellite
    }
    const key = siteKey(coordinate)
    const existing = this.bodies.get(key)
    if (existing) return existing
    const body: BodyEntry = {
      coordinate,
      kind: 'satellite',
      status: 'active',
      createdAt: Date.now()
    }
    this.bodies.set(key, body)
    return body
  }

  findBody(coordinate: SiteCoordinate): BodyEntry | undefined {
    return this.bodies.get(siteKey(coordinate))
  }

  /** 列出账号在当前宇宙名下的全部行星；正常只有一个，异常数据可能多个，释放时必须全清。 */
  findOwnedPlanets(universeId: string, ownerId: string): BodyEntry[] {
    const owned: BodyEntry[] = []
    for (const body of this.bodies.values()) {
      if (
        body.status === 'active' &&
        body.kind === 'planet' &&
        body.ownerId === ownerId &&
        body.coordinate.universeId === universeId
      ) {
        owned.push(body)
      }
    }
    return owned
  }

  findOwnedPlanet(universeId: string, ownerId: string): BodyEntry | undefined {
    return this.findOwnedPlanets(universeId, ownerId)[0]
  }

  isPlanetOccupied(universeId: string, region: number, galaxy: bigint, system: bigint, planet: number): boolean {
    const body = this.findBody({ universeId, region, galaxy, system, planet, satellite: 0 })
    return Boolean(body && body.status === 'active' && body.ownerId)
  }

  /** 落位幂等：同一 requestId 只能对应同一账号与坐标。 */
  claimPlanet(input: {
    universeId: string
    requestId: string
    accountId: string
    galaxy: bigint
    system: bigint
    planet: number
    baseId?: string
    name?: string
  }): { body: BodyEntry; claim: RegistryClaim } {
    const claimKey = `${input.universeId}:${input.requestId}`
    const existing = this.claims.get(claimKey)
    if (existing) {
      const sameTarget =
        existing.accountId === input.accountId &&
        existing.coordinate.galaxy === input.galaxy &&
        existing.coordinate.system === input.system &&
        existing.coordinate.planet === input.planet
      if (!sameTarget) throw new RegistryError('PLANET_OCCUPIED', 'requestId 已用于其他落位')
      const body = this.findBody(existing.coordinate)
      if (!body || body.ownerId !== input.accountId || body.status !== 'active')
        throw new RegistryError('PLANET_OCCUPIED', '原落户记录已释放')
      return { body, claim: existing }
    }
    const owned = this.findOwnedPlanet(input.universeId, input.accountId)
    if (owned) {
      throw new RegistryError('ACCOUNT_ALREADY_SETTLED', '该账号在当前宇宙已有母星')
    }
    const region = this.regionOfSystem(input.universeId, input.galaxy, input.system)
    const body = this.materializePlanet({
      universeId: input.universeId,
      region,
      galaxy: input.galaxy,
      system: input.system,
      planet: input.planet,
      ownerId: input.accountId,
      baseId: input.baseId,
      name: input.name
    })
    const claim: RegistryClaim = {
      universeId: input.universeId,
      requestId: input.requestId,
      accountId: input.accountId,
      coordinate: body.coordinate,
      status: 'claimed',
      createdAt: Date.now()
    }
    this.claims.set(claimKey, claim)
    return { body, claim }
  }

  private regionOfSystem(universeId: string, galaxy: bigint, system: bigint): number {
    for (const entry of this.systems.values()) {
      if (entry.record.universeId === universeId && entry.record.galaxy === galaxy && entry.record.system === system) {
        return entry.record.region
      }
    }
    throw new RegistryError('SYSTEM_NOT_FOUND', '恒星系不存在')
  }

  /** 账号合并时把源账号的行星归属转给保留账号；不改变天体、基地与结算计数。 */
  transferBodyOwner(coordinate: SiteCoordinate, ownerId: string): BodyEntry {
    if (!ownerId) throw new RegistryError('INVALID_BODY', '行星归属不能为空')
    const body = this.bodies.get(siteKey(coordinate))
    if (!body) throw new RegistryError('BODY_NOT_FOUND', '天体不存在')
    if (body.kind !== 'planet') throw new RegistryError('SATELLITE_NOT_SETTLEABLE', '卫星没有归属')
    if (body.status !== 'active') throw new RegistryError('BODY_NOT_FOUND', '该行星已退休')
    if (!body.ownerId) throw new RegistryError('INVALID_BODY', '该行星没有归属')
    body.ownerId = ownerId
    body.releasedAt = undefined
    body.releaseReason = undefined
    return body
  }

  /**
   * 归属释放（运营工单执行）：只解除玩家归属，坐标保持可用。
   * 不写墓表、不退休天体，同系其他玩家不受影响。
   */
  releaseBodyOwner(coordinate: SiteCoordinate, reason = 'manual'): BodyEntry {
    const key = siteKey(coordinate)
    const body = this.bodies.get(key)
    if (!body) throw new RegistryError('BODY_NOT_FOUND', '天体不存在')
    if (body.kind !== 'planet') throw new RegistryError('SATELLITE_NOT_SETTLEABLE', '卫星没有归属')
    if (body.status !== 'active') throw new RegistryError('BODY_NOT_FOUND', '该行星已退休')
    if (!body.ownerId) throw new RegistryError('INVALID_BODY', '该行星没有归属')
    body.ownerId = undefined
    body.baseId = undefined
    body.releasedAt = Date.now()
    body.releaseReason = reason
    const system = this.findSystem(coordinate.universeId, coordinate.region, coordinate.galaxy, coordinate.system)
    if (system) system.record.settlerCount = Math.max(0, system.record.settlerCount - 1)
    return body
  }

  retireBody(coordinate: SiteCoordinate, reason = 'manual'): void {
    const key = siteKey(coordinate)
    const body = this.bodies.get(key)
    if (!body) throw new RegistryError('BODY_NOT_FOUND', '天体不存在')
    const wasActive = body.status === 'active'
    body.status = 'retired'
    body.retiredAt = Date.now()
    if (wasActive && body.kind === 'planet') {
      const system = this.findSystem(coordinate.universeId, coordinate.region, coordinate.galaxy, coordinate.system)
      if (system) system.record.settlerCount = Math.max(0, system.record.settlerCount - 1)
    }
    this.tombstones.set(
      tombstoneKey({
        universeId: coordinate.universeId,
        region: coordinate.region,
        galaxy: coordinate.galaxy,
        system: coordinate.system,
        planet: coordinate.planet,
        satellite: coordinate.satellite
      }),
      {
        scope: 'body',
        universeId: coordinate.universeId,
        region: coordinate.region,
        galaxy: coordinate.galaxy,
        system: coordinate.system,
        planet: coordinate.planet,
        satellite: coordinate.satellite,
        retiredAt: body.retiredAt,
        reason
      }
    )
  }

  retireSystem(universeId: string, region: number, galaxy: bigint, system: bigint, reason = 'manual'): void {
    const key = coordinateSystemKey({ universeId, region, galaxy, system })
    const entry = this.systems.get(key)
    if (!entry) throw new RegistryError('SYSTEM_NOT_FOUND', '恒星系不存在')
    entry.status = 'retired'
    entry.retiredAt = Date.now()
    let activePlanets = 0
    for (const body of this.bodies.values()) {
      if (
        body.coordinate.universeId === universeId &&
        body.coordinate.region === region &&
        body.coordinate.galaxy === galaxy &&
        body.coordinate.system === system &&
        body.status === 'active'
      ) {
        if (body.kind === 'planet') activePlanets += 1
        body.status = 'retired'
        body.retiredAt = entry.retiredAt
      }
    }
    entry.record.settlerCount = Math.max(0, entry.record.settlerCount - activePlanets)
    this.tombstones.set(tombstoneKey({ universeId, region, galaxy, system }), {
      scope: 'system',
      universeId,
      region,
      galaxy,
      system,
      retiredAt: entry.retiredAt,
      reason
    })
  }

  retireGalaxy(universeId: string, region: number, galaxy: bigint, reason = 'manual'): void {
    const record = this.findGalaxy(universeId, region, galaxy)
    if (!record) throw new RegistryError('GALAXY_NOT_FOUND', '星系不存在')
    for (const entry of this.systems.values()) {
      if (entry.record.universeId === universeId && entry.record.region === region && entry.record.galaxy === galaxy) {
        this.retireSystem(universeId, region, galaxy, entry.record.system, reason)
      }
    }
    record.status = 'retired'
    record.retiredAt = Date.now()
    this.tombstones.set(tombstoneKey({ universeId, region, galaxy }), {
      scope: 'galaxy',
      universeId,
      region,
      galaxy,
      retiredAt: record.retiredAt,
      reason
    })
  }

  private isTombstoned(input: {
    universeId: string
    region: number
    galaxy: bigint
    system?: bigint
    planet?: number
    satellite?: number
  }): boolean {
    return this.tombstones.has(tombstoneKey(input))
  }

  listGalaxies(): GalaxyRecord[] {
    return [...this.galaxies.values()]
  }

  listSystems(): SystemEntry[] {
    return [...this.systems.values()]
  }

  listBodies(): BodyEntry[] {
    return [...this.bodies.values()]
  }

  /** 后台统计：只返回计数，不复制整份注册表。 */
  counts(): {
    galaxies: number
    systems: number
    bodies: number
    planets: number
    satellites: number
    occupied: number
    tombstones: number
    claims: number
  } {
    let planets = 0
    let satellites = 0
    let occupied = 0
    for (const body of this.bodies.values()) {
      if (body.kind === 'planet') planets += 1
      else satellites += 1
      if (body.status === 'active' && body.ownerId) occupied += 1
    }
    return {
      galaxies: this.galaxies.size,
      systems: this.systems.size,
      bodies: this.bodies.size,
      planets,
      satellites,
      occupied,
      tombstones: this.tombstones.size,
      claims: this.claims.size
    }
  }

  listTombstones(): Tombstone[] {
    return [...this.tombstones.values()]
  }

  /** 便于外部持久化读取/写入；数值坐标以定长地址输出，不把 bigint 交给 JSON。 */
  describeBody(coordinate: SiteCoordinate): string {
    return formatFixed(coordinate)
  }

  toJSON(): RegistrySnapshot {
    const jsonSafe = (value: unknown): unknown => {
      if (typeof value === 'bigint') return value.toString()
      if (Array.isArray(value)) return value.map(jsonSafe)
      if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonSafe(item)]))
      }
      return value
    }
    return {
      galaxies: [...this.galaxies.values()].map(jsonSafe),
      systems: [...this.systems.values()].map(jsonSafe),
      bodies: [...this.bodies.values()].map(jsonSafe),
      tombstones: [...this.tombstones.values()].map(jsonSafe),
      claims: [...this.claims.values()].map(jsonSafe),
      counters: this.allocator.entries().map(([scope, value]) => ({ scope, value: value.toString() }))
    }
  }

  static fromJSON(snapshot: RegistrySnapshot, keys: CoordinateKeyRing): CoordinateRegistry {
    const registry = new CoordinateRegistry(keys)
    for (const raw of snapshot.galaxies) {
      const item = raw as Omit<GalaxyRecord, 'galaxy'> & { galaxy: string }
      const record: GalaxyRecord = { ...item, galaxy: BigInt(item.galaxy) }
      keys.get(record.keyId)
      registry.galaxies.set(galaxyKeyOf(record.universeId, record.region, record.galaxy), record)
    }
    for (const raw of snapshot.systems) {
      const item = raw as Omit<SystemEntry, 'record'> & {
        record: Omit<SystemRecord, 'galaxy' | 'system'> & { galaxy: string; system: string }
      }
      const entry: SystemEntry = {
        ...item,
        record: { ...item.record, galaxy: BigInt(item.record.galaxy), system: BigInt(item.record.system) }
      }
      keys.get(entry.keyId)
      registry.systems.set(
        coordinateSystemKey({
          universeId: entry.record.universeId,
          region: entry.record.region,
          galaxy: entry.record.galaxy,
          system: entry.record.system
        }),
        entry
      )
    }
    for (const raw of snapshot.bodies) {
      const item = raw as Omit<BodyEntry, 'coordinate'> & {
        coordinate: Omit<SiteCoordinate, 'galaxy' | 'system'> & { galaxy: string; system: string }
      }
      const body: BodyEntry = {
        ...item,
        coordinate: {
          ...item.coordinate,
          galaxy: BigInt(item.coordinate.galaxy),
          system: BigInt(item.coordinate.system)
        }
      }
      registry.bodies.set(siteKey(body.coordinate), body)
    }
    for (const raw of snapshot.tombstones) {
      const item = raw as Omit<Tombstone, 'galaxy' | 'system'> & { galaxy: string; system?: string }
      const tombstone: Tombstone = {
        scope: item.scope,
        universeId: item.universeId,
        region: item.region,
        galaxy: BigInt(item.galaxy),
        ...(item.system === undefined ? {} : { system: BigInt(item.system) }),
        ...(item.planet === undefined ? {} : { planet: item.planet }),
        ...(item.satellite === undefined ? {} : { satellite: item.satellite }),
        retiredAt: item.retiredAt,
        reason: item.reason
      }
      registry.tombstones.set(tombstoneKey(tombstone), tombstone)
    }
    for (const raw of snapshot.claims) {
      const item = raw as Omit<RegistryClaim, 'coordinate'> & {
        coordinate: Omit<SiteCoordinate, 'galaxy' | 'system'> & { galaxy: string; system: string }
      }
      const claim: RegistryClaim = {
        ...item,
        coordinate: {
          ...item.coordinate,
          galaxy: BigInt(item.coordinate.galaxy),
          system: BigInt(item.coordinate.system)
        }
      }
      registry.claims.set(`${claim.universeId}:${claim.requestId}`, claim)
    }
    for (const counter of snapshot.counters) registry.allocator.setCounter(counter.scope, BigInt(counter.value))
    return registry
  }
}
