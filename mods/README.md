# 内容包工作区

`mods/` 下的每个一级子目录是一个数据型内容包，服务端启动时按目录名扫描并加载；
浏览器可在「设置 → 内容包」中导入打包后的 `.zip` 或单文件 `.json`。

阶段一不执行任何第三方 JavaScript、WASM 或原生代码，内容包只能提供数据。

## 目录格式

```text
mods/example/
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
  "id": "example",
  "name": "Example Pack",
  "version": "1.0.0",
  "schemaVersion": 1,
  "gameVersion": ">=2.0.0",
  "dependencies": ["core"],
  "loadAfter": ["core"],
  "content": ["categories.json", "items.json", "recipes.json", "buildings.json", "techs.json"],
  "locales": ["locales/zh-CN.json"],
  "assets": ["assets/icons"]
}
```

- `id` 不能是 `core`；建议使用作者命名空间，如 `author.pack`。
- 新内容 ID 使用 `packId:localId`；模组内引用自己的内容可写短 ID，加载时会补命名空间。
- `dependencies` 中的包必须已安装/启用；`loadAfter` 只影响装配顺序。
- 新增建筑只能复用已注册的 `behavior`：`core:crafter`、`core:miner`、`core:extractor`、
  `core:power`、`core:lab`、`core:logistics`、`core:defense`、`core:silo`、`core:vent`。
- 图标放在 `assets/icons/`，`icon` 写相对该目录的路径；缺失时回退占位图。

## 常用命令

```bash
pnpm content:validate   # 校验 core + mods/ 下所有包
pnpm content:hash       # 输出当前内容哈希与包清单
pnpm content:pack       # 把 mods/example 打包为 public/content-packs/example-pack.zip
pnpm smoke:content      # 内容装配、zip 导入、补丁、非法包、示例生产、旧存档清洗
```

服务端可用 `CONTENT_DIR=/path/to/mods` 指定内容目录；默认读取项目根目录的 `mods/`。
内容包加载失败会拒绝启动，不会带着半套内容进入游戏。

## 示例包

`mods/example` 新增：

- 分类 `example:smelt`
- 物品 `example:ore`、`example:ingot`
- 配方 `example:smeltOre`（2 矿 → 1 锭，2 秒）
- 建筑 `example:furnace`（复用 `core:crafter`，成本 10 铁板）

浏览器导入 `public/content-packs/example-pack.zip` 后刷新页面，即可在配方图鉴中看到示例分类，
并可在示例熔炉中实际生产。
