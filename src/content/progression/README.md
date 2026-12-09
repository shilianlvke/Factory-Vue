# progression 进度内容

这是任务、章节与成就的**唯一数据源**。运行时直接导入这些 JSON，不再从 TS 常量生成，
也不会在服务端首次启动时生成 `baseline/builtin-<hash>.json` 或 `published.json`。

## 文件

| 文件 | 内容 |
| --- | --- |
| `manifest.json` | schemaVersion、奖励放大系数、创建/更新时间 |
| `chapters.json` | 章节元数据：编号、名称、顺序、启用 |
| `quests/*.json` | 任务文件，按章节拆分；当前基线 132 条。目录自动发现，新增文件不需要改 TS |
| `achievements.json` | 成就定义，含数据驱动规则 |

## 增删改

- **新增任务**：在对应 `quests/chapter-X.json` 追加，或新建 `quests/<任意名>.json`；构建时会自动发现。
- **新增章节**：新建 `quests/chapter-8.json`，同时在 `chapters.json` 增加 `{ "number": 8, "name": "…", "order": 8 }`；不需要改 TS。
- **删除任务/章节**：删除对应条目或文件；整章删除时同步删掉 `chapters.json` 的条目。
- 任务里的 `chapter` 必须存在于 `chapters.json`，否则会被忽略。
- 改完运行 `pnpm smoke:progression-content`。

## 约定

- `id` 是稳定标识，发布后不可修改；后台新增任务使用 `admin-` 前缀。
- 每条任务/成就都必须显式写 `order`，不再依赖数组位置或 id 后缀。
- `reward` 存**最终生效值**；`manifest.rewardScale` 只记录来源，运行时不会二次放大。
- 成就的 `rule` 只能使用已注册的六类规则：`stat` / `counter` / `flag` / `collection` / `predicate` / `builtin`。
- `calculator`、`bankrupt` 这类 evaluator 的算法仍在代码里，JSON 只保存参数。

## 运行时与后台

- 单机：`src/logic/progression/runtime.ts` 直接使用这里的 JSON 构建内置 Catalog。
- 联机：服务端把同一份 Catalog 写入 `welcome.progression`，后台发布后通过 `progression.catalog` 广播。
- 后台编辑写入 `data/progression/draft.json`，发布后写入 `published.json`；这些是**覆盖层**，不会回写本目录。
- 已有 `published.json` 时优先使用它；没有时直接以本目录内容作为已发布版本，不生成文件。

## 校验

修改后运行：

```bash
pnpm smoke:progression-content
pnpm smoke:progression-catalog
pnpm smoke:progression-admin
```

`smoke:progression-content` 会校验章节/任务/成就的结构、id 唯一性、每个条目的显式 `order`、成就规则和 Catalog 引用完整性；不锁死具体数量，方便直接增删条目。
