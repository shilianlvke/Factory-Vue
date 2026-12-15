import { markRaw, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { useGameStore } from './gameStore'
import type {
  BuildingId,
  BuildingPasteOptions,
  EquipmentId,
  FactoryAccount,
  InfiniteResearchId,
  LaunchSelection,
  MaterialId,
  ModuleType,
  PowerFuel,
  PowerMachine,
  PowerSourceKey,
  TechId
} from '@/types/factory'
import type { CampaignContext } from '@/logic/factory/campaign'
import { ORE_PRESETS } from '@/config/gameConfig'
import type { OrePreset } from '@/types/factory'
import { marketFeeRate } from '@/config/gameConfig'
import { marketPrice } from '@/logic/factory/market'
import { productionWindowOf } from '@/logic/factory/diagnostics'
import type { OrderSide } from '@/logic/factory/market'
import type { FactionId, FreeFleetEventType } from '@/logic/factory/factions'
import { createFactoryAccount, normalizeFactoryAccount, tickFactoryAccountAsync } from '@/logic/factory/account'
import { previewHpAccount, waveCapAccount, waveCooldownLeftAccount, nextAutoWaveAccount } from '@/logic/factory/actions'
import { shipCargoCapacity } from '@/logic/factory/ships'
import { dispatchConfirmed, dispatchCommand } from '@/core/runtime'
import { getActivePlugins } from '@/plugins/active'

/**
 * 工厂 UI 适配层。
 *
 * 权威状态在 `Player.factory`（`FactoryAccount`），由 `core/engine` 的
 * `tickPlayerPhase` 推进。所有改变状态的操作都通过 `dispatchCommand` 进入
 * 命令层，单机与联机共用同一套校验与副作用。
 */
const accountOf = (): FactoryAccount => {
  const store = gameStoreRef ?? (gameStoreRef = useGameStore())
  return store.player.factory
}

type GameStore = ReturnType<typeof useGameStore>
let gameStoreRef: GameStore | null = null

/** 让工厂适配层复用同一个 gameStore 实例；不在 getter 内再次 useStore */
export function bindFactoryGameStore(store: GameStore): void {
  gameStoreRef = store
}

/**
 * UI 视图版本号。
 *
 * 工厂权威状态是普通对象，不进入 Vue 深层响应式；这里用一个 shallowRef 作为
 * “哪里变了”的唯一信号。视图代理的每次属性读取都会订阅它，因此不管组件
 * 在 computed 里返回的是同一栋建筑、同一个库存对象，都会在 bump 后重新求值。
 */
const viewRevision = shallowRef(0)

function isViewObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value)
  return Array.isArray(value) || proto === Object.prototype || proto === null
}

const viewCache = new WeakMap<object, object>()

/**
 * 为普通工厂对象建立只读视图代理（缓存，保证同一 raw 对象始终是同一代理）。
 *
 * 它不参与 Vue 的 reactive 代理链：get 只做一次 revision 订阅并递归包装子对象。
 * UI 可以照旧 `store.factory.buildings[0].slots` 读取；仿真侧永远拿 raw 对象。
 */
export function viewOf<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  if (!isViewObject(value)) return value
  const cached = viewCache.get(value)
  if (cached) return cached as T
  const proxy = new Proxy(value, {
    get(target, key, receiver) {
      void viewRevision.value
      return viewOf(Reflect.get(target, key, receiver))
    },
    set(target, key, next) {
      return Reflect.set(target, key, next)
    },
    deleteProperty(target, key) {
      return Reflect.deleteProperty(target, key)
    },
    has(target, key) {
      void viewRevision.value
      return Reflect.has(target, key)
    },
    ownKeys(target) {
      void viewRevision.value
      return Reflect.ownKeys(target)
    },
    getOwnPropertyDescriptor(target, key) {
      void viewRevision.value
      return Reflect.getOwnPropertyDescriptor(target, key)
    }
  })
  markRaw(proxy)
  viewCache.set(value, proxy)
  return proxy as T
}

export const useFactoryStore = defineStore('factory', {
  state: () => {
    if (!gameStoreRef) gameStoreRef = useGameStore()
    return { revision: 0 }
  },
  getters: {
    /** 工厂账户原始对象（只给需要对象身份的内部逻辑使用，例如统计 WeakMap） */
    account(): FactoryAccount {
      return accountOf()
    },
    /** 给 UI 的账户视图：属性读取会订阅 revision，避免同一对象身份导致 computed 不刷新 */
    accountView(): FactoryAccount {
      return viewOf(accountOf())
    },
    /** 以下 getter 保持组件原有访问路径：store.factory / store.ships / ... */
    factory() {
      void viewRevision.value
      return viewOf(accountOf().factory)
    },
    preset() {
      void viewRevision.value
      return accountOf().preset
    },
    lastTickAt(): number {
      void viewRevision.value
      return accountOf().lastTickAt
    },
    running(): boolean {
      void viewRevision.value
      return accountOf().running
    },
    wave() {
      void viewRevision.value
      return viewOf(accountOf().wave)
    },
    ships() {
      void viewRevision.value
      return viewOf(accountOf().ships)
    },
    outposts() {
      void viewRevision.value
      return viewOf(accountOf().outposts)
    },
    market() {
      void viewRevision.value
      return viewOf(accountOf().market)
    },
    /** 市场公开订单（联机时含其他玩家；单机回退到自己的挂单） */
    marketBook() {
      void viewRevision.value
      const market = accountOf().market
      if (market.book && market.book.length > 0) return viewOf(market.book)
      return viewOf(market.orders.map(order => ({ ...order, mine: true, ownerName: '我' })))
    },
    cycle() {
      void viewRevision.value
      return viewOf(accountOf().cycle)
    },
    campaignClaimed() {
      void viewRevision.value
      return viewOf(accountOf().campaignClaimed)
    },
    campaignReady() {
      void viewRevision.value
      return viewOf(accountOf().campaignReady ?? [])
    },
    darkMatter(): number {
      void viewRevision.value
      return accountOf().darkMatter
    },
    achievements() {
      void viewRevision.value
      return viewOf(accountOf().achievements)
    },
    achStats() {
      void viewRevision.value
      return viewOf(accountOf().achStats)
    },
    factionRep() {
      void viewRevision.value
      return viewOf(accountOf().factionRep)
    },
    blueprintsPurchased(): number {
      void viewRevision.value
      return accountOf().blueprintsPurchased
    },
    freeFleetEvents() {
      void viewRevision.value
      return viewOf(accountOf().freeFleetEvents)
    },
    eventCooldownUntil(): number {
      void viewRevision.value
      return accountOf().eventCooldownUntil
    },
    /** 当前手续费率，随矿业公会声望下降 */
    feeRate(): number {
      void viewRevision.value
      return marketFeeRate(accountOf().market.minersGuildRep)
    },
    /** 材料市场参考价 */
    priceOf(): (id: MaterialId) => number {
      void viewRevision.value
      const market = viewOf(accountOf().market)
      return (id: MaterialId) => marketPrice(market, id)
    },
    /** 距下次撮合的秒数（联机市场的 nextMatchAt 使用墙钟秒） */
    nextMatchIn(): number {
      void viewRevision.value
      const account = accountOf()
      const market = account.market
      const wallClock = market.global || market.nextMatchAt > 1_000_000_000
      const now = wallClock ? Date.now() / 1000 : account.lastTickAt
      return Math.max(0, Math.floor(market.nextMatchAt - now))
    },
    /** 战役目标判定上下文 */
    campaignContext(): CampaignContext {
      void viewRevision.value
      const rawAccount = accountOf()
      const account = viewOf(rawAccount)
      return {
        factory: account.factory,
        clearCounts: account.wave.clearCounts,
        outposts: account.outposts.length,
        routeCapacity: account.outposts.reduce((a, o) => a + o.cargo, 0),
        ships: account.ships,
        cycle: account.cycle.cycle,
        launchCount: account.cycle.launchCount,
        productionWindow: productionWindowOf(rawAccount),
        productionRates: account.productionRates,
        productionMaterialRates: account.productionMaterialRates,
        readyQuests: new Set(account.campaignReady ?? []),
        anchorQuestId: rawAccount.campaignAnchorId,
        anchorChapter: rawAccount.campaignAnchorChapter,
        anchorOrder: rawAccount.campaignAnchorOrder,
        skippedQuests: new Set(rawAccount.campaignSkipped ?? [])
      }
    }
  },
  actions: {
    /** 重置到指定矿石方案（开发/新存档用） */
    reset(preset: OrePreset = 'standard') {
      useGameStore().player.factory = markRaw(createFactoryAccount(preset))
      productionWindowOf(useGameStore().player.factory).reset()
      bumpFactoryRevision()
    },

    /** 星图 POI 奖励由命令层直接写入 Player.factory，这里不再重复处理 */

    /* ------------------------------ 建筑 / 槽位 ------------------------------ */
    build(type: BuildingId, level = 1, x?: number, y?: number) {
      return dispatchCommand({ type: 'factory.build', buildingType: type, level, x, y })
    },

    buildBatch(type: BuildingId, cells: Array<{ x: number; y: number }>, level = 1) {
      return dispatchConfirmed({ type: 'factory.buildBatch', buildingType: type, level, cells })
    },

    move(instanceId: string, x: number, y: number) {
      return dispatchCommand({ type: 'factory.move', instanceId, x, y })
    },

    swap(firstId: string, secondId: string) {
      return dispatchCommand({ type: 'factory.swap', firstId, secondId })
    },

    layout(placements: Array<{ instanceId: string; x: number; y: number }>) {
      return dispatchCommand({ type: 'factory.layout', placements })
    },

    batchSelection(ids: string[], action: 'enable' | 'disable' | 'clearSlots' | 'demolish') {
      return dispatchCommand({ type: 'factory.selection', ids, action })
    },

    batchConfigure(
      ids: string[],
      buildingType: BuildingId,
      slots: Array<{ recipeId: string | null; powerMachine?: PowerMachine | null }>,
      options?: BuildingPasteOptions
    ) {
      return dispatchConfirmed({ type: 'factory.batchConfigure', ids, buildingType, slots, options })
    },

    batchUpgrade(ids: string[], max = false) {
      return dispatchCommand({ type: 'factory.batchUpgrade', ids, max })
    },

    batchRecipe(ids: string[], recipeId: string, slotMode: 'all' | 'empty') {
      return dispatchConfirmed({ type: 'factory.batchRecipe', ids, recipeId, slotMode })
    },

    batchOre(ids: string[], ore: MaterialId | null) {
      return dispatchConfirmed({ type: 'factory.batchOre', ids, ore })
    },

    batchModule(ids: string[], moduleType: ModuleType, count: number) {
      return dispatchConfirmed({ type: 'factory.batchModule', ids, moduleType, count })
    },

    swapGroups(placements: Array<{ instanceId: string; x: number; y: number }>) {
      return dispatchCommand({ type: 'factory.swapGroups', placements })
    },

    createZone(cells: string[], name: string, color: string, icon?: string, mergeInto?: string) {
      return dispatchCommand({ type: 'factory.zone.create', cells, name, color, icon, mergeInto })
    },

    updateZone(
      zoneId: string,
      change: Extract<import('@/core/commands').GameCommand, { type: 'factory.zone.update' }>['change']
    ) {
      return dispatchCommand({ type: 'factory.zone.update', zoneId, change })
    },

    deleteZone(zoneId: string) {
      return dispatchCommand({ type: 'factory.zone.delete', zoneId })
    },

    upgrade(instanceId: string) {
      return dispatchCommand({ type: 'factory.upgrade', instanceId })
    },

    demolish(instanceId: string) {
      return dispatchCommand({ type: 'factory.demolish', instanceId })
    },

    assign(instanceId: string, recipeId: string, count: number) {
      return dispatchCommand({ type: 'factory.assign', instanceId, recipeId, count })
    },

    setPriority(material: MaterialId, recipeIds: string[]) {
      return dispatchCommand({ type: 'factory.priority.set', material, recipeIds }).ok
    },

    assignOre(instanceId: string, slotIndex: number, ore: MaterialId | null) {
      return dispatchCommand({ type: 'factory.assignOre', instanceId, slotIndex, ore })
    },

    setOutputStockLimit(instanceId: string, limit: number | null) {
      return dispatchCommand({ type: 'factory.setOutputStockLimit', instanceId, limit })
    },

    setSlot(instanceId: string, slotIndex: number, recipeId: string | null) {
      return dispatchCommand({ type: 'factory.setSlot', instanceId, slotIndex, recipeId })
    },

    clearSlot(instanceId: string, slotIndex: number) {
      return dispatchCommand({ type: 'factory.setSlot', instanceId, slotIndex, recipeId: null })
    },

    setModule(instanceId: string, moduleType: ModuleType, count: number) {
      return dispatchCommand({ type: 'factory.setModule', instanceId, moduleType, count })
    },

    setPowerMachine(instanceId: string, slotIndex: number, machine: PowerMachine | null) {
      return dispatchCommand({ type: 'factory.power.machine', instanceId, slotIndex, machine }).ok
    },

    setPowerFuel(instanceId: string, fuel: PowerFuel) {
      return dispatchCommand({ type: 'factory.power.fuel', instanceId, fuel }).ok
    },

    setPowerPriority(order: PowerSourceKey[]) {
      return dispatchCommand({ type: 'factory.power.priority', order }).ok
    },

    pluginCommand(pluginId: string, commandId: string, args?: Record<string, unknown>) {
      return dispatchCommand({ type: 'factory.plugin.command', pluginId, commandId, args })
    },

    /** Worker 模式：绕过同步 command dispatcher，直接等待可终止的插件命令。 */
    async pluginCommandAsync(
      pluginId: string,
      commandId: string,
      args?: Record<string, unknown>
    ): Promise<{ ok: boolean; reason?: string }> {
      const supervisor = getActivePlugins()
      if (!supervisor) return { ok: false, reason: 'plugin.unavailable' }
      const result = await supervisor.runCommandAsync(accountOf().factory, pluginId, commandId, args)
      if (result.ok) bumpFactoryRevision()
      return result
    },

    batchBuilding(buildingType: BuildingId, action: 'clearSlots' | 'enable' | 'disable') {
      return dispatchCommand({ type: 'factory.building.batch', buildingType, action }).ok
    },

    equip(equipmentId: EquipmentId) {
      return dispatchCommand({ type: 'factory.equipment.equip', equipmentId }).ok
    },

    unequip(equippedId: string) {
      return dispatchCommand({ type: 'factory.equipment.unequip', equippedId }).ok
    },

    saveTemplate(name: string): { ok: boolean; reason?: string } {
      const result = dispatchCommand({ type: 'factory.template.save', name })
      return { ok: result.ok, reason: result.ok ? undefined : result.reason }
    },

    applyTemplate(id: string): boolean {
      return dispatchCommand({ type: 'factory.template.apply', id }).ok
    },

    deleteTemplate(id: string): boolean {
      return dispatchCommand({ type: 'factory.template.delete', id }).ok
    },

    bindTech(instanceId: string, slotIndex: number, techId: TechId | null) {
      return dispatchCommand({ type: 'factory.bindTech', instanceId, slotIndex, techId })
    },

    toggleBuilding(instanceId: string) {
      return dispatchCommand({ type: 'factory.toggle', instanceId })
    },

    toggleCoalMode(instanceId: string) {
      return dispatchCommand({ type: 'factory.toggleCoal', instanceId })
    },

    /* -------------------------------- 市场 -------------------------------- */
    placeOrder(side: OrderSide, material: MaterialId, price: number, amount: number, expiresIn?: number) {
      return dispatchCommand({ type: 'factory.market.place', side, material, price, amount, expiresIn })
    },

    directTrade(side: OrderSide, material: MaterialId, amount: number) {
      return dispatchCommand({ type: 'factory.market.direct', side, material, amount })
    },

    cancelOrder(orderId: string) {
      return dispatchCommand({ type: 'factory.market.cancel', orderId }).ok
    },

    cancelAllOrders() {
      return dispatchCommand({ type: 'factory.market.cancelAll' }).ok
    },

    /* ------------------------------ 舰船 / 前哨 ------------------------------ */
    buildShip(name: string, count = 1) {
      return dispatchCommand({ type: 'factory.ship.build', name, count }).ok
    },

    dismantleShip(name: string, count = 1) {
      return dispatchCommand({ type: 'factory.ship.dismantle', name, count }).ok
    },

    colonize(name: string, ore: MaterialId) {
      return dispatchCommand({ type: 'factory.outpost.colonize', name, ore }).ok
    },

    buildOutpostMine(id: string, levels = 1) {
      return dispatchCommand({ type: 'factory.outpost.buildMine', id, levels }).ok
    },

    buildOutpostWarehouse(id: string, levels = 1) {
      return dispatchCommand({ type: 'factory.outpost.buildWarehouse', id, levels }).ok
    },

    buildOutpostSolar(id: string, levels = 1) {
      return dispatchCommand({ type: 'factory.outpost.buildSolar', id, levels }).ok
    },

    deleteOutpost(id: string) {
      return dispatchCommand({ type: 'factory.outpost.delete', id }).ok
    },

    /** 可用货舱容量（只读） */
    totalCargo(): number {
      return shipCargoCapacity(accountOf().ships)
    },

    assignCargo(id: string, cargo: number) {
      return dispatchCommand({ type: 'factory.outpost.assignCargo', id, cargo }).ok
    },

    /* ------------------------------ 任务 / 派系 ------------------------------ */
    claimReadyRewards(questIds: string[]) {
      return dispatchCommand({ type: 'factory.campaign.claimReady', questIds })
    },

    claimReward(questId: string): boolean {
      return dispatchCommand({ type: 'factory.campaign.claim', questId }).ok
    },

    /** 读取派系声望（只读） */
    repOf(id: FactionId): number {
      const account = accountOf()
      if (id === 'minersGuild') return account.market.minersGuildRep
      return account.factionRep[id] ?? 0
    },

    buyBlueprint(): { ok: boolean; price?: number; reason?: string } {
      const result = dispatchCommand({ type: 'factory.faction.buyBlueprint' })
      return {
        ok: result.ok,
        price: result.ok ? result.price : undefined,
        reason: result.ok ? undefined : result.reason
      }
    },

    useBlueprint(techId: TechId): boolean {
      return dispatchCommand({ type: 'factory.faction.useBlueprint', techId }).ok
    },

    startEvent(type: FreeFleetEventType): { ok: boolean; reason?: string } {
      const result = dispatchCommand({ type: 'factory.faction.startEvent', eventType: type })
      return { ok: result.ok, reason: result.ok ? undefined : result.reason }
    },

    claimEvent(id: string): boolean {
      return dispatchCommand({ type: 'factory.faction.claimEvent', id }).ok
    },

    /* -------------------------------- 离线 -------------------------------- */
    touchActivity() {
      accountOf().lastActiveAt = Date.now()
    },

    async checkOffline(): Promise<number | null> {
      const account = accountOf()
      const now = Date.now()
      const last = account.lastActiveAt || now
      const elapsed = Math.max(0, Math.floor((now - last) / 1000))
      const catchup = Math.min(elapsed, 180)
      if (account.running && catchup > 0) {
        const wasRunning = account.running
        account.running = true
        await tickFactoryAccountAsync(account, catchup)
        account.running = wasRunning
      }
      // 3 分钟后游戏时间继续前进但不结算资源，实现冻结
      if (elapsed > catchup) account.lastTickAt += elapsed - catchup
      account.lastActiveAt = now
      bumpFactoryRevision()
      return null
    },

    /* ------------------------------ 发射 / 波次 ------------------------------ */
    launchRocket(selection: LaunchSelection): { ok: boolean; reason?: string } {
      const result = dispatchCommand({ type: 'factory.launch', selection })
      return { ok: result.ok, reason: result.ok ? undefined : result.reason }
    },

    waveCap(): number {
      return waveCapAccount(accountOf())
    },

    previewHp(n: number): number {
      return previewHpAccount(accountOf(), n)
    },

    waveCooldownLeft(n: number): number {
      return waveCooldownLeftAccount(accountOf(), n)
    },

    nextAutoWave(): number | null {
      return nextAutoWaveAccount(accountOf())
    },

    startWave(n: number, overload = false): boolean {
      return dispatchCommand({ type: 'factory.wave.start', wave: n, overload }).ok
    },

    autoWave(n: number): boolean {
      return dispatchCommand({ type: 'factory.wave.auto', wave: n }).ok
    },

    abandonWave() {
      dispatchCommand({ type: 'factory.wave.abandon' })
    },

    /* -------------------------------- 研究 -------------------------------- */
    startResearch(techId: TechId): boolean {
      return dispatchCommand({ type: 'factory.research.start', techId }).ok
    },

    cancelResearch(instanceId: string, slotIndex: number) {
      return dispatchCommand({ type: 'factory.research.cancel', instanceId, slotIndex }).ok
    },

    buyInfinite(id: InfiniteResearchId): boolean {
      return dispatchCommand({ type: 'factory.research.infinite', id }).ok
    },

    /** 补全旧对象缺失字段（新存档是幂等的） */
    normalize() {
      normalizeFactoryAccount(accountOf())
      bumpFactoryRevision()
    }
  }
})

/** 工厂普通对象写入结束后调用；UI 按命令/tick 粒度刷新 */
export function bumpFactoryRevision(): void {
  viewRevision.value += 1
  useFactoryStore().revision += 1
}

/** 当前矿石方案的展示信息 */
export function presetInfo(preset: OrePreset) {
  return ORE_PRESETS[preset]
}
