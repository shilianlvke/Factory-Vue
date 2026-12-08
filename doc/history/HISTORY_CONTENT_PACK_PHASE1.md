# 阶段一：内容包化改造计划

> **状态：历史记录（阶段一已实施）**：当前内容包的使用方式见 [内容包与插件](../modding/MOD_OVERVIEW.md) 与 [mods/README.md](../../mods/README.md)；本文保留改造计划与实施过程。

> 状态：阶段一已实施（2026-12-05），进入回归与收口  
> 目标：把写死在 TypeScript 里的工厂配置改写成“可加载、可校验、可组合”的内容包，并让官方内容成为第一个内容包。  
> 实现记录见文末第 9 节。  
>  
> 前置：无  
> 后续：`doc/MOD_PLUGIN_PHASE2.md`

## 1. 范围与完成定义

### 1.1 本阶段要完成

- 物品、配方、建筑、科技、分类、图标、本地化从源码常量迁移为内容定义。
- 官方内容成为 `core` 内容包，和第三方内容包走同一套加载、校验、合并流程。
- 引入运行时 `ContentIndex`，引擎和 UI 不再直接依赖 `src/config/factory/*`。
- 支持数据型内容包：新增物品、配方、建筑参数、科技、分类、图标和本地化；不包含自定义代码行为。
- 支持浏览器导入数据包、Node 服务端加载内容目录、旧存档迁移、联机内容哈希校验。
- 现有 67 条配方、63 种材料、23 座建筑、44 项科技、10 个分类、120 个图标的行为保持不变。

### 1.2 本阶段不做

- 不执行第三方 JavaScript、WASM 或原生代码。
- 不允许模组编写新的机器 tick 逻辑、新机制或新 UI 组件。
- 不开放战役、成就、市场规则的模组编写；这些规则仍属于核心代码，但必须校验其引用的内容 ID。
- 不允许模组绕过服务端权威模拟。
- 不追求模组热更新；内容包变更后重启游戏或重新载入会话。

### 1.3 完成定义

1. `core` 包通过公共 `loadContent()` 管线加载，不存在“官方内容特殊绕过”。
2. `src/logic/factory` 和 `src/components` 中不再直接 import `@/config/factory`。
3. 一个 `example-pack` 能新增一个物品和一个配方，并在图鉴、建筑槽位和引擎中生效。
4. 非法内容包被拒绝，并给出可定位到文件/字段的错误。
5. 旧单机存档、旧服务端存档能加载；新存档带内容哈希。
6. 客户端与服务端内容哈希不一致时拒绝联机。
7. `pnpm run typecheck`、`pnpm run build`、`pnpm test` 通过；核心行为回归测试通过。

## 2. 现状盘点

以当前代码为准，不以旧规划书数字为准。

| 区域 | 现状 | 阶段一动作 |
| --- | --- | --- |
| 材料 | `src/config/factory/materials.ts`，63 种，`MaterialId` 是手写联合类型 | 迁移到 `items.json`，运行时 ID 为字符串 |
| 配方 | `src/config/factory/recipes.ts`，67 条，`RECIPES` + `RECIPE_MAP` | 迁移到 `recipes.json`，`RecipeDef v2` |
| 建筑 | `buildings.ts`，23 座，`categories` 决定可跑配方 | 迁移到 `buildings.json`，行为用 `behavior` 标识 |
| 科技 | `techs.ts`，44 项，`unlockRecipes` 与配方 `unlockedBy` 重复 | 迁移到 `techs.json`，配方解锁唯一来源改为 `Recipe.unlock` |
| 分类 | `recipeCodex.ts` 中硬编码顺序、名称、工艺说明 | 迁移到 `categories.json`，UI 动态生成 |
| 图标 | `icons.ts` 的 `ICON_IDS` 白名单 + 文件名猜测 | 改为包内资源清单 + `AssetResolver` |
| 本地化 | 配方/材料名称直接写在配置里，UI 文案在 `zh-CN.ts` | 内容名称改为 `nameKey`，包内提供 locale 文件 |
| 引擎 | `engine.ts`、`diagnostics.ts`、`recipeCodex.ts` 直接 import 配置 | 改为接收 `ContentIndex` |
| UI | 约 45 个文件直接 import `@/config/factory` | 改为 `useContent()` / `ContentProvider` |
| 存档 | 加密后的 `gameStore.$state`；服务端 `ServerState` 有 `STATE_VERSION` | 增加内容包清单与内容哈希 |
| 联机 | `src/core/protocol.ts` 固定 `PROTOCOL_VERSION = 4` | 握手增加内容哈希与包列表 |
| 服务端 | `server/main.ts`、`server/room.ts` 静态复用同一套逻辑 | 启动前加载内容包，房间持有内容快照 |
| 测试 | 大量 `scripts/*-smoke.ts`，依赖静态配置 | 增加内容包校验、行为对照、旧存档回归 |

### 2.1 现有调用链

```text
src/config/factory/*.ts
  → src/config/factory/index.ts
  → src/logic/factory/engine.ts
  → src/logic/factory/recipeCodex.ts
  → src/stores/factoryStore.ts
  → src/components/factory/*.vue
  → src/views/Factory*.vue
```

服务端复用同一套 `src/logic/factory`，因此内容层不能只做浏览器端方案。

### 2.2 必须解除的耦合

- **编译期封闭 ID**：`MaterialId`、`BuildingId`、`TechId`、`EquipmentId`、`PayloadId`、`RecipeCategory` 都是联合类型。
- **模块级单例**：`RECIPE_MAP`、`MATERIALS`、`BUILDINGS` 在模块加载时确定，无法按会话或内容包切换。
- **派生索引在模块顶层构建**：`recipeCodex.ts` 的 `producers` / `consumers` 在 import 时遍历 `RECIPES`。
- **解锁数据三份**：`DEFAULT_RECIPES`、`TechDef.unlockRecipes`、`RecipeDef.unlockedBy` 和 `state.unlockedRecipes` 并存。
- **图标白名单**：`ICON_IDS` 不包含的 ID 一律回退 `Placeholder`。
- **存档/协议无内容版本**：无法判断旧存档或联机对端使用了哪套内容。

## 3. 目标架构

### 3.1 分层

```text
内容包（core / mods / example）
        ↓
ContentLoader（解析、校验、合并、哈希）
        ↓
ContentIndex（只读、冻结、带索引）
        ↓
GameEngine（纯逻辑，显式接收 ContentIndex）
        ↓
UI / Server / Tests（通过注入使用同一份快照）
```

阶段一先做逻辑模块，不强制马上拆 pnpm workspace。物理目录可以先落在 `src/content`，但依赖方向必须严格；阶段二再评估抽成独立 package。

```text
src/content/
  schema/            # 内容定义类型、JSON Schema、校验器
  runtime/           # ContentIndex、注册表、索引、哈希
  packs/
    core/            # 官方内容包
    example/         # 示例数据包，测试与文档用
  loader/            # 浏览器/Node 加载器、zip、目录扫描
  compat/            # 旧配置导出适配器，阶段一结束时删除
```

### 3.2 依赖规则

- `src/content/runtime` 不得 import Vue、Pinia、DOM、Node API。
- `src/logic/factory` 不得 import `src/config/factory`，只能使用传入的 `ContentIndex`。
- `src/components` 不得直接 import 具体内容数据，只能通过 `useContent()` 或 props。
- 服务端不得依赖浏览器专用的 loader；浏览器和 Node 共用 `ContentIndex` 与校验器。
- `core` 包不得直接 import 游戏代码，只能引用 schema 中声明的 ID。

### 3.3 ContentIndex 公共 API

```text
content.item(id)
content.recipe(id)
content.building(id)
content.tech(id)
content.category(id)

content.allItems()
content.allRecipes()
content.allBuildings()
content.allTechs()
content.categories()

content.recipesProducing(itemId)
content.recipesConsuming(itemId)
content.recipesForBuilding(buildingId)
content.recipesForCategory(categoryId)
content.rawMaterialsOf(recipeId)
content.unlockInfo(recipeId, state)
content.iconUrl(iconId)
content.text(key, locale)
content.hash
```

要求：

- 加载完成后 `Object.freeze`，运行期不可修改。
- 所有索引在 `freeze()` 时一次性构建，tick 中不做全量扫描。
- 返回的数组只读；需要排序时使用稳定排序。
- `ContentIndex` 不持有 Vue 响应式对象。

### 3.4 ID 与命名空间

- 内部规范 ID：`packId:localId`，例如 `core:ironPlate`、`mymod:alienOre`。
- `core` 包保留旧 ID 别名：`ironPlate` 可解析为 `core:ironPlate`。
- 新写入的存档和命令使用规范 ID；旧存档在加载时映射。
- 模组 ID 必须带命名空间；禁止模组定义无前缀 ID。
- 所有引用字段在加载时统一规范化，避免同一内容出现两种写法。

### 3.5 内容模型 v2

#### ItemDef

```json
{
  "id": "core:ironPlate",
  "kind": "material",
  "nameKey": "item.core.ironPlate",
  "tier": "T1",
  "tags": ["plate", "intermediate"],
  "icon": "icons/iron_plate.png"
}
```

字段：

| 字段 | 说明 |
| --- | --- |
| `id` | 规范 ID |
| `kind` | `material` / `fluid` / `payload` / `equipment` / `suit` |
| `nameKey` | 本地化 key；可回退 `name` |
| `tier` | 材料分级；非材料可省略 |
| `tags` | 语义标签，替代硬编码 `id === 'coal'` 判断 |
| `fluid` / `raw` / `drop` | 保留现有语义 |
| `icon` | 包内资源路径或资源 ID |
| `economy` | 可选：基准价、市场分类；缺失时不进入市场 |

#### RecipeDef v2

```json
{
  "id": "core:ironPlate",
  "nameKey": "recipe.core.ironPlate",
  "category": "core:smelt",
  "inputs": [{ "item": "core:ironOre", "amount": 1 }],
  "outputs": [{ "item": "core:ironPlate", "amount": 1 }],
  "duration": 3.2,
  "power": 90,
  "unlock": { "type": "always" }
}
```

产物统一为数组，默认 `kind: "material"`；支持：

```json
{
  "item": "core:ironOre",
  "kind": "material",
  "amount": 1,
  "probability": 0.4,
  "byproduct": true
}
```

- `payload` / `equipment` / `suit` 用 `kind` 区分，不再使用 `payloadOutput` 等专用字段。
- `randomOutput` 转换为多个带 `probability` 的产物，权重在加载时归一化。
- `byproduct` 可以放在配方级，也可以放在具体产物上；阶段一保留配方级兼容。
- `unlock` 支持 `always`、`tech`；任务奖励仍由 `state.unlockedRecipes` 追加，并经过校验。

#### BuildingDef

```json
{
  "id": "core:electricFurnace",
  "nameKey": "building.core.electricFurnace",
  "behavior": "core:crafter",
  "categories": ["core:smelt"],
  "cost": { "core:ironPlate": 100, "core:stoneBrick": 25 },
  "speed": 1,
  "powerPerSlot": 180,
  "moduleSlots": true,
  "unlock": { "type": "tech", "tech": "core:automation" },
  "icon": "icons/electric_furnace.png"
}
```

`behavior` 是阶段一的关键：只允许使用核心已实现的行为原型。

| behavior | 用途 |
| --- | --- |
| `core:crafter` | 按分类生产 |
| `core:miner` | 矿脉采掘 |
| `core:generator` | 发电 |
| `core:lab` | 科技研究 |
| `core:storage` | 仓储 |
| `core:turret` | 防御 |
| `core:wall` | 防线 |
| `core:rocketSilo` | 发射 |
| `core:vent` | 排空 |

阶段一允许新增建筑，但只能组合这些行为与参数，不能写新的 tick 逻辑。

#### TechDef / CategoryDef

- `TechDef` 保留层级、成本、前置、解锁建筑/机制；不再重复维护 `unlockRecipes`。
- 配方的解锁由 `Recipe.unlock` 唯一声明；科技页通过反向索引展示“该科技解锁哪些配方”。
- `CategoryDef` 含 `id`、`nameKey`、`order`、`process`；UI 页签与图鉴顺序从这里生成。

### 3.6 内容包格式

```text
core/
  pack.json
  categories.json
  items.json
  recipes.json
  buildings.json
  techs.json
  locales/
    zh-CN.json
  assets/
    icons/
```

`pack.json`：

```json
{
  "id": "core",
  "name": "Core",
  "version": "2.0.0",
  "schemaVersion": 1,
  "gameVersion": ">=2.0.0",
  "dependencies": [],
  "loadAfter": [],
  "content": [
    "categories.json",
    "items.json",
    "recipes.json",
    "buildings.json",
    "techs.json"
  ],
  "locales": ["locales/zh-CN.json"],
  "assets": ["assets"]
}
```

阶段一支持三种操作：

- `add`：新增内容；ID 冲突报错。
- `patch`：按字段合并已有内容；记录来源包。
- `replace`：整对象替换；默认只允许核心包或显式授权模组使用。

禁止通过数组下标 patch；所有 patch 必须按稳定 ID 定位。

### 3.7 加载与校验管线

```text
1. 发现包（内置 core / 本地导入 / 服务端 mods 目录）
2. 读取 pack.json
3. 解析依赖、loadAfter、冲突
4. JSON Schema 校验
5. 应用 add / patch / replace
6. 引用完整性校验
7. 构建索引：分类、产物、消耗、建筑、科技、原料闭包
8. freeze + 计算内容哈希
9. 注入 GameEngine / UI / Server
```

错误码建议：

| 错误码 | 场景 |
| --- | --- |
| `PACK_SCHEMA_INVALID` | 字段类型/必填项错误 |
| `PACK_DUPLICATE_ID` | 两个包定义了同一 ID |
| `PACK_MISSING_DEP` | 依赖不存在 |
| `PACK_VERSION_CONFLICT` | 游戏版本或 API 版本不匹配 |
| `REF_NOT_FOUND` | 引用的物品/配方/建筑/科技不存在 |
| `CATEGORY_NOT_ACCEPTED` | 建筑 categories 与配方 category 不匹配 |
| `ICON_NOT_FOUND` | 图标资源缺失 |
| `LOCALE_KEY_MISSING` | 本地化 key 缺失 |
| `PROBABILITY_INVALID` | 概率不在 0..1 或总和非法 |
| `RECIPE_GRAPH_CYCLE` | 配方引用环；允许存在但必须可终止 |

## 4. 实施工作流

### P1-0 基线与护栏

- 冻结当前行为：67 条配方、63 种材料、23 座建筑、44 项科技、10 个分类。
- 为 `createFactoryState`、`tickFactory`、`unlockedRecipes`、`recipeCodex` 建立快照测试。
- 准备旧单机存档、旧服务端存档、典型产线模板各一份。
- 记录当前 tick 性能基线，后续回归不超过 10%。
- 加一条导入边界检查：`src/logic`、`src/components` 不允许新增 `@/config/factory` import。

**退出条件**：基线测试可在 CI/本地一键跑；有可对比的旧存档。

### P1-1 Schema 与运行时注册表

- 定义 `ItemDef`、`RecipeDef v2`、`BuildingDef`、`TechDef`、`CategoryDef`、`PackManifest`。
- 选择 JSON Schema 作为公开契约，校验器在浏览器和 Node 共用。
- 实现 `ContentRegistry`：
  - `registerPack` / `registerItem` / `registerRecipe` / `registerBuilding` / `registerTech`。
  - `patch` 合并与来源记录。
  - `freeze()` 后构建 `producers` / `consumers` / `byBuilding` / `byCategory` / `rawCache`。
  - `hash` 使用规范化 JSON（键排序、稳定数字格式、排除加载时间）。
- 实现 `CoreContentProvider` 适配器：先包住现有 TS 配置，保证 P1-1 不改变玩法。

**退出条件**：旧配置通过适配器进入注册表；`ContentIndex` 能回答所有查询；现有页面无需改动即可运行。

### P1-2 官方内容包提取

按依赖顺序迁移，不要一次性搬完：

1. `categories.json`
2. `items.json`（材料、流体、载荷、装备、工程服）
3. `recipes.json`
4. `buildings.json`
5. `techs.json`
6. `locales/zh-CN.json`
7. `assets` 资源清单

迁移时保留旧导出作为 `compat` 适配器，逐项对照快照。`payloadOutput`、`equipmentOutput`、`suitOutput`、`randomOutput` 全部转换为统一产物数组。

**退出条件**：`core` 包可独立加载；加载结果与旧配置逐项一致；不再需要修改源码才能改配方数值。

### P1-3 引擎注入

- 在 `GameContext` / `FactoryContext` 中增加 `content: ContentIndex`。
- 替换 `engine.ts`、`diagnostics.ts`、`actions.ts`、`market.ts`、`campaign.ts`、`account.ts` 中的静态配置 import。
- `recipeCodex.ts` 改为接收 `ContentIndex` 的函数/服务，不再维护模块级 `producers` / `consumers`。
- 生产、电力、库存、副产物、优先级、诊断、市场估值都从同一快照读取。
- 服务端每个房间持有一份内容快照；单机每个存档会话持有一份。

**退出条件**：`src/logic/factory` 对 `@/config/factory` 的 import 清零；单机与服务端使用同一接口。

### P1-4 UI 注入

- 增加 `ContentProvider` / `useContent()`，在 `src/main.ts` 加载内容后挂载应用。
- 替换约 45 个文件的静态 import：
  - `FactoryRecipeCatalog.vue`
  - `InstancePanel.vue`
  - `FactoryTechView.vue`
  - `FactoryMarketView.vue`
  - `FactoryLaunchView.vue`
  - `FactoryIcon.vue` / `MaterialToken.vue`
- 分类页签、排序、名称、工艺说明、图标全部从 `ContentIndex` 取。
- `FactoryIcon` 改用 `content.iconUrl()`，不再拼接文件名或查 `ICON_IDS`。
- 内容名称通过 `nameKey` + locale 解析，缺失时回退默认名称。

**退出条件**：UI 不再直接 import 内容数据；新增分类/物品无需改组件即可显示。

### P1-5 加载器与导入

浏览器：

- 支持 `.zip` / `.json` 内容包导入，解析后存入 IndexedDB。
- 提供安装列表、启用/禁用、加载顺序、错误详情。
- 包资源通过 blob URL 或 Cache API 提供，禁止 `../` 路径穿越。
- 开发模式支持 File System Access API 选择文件夹；普通浏览器不做静默目录扫描。

Node：

- `CONTENT_DIR` 或 `mods/` 目录扫描。
- 启动时加载、校验、冻结；失败拒绝启动或进入只读错误页。
- 服务端内容清单通过 HTTP/WS 下发给客户端。

**退出条件**：`example-pack` 能在浏览器和 Node 两端加载；非法包有明确错误；内容哈希一致。

### P1-6 存档与联机

- 单机存档外层增加：

```json
{
  "content": {
    "hash": "sha256:...",
    "packs": [{ "id": "core", "version": "2.0.0" }]
  }
}
```

- 服务端 `ServerState` 增加同样字段；`STATE_VERSION` 升级并提供 v1 → v2 迁移。
- `PROTOCOL_VERSION` 升级；`hello` 带客户端内容清单，`welcome` 返回服务端清单。
- 哈希不一致：拒绝联机并提示缺失/多余的包。
- 旧存档：旧 ID → 规范 ID 映射；未知物品进入 `orphaned`；未知配方槽位清空并提示。
- 任务奖励 `unlockedRecipes` 中的 ID 必须经过注册表校验。

**退出条件**：旧单机/服务端存档能加载；新存档带内容元数据；联机不匹配能明确拒绝。

### P1-7 清理与收口

- 删除 `src/config/factory` 中的内容数据，只保留必要的兼容适配器。
- 删除 `DEFAULT_RECIPES`、`TechDef.unlockRecipes` 的重复数据；科技页改用反向索引。
- 删除 `ICON_IDS` 白名单和文件名猜测逻辑。
- 更新 `doc/DESIGN_FACTORY.md` 中过时的数据表，或在文档顶部标注“以 core 包为准”。
- 增加 `pnpm content:validate`、`pnpm content:hash`、`pnpm content:pack` 脚本。
- 将内容校验加入 `pnpm test` 和 `pnpm build` 前置。

**退出条件**：无内容特例；新增内容包不需要改游戏源码。

## 5. 迁移映射

### 5.1 RecipeDef v1 → v2

| v1 | v2 |
| --- | --- |
| `id` | `id`，加 `core:` 命名空间 |
| `inputs: Record<MaterialId, number>` | `inputs: ContentAmount[]` |
| `outputs: Record<MaterialId, number>` | `outputs: ContentAmount[]`，默认 `kind: material` |
| `payloadOutput` | `outputs: [{ kind: "payload", id, amount: 1 }]` |
| `equipmentOutput` | `outputs: [{ kind: "equipment", id, amount: 1 }]` |
| `suitOutput` | `outputs: [{ kind: "suit", id, amount: 1 }]` |
| `randomOutput.pool/weights` | 多个 `outputs` 项，带 `probability` |
| `byproduct` | 配方级或产物级 `byproduct` |
| `unlockedBy` | `unlock: { type: "tech", tech }` |
| `time` | `duration` |
| `energy` | `power` |
| `icon` | `icon`，资源解析由包负责 |

迁移期间 loader 可以编译出旧 `RecipeDef` 视图供引擎使用；P1 结束前引擎应直接读取 v2 或稳定 runtime view。

### 5.2 解锁唯一化

当前存在四套相关数据：

- `RecipeDef.unlockedBy`
- `DEFAULT_RECIPES`
- `TechDef.unlockRecipes`
- `state.unlockedRecipes`（任务奖励）

目标：

- `Recipe.unlock` 是配方解锁的唯一声明。
- `DEFAULT_RECIPES` 删除；没有 `unlock` 或 `unlock.type = "always"` 即默认。
- `TechDef.unlockRecipes` 删除；科技页通过 `recipesUnlockedBy(techId)` 反查。
- `state.unlockedRecipes` 只用于战役/任务提前解锁，加载时校验 ID。
- `unlockedRecipes(techs)` 旧 helper 删除或改为索引查询。

### 5.3 图标与本地化

- 图标不再通过 `id → 文件名` 猜测；每个包声明资产根与资源 ID。
- 核心包可以暂时复用 `public/icons/factory`，但必须通过资源清单解析。
- 物品/配方/建筑/科技名称全部 `nameKey` 化；`zh-CN.json` 内容包只放内容 key，UI 文案仍留在应用 locale。
- 缺失翻译回退到 `defaultName`，并在校验报告中给出 warning。

### 5.4 核心规则引用

`campaign.ts`、`achievements.ts`、`market.ts`、`ships.ts` 仍属于核心规则，但大量引用配方/材料 ID。P1 必须增加：

- 启动时扫描这些文件的内容引用，校验 ID 是否存在。
- 市场对无 `economy` 定义的模组物品默认不报价，避免出现 0 价或 NaN。
- 战役/成就只保证核心内容可用；模组内容默认不自动进入核心战役。

## 6. 测试与验收

### 6.1 内容校验

- 所有包通过 schema 校验。
- 重复 ID、缺失依赖、循环依赖、无效概率、缺失图标、缺失本地化 key 均能报错。
- `core` 与 `core + example` 的内容哈希稳定。

### 6.2 行为对照

- 67 条配方在迁移前后产出、耗时、功率、解锁状态一致。
- 默认解锁 6 条配方一致。
- 建筑可跑分类、槽位数量、电力需求一致。
- 旧存档加载后库存、建筑、槽位、科技、任务进度一致。
- `pnpm run smoke:factory-engine`、`smoke:factory`、`smoke:factory-campaign`、`smoke:persistence` 全部通过。

### 6.3 内容包验收

- `example-pack` 新增 `example:ore`、`example:ingot`、`example:smelt` 分类，以及一个使用 `core:crafter` 行为的示例熔炉；三者能在图鉴显示并在示例熔炉运行。
- 禁用 `example-pack` 后旧存档不崩溃，相关物品进入 orphaned。
- 非法包被拒绝，游戏仍能以 `core` 启动。

### 6.4 联机与存档

- 客户端/服务端内容哈希一致可进入；不一致拒绝并提示。
- 服务端重启后从 `data/` 加载同一组内容包。
- 旧 `STATE_VERSION` 存档迁移成功；新存档可回读。

### 6.5 性能

- 内容加载与索引构建只在启动/切会话发生，不进入 tick。
- 67 条核心配方的 tick 性能回归不超过 10%。
- 1000 条配方、200 个物品的合成负载下，查询仍为 O(1) 映射，不做每 tick 全表扫描。

## 7. 风险与回滚

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 一次性替换 45 个 UI import | 大面积编译失败 | `ContentProvider` + `compat` 适配器分批迁移 |
| 引擎签名改动扩散 | 单机/服务端同时受影响 | 先加可选 `content` 参数，再逐文件改为必填 |
| 旧存档 ID 不兼容 | 玩家进度损坏 | 双向别名、迁移函数、旧存档 fixture |
| 内容包校验过严 | 现有核心数据无法通过 | 先迁移 `core`，再逐步收紧 schema |
| 联机内容不一致 | 房间无法进入/不同步 | 握手哈希、服务端权威、明确错误 |
| 性能回退 | tick 变慢 | 索引预构建、基准测试、禁止 tick 内全表扫描 |

回滚策略：

- 保留 `content.compat` 旧导出直到 P1 验收。
- 用构建开关 `VITE_CONTENT_RUNTIME=legacy|next` 双读；默认 `next`，出问题可切回 `legacy`。
- 每个内容域独立迁移，可单独回滚。

## 8. 阶段一退出标准

- [x] `core` 包通过公共 loader 加载，且是唯一内容来源。
- [x] `src/logic`、`src/components` 无直接 `@/config/factory` import。
- [x] 67 条配方、63 种材料、23 座建筑、44 项科技、10 个分类与迁移前行为一致。
- [x] `example-pack` 新增物品/配方可在 UI 与引擎中工作。
- [x] 非法包有结构化错误，不崩溃。
- [x] 旧单机存档、旧服务端存档可加载。
- [x] 新旧内容哈希、联机握手、内容不匹配拒绝均验证通过。
- [x] `pnpm run typecheck`、`pnpm run build`、`pnpm test` 通过。
- [x] 性能回归不超过基线 10%。
- [x] `doc/DESIGN_FACTORY.md` 与 `doc/配方清单.md` 的内容来源说明已更新。

完成以上标准后，才进入 `doc/MOD_PLUGIN_PHASE2.md` 的正式实现。

## 9. 实施记录（2026-12-05）

### 9.1 实际落地

| 模块 | 文件 | 说明 |
| --- | --- | --- |
| 内容契约 | `src/content/schema.ts` | `ContentPackBundle`、`ContentPatch`、`assets.urls` |
| 运行时 | `src/content/runtime.ts` | `loadContent`、`ContentIndex`、拓扑排序、补丁、引用校验、稳定哈希 |
| 活动快照 | `src/content/active.ts` | `setActiveContent` / `getActiveContent` / `contentMetaOf` |
| 旧 TS 配置兼容层 | `src/config/legacyGameConfig.ts` | 显式命名为 legacy：balance/campaign/ships 等尚未迁入内容包的代码常量 |
| 兼容代理 | `src/content/compat.ts`、`src/config/factory/*` | 旧导出名保留，但动态读取活动快照 |
| Vue 注入 | `src/content/vue.ts`、`src/main.ts` | 启动时装配并通过 `provideContent` 注入 |
| 浏览器加载器 | `src/content/loaderBrowser.ts` | `.json` / `.zip`、IndexedDB、启停、删除、Blob 图标、导入前联合校验 |
| Node 加载器 | `server/contentNode.ts` | `mods/` 或 `CONTENT_DIR` 扫描、路径越界保护 |
| 官方内容 | `src/content/packs/core/*.json` | core 2.0.0，唯一数据源 |
| 示例包 | `mods/example/` | 分类/物品/配方/建筑/本地化 |
| 打包产物 | `public/content-packs/example-pack.zip` | `pnpm content:pack` 生成 |
| 内容 CLI | `scripts/content-cli.ts` | `validate` / `hash` / `pack-hashes` / `pack` |
| 内容冒烟 | `scripts/content-pack-smoke.ts` | 数量、哈希、zip、补丁、非法引用、示例生产、存档清洗、v1 迁移 |
| 设置界面 | `src/components/settings/pages/ModsPage.vue` | 导入、启停、删除、哈希显示 |
| 单机存档 | `src/services/gamePersistence.ts` | 外层 `{version, content, data}`，兼容裸加密字符串 |
| 存档清洗 | `src/content/saveCompat.ts` | 未知材料进 `orphaned`，未知配方槽位清空，未知建筑/科技移除 |
| 联机协议 | `src/core/protocol.ts`、`src/net/onlineClient.ts` | v8，握手携带 SHA-256 内容哈希、`hashAlgorithm` 与包清单 |
| 服务端 | `server/app.ts`、`server/state.ts`、`server/main.ts` | 哈希校验、welcome 内容清单、`STATE_VERSION=2` 与 v1 迁移 |

### 9.2 关键口径

- 内容哈希：稳定 JSON（键排序）+ SHA-256（64 位十六进制）；包含包清单、内容与资源文件清单。
- core 基线：63 种材料、67 条配方、23 座建筑、44 项科技、10 个分类；core-only 哈希 `3c3b3ba18c0ae1081312e529298c08afe16a01aad764fa2675ab83355107a8d7`。
- core + mods 示例（example + example-arc-furnace）：66 个物品、69 条配方、25 座建筑、44 项科技、12 个分类；哈希 `a94b6d10cfdd8c55fb2d80fc0b74f5091c4455b4bc0d45309bffc9f8966eff72`。
- 建筑行为白名单：`core:crafter`、`core:miner`、`core:extractor`、`core:power`、`core:lab`、
  `core:logistics`、`core:defense`、`core:silo`、`core:vent`。
- 服务端 `mods/` 加载失败会拒绝启动；浏览器装配失败会回退 core，避免游戏无法进入。
- 浏览器导入同 ID 包视为更新，先移除旧副本再联合校验，避免重复 ID。

### 9.3 内容包硬化（B5）

- **装配隔离**：`createContentIndex` 先深拷贝所有内容包，补丁只作用于克隆；安装失败或取消不会污染模块级 core。
- **版本校验**：`dependencies.version` 与 `manifest.gameVersion` 统一使用 `satisfiesVersion`；缺失依赖、版本不满足、游戏版本不满足都会返回可读错误。
- **哈希 allowlist**：服务端 `FACTORY_CONTENT_ALLOWLIST=id@version#sha256,...`（或 JSON 数组）；非空时未列出、版本或哈希不符的包直接拒绝。用 `pnpm content:pack-hashes` 生成条目。
- **资源限制**：`http(s)` 外部资源默认拒绝，只有 `FACTORY_CONTENT_ALLOWED_ASSETS` 中的前缀可放行；包内相对路径、`blob:`、`data:` 不受影响。
- **回归覆盖**：`pnpm smoke:content-hardening` 覆盖补丁污染、缺失目标、版本校验、外部资源、allowlist 与重复装配。
- 存档未知材料按 `material:<id>` 存入 `orphaned`；未知配方槽位清空；未知建筑/科技移除。
- 服务端内容不一致会返回 `content mismatch` 并列出缺失/多余包，然后关闭连接。

### 9.3 已执行验证

```text
pnpm run typecheck
pnpm run build
pnpm run build:node-server
pnpm run smoke:content
pnpm run smoke:factory
pnpm run smoke:factory-engine
pnpm run smoke:server
pnpm run smoke:persistence
pnpm run smoke:factory-dependency
pnpm content:validate
pnpm content:pack
```

性能对照（`scripts/perf-audit.ts`，900 实体 / 2412 槽位，基线 `b8f7c43` 与当前工作区各跑一次）：

| 场景 | 基线 | 当前 | 变化 |
| --- | ---: | ---: | ---: |
| `tickFactory` 普通对象 | 4.032 ms | 4.141 ms | +2.7% |
| `tickFactory` Vue reactive | 29.547 ms | 28.100 ms | -4.9% |
| `tickFactoryAccount` Vue reactive | 83.730 ms | 81.001 ms | -3.3% |
| 流体线 `tickFactory` 普通对象 | 4.537 ms | 4.683 ms | +3.2% |

最大回退 +3.2%，在 10% 预算内；单次采样存在噪声，后续可用多轮中位数继续跟踪。

### 9.4 已知限制

- `MaterialId`、`BuildingId` 等编译期联合类型仍为封闭集合；运行时已接受任意字符串 ID，
  彻底开放需要单独一轮类型重构。
- 内容包变更后需重新载入页面/重启服务端，不支持热更新。
- 浏览器与服务端需要各自安装同一组内容包；服务端只下发清单和哈希，不自动推送包文件。
- 本阶段未做独立的 tick 性能基准，只在既有 smoke 中验证功能正确性。
- `src/config/factory/*` 作为兼容适配器保留，尚不能直接删除；下一阶段可评估移除。
