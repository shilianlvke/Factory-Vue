# 工厂后期性能审计（900+ 实体）

> **状态：审计快照**：测量结果反映当时代码；后续优化与改动请以当前代码和 [项目架构](../guides/GUIDE_ARCHITECTURE.md) 为准。

> 审计范围：`src/logic/factory/*`、`src/core/protocol.ts`、`src/core/factoryDelta.ts`、`src/stores/gameStore.ts`、`src/views/FactoryView.vue`、`server/room.ts`。
> 测量环境：Node 22（与浏览器共用同一套 `@vue/reactivity`），900 实体、2412 个槽位（理论上限 23 类 × 128 = 2944；合成基座用于压到接近上限，未严格按每类 128 槽分配，真实后期存档通常在同一量级）。
> 说明：Node 数字不含 DOM 渲染，浏览器绝对耗时会更高；但「reactive vs 普通对象」的比例、以及单机/联机的差异，与浏览器一致。

---

## 0. 结论先行

1. **单机卡顿的主因不是 Canvas，也不是 900 个 DOM 节点，而是整棵工厂状态跑在 Pinia 的深层响应式代理上。**
   实测 `tickFactoryAccount` 在普通对象上约 **15–30ms/次**，在 `reactive()` 代理上约 **321–345ms/次**。900 实体每秒一次，等于每秒固定掉 20 帧左右，且随槽位数线性增长。

2. **其中近一半是「精算师」成就的诊断计算。**
   `recipeDiagnostics` 每次要遍历「全部配方 × 全部建筑 × 全部槽位」，在 reactive 上实测 **146ms/次**，但它的结果只用于判断一个成就。即使该成就早已解锁，仍然每秒重算。

3. **第二个固定开销是「每秒全量存档 + CryptoJS AES 加密」。**
   900 实体存档 JSON **255KB**，`JSON.stringify` 2.2ms、AES **42.7ms**、再加 base64 和 IndexedDB 写入。单机和联机客户端都在付；联机模式下服务端才是权威，这份本地存档纯属浪费。

4. **联机模式的差异不是「联机更卡」，而是卡点转移了：**
   - 客户端不再跑 tick（`useGameRuntime.ts:215-218` 直接 return），但每秒要应用 **2015 个路径 op / 135KB** 的工厂补丁，reactive 下 **18.5ms**；
   - 服务端每个在线玩家每秒 `tickFactoryAccount` 约 **15–30ms**，每个连接再花约 **10ms** 构建补丁；20 个后期玩家就会逼近 1 秒 tick 预算，补丁开始堆积；
   - 每个玩家下行 **135KB/s ≈ 1.1Mbps**，20 人约 22Mbps，公网部署很容易先撞带宽/服务端 CPU，而不是客户端。

5. **交互层还有一个独立的卡顿源：** `FactoryView` 在每次 `pointermove` 都写 `hoverCell`（`FactoryView.vue:1025`），而模板顶部又显示这个坐标（`:98`），导致整个 FactoryView 重渲染，`v-for` 对 900 个 `BuildingTile` 做 patch 检查；缩放/平移时 `renderedBuildings` 还会每个指针事件重算一次过滤。

**优先级建议：先做 P0 的 7 个改动（预计单机 tick 从 320ms 降到 120–150ms、联机补丁从 135KB 降到 20KB 以内），再考虑 P1 的「仿真脱离响应式 / Worker / 二进制协议」。要把单机 tick 压到 30ms 以内，P1 是必须的，P0 只能止血。**

---

## 0.1 P0-1 … P0-7 落地结果（2026-12-05）

上述 7 项已全部落地；下表是同一台机器、同一压测脚本的改造前后对比（900 实体 / 2412 槽位，Node 22）：

| 指标 | 改造前 | 改造后 | 说明 |
|---|---:|---:|---|
| `tickFactory` 普通对象 | 9.0ms | **6.0ms** | 预计算配方 entries / 优先级 / caps |
| `tickFactoryAccount` 普通对象 | 29.5ms | **10.5ms** | 成就与战役检查降频、去掉临时状态数组 |
| `tickFactory` `reactive()` | 83.9ms | **38.5–52.1ms** | 仍有代理开销，需 P1-1 |
| `tickFactoryAccount` `reactive()` | 321–345ms | **128.9–155.8ms** | 已止血，但未到 30ms 目标 |
| `recipeDiagnostics` `reactive()` | 146.5ms | 156.1ms（单次） | 不再每秒调用；未解锁时 30 秒一次，解锁后永不调用 |
| 单 tick 工厂补丁 | 2015 op / 134.9KB | **86 op / 4.2KB** | 非当前建筑不再下发 `slot.progress` |
| `applyFactoryDelta` `reactive()` | 18.5ms | **0.29–0.38ms** | 补丁体积下降的直接收益 |
| `buildPatch`（含一次 tick） | 29.3ms | **20.6–22.1ms** | 共享 profiles + 增量基线；不含深拷贝 |
| `liveMaterialRatesOfAccount` | 19.1ms | **16.3–17.7ms** | 装备/流体倍率每轮只算一次 |
| `normalizeFactoryState` | 2.7ms | **1.5–1.7ms** | 工厂页挂载不再重复 normalize |
| 完整账户 AES 存档 | 42.7ms **每秒** | 45.3–47.5ms **每 10 秒** | 另同步写 340KB localStorage 兜底；联机模式为 0；单机均值约 4.5–4.8ms/s |

落地位置：

- **P0-1 成就/诊断降频**：`src/logic/factory/account.ts`（calculator 30s 墙钟节流、已解锁跳过、campaign 5s 节流、去掉 `statuses` 数组）、`src/logic/factory/achievements.ts`（`unlocked` 过滤 + `calculatorDue`）。
- **P0-2 持久化节流**：`src/services/gamePersistence.ts`（启动水合、10s 自动保存、每次保存同步 localStorage 兜底、联机跳过）、`src/stores/gameStore.ts`（移除 per-mutation persist）、`src/main.ts`、`src/components/settings/pages/DataPage.vue`（导出前强制落盘）。
- **P0-3 交互去抖**：`src/views/FactoryView.vue`（`setHoverCell` 同格不赋值、pointermove 合并到 rAF、`v-memo`、挂载不再 normalize）、`src/components/factory/BuildingStatusLayer.vue`（watchEffect + rAF 合并，最多每帧画一次）。
- **P0-4 联机补丁瘦身**：`src/core/protocol.ts`（协议 v4 + `focus` 消息）、`src/core/factoryDelta.ts`（`skipSlotProgress`）、`src/net/onlineClient.ts`、`src/stores/netStore.ts`、`server/app.ts`、`server/room.ts`（Session.focusBuildingId）。当前只对打开的建筑下发 progress。
- **P0-5 服务端共享补丁**：`src/core/protocol.ts`（`PatchShared`、标量 op 用 `applyFactoryDelta` 更新基线）、`server/room.ts`（每 tick 只算一次 profiles）、`src/logic/factory/leaderboard.ts`（5s 分数缓存）。
- **P0-6 引擎预计算**：`src/logic/factory/engine.ts`（`SpeedContext`、`recipeEntriesOf`、`buildPriorityRanks`、`tryProduce` 复用 `fluidLimit`）。
- **P0-7 断线冻结**：`src/config/factory/balance.ts`（30s 冻结 + 180s 补算上限）、`server/room.ts`（`settleOffline` 懒结算、每 tick 记录 `lastSimulatedAt`）、`src/types/game.ts`。

验证方式：`pnpm run test` 全量通过（typecheck / i18n / 无头引擎 / 单机存档回归 / 周目 / 星图 / 满级 / 服务端）；其中 `pnpm run smoke:persistence` 覆盖 P0-2 的「加密写入 → 新 Pinia 实例水合 → 关键字段一致」。压测复现命令见 §1.2。浏览器侧仍需按 §5 用 DevTools Performance 验证 DOM/布局/Canvas 部分，Node 数字只用于横向比较。

**P0 阶段遗留：** `tickFactoryAccount` 在 reactive 代理上仍需 **129–156ms/次**。P0 已把「每秒一次」的额外诊断和存档拿掉，但要把 1Hz 仿真压到 30ms 内，必须执行 P1-1。该问题已在 §0.2 落地解决。

---

## 0.2 P1-1 落地结果（2026-12-05）

P1-1 采用「普通对象 + 版本号 + UI 视图代理」方案落地，单机 1Hz tick 已走普通对象路径：

| 指标 | P0 后 | P1-1 后 | 说明 |
|---|---:|---:|---|
| `tickFactory` 900 实体 | 6.0ms | **5.8ms** | 普通对象路径 |
| `tickFactoryAccount` 900 实体 | 10.5ms | **12.2ms** | 单机每秒真实路径；达到 30ms 内目标 |
| `tickFactoryAccount` reactive（仅基准） | 128.9–155.8ms | 138.4ms | 运行时不再使用；保留作为对照 |
| UI 视图刷新 | 深层 proxy 细粒度 trigger | **单 revision 触发 + 视图代理读时订阅** | 组件无需改访问路径 |

落地方式：

- `Player.factory` 创建、读档、联机快照/补丁落地后统一 `markRaw`（`src/services/factoryState.ts`），引擎 tick 始终拿 raw 对象；
- `src/stores/factoryStore.ts` 新增 `viewOf()`：为 raw 工厂对象建立缓存的普通 `Proxy`，任何属性读取只订阅一个 `shallowRef` revision，不进入 Vue 深层 reactive；
- tick、命令执行、读档、联机 welcome/snapshot/patch、reset/checkOffline/normalize 后调用 `bumpFactoryRevision()`；
- `account` getter 保留 raw 对象给 `productionWindowOf` / `statsHistoryOf` 这类按对象身份缓存的内部逻辑；UI 使用 `accountView` 或 `factory/ships/market/...` 的视图代理；
- 回归：`pnpm run smoke:reactivity` 覆盖「初始非 Proxy → 未 bump 保持旧值 → bump 后读到新值 → 外部 JSON 重新赋值后再脱代理」；`pnpm run test` 与 `pnpm run build` 均通过。

**P1 其余项的状态：** P1-2（Worker/WASM）、P1-3（SoA）、P1-5（服务端多线程/分片）是互相替代的重架构，未在本轮实施；P1-4 的「补丁 <20KB」目标已由 P0-4/P0-5 的 JSON 增量方案达到（900 实体 **86 op / 4.2KB**），暂不需要二进制协议；P1-6 的 Canvas/WebGL 渲染仍需浏览器 DevTools 实测 DOM/布局占比后再决定，避免在 Node 数字上做过度改造。

---


## 1. 测量基线

### 1.1 关键数字（900 实体 / 2412 槽位）

| 项目 | 100 实体 / 268 槽 | 900 实体 / 2412 槽 | 备注 |
|---|---:|---:|---|
| `tickFactory` 普通对象 | 1.4ms | **9.0ms** | 纯引擎单步 |
| `tickFactoryAccount` 普通对象 | 3.2ms | **29.5ms** | 含成就、生产窗口、统计、战役 |
| `tickFactory` `reactive()` | 9.2ms | **83.9ms** | 单机实际走的路径 |
| `tickFactoryAccount` `reactive()` | 32.4ms | **321–345ms** | 单机每秒真实成本 |
| `recipeDiagnostics` `reactive()` | 14.4ms | **146.5ms** | 精算师成就调用 |
| 完整账户 JSON | 35.3KB | **255.4KB** | 每秒被序列化 |
| `JSON.stringify` | 0.3ms | **2.2ms** | |
| CryptoJS AES 加密 | 6.6ms | **42.7ms** | 同步、纯 JS |
| 单 tick 工厂增量 | 297 op / 18.3KB | **2015 op / 134.9KB** | 联机每秒下行 |
| `applyFactoryDelta` 普通对象 | 0.37ms | **2.3ms** | |
| `applyFactoryDelta` `reactive()` | 2.2ms | **18.5ms** | 联机客户端实际路径 |
| `buildPatch`（含一次 tick） | 7.1ms | **29.3ms** | 每个连接每秒 |
| `diffFactory` | 0.45ms | **5.3ms** | 每个连接每秒 |
| 服务端基线深拷贝 | 0.6ms | **5.1ms** | 每个连接每秒 |
| `liveMaterialRatesOfAccount` | 2.9ms | **19.1ms** | 统计面板打开时 |
| `normalizeFactoryState` | 0.2ms | **2.7ms** | 进入工厂页/读档 |
| `batchBuildings`（900 个 enable） | — | **6.8ms** | O(n²) |
| `buildBuildingsAt`（一次建 900 座） | — | **61.4ms** | O(n²) |

### 1.2 复现方式

仓库里新增了 `scripts/perf-audit.ts`，用现有的 smoke 构建链在 Node 里跑同一套逻辑：

```bash
# Windows PowerShell
$env:SMOKE_ENTRY='scripts/perf-audit.ts'
npx vite build --config scripts/vite.smoke.config.ts
node scripts/.smoke-out/smoke.js
```

脚本会构造 100 / 900 实体的满负荷工厂（混合产线与全化工产线），分别测普通对象、`reactive()`、补丁、持久化、批量建造等路径。**这些数字用于横向比较，不要当作浏览器绝对值**；浏览器还需要加上 Vue 组件更新、布局、Canvas 绘制。

### 1.3 为什么「900 实体」是临界点

- 网格上限是 `36 × 36 = 1296`（`config/factory/balance.ts:6-9`），900 只是 69%；
- 槽位上限是「每类建筑 128 槽」（`balance.ts:7`），23 类理论上限 2944；
- 本压测按 2412 槽构造（高于普通存档、接近上限），用来暴露后期最坏情况；真实存档的槽位分布会更分散，但量级相同。
- 从 900 到 1296 满格，按线性外推还会再涨 ~44%：单机 tick 约 460ms、联机补丁约 195KB/s。
- 诊断/成就的成本是 `配方数 × 槽位数`，不是 `建筑数`。所以真正随后期膨胀的是**槽位数**，900 实体只是它的人眼代理指标。

---

## 2. 单机 vs 联机：谁在做什么

| 维度 | 单机 | 联机 |
|---|---|---|
| 仿真位置 | 浏览器主线程 | Node 服务端主线程 |
| 客户端每秒工作 | `tickFactoryAccount`（reactive）~321ms + 持久化 ~45ms | 收包 + `applyFactoryDelta` ~18.5ms + 持久化 ~45ms |
| 服务端每秒工作 | 无 | 每个在线玩家 tick ~15–30ms + 每个连接 patch ~10ms |
| 状态更新方式 | 直接改 Pinia 深层对象，细粒度触发 | 路径 op 逐叶子赋值，同样改 Pinia 深层对象 |
| 主要卡点 | 主线程 tick + 成就诊断 + 持久化 | 服务端 CPU/带宽 + 客户端补丁应用 + 持久化 |
| 玩家数影响 | 无 | 线性放大；20 个后期玩家接近 1s tick 上限 |
| 网络流量 | 无 | 135KB/s/玩家（工厂补丁） |

关键代码：

- 单机 tick：`src/composables/useGameRuntime.ts:209-236` → `src/core/engine.ts:56-60` → `src/logic/factory/account.ts:231-273`；
- 联机短路：`useGameRuntime.ts:215-218`（`if (netStore.enabled) { ... return }`）；
- 联机应用：`src/net/apply.ts:65-71` → `src/core/factoryDelta.ts:70-88`；
- 服务端循环：`server/app.ts:235-238`、`server/room.ts:592-654`、`server/room.ts:711-729`。

**为什么体感上「联机比单机顺」：** 单机把 321ms 的仿真压在渲染同一个主线程上；联机把这 321ms 搬到服务端，客户端只付 18.5ms 应用 + 45ms 持久化。只要服务端没饱和、网络没抖动，联机客户端的帧率会明显更好。反过来，一旦服务端 tick 超过 1 秒，补丁会成批到达，客户端会出现「卡一下、跳几秒」的观感，这属于服务端问题，不是客户端渲染问题。

---

## 3. 根因详解

### 3.1 单机：1Hz 仿真跑在 Pinia 深层响应式代理上（P0，最大头）

**路径：**

```
setInterval 1000ms
  → updateGame()                         useGameRuntime.ts:209
  → tick(world, ..., 1)                  core/engine.ts:56
  → tickPlayerPhase()                    core/engine.ts:16-25
  → tickFactoryAccount(world.player.factory, 1)
                                         logic/factory/account.ts:231
  → tickFactory(state, ctx, 1)           logic/factory/engine.ts:1438
```

`world.player = gameStore.player`（`useGameRuntime.ts:174-176`），而 `gameStore` 是 Pinia 的深层 `reactive` 对象，所以 `state`、`state.buildings`、每个 `instance`、每个 `slot` 都是 Proxy。

**实测倍率：**

| 状态 | 100 实体 | 900 实体 |
|---|---:|---:|
| 普通对象 `tickFactory` | 1.4ms | 9.0ms |
| `reactive()` `tickFactory` | 9.2ms | 83.9ms |
| 倍率 | ~6.5× | ~9.3× |

`tickFactory` 内部本身就有 6 次以上的全建筑遍历（`engine.ts:1438-1725`）：

1. `tickPowerPhase` 需求/供电（`:1448-1505`）
2. 采矿槽（`:1505-1557`）
3. 排气阀（`:1558-1587`）
4. 配方槽收集 + 排序（`:1588-1645`）
5. 实验室（`:1646-1692`）
6. 火箭发射井（`:1693-1724`）
7. 另外还有 `powerSources`、`accumulatorCapacity`、`accumulatorOutput`、`fluidThroughput`、`storageCap`、`fluidCap` 等独立遍历（`:1051-1180`、`:1002-1030`）

在普通对象上这些只是数组扫描；在 Proxy 上，每一次 `inst.enabled`、`slot.recipeId`、`slot.progress` 都是一次 `get` trap + 依赖检查。2400 个槽 × 十几遍 = 几十万次代理访问，83ms 就是这么来的。

**设计层面的原因（不是 bug）：** `doc/MULTIPLAYER.md` §3 明确写了「客户端把 Pinia state 里的对象直接塞进 World，就地修改才能触发 Vue 响应式」。这个选择让 UI 更新最简单，但把仿真和渲染绑在了同一个响应式系统上，实体一多就互相互锁。

> 注意：`tickFactoryAccount` 的 321ms 里，`tickFactory` 只占 84ms，剩下 ~90ms 是账户层的其它工作（见 3.2、3.3），`recipeDiagnostics` 占 146ms。所以只优化引擎循环不够，必须先处理诊断/成就。

### 3.2 「精算师」成就每秒做全量诊断（P0，占单机 tick 的 45%）

**调用链：**

```
tickFactoryAccount
  → checkAchievementsAccount                account.ts:151-173
  → evaluateAchievements                    achievements.ts:90
  → calculator(factory, window)             achievements.ts:96-99
  → recipeDiagnostics(factory, window)      diagnostics.ts:169-193
```

`recipeDiagnostics` 对 **每一个配方** 都遍历 **全部建筑的全部槽位**：

```ts
for (const r of RECIPES) {                 // ~150 个配方
  const statuses: SlotStatus[] = []
  for (const inst of state.buildings) {    // 900 座
    for (const slot of inst.slots) {       // 2412 个槽
      if (slot.recipeId === r.id) statuses.push(slot.status)
    }
  }
  // 每个配方还会 recipeMissing() → storageCap/fluidCap 再扫全表
}
```

复杂度约 `150 × 2412 ≈ 36 万次槽位比较`，再加 150 次 `storageCap/fluidCap` 全表扫描。实测：

- 普通对象：约 2.6ms（100 实体）→ 仍可接受；
- `reactive()`：**146.5ms/次**（900 实体）。

更糟的是：`evaluateAchievements` 先算出全部成就，`checkAchievementsAccount` 再过滤 `account.achievements.includes(id)`。也就是说，**精算师成就解锁之后，这 146ms 仍然每秒都在烧**。

**快速验证：** 在 `calculator()` 里打点，或在 DevTools 里对 `tickFactoryAccount` 采样，会看到 `recipeDiagnostics` 占据近一半。

**P0 修复：**

```ts
// achievements.ts
function calculator(factory, window, unlocked: ReadonlySet<string>): boolean {
  if (unlocked.has('calculator')) return false   // 已解锁就不再算
  // 或者每 30s 才算一次
  const rows = recipeDiagnostics(factory, window)
  return rows.some(...)
}
```

同时把 `checkAchievementsAccount` 改成只对「未解锁成就」求值。预计单机 tick **-146ms**（900 实体），100 实体也能 -14ms。

### 3.3 生产窗口/统计每 tick 重算（P0/P1）

`ProductionWindow.add`（`diagnostics.ts:39-62`）对每个产出材料做：

```ts
const producers = RECIPES.filter(r => MAIN_OUTPUT[r.id] === id && activeSlotsOfRecipe(state, r.id) > 0)
const total = producers.reduce((a, r) => a + activeSlotsOfRecipe(state, r.id), 0)
for (const r of producers) perRecipe[r.id] += activeSlotsOfRecipe(state, r.id) * amountN / total
```

`activeSlotsOfRecipe`（`:24-31`）每次扫全部建筑/槽位。一个材料若有 3 个产出配方，就会扫 3–4 遍全表；30 个产出材料就是 ~100 遍 × 2412 槽。再加上每 tick 都调用的：

- `window.snapshotRates()`（`:79-83`）：150 个配方 × 最多 60 个窗口条目；
- `window.snapshotMaterialRates()`（`:86-92`）：62 个材料 × 60 个条目；
- `statsHistoryOf(account).record(...)`（`account.ts:242`）；
- `trackAchievementsAccount`（`account.ts:122-148`）：又遍历全部槽位收集 `statuses` 数组；
- `syncCampaignReadyAccount`（`account.ts:209-227`）：130 个任务，部分任务会按建筑/配方判定；
- 每个前哨站一次 `storageCap(account.factory)`（`account.ts:252-257`），每次都是全表扫描。

这些在普通对象上合计约 6–7ms，在 reactive 上是几十毫秒。**修复思路：每 tick 只算一次索引，窗口快照降频到 2–5s。**

### 3.4 每秒全量存档 + AES（P0，单机/联机都中）

`gameStore` 的持久化配置（`stores/gameStore.ts:75-82`）：

```ts
persist: {
  key: APP_ID,
  storage: saveStorage,
  serializer: {
    serialize: state => encryptData(state),
    deserialize: value => decryptData(value)
  }
}
```

`pinia-plugin-persistedstate` 的实现是 `store.$subscribe((_m, state) => persistState(state), { detached: true })`，而 Pinia 的 `$subscribe` 默认 `{ deep: true }`。意味着每个 tick：

1. 深层 watcher 先 **遍历整个 store**（900 建筑 + 2412 槽 + 全部玩家字段）建立依赖；
2. `JSON.stringify` 整个 state（255KB，2.2ms）；
3. `CryptoJS.AES.encrypt`（42.7ms，纯 JS 同步）；
4. base64 字符串（约 340KB）交给 `saveStorage.setItem`；
5. `saveStorage` 的 200ms 防抖只延迟了 **IndexedDB 写入**，序列化和加密已经在主线程做完了（`services/saveStorage.ts:179-187`）。

一秒钟产生约 255KB JSON 字符串 + 340KB base64 + CryptoJS 的 WordArray/密文，短命大对象频繁进入新生代，GC 压力也随之上升。

**联机模式尤其冤：** 服务端是权威源，客户端这份 `gameStore.player` 只是服务端状态的镜像；断线重连会用 `welcome` 全量快照覆盖，本地存档没有恢复价值（`doc/MULTIPLAYER.md` §10 也写了「联机配置独立、退出联机恢复单机存档」）。现在它仍然每秒加密写一次。

**P0 修复：**

- 联机时直接跳过 `gameStore` 的持久化（或在 `netStore.connect()` 时 `gameStore.$persist` 置空/禁用）；
- 单机改为「10 秒定时保存 + `pagehide`/`visibilitychange` 立即保存」，不要用插件的每 mutation 订阅；
- 保存时对 `toRaw` 后的对象序列化，避免 Proxy 读开销；
- 如果加密只是为了防手改，客户端持有密钥本身不构成安全边界；建议改成异步 `crypto.subtle`（AES-GCM）或只做校验和，至少不要在主线程跑 CryptoJS。

预计：单机 -45ms/s，联机 -45ms/s，顺带去掉每秒一次的深层遍历。

### 3.5 交互/渲染层（P0，体感卡顿的直接来源）

先把结论说清楚：**900 个 tile 的 canvas 状态层绘制本身不贵**（900 个矩形 + 900 个圆点，通常 1–3ms）；贵的是「父组件每次 pointermove 重渲染 → 900 个子 vnode diff」和「每个 tick 重绘整张状态层」。真正要优化的是触发频率，不是绘制算法。

#### 3.5.1 `hoverCell` 每次 pointermove 都触发整树重渲染

```ts
// FactoryView.vue:1025
hoverCell.value = cell
```

模板顶部又直接读它：

```vue
<!-- FactoryView.vue:98 -->
<span v-if="hoverCell" class="tabular-nums">坐标 ({{ hoverCell.x }}, {{ hoverCell.y }})</span>
```

`hoverCell` 是 FactoryView 自己的 `ref`，写入会导致整个组件重新渲染；`renderedBuildings` 的 `v-for`（`:137-144`）里 900 个 `BuildingTile` 都要重新做 vnode diff + props 比较（`selectedSet.has`、`dragTargetIds.has`）。即使鼠标停在同一格，`cellFromEvent` 每次都会返回新对象，`hoverCell.value = cell` 仍然触发。

**修复：**

```ts
if (cell?.x !== hoverCell.value?.x || cell?.y !== hoverCell.value?.y) hoverCell.value = cell
```

更彻底：把坐标显示拆成独立子组件/独立响应式源，或把整个网格抽成 `<FactoryGrid>` 子组件，让 hover 只影响工具栏，不影响 900 个 tile 的父级。

#### 3.5.2 缩放/平移时每帧重算可见集

`renderedBuildings`（`:602-613`）依赖 `offset`，每个 pointermove 都会 `filter` 900 个建筑；`gridStyle`（`:580-596`）更新 transform。快速拖动时一帧可能触发多次 pointermove，造成重复计算 + 900 vnode diff。

**修复：** 用 `requestAnimationFrame` 合并 pointermove 到每帧一次；或在低缩放级别直接渲染全部 tile，只更新容器的 transform，把裁剪留给浏览器合成层；`BuildingTile` 加 `v-memo`：

```vue
<BuildingTile
  v-for="inst in renderedBuildings"
  :key="inst.id"
  v-memo="[inst.id, inst.enabled, inst.level, inst.x, inst.y,
           selectedSet.has(inst.id), dragTargetIds.has(inst.id)]"
  ...
/>
```

#### 3.5.3 状态层对 3300 个响应式属性建立依赖

`BuildingStatusLayer.vue:81` 的 `watchEffect(draw)` 在 `draw()` 里读取每个 `inst.enabled` 和每个 `slot.status`，相当于给 900 建筑 + 2412 槽建立了细粒度依赖；任何状态翻转都会触发整张 canvas 重绘（900 个矩形 + 900 个圆点）。而且 `BaseView.vue:4-6` 的 `<KeepAlive>` 让 6 个页签常驻，切到别的页签后这个 effect 仍然活着。

**修复：** 每 tick 只生成一次 `Uint8Array` 状态缓冲（按建筑索引），用 `requestAnimationFrame` 重绘；或让父级传 `revision`，`watch(revision)` 触发，不要 `watchEffect` 读 3300 个属性。

#### 3.5.4 进入工厂页时整体重建

`FactoryView.vue:1731-1733` 每次 mount 调 `store.normalize()`；`normalizeFactoryState`（`engine.ts:149-252`）会为每个建筑创建新对象（`{...instance, slots: ...}`），900 个新对象 + 新数组，触发整页重建。实测普通对象 2.7ms，reactive 下会明显更高，且紧接着要做一次 900 组件的完整挂载。

**修复：** 只在读档/登录时 normalize；mount 时跳过（或比较版本号），把 normalize 做成幂等且不重建未变化的对象。

#### 3.5.5 统计/诊断弹窗打开时

- `FactoryStatsDialog.vue:289` 的 `liveRates` 直接 `computed(() => liveMaterialRatesOfAccount(store.account))`，会追踪整个工厂；实测普通对象 19ms/次（900 实体），reactive 下预计 150ms+，弹窗打开时每秒重算一次。
- `FactoryDiagnostics.vue:179-186` 的 `rows` 依赖 `store.account.productionRates`（每 tick 都换新对象），同样每 tick 重跑 `recipeDiagnostics`。

**修复：** 弹窗数据用 2–5s 定时器 + `toRaw` 快照计算，不要用依赖整棵工厂的 `computed`。

### 3.6 联机同步与序列化（P1，服务端/带宽先饱和）

**每 tick 的工厂补丁：** 2015 个 op、134.9KB。op 的形式是：

```json
{ "p": "factory.buildings.123.slots.1.progress", "v": 0.42 }
```

路径字符串本身约 40–50 字节，2015 个就是 100KB+。客户端 `applyFactoryDelta` 对每个 op 做 `p.split('.')`（`factoryDelta.ts:73`）再逐层走，2015 次分配 + 2015 次 reactive 写入，18.5ms。

**服务端每个连接每秒：**

```ts
// core/protocol.ts:344-417
collectVisiblePlanets(world, viewer)       // 遍历所有玩家/星球
collectPlayerProfiles(world, onlineIds)    // 每个玩家算 factoryScoreOf
JSON.stringify(每次 core 字段)
JSON.stringify(profiles)                   // 每 tick 变化（分数/产量）
diffFactory(state.factory, viewer.factory) // 5.3ms
JSON.parse(JSON.stringify(viewer.factory)) // 5.1ms，255KB 深拷贝
```

`buildPatch` 实测 29.3ms/连接（含一次 tick 15–30ms）；纯补丁构建约 **10ms 量级**（`diffFactory` 5.3ms + 255KB 深拷贝 5.1ms + core/profiles 的 JSON 序列化）。`broadcast` 又是串行的（`room.ts:711-729`），20 个连接就是 20 × 10ms = 200ms 的纯补丁构建，再加 20 × 20ms 的玩家 tick。

每个在线会话的 `PatchState` 都持有一份 255KB 的工厂深拷贝基线；20 人就是 ~5MB 常驻，而且每秒整份替换一次，这是服务端 GC 的另一个大头。

**`diffFactory` 的隐藏分配：**

```ts
const keys = new Set([...Object.keys(prev), ...Object.keys(next)])  // factoryDelta.ts:50
```

每个对象一个 Set + 两个数组。900 建筑 + 2412 槽 = 3300+ 个 Set/ tick/连接。这些短命对象是 GC 的主要来源之一。

**数组整段替换：** 一旦建筑/槽位的长度或 `id` 变化（`factoryDelta.ts:39-41`），就直接 `ops.push({ p: path, v: next })`，把 900 个建筑对象整个塞进补丁（约 170KB），客户端 `current.buildings = op.v` 会让所有 `BuildingTile` 的 prop 引用变化。建造/拆除一座建筑就触发一次全量 tile 更新，后期操作会明显“顿一下”。

**补丁里的 `players`：** `collectPlayerProfiles` 每 tick 重新计算所有玩家的 `factoryScoreOf`（`leaderboard.ts:23-37`，62 材料 × 窗口条目），并且 `production` 随产量每秒波动——只要有一名玩家的分数变化，`profilesJson` 就会变，`patch.players` 就会给**每个连接**重发全量玩家档案。玩家数 N 时，每个连接都要算 N 份、发 N 份，是 O(N²) 的 CPU 和 O(N) 的带宽。

**断线冻结 180 秒：** `shouldTickPlayer`（`room.ts:586-590`）对断线不超过 `DISCONNECT_FREEZE_SECONDS`（`balance.ts:71`，**180 秒**）的玩家继续每 tick 全量模拟。50 个刚关页面的后期玩家 = 50 × 20ms = **1 秒/tick**，服务端会在这 3 分钟里持续过载。而登录时 `checkOffline` 本来就能补算最多 180 秒，这段实时 tick 基本是重复劳动。

**服务端 tick 预算：** 1 秒一次，单线程。按实测线性外推：10 个 900 实体玩家 ≈ 10 × 20ms（tick）+ 10 × 10ms（补丁）≈ 300ms；20 个 ≈ 600ms；30 个 ≈ 900ms，已经贴着上限。再叠加 GC、`diffFactory` 的 Set 分配、`JSON.stringify` 大对象，很容易超过 1s，于是 `tickOnce` 的 `delta` 被 `Math.min(..., 5)` 截断（`room.ts:606`），游戏时间开始丢，玩家看到的就是“卡顿 + 跳秒”。

### 3.7 引擎里的 O(n²) / 重复扫描（P1）

| 位置 | 问题 | 复杂度 |
|---|---|---|
| `engine.ts:1791` | `tryProduce` 每产出一个流体物品就 `fluidCap(state)` 全表扫描 | O(完成槽位 × 建筑) |
| `engine.ts:1234` | `slotSpeed` 对流体配方调用 `fluidThroughput(state)`，内部 `totalLevel` 全表扫描 | O(流体槽位 × 建筑) |
| `engine.ts:1633` | 每个配方槽每 tick 调 `slotSpeed`，内部 `equipmentEffects`、`Object.entries` 分配 | O(槽位) |
| `engine.ts:1648` | `recipePriorityScore` 每次 `order.indexOf`（每材料线性查找） | O(槽位 × 优先级长度) |
| `engine.ts:335` | `totalLevel` 每次 `filter + reduce` 新数组 | O(建筑) |
| `engine.ts:274-299` | `occupiedCells` / `canPlaceBuilding` 每次新建 Set 扫全表 | O(建筑) / 次 |
| `engine.ts:514-545` | `addBuilding` 每次 `findFreeCell` + `canPlaceBuilding` 各扫一遍 | O(建筑²) 批量建造 |
| `engine.ts:674-706` | `batchBuildings` 对每个 id 做 `some` + `find` | O(选中数 × 建筑) |
| `account.ts:252-257` | 每个前哨站每 tick 一次 `storageCap` | O(前哨 × 建筑) |

实测 `buildBuildingsAt` 一次建 900 座 **61ms**（普通对象）；在 reactive 上会再放大数倍，表现为“框选一键建造/自动整理”时整页卡死。`batchBuildings` 900 个 enable 6.8ms，拆除（`removeBuilding` 的 `findIndex + splice`）会更差。

**关于「碰撞/寻路」：** 本作没有 A* 寻路或连续碰撞检测；实体移动只是 36×36 格子的占用校验。问题不在算法复杂度上界，而在 `occupiedCells` 每次都新建 Set 扫全表、批量建造对每个格子重复调用，导致 O(n²)。后期一次 900 格建造/整理就是几十万次对象访问。

**修复原则：** 每 tick 构建一次「建筑索引 / 槽位索引 / 聚合容量」，向下传 `TickContext`，不要在循环里反复调用会扫全表的函数；批量操作先建 `Map<id, instance>`，删除用一次过滤重建数组。

### 3.8 内存与 GC

每秒的短命分配大致包括：

- 255KB JSON 字符串 + 340KB base64 + CryptoJS 的输入/输出 WordArray（持久化）；
- 135KB 补丁 JSON 字符串 + 2015 个 `FactoryOp` 对象 + `split('.')` 产生的 2015 个字符串数组（联机）；
- `diffFactory` 的 3300+ 个 Set 和 6600+ 个 keys 数组（服务端每连接）；
- `tickFactory` 的 `recipeSlots` 数组（2400 个对象引用）、`produced/consumed` 对象、`Object.entries` 临时数组；
- `trackAchievementsAccount` 的 `statuses` 数组（2400 个字符串）；
- `recipeDiagnostics` 的 `statuses` 数组（150 个）；
- `BuildingStatusLayer` 的 900 个 `slots.map` 数组、canvas 绘制状态；
- 每次 pointermove 的 900 个 vnode（如果 hover 触发重渲染）。

这些大多是新生代对象，不会立刻造成内存泄漏，但会造成持续的 scavenge；当 255KB/340KB 的大字符串进入老生代时，可能触发 major GC，表现为偶发的更长卡顿。900 个 tile 的 DOM/图片本身也会抬高常驻内存（900 个 `<img>` 解码后约十几 MB 量级）。

---

## 4. 优化方案（按优先级）

### P0 — 1–3 天，低风险，先止血

| 序号 | 改动 | 主要文件 | 预计收益（900 实体） | 风险 |
|---|---|---|---|---|
| P0-1 | 精算师/诊断降频 | `achievements.ts`、`account.ts` | 单机 tick -146ms | 低（成就延迟 ≤30s） |
| P0-2 | 持久化节流 + 联机禁用 | `gameStore.ts`、`crypto.ts`、`saveStorage.ts` | 两种模式 -45ms/s | 低（存档间隔变 10s） |
| P0-3 | hover/pan 去抖 + v-memo | `FactoryView.vue`、`BuildingStatusLayer.vue` | 交互事件 -80% | 低 |
| P0-4 | 联机补丁去掉 progress/路径 | `factoryDelta.ts`、`protocol.ts`、`apply.ts` | 135KB→<20KB，apply 18.5→<3ms | 中（需客户端插值） |
| P0-5 | 服务端共享补丁 + 增量基线 | `protocol.ts`、`room.ts` | 纯补丁 10 → 4–5ms/连接 | 中 |
| P0-6 | 引擎 TickContext + 预计算 | `engine.ts` | 普通 tick 9→5ms，reactive 84→40ms | 中低 |
| P0-7 | 缩短断线冻结 tick | `balance.ts`、`room.ts` | 每个断线后期玩家 -20ms/tick | 低（重连有懒结算补算） |

**如果只能做两件事：先做 P0-1 和 P0-2。** 它们不改架构、不改协议，合计能把单机每秒主线程占用从 ~366ms 降到 ~170ms，把联机客户端从 ~66ms 降到 ~21ms。

#### P0-1 精算师/诊断降频（单机 -146ms/tick）

- `checkAchievementsAccount` 只对未解锁成就求值；
- `calculator` 已解锁直接返回；未解锁时最多每 30s 算一次；
- `recipeDiagnostics` 仅供弹窗时按需计算；
- `syncCampaignReadyAccount` 从每 tick 降到每 5s（或状态变化时）。

预期：900 实体 `tickFactoryAccount` 从 321ms → **170ms 左右**；100 实体从 32ms → 18ms。

#### P0-2 持久化节流 + 联机禁用（两种模式 -45ms/s）

- 联机：`netStore.enabled` 时完全不写本地 `gameStore` 存档；
- 单机：移除 `persist` 自动订阅，改成 10s 定时 + `pagehide` 保存；
- 序列化用 `toRaw`，加密改用异步 `crypto.subtle`（或只做 checksum）；
- 保存时只写 `player`，不要写整个 `$state`（如果 `universeStore` 也很大，单独低频保存）。

预期：单机 -45ms/s（~321ms 的 tick 仍在，需要 P0-1 才能降到 ~170ms）；联机客户端从 ~66ms → ~21ms。

#### P0-3 交互层去抖（体感最明显）

- `hoverCell` 仅在格子变化时赋值；坐标显示拆到独立组件；
- `pointermove` 用 `requestAnimationFrame` 合并，每帧最多一次；
- `BuildingTile` 加 `v-memo`；
- `BuildingStatusLayer` 改为 `watch(revision)` + `rAF` 重绘，状态用 `Uint8Array` 缓冲；
- 平移/缩放时如果 tile 数量 > 600，可暂时隐藏状态层/区域层，只保留 tile 和 transform；
- `FactoryView` mount 时不要 `normalize()`，只在读档/登录时做。

预期：hover/pan 的单次事件成本从 ~10ms+ 降到 1–2ms，900 实体下平移能回到 50fps 以上。

#### P0-4 联机补丁瘦身（135KB → <20KB，18.5ms → <3ms）

- **不要每 tick 发所有 `slot.progress`。** 客户端知道配方时间、等级、模块和状态，可以本地插值；只在「选中建筑的面板」按需请求精确进度。
- 每 tick 只发：`status`（状态码数组）、`stock` 变化、`powerStats`、`researchProgress`、完成/阻塞事件。
- 用稳定槽位索引（`buildingIndex * maxSlots + slotIndex`）替代字符串路径；客户端一次遍历写入，不做 `split('.')`。
- `diffFactory` 去掉每对象的 `Set`：先遍历 `next` 的 key，再处理 `prev` 独有的 key；`progress` 用阈值（如 0.02）过滤。
- 数组变化改成 `{ added: [...], removed: [ids] }`，不要整段替换 900 个对象。

预期：op 数 2015 → 100–300，字节 135KB → 10–20KB，客户端 apply 18.5ms → 2–3ms，服务端 diff 5.3ms → 1ms。

#### P0-5 服务端共享补丁 + 增量基线（纯补丁 10ms → 4–5ms）

- 每 tick 只算一次 `collectPlayerProfiles` / 可见星球的 public view，所有 session 复用；
- `factoryScoreOf` 缓存 5s，不要每 tick 每 session 重算；
- 把 `state.factory = JSON.parse(JSON.stringify(viewer.factory))` 改成 `applyFactoryDelta(state.factory, { ops })`（把刚发出的 op 应用到基线上，O(变化叶子) 而不是 O(全量)）；
- `broadcast` 按 session 分片到不同 tick（或 `setImmediate`），避免一次性阻塞 20 × 10ms；
- 生产环境的 `tickOnce` 加耗时日志，超过 500ms 打 warning。

预期：每连接补丁成本从 10ms → 4–5ms；20 个玩家从 ~600ms → ~300ms，留出 GC 余量。

#### P0-6 引擎热点小修（普通对象 9ms → 5–6ms，reactive 84ms → 40ms）

- `tickFactory` 开头建一次 `TickContext`：`storageCap`、`fluidCap`、`fluidThroughput`、`totalLevel` 各算一次，传进 `tryProduce`/`slotSpeed`；
- `recipePriorityScore` 预计算 `Map<MaterialId, Map<RecipeId, rank>>`，`state.priority` 变化时重建；
- `slotSpeed` 的 `Object.entries(recipe.inputs/outputs)` 预计算为数组，挂在 recipe 配置上；
- `equipmentEffects` 按建筑缓存，模块/装备变化时失效；
- 合并 `tickFactory` 的 6 次遍历为 1–2 次（收集 `recipeSlots`、`labs`、`silos`、`vents`、`powerSources`、`accumulators`）；
- `trackAchievementsAccount` 不建 `statuses` 数组，直接计数/短路。

#### P0-7 缩短断线冻结（服务端最便宜的一刀）

`DISCONNECT_FREEZE_SECONDS = 180`（`balance.ts:71`），`shouldTickPlayer`（`room.ts:586-590`）会对断线 3 分钟内的玩家继续每 tick 全量模拟。50 个刚关页面的后期玩家 = 50 × 20ms = 1s/tick，服务端在这 3 分钟里持续过载。登录时的 `checkOffline` 已经能补算最多 180 秒，所以这段实时 tick 基本是重复劳动。建议降到 15–30s（或 0，完全依赖懒结算），并把 `checkOffline` 的补算上限与冻结时间对齐。

### P1 — 1–2 周，架构调整

#### P1-1 仿真脱离 Vue 响应式（核心，已落地）

> 落地结果、指标与回归方式见 §0.2；下面保留方案说明作为设计记录。

目标：仿真在普通对象/Worker 上跑，UI 只消费「视图快照」。

**方案 A（改动较小）：`markRaw` + 版本号**

```ts
// 创建/读档时
gameStore.player.factory = markRaw(createFactoryAccount())

// factoryStore
const revision = ref(0)
account() { void revision.value; return accountOf() }
bump() { revision.value++ }

// 每 tick
const raw = toRaw(gameStore.player)
tickFactoryAccount(raw.factory, 1)   // 不再经过 Proxy
factoryStore.bump()                  // 只触发一次粗粒度更新
```

注意：`markRaw` 后所有改动都不会自动触发 UI，必须在每个命令/补丁/tick 结束时 `bump()`；`BuildingStatusLayer` 要改成监听 `revision` 而不是 `watchEffect`。这是从当前架构迁移的最小步骤，但要仔细盘点所有写入口。

**方案 B（推荐长期）：独立 ViewStore**

- `SimulationStore`：普通对象（`markRaw` 或模块级单例），保存权威 `PlanetFactory`；
- `ViewStore`：只放 UI 需要的字段（`stock` 的 62 个数、`powerStats`、`status: Uint8Array`、选中建筑的槽位、`queue` 等）；
- 每 tick 仿真后 `publishView()`，2–4Hz 更新 `ViewStore`；
- `FactoryView`/`StatusBar`/`Overview` 只读 `ViewStore`，不读 `SimulationStore`；
- 选中建筑的面板按需读取该建筑的完整槽位（低频）。

这样 tick 成本回到普通对象的 15–30ms，UI 更新从「几千个细粒度 trigger」变成「一次快照替换」，900 tile 的 diff 每秒一次（约 5–10ms），可接受。

#### P1-2 Worker / WASM 仿真

- 单机把 `tickFactoryAccount` 放进 Web Worker：主线程 `postMessage` 命令，Worker 返回紧凑 delta（`Float32Array`/`Int32Array` 或 `ArrayBuffer`）；
- 主线程只负责把 delta 写进 `ViewStore` 和渲染；
- 优点是即使 tick 仍要 300ms，也不会阻塞 60fps；缺点是调试/确定性更复杂，需要处理 Worker 初始化、存档同步、命令 ack。

联机模式已经天然是「服务端 Worker」，可以把同一套 delta 编码复用到单机 Worker。

#### P1-3 数据导向的工厂模型

把 `buildings: BuildingInstance[]` 的 AoS 改成 SoA：

```ts
// 槽位
progress: Float32Array        // 0..1
status: Uint8Array            // 枚举
recipeId: Int16Array          // 配方索引
// 建筑
type: Uint8Array
level: Uint8Array
x: Uint8Array
y: Uint8Array
enabled: Uint8Array
```

- 遍历是连续内存，没有 2400 个对象/Proxy；
- diff 直接比较 typed array，可零拷贝传输；
- 代价是 UI 需要一层适配（按索引取详情），以及存档迁移；
- 对 1000+ 实体、后续要上 2000+ 槽位的版本，这是最彻底的方向。

#### P1-4 协议 v2：静态布局 + 动态列

- **布局通道**（低频）：建筑类型/等级/坐标/槽位配方/模块，按 id 或稳定索引；
- **动态列**（每 tick）：`status: Uint8Array`、`stockDelta`、`powerStats`、`researchProgress`；
- **按需通道**：选中建筑的 `progress` 精确值、诊断面板的 `recipeDiagnostics`；
- 编码用二进制（`DataView`/`ArrayBuffer`）或至少紧凑数组，不要 JSON 路径字符串；
- 客户端本地插值 progress（`dt / recipe.time * speed`），服务端只发状态翻转和完成事件；
- 断线重连用「快照 + 版本号」，不要每秒深拷贝基线。

#### P1-5 服务端多线程/分片

- 每个 Room 一个 `worker_threads`，tick 和 patch 构建在 worker 内完成，主线程只做 socket 转发；
- 或按玩家分片到多个 worker，共享只读世界数据；
- `buildPatch` 的公共部分（profiles、public planets）每 tick 计算一次，跨 session 复用；
- 广播分片，避免 20 个连接串行 200ms；
- 对超过 1s 的 tick 做降级：先保证在线玩家，离线冻结玩家不 tick（当前 `shouldTickPlayer` 冻结 180s，见 `balance.ts:71`，建议先按 P0-7 缩短）。

#### P1-6 渲染层

- 900+ tile 时改用 Canvas/WebGL 实例化绘制（一张纹理图集 + 每个建筑一个 quad），DOM 只保留选中框、tooltip、区域标签；
- 或者保留 DOM，但只在视口内渲染（当前已有 `renderedBuildings`），并把「状态层/区域层/tile 层」拆成独立组件，避免父级 hover 触发全部更新；
- 图片资源用 `loading="lazy"` + `decoding="async"` 已有；可进一步用 `content-visibility: auto` 或 `will-change` 控制合成层数量；
- 900 个 tile 在 36×36 全览时不可避免，建议在低缩放级别直接画 canvas，放大到一定比例再切回 DOM。

---

## 5. 验证指标与测试方法

### 5.1 指标基线（900 实体）

| 指标 | 当前（Node 实测/推算） | 目标 | 测量方式 |
|---|---:|---:|---|
| 单机 tick 计算 p95 | 321–345ms | **<30ms（普通对象，可放 Worker）** | `performance.mark/measure` 包裹 `tick()` |
| 单机主线程长任务（>50ms） | 约 1 次/秒，300ms+ | **0 次/分钟（空闲）** | `PerformanceObserver({entryTypes:['longtask']})` |
| 持久化单次 | 45ms（1 次/秒） | **<10ms，每 10s 一次** | 包裹 `serialize` + `setItem` |
| hover/pan 帧时间 | 结构上 >16ms（待实测） | **<8ms，≥50fps** | rAF 计数器 + Performance 面板 |
| 联机补丁 | 2015 op / 135KB/s | **<300 op / <20KB/s** | 客户端统计 `patch.factory.ops.length` / `JSON.stringify(patch).length` |
| 客户端 apply | 18.5ms | **<3ms** | `performance.measure('applyPatch')` |
| 服务端 `buildPatch`/连接 | 29ms（含 tick） | **<5ms（不含 tick）** | 服务端计时日志 |
| 服务端 10 人 tick | 约 320ms（外推） | **<200ms** | `tickOnce` 总耗时 p95 |
| 存档 JSON | 255KB | 不追求变小，追求低频 | `JSON.stringify(state).length` |
| 10 分钟堆增长 | 未测 | **<10%，无持续上升** | DevTools Memory / `performance.memory` |

### 5.2 浏览器实测步骤

1. 用 900 实体的存档进入工厂页，暂停自动锈群，保持相机全览；
2. DevTools Performance 录制 30 秒空闲：应能看到每秒一个 ~300ms 的 `tickFactoryAccount` 长任务；优化后应消失或降到 <16ms；
3. 录制 10 秒鼠标在网格上移动：对比优化前后的 `FactoryView` 渲染次数和 `BuildingTile` patch 次数（Vue Devtools Performance 或 `app.config.performance = true`）；
4. 录制 10 秒拖动/缩放：统计掉帧；
5. 打开统计弹窗/诊断弹窗，重复 2–4；
6. 联机模式：在服务端打日志记录每个 tick 的 `tickPlayerPhase`、`buildPatch` 耗时；客户端统计每秒 patch 字节数/op 数；
7. 内存：操作 10 分钟后强制 GC，拍两份 heap snapshot，比较 `BuildingInstance`/`Slot`/`VNode`/`Detached DOM` 数量。

### 5.3 自动化回归

- 把 `scripts/perf-audit.ts` 纳入 CI 的 smoke 流程（或单独 `pnpm perf:factory`）：P0 阶段断言 900 实体 `tickFactoryAccount` 普通对象 < 20ms、reactive < 150ms、补丁 < 30KB；P1 完成后把 reactive 阈值收紧到 < 50ms（或改为 Worker 路径不测主线程）。
- 加一个 900 实体的固定 fixture（存档 JSON），保证每次跑的是同一份数据；
- 行为回归仍用 `pnpm test`（typecheck + smoke + server smoke），性能脚本只做阈值断言，不替代功能测试；
- 如果后续引入 Playwright，可加一个「加载 900 实体存档 → 记录 30s longtask → 断言 0 个 >50ms」的浏览器用例。

### 5.4 A/B 对比方法

1. 同一份 900 实体存档、同一台机器、同一浏览器版本；
2. 预热 10 个 tick，正式测 60 个 tick；
3. 记录 p50 / p95 / max，而不是只看平均；
4. 每次只改一类（先成就降频，再持久化，再 raw 仿真），避免归因混乱；
5. 每次改动后跑 `pnpm test`，确认 `smoke` 的工厂行为断言不变。

---

## 6. 代码位置索引

| 主题 | 文件:行 |
|---|---|
| 单机 tick 循环 | `src/composables/useGameRuntime.ts:209-236` |
| 引擎总入口 | `src/core/engine.ts:56-60` |
| 工厂账户 tick | `src/logic/factory/account.ts:231-273` |
| 工厂引擎主循环 | `src/logic/factory/engine.ts:1438-1725` |
| 容量/总等级扫描 | `src/logic/factory/engine.ts:335-337`、`:1002-1030` |
| `tryProduce` 内的 fluidCap | `src/logic/factory/engine.ts:1791` |
| `slotSpeed` → `fluidThroughput` | `src/logic/factory/engine.ts:1234` |
| 成就 → 精算师 → 诊断 | `src/logic/factory/achievements.ts:90-99` |
| `recipeDiagnostics` | `src/logic/factory/diagnostics.ts:169-193` |
| `ProductionWindow.add` | `src/logic/factory/diagnostics.ts:39-62` |
| 生产窗口快照 | `src/logic/factory/diagnostics.ts:79-92` |
| 批量建筑 O(n²) | `src/logic/factory/engine.ts:674-706` |
| 放置占用扫描 | `src/logic/factory/engine.ts:274-299`、`:514-573` |
| 持久化配置 | `src/stores/gameStore.ts:75-82` |
| AES 同步加密 | `src/utils/crypto.ts:5-13` |
| 存档防抖（只防 IDB 写） | `src/services/saveStorage.ts:179-187` |
| 补丁构建（每连接） | `src/core/protocol.ts:344-417` |
| 工厂 diff / apply | `src/core/factoryDelta.ts:35-88` |
| 联机应用补丁 | `src/net/apply.ts:65-71`、`src/stores/netStore.ts:480-510` |
| 服务端 tick / 广播 | `server/room.ts:592-654`、`:711-729` |
| 900 tile 渲染 | `src/views/FactoryView.vue:137-145`、`:602-613` |
| hover 触发重渲染 | `src/views/FactoryView.vue:98`、`:1025` |
| 状态层 watchEffect | `src/components/factory/BuildingStatusLayer.vue:81` |
| KeepAlive 常驻页签 | `src/views/BaseView.vue:4-6` |
| 统计弹窗 live rates | `src/components/factory/FactoryStatsDialog.vue:289` |
| 诊断弹窗 rows | `src/components/factory/FactoryDiagnostics.vue:179-186` |
| 进入页面 normalize | `src/views/FactoryView.vue:1731-1733` |

---

## 7. 一句话总结

**单机的 300ms/tick 主要是「Pinia 深层响应式 + 每秒全量成就诊断」叠出来的；联机的瓶颈在「每玩家 135KB/s 的路径补丁 + 每连接全量深拷贝」；900 个 tile 的 hover/pan 重渲染是第三层体感卡顿。** 先做 P0 的成就降频、持久化节流、hover 去抖、补丁瘦身，就能把最痛的部分压下去；P1 再把仿真搬出响应式（raw/Worker）并换成二进制列式协议，才能支撑 1296 实体满格。
