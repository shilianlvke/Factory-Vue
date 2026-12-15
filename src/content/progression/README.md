# progression 进度内容

这是任务、章节与成就的**唯一数据源**。运行时直接导入这些 JSON，不再从 TS 常量生成，
也不会在服务端首次启动时生成 `baseline/builtin-<hash>.json` 或 `published.json`。

> 编辑前先看两点：
>
> 1. 如果服务器 `data/progression/published.json` 已存在，联机端会优先使用这个覆盖层；只改本目录不会立刻改变线上内容。需要在后台重新发布，或移除覆盖文件。
> 2. 任务/成就的 `id` 是玩家存档里的引用键。发布后不要改已有条目的 `id`；要停用旧内容，后台的“退役”比直接删 JSON 更安全。

# 文件

| 文件 | 内容 |
| --- | --- |
| `manifest.json` | schemaVersion、奖励放大系数、创建/更新时间 |
| `chapters.json` | 章节元数据：编号、名称、顺序、启用 |
| `quests/*.json` | 任务文件，按章节拆分；当前基线 132 条。目录自动发现，新增文件不需要改 TS |
| `achievements.json` | 成就定义，含数据驱动规则 |

# 快速编辑流程

1. **任务**：在对应 `quests/chapter-X.json` 追加对象，或新建 `quests/<任意名>.json`。`chapter` 必须是 `chapters.json` 中已启用的章节号。
2. **成就**：在 `achievements.json` 末尾追加对象；`id`、`order` 不要和已有条目冲突。
3. **新增章节**：新建 `quests/chapter-8.json`，同时在 `chapters.json` 增加 `{ "number": 8, "name": "…", "order": 8 }`。
4. **校验**：改完运行 `pnpm smoke:progression-content`；它会检查结构、ID、顺序、目标/奖励引用和成就规则。
5. **构建/发布**：本地开发重新构建；联机服若存在 `published.json`，还要在后台发布新 Catalog 或删除覆盖文件。
6. **删除**：删除任务对象或整个任务文件；删整章时同步删除 `chapters.json` 的条目。已经发布过的 `id` 不建议直接删，后台“退役”会保留墓碑并避免旧存档/旧引用出问题。

---

# 一、任务（`quests/*.json`）

每个任务文件是一个 JSON 数组，数组元素就是一个任务对象。文件名不影响任务内容，任务归属只看 `chapter` 字段。

## 1. 任务顶层字段

| 字段 | 类型 | 必填 | 默认 | 约束与说明 |
| --- | --- | --- | --- | --- |
| `id` | string | 是 | — | 稳定标识，发布后不要修改。必须匹配 `^[A-Za-z0-9][A-Za-z0-9-]{1,63}$`；不能有空格、下划线、中文。后台新增的任务使用 `admin-` 前缀。 |
| `chapter` | number | 是 | — | 章节号，必须是 `chapters.json` 中存在且 `enabled` 不为 `false` 的 `number`。 |
| `order` | number | 是 | — | 章节内顺序，必须大于 0；同一章节内不能重复。通常写整数，使用小数可插队。 |
| `name` | string | 是 | — | 任务名称，非空，最多 80 个字符。 |
| `desc` | string | 否 | 无 | 任务描述，可为空；最多 300 个字符。后台任务编辑器会保存并展示；当前客户端任务卡不读取该字段。 |
| `enabled` | boolean | 否 | `true` | `false` 时该任务在加载阶段被直接过滤，不会进入 Catalog。 |
| `tags` | string[] | 否 | 无 | 标签数组，每项非空且最多 32 个字符；后台任务编辑器会保存并展示，当前客户端任务卡不读取。 |
| `main` | CampaignGoal | 是 | — | 主目标，结构见下文。 |
| `sub` | CampaignGoal[] | 是 | — | 子目标数组，可以为空 `[]`。主目标和所有子目标必须同时达成，没有“任选其一”的写法。 |
| `reward` | CampaignReward | 是 | — | 任务奖励，字段见下文。 |

以下字段由构建器生成，**不要手写在 JSON 里**：

`source`、`version`、`createdAt`、`updatedAt`、`builtinHash`。它们会由 `buildBuiltinCatalog()` / `normalizeCatalog()` 统一写入；手写也会被覆盖。

## 2. 目标字段 `main` / `sub[]`

每个目标都是一个对象：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `type` | string | 是 | 目标类型，只能取下面 14 种之一。 |
| `target` | string 或 number | 视类型 | 目标主体。材料/建筑/科技/舰船/载荷/波次号；无目标类型可以省略。 |
| `amount` | number | 是 | 阈值，必须大于 0。不同 `type` 的含义见下表。 |

### 2.1 目标类型完整表

| `type` | `target` 取值 | `amount` 含义 | 说明 |
| --- | --- | --- | --- |
| `produce` | 材料 ID | 每秒产量 ≥ amount | 支持固体材料、流体和采掘矿；可写小数，例如 `0.3` 表示 0.3/s。 |
| `building` | 建筑 ID | 建筑实例数 ≥ amount | 例如矿井 ×1。 |
| `buildingLevel` | 建筑 ID | 该建筑合计等级 ≥ amount | 例如电炉总等级 ≥ 8。 |
| `buildingTotal` | 省略 | 全星球建筑实例总数 ≥ amount | `target` 写了也会被忽略。 |
| `material` | 材料 ID | 持有量 ≥ amount | 流体材料会读 `factory.fluids`，固体材料读 `factory.stock`。 |
| `payload` | 载荷 ID | 持有数量 ≥ amount | 载荷 ID 见 2.2。 |
| `ship` | 舰船中文名 | 持有数量 ≥ amount | 舰船名必须与 `SHIP_NAMES` 完全一致，见 2.3。 |
| `research` | 科技 ID | 已完成该科技 | `amount` 必须写正数，但运行时只判断科技是否完成；建议固定写 `1`。 |
| `wave` | 波次号 | 该波累计通关次数 ≥ amount | `target` 必须是 1–999 的正整数；`amount` 通常写 1，写 2 表示同一波通关两次。 |
| `outpost` | 省略 | 前哨数量 ≥ amount | `target` 写了也会被忽略。 |
| `routeCapacity` | 省略 | 全部前哨航线合计运力 ≥ amount | `target` 写了也会被忽略。 |
| `cycle` | 省略 | 当前周目 ≥ amount | `target` 写了也会被忽略。 |
| `launch` | 省略 | 累计火箭发射次数 ≥ amount | `target` 写了也会被忽略。 |
| `powerMachine` | 只能是 `steamEngine` 或 `steamTurbine` | 已安装的该发电机械数量 ≥ amount | 其他发电机 ID 会被校验拒绝。 |

### 2.2 载荷 ID（固定 5 种）

`seedPod`、`dataCore`、`industrialSeed`、`cargoPod`、`starChart`。

### 2.3 舰船名（必须完全一致）

`轻型战斗机`、`重型战斗机`、`巡洋舰`、`战列舰`、`战列巡洋舰`、`轰炸机`、`驱逐舰`、`小型货船`、`大型货船`、`殖民船`、`回收船`、`间谍卫星`、`太阳能卫星`、`暗物质采集船`、`死星`。

### 2.4 材料 / 建筑 / 科技 / 配方 ID 从哪里查

这些 ID 不在本目录维护，来自当前启用内容包，通常看：

- `src/content/packs/core/items.json`：材料 ID，例如 `ironPlate`、`coal`
- `src/content/packs/core/buildings.json`：建筑 ID，例如 `mine`、`stoneFurnace`
- `src/content/packs/core/techs.json`：科技 ID，例如 `power`
- `src/content/packs/core/recipes.json`：配方 ID，例如 `ironPlate`、`steel`

**必须写 ID，不要写游戏内中文名**。例如“铁板”要写 `ironPlate`，而不是 `铁板`。如果使用第三方内容包，以对应内容包的 ID 为准；校验器会用启用内容包检查 `target` 和奖励引用。

## 3. 奖励字段 `reward`

`reward` 是一个对象，所有字段都可选；奖励数量必须是正数。推荐至少给一项，否则任务完成没有实际收益。

| 字段 | 类型 / 可选项 | 说明 |
| --- | --- | --- |
| `materials` | `{ 材料ID: 数量 }` | 直接增加材料库存，例如 `{ "ironPlate": 100 }`。当前实现统一写入 `factory.stock`；如果要奖励流体材料，请先确认运行时是否需要写入 `factory.fluids`。 |
| `payloads` | `{ 载荷ID: 数量 }` | 可选载荷：`seedPod`、`dataCore`、`industrialSeed`、`cargoPod`、`starChart`。 |
| `equipment` | `{ 装备ID: 数量 }` | 可选装备：`personalSolar`、`personalBattery`、`exoskeleton`、`personalRobot`、`portableReactor`。当前校验器不对该 map 的 key 做存在性检查，写错不会报错，但不会发到正确物品。 |
| `ships` | `{ 舰船名: 数量 }` | 舰船名必须与 2.3 完全一致。 |
| `darkMatter` | number | 暗物质数量，跨周目保留。 |
| `buildings` | `{ 建筑ID: 整数数量 }` | 追加建筑实例；达到实例上限时该条可能被跳过。 |
| `buildingLevels` | `{ 建筑ID: 整数等级 }` | 免费提升建筑总等级；达到等级上限时该条可能被跳过；没有对应建筑时也可能不生效。 |
| `unlockRecipes` | `string[]` | 解锁配方 ID 数组，例如 `["steel"]`；已解锁的配方不会重复生效。 |
| `recipeBonus` | `{ 配方ID: 数值 }` | 配方产能加成，`0.1` 表示 +10%；同一配方的多次奖励会累加。 |
| `moduleSlotBonus` | 1–10 的整数 | 全建筑模块槽位 +N。 |
| `suit` | `basic` / `reinforced` / `modular` | 工程服等级；只会升级，不会降级，同级或更低会被跳过。 |

`reward` 存的是**最终生效值**；`manifest.rewardScale` 只记录来源，运行时不二次放大。

## 4. 全字段任务示例

下面这条任务把所有顶层字段、14 种目标类型和所有奖励字段都用上了，**仅用于演示结构**。实际任务不应同时要求这么多目标，建议一条任务只保留 1–3 个核心目标；复制时请删掉不需要的 `sub` 项，并确认 `id`、`chapter`、`order` 不冲突。

```json
{
  "id": "demo-full-fields",
  "chapter": 1,
  "order": 99,
  "name": "全字段演示任务",
  "desc": "这条任务只用于演示字段，不要直接上线。",
  "enabled": true,
  "tags": ["demo", "全字段"],
  "main": {
    "type": "produce",
    "target": "ironPlate",
    "amount": 0.3
  },
  "sub": [
    {
      "type": "building",
      "target": "mine",
      "amount": 1
    },
    {
      "type": "buildingLevel",
      "target": "electricFurnace",
      "amount": 8
    },
    {
      "type": "buildingTotal",
      "amount": 20
    },
    {
      "type": "material",
      "target": "coal",
      "amount": 300
    },
    {
      "type": "payload",
      "target": "seedPod",
      "amount": 1
    },
    {
      "type": "ship",
      "target": "大型货船",
      "amount": 1
    },
    {
      "type": "research",
      "target": "power",
      "amount": 1
    },
    {
      "type": "wave",
      "target": 3,
      "amount": 1
    },
    {
      "type": "outpost",
      "amount": 1
    },
    {
      "type": "routeCapacity",
      "amount": 1000
    },
    {
      "type": "cycle",
      "amount": 2
    },
    {
      "type": "launch",
      "amount": 1
    },
    {
      "type": "powerMachine",
      "target": "steamEngine",
      "amount": 1
    }
  ],
  "reward": {
    "materials": {
      "ironPlate": 100
    },
    "payloads": {
      "seedPod": 1
    },
    "equipment": {
      "personalSolar": 1
    },
    "ships": {
      "大型货船": 1
    },
    "darkMatter": 50,
    "buildings": {
      "stoneFurnace": 1
    },
    "buildingLevels": {
      "mine": 1
    },
    "unlockRecipes": ["steel"],
    "recipeBonus": {
      "ironPlate": 0.1
    },
    "moduleSlotBonus": 1,
    "suit": "reinforced"
  }
}
```

---

# 二、成就（`achievements.json`）

`achievements.json` 是一个数组，每个元素是一条成就。成就与任务不同：任务按章节线性推进，成就是**独立判定**的，达成规则后自动解锁并立即发放奖励。

## 1. 成就顶层字段

| 字段 | 类型 | 必填 | 默认 | 约束与说明 |
| --- | --- | --- | --- | --- |
| `id` | string | 是 | — | 稳定标识，规则同任务：`^[A-Za-z0-9][A-Za-z0-9-]{1,63}$`；发布后不要改；后台新增使用 `admin-` 前缀。 |
| `name` | string | 是 | — | 成就名称，非空，最多 80 个字符。 |
| `desc` | string | 是 | — | 成就描述，非空，最多 300 个字符；客户端成就卡会展示。 |
| `reward` | CampaignReward | 是 | — | 奖励，字段与任务奖励完全相同，见“任务 / 奖励字段”。 |
| `rule` | AchievementRule | 是 | — | 数据驱动判定规则，只能取六类之一，见下文。原始 JSON 必须显式写出；冒烟校验会拒绝缺少 `rule` 的条目。 |
| `order` | number | 是 | — | 展示顺序，必须是正整数；建议全局唯一。 |
| `hidden` | boolean | 否 | `false` | 预留隐藏标记。当前客户端成就列表没有按它过滤；要真正隐藏请删除条目或使用后台停用。 |

以下字段由构建器生成，**不要手写在原始 JSON 里**：

`enabled`、`source`、`version`、`createdAt`、`updatedAt`、`builtinHash`。注意 `achievements.json` 的条目类型是内置 `BuiltinAchievementDef`；运行时与后台 Catalog 统一使用 `AchievementDef`：

- 内置 JSON 目前没有“停用”字段；要停用内置成就，删除该条目。
- 后台草稿/发布层支持 `enabled`，那是 `data/progression/*.json` 里的另一套 Catalog 数据，不是本文件。

## 2. 成就规则六选一

一条成就只能有一个 `rule`，六种 `kind` 互斥：

| `kind` | 用途 | 必填字段 |
| --- | --- | --- |
| `stat` | 读取累计统计 | `key`、`op`、`value` |
| `counter` | 读取累计计数器 | `key`、`gte` |
| `flag` | 读取一次性布尔标记 | `key`、`value` |
| `collection` | 检查材料收集 | `what`、可选 `min` |
| `predicate` | 读取即时谓词 | `key`、`gte` |
| `builtin` | 交给旧代码的 calculator / bankrupt 判定器 | `evaluator`、`params` |

### 2.1 `stat`：累计统计

```json
{
  "kind": "stat",
  "key": "fullLoadSeconds",
  "op": "gte",
  "value": 600
}
```

`op` 只能是 `gte`（大于等于）或 `eq`（严格相等）。`value` 的类型必须和统计字段匹配：

| `key` | 值类型 | 含义 | 推荐写法 |
| --- | --- | --- | --- |
| `builtMine` | boolean | 建成过矿井 | `op: "eq", value: true` |
| `fullLoadSeconds` | number | 全部生产槽位连续无空转秒数 | `op: "gte", value: 600` |
| `undervoltSeen` | boolean | 经历过满足率 ≤ 20% 的欠压 | `op: "eq", value: true` |
| `powerOut` | boolean | 欠压后已恢复 | `op: "eq", value: true` |
| `zeroLoss` | boolean | 通过精英波且防线未受损 | `op: "eq", value: true` |
| `minimalLaunch` | boolean | 建筑 ≤ 20 时发射火箭 | `op: "eq", value: true` |
| `salvagedWreck` | number | 累计消耗的锈群残骸 | `op: "gte", value: 1000` |
| `rustHpKilled` | number | 累计击杀锈群 HP | `op: "gte", value: 1000000` |
| `bankruptAt` | number | 破产起始世界时间（秒），0 表示未破产 | 不推荐写自定义规则；破产请用 `builtin` |

`eq` 是严格比较：布尔字段必须写布尔值，数字字段必须写数字；`gte` 只对数字有效，给布尔字段写 `gte` 永远不会达成。

### 2.2 `counter`：累计计数器

```json
{
  "kind": "counter",
  "key": "launch.count",
  "gte": 12
}
```

`gte` 必须是正数。允许的 key 只有以下白名单：

| key | 当前运行时状态 | 说明 |
| --- | --- | --- |
| `wave.clear.<波次>` | 已写入 | 例如 `wave.clear.3`，值为该波累计通关次数。 |
| `launch.count` | 已写入 | 累计发射次数。 |
| `outpost.max` | 已写入 | 历史最大前哨数量。 |
| `cycle.max` | 已写入 | 历史最高周目。 |
| `building.built.<建筑ID>` | 白名单允许，但当前未写入 | 正则只接受小写字母、数字、下划线；多数 core 建筑 ID 是驼峰（如 `stoneFurnace`），直接拼接会被校验拒绝。使用前需要先扩展计数器采集逻辑。 |
| `research.completed.<科技ID>` | 白名单允许，但当前未写入 | 同样受小写正则限制；当前不能直接依赖它判定科技。 |
| `market.trade.count` | 白名单允许，但当前未写入 | 当前没有运行时计数器；写了会恒为 0。 |

如果希望新增一个“建造过某建筑”“完成某科技”“交易次数”的成就，优先用现有 `stat`（如 `builtMine`）或 `predicate` 规则；其他建筑/科技/交易需要先给运行时补上对应计数器，再在 JSON 使用。

### 2.3 `flag`：一次性标记

```json
{
  "kind": "flag",
  "key": "firstLaunch",
  "value": true
}
```

- `key` 是非空字符串，最多 180 个字符。
- `value` 必须是 `true`，不能写 `false`。
- 当前运行时只会写入 `firstLaunch`（首次发射）；其他 key 需要代码侧写入 `state.achievements.flags` 才会生效。

### 2.4 `collection`：材料收集

```json
{
  "kind": "collection",
  "what": "allMaterials",
  "min": 1
}
```

- `what` 目前只支持 `allMaterials`。
- `min` 可选，必须是正数，默认 `1`。
- 当前运行时只传入“全部 62 种材料各 ≥1”时的 62，否则传 0；因此 `min` 在 1–62 范围内实际都表示“收集齐全部材料”，不能用来做“收集任意 N 种”的渐进成就。

### 2.5 `predicate`：即时谓词

```json
{
  "kind": "predicate",
  "key": "outpostsActive",
  "gte": 5
}
```

- `key` 目前只支持 `outpostsActive`，含义是“有采矿槽位、正在运转的前哨数量”。
- `gte` 必须是正数。

### 2.6 `builtin`：旧代码内置判定器

```json
{
  "kind": "builtin",
  "evaluator": "calculator",
  "params": {
    "ratio": 0.99
  }
}
```

```json
{
  "kind": "builtin",
  "evaluator": "bankrupt",
  "params": {
    "minTotal": 100000,
    "windowSeconds": 3600
  }
}
```

- `evaluator` 只能是 `calculator` 或 `bankrupt`。
- `calculator` 的 `params.ratio` 必须在 0–1 之间（不含 0）。
- `bankrupt` 的 `params.minTotal`、`params.windowSeconds` 必须是正数。
- **重要限制**：这两个 `builtin` 是给现有 `calculator` / `bankrupt` 成就保留的旧判定器桥接。实际判定仍使用旧代码里的固定阈值（calculator 约 99%，bankrupt 总材料 100000 / 3600 秒），修改 `params` 不会改变运行时行为；新增成就请优先用 `stat` / `counter` / `flag` / `collection` / `predicate`。

## 3. 全字段成就示例

下面这条成就把所有顶层字段都用上了；`rule` 只能六选一，这里用 `stat`。奖励字段与任务奖励相同，已经把所有奖励类型写全；实际成就通常只给其中一两项。

```json
{
  "id": "demo-full-achievement",
  "name": "全字段成就示例",
  "desc": "演示成就的所有顶层字段和奖励字段，不要直接上线。",
  "reward": {
    "materials": {
      "ironPlate": 100
    },
    "payloads": {
      "seedPod": 1
    },
    "equipment": {
      "personalSolar": 1
    },
    "ships": {
      "大型货船": 1
    },
    "darkMatter": 50,
    "buildings": {
      "stoneFurnace": 1
    },
    "buildingLevels": {
      "mine": 1
    },
    "unlockRecipes": ["steel"],
    "recipeBonus": {
      "ironPlate": 0.1
    },
    "moduleSlotBonus": 1,
    "suit": "reinforced"
  },
  "rule": {
    "kind": "stat",
    "key": "fullLoadSeconds",
    "op": "gte",
    "value": 600
  },
  "order": 99,
  "hidden": false
}
```

## 4. 六类规则速查

以下片段可以直接替换上面示例的 `rule` 字段：

```json
{ "kind": "stat", "key": "builtMine", "op": "eq", "value": true }
```

```json
{ "kind": "counter", "key": "launch.count", "gte": 12 }
```

```json
{ "kind": "flag", "key": "firstLaunch", "value": true }
```

```json
{ "kind": "collection", "what": "allMaterials", "min": 1 }
```

```json
{ "kind": "predicate", "key": "outpostsActive", "gte": 5 }
```

```json
{ "kind": "builtin", "evaluator": "calculator", "params": { "ratio": 0.99 } }
```

```json
{ "kind": "builtin", "evaluator": "bankrupt", "params": { "minTotal": 100000, "windowSeconds": 3600 } }
```

---

# 三、章节（`chapters.json`）

`chapters.json` 是数组，每个条目定义一个章节：

| 字段 | 类型 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `number` | number | 是 | — | 章节号，正整数且唯一；任务 `chapter` 必须引用这里存在的编号。 |
| `name` | string | 是 | — | 章节名称，非空，最多 40 个字符。 |
| `order` | number | 是 | — | 展示/排序顺序，数字越小越靠前；建议章节号与顺序一致。 |
| `enabled` | boolean | 否 | `true` | `false` 时整章及其任务都不会进入 Catalog。 |

新增章节时，`number`、`order` 和任务文件里的 `chapter` 要一起改；只加 `quests/chapter-8.json` 而不登记 `chapters.json`，任务会被忽略。

# 四、manifest（`manifest.json`）

| 字段 | 类型 | 要求 | 说明 |
| --- | --- | --- | --- |
| `schemaVersion` | number | 必须为 `1` | 进度内容 schema 版本。 |
| `name` | string | 非空 | 内容集名称。 |
| `version` | number | 正整数 | 内容版本号，用于记录。 |
| `rewardScale` | number | 大于 0 | 只记录源配置倍率；JSON 里的 `reward` 已经是最终值，运行时不二次放大。 |
| `createdAt` | string | ISO 时间 | 创建时间。 |
| `updatedAt` | string | ISO 时间 | 最近更新时间。 |

---

# 五、校验与常见错误

修改后运行：

```bash
pnpm smoke:progression-content
pnpm smoke:progression-catalog
pnpm smoke:progression-admin
```

`smoke:progression-content` 会校验章节/任务/成就的结构、id 唯一性、每个条目的显式 `order`、章节引用、目标/奖励引用、成就规则和 Catalog 引用完整性；不锁死具体数量，方便直接增删条目。

常见校验错误：

| 错误码 | 原因 | 修法 |
| --- | --- | --- |
| `goal_type_unknown` | `type` 不在 14 种目标类型里 | 改成 2.1 目标类型表中的拼写。 |
| `goal_target_unknown` | 材料/建筑/科技/载荷/舰船 ID 不存在 | 从核心内容包查 ID；不要写中文名。 |
| `goal_wave_invalid` | `wave.target` 不是 1–999 的整数 | 改成正整数波次号。 |
| `goal_power_unknown` | `powerMachine.target` 不是 `steamEngine` / `steamTurbine` | 改用这两个 ID。 |
| `quest_chapter_unknown` | `chapter` 不存在或章节未启用 | 在 `chapters.json` 补登记/启用。 |
| `quest_order_duplicate` | 同一章节内 `order` 重复 | 改成唯一顺序。 |
| `reward_target_unknown` | 奖励 map 的 key 不是已知材料/建筑/舰船/配方等 | 用内容包 ID；装备 map 当前不校验 key，写错不会报错但不会发对物品。 |
| `reward_module_slot_invalid` | `moduleSlotBonus` 不在 1–10 | 改成 1–10 的整数。 |
| `reward_suit_invalid` | `suit` 不是三档之一 | 写 `basic` / `reinforced` / `modular`。 |
| `rule_key_unknown` | 成就规则 key 不在白名单 | 对照 `stat` / `counter` / `predicate` 表。 |
| `rule_threshold_invalid` | `gte` / `min` 不是正数 | 改成大于 0 的数字。 |
| `rule_param_out_of_range` | calculator 的 `ratio` 或 bankrupt 参数越界 | 按 2.6 的范围修正。 |
| `achievement_order_invalid` | 成就 `order` 不是正整数 | 改成正整数。 |
| `quest_id_invalid` / `achievement_id_invalid` | ID 含空格、下划线、中文或长度不对 | 改成字母数字加连字符的稳定 ID。 |

# 六、约定与注意事项

- `id` 是稳定标识，发布后不可修改；后台新增任务/成就使用 `admin-` 前缀。
- 每条任务/成就都必须显式写 `order`，不再依赖数组位置或 id 后缀。
- 任务 `order` 必须在章节内唯一；成就 `order` 建议全局唯一。
- `reward` 存**最终生效值**；`manifest.rewardScale` 只记录来源，运行时不会二次放大。
- 成就的 `rule` 只能使用已注册的六类规则：`stat` / `counter` / `flag` / `collection` / `predicate` / `builtin`。
- `calculator`、`bankrupt` 这类 evaluator 的算法仍在代码里，JSON 只保存参数；当前参数不会覆盖旧判定器的固定阈值。
- 本目录是内置内容；后台发布过的 `published.json` 优先级更高，编辑本目录后需要重新发布或移除覆盖层才会影响联机端。

# 七、运行时与后台

- 单机：`src/logic/progression/runtime.ts` 直接使用这里的 JSON 构建内置 Catalog。
- 联机：服务端把同一份 Catalog 写入 `welcome.progression`，后台发布后通过 `progression.catalog` 广播。
- 后台编辑写入 `data/progression/draft.json`，发布后写入 `published.json`；这些是**覆盖层**，不会回写本目录。
- 已有 `published.json` 时优先使用它；没有时直接以本目录内容作为已发布版本，不生成文件。
