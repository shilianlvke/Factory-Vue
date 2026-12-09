# core 内容包

这是官方内容（物品、配方、建筑、科技）的唯一数据源。`src/config/factory/*` 现在只是读取活动 `ContentIndex` 的兼容适配器，
不再保存物品、配方、建筑、科技的数值。

> 任务、章节与成就不在本包内，也不参与内容包 schema / 模组 patch；它们见 `src/content/progression/`。

## 内容

| 文件 | 内容 |
| --- | --- |
| `pack.json` | 包清单，版本 2.0.0，schemaVersion 1 |
| `categories.json` | 10 个配方分类 |
| `items.json` | 材料、流体、载荷、装备、工程服 |
| `recipes.json` | 67 条配方，统一产物数组与概率 |
| `buildings.json` | 23 座建筑，使用 `behavior` 行为原型 |
| `techs.json` | 44 项科技 |
| `locales/zh-CN.json` | 内容名称与描述 |
| `assets.json` | 图标资源清单；文件仍由 `public/icons/factory/` 提供 |

当前基线数量：63 种材料、67 条配方、23 座建筑、44 项科技、10 个分类。

## 约定

- 配方解锁以 `Recipe.unlock` 为唯一来源；科技页通过反查索引展示解锁配方。
- 旧 ID（如 `ironPlate`）在运行时映射到 `core:ironPlate`；存档写入仍以旧 ID 兼容现有逻辑。
- `patches` 使用稳定 ID 定位，不支持数组下标。
- 修改后运行 `pnpm content:validate`，再跑 `pnpm smoke:content`。
- 内容层不得 import Vue、Pinia、DOM 或 Node API；校验与装配在浏览器和 Node 共用同一条管线。

不要再新增一次性导出脚本；`src/content/packs/core/*.json` 就是源文件。
