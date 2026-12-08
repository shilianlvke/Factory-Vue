# 文档索引与命名规范

> 最后同步：2026-12-08 · 基线版本：`v2.0.0` · 文档总数：39 篇 Markdown（含本索引）+ 1 个 HTML 总览页 + 1 张总览图

本文分两部分：**前半部分是命名与归档规范**（新增、改名、迁移文档时必读），**后半部分是现行文档索引**。

---

# 一、命名规范

## 1.1 总则

| 维度 | 规则 |
| --- | --- |
| 字符集 | 仅 `A-Z`、`0-9`、`_`，以及日期中的 `-` |
| 大小写 | 全大写（UPPER_SNAKE_CASE），不使用小写或驼峰 |
| 分隔符 | 片段之间统一用下划线 `_`；**唯一例外**是 ISO 日期内部的 `-` |
| 扩展名 | 文档 `.md`；配套页面 `.html`；配套图片沿用原扩展名（`.png` 等） |
| 语言 | 文件名一律英文；文档正文仍用中文 |
| 禁用 | 中文文件名、空格、连续下划线、`.md.md` 之类重复扩展名 |

## 1.2 命名模板

```
<CATEGORY>_<TOPIC>[_<DOMAIN>][_<QUALIFIER>][_<PHASE>|_<VERSION>|_<DATE>]
```

- `CATEGORY`：分类前缀，**必须与所在目录一致**（见 1.3）
- `TOPIC`：1–3 个英文单词描述主题，全大写
- `DOMAIN`：同一分类下成组的领域名，如 `GALAXY`、`PLUGIN`
- `QUALIFIER`：补充限定，如 `OVERVIEW`、`DISTRIBUTION`
- `PHASE` / `VERSION` / `DATE`：三者按需取其一，放在最后

## 1.3 分类前缀与目录对应

前缀与目录**强绑定**：前缀决定目录，目录决定前缀。两者不一致视为命名错误。

| 前缀 | 目录 | 收录内容 |
| --- | --- | --- |
| `GUIDE_` | [`guides/`](guides/) | 入门、架构、开发、贡献、许可等**现行基线**说明 |
| `DESIGN_` | [`design/`](design/) | 玩法、数值、视觉等**设计**说明（含 [`galaxy/`](design/galaxy/)、[`icons/`](design/icons/)） |
| `OPS_` | [`ops/`](ops/) | 联机、账号、部署、容量、分发、商业化等**运行与运营** |
| `MOD_` | [`modding/`](modding/) | 内容包、插件 SDK、迁移与阶段记录 |
| `REVIEW_` | [`reviews/`](reviews/) | **特定时间点**的审查 / 审计 / 评估报告 |
| `HISTORY_` | [`history/`](history/) | **已完成**的改造方案与实施记录 |

> `doc/` 是唯一的文档根目录。仓库根的 `docs/` 是 `pnpm build` 输出到 vite `outDir` 的前端静态站点（已被 gitignore），**不属于文档体系**——不要在其中新增或整理文档，要改内容请改 `src/` 后重新构建。

## 1.4 各分类模板、示例与适用场景

### `GUIDE_` —— 现行基线

- **模板**：`GUIDE_<TOPIC>.md`
- **示例**：[`GUIDE_ARCHITECTURE.md`](guides/GUIDE_ARCHITECTURE.md)、[`GUIDE_GAMEPLAY.md`](guides/GUIDE_GAMEPLAY.md)、[`GUIDE_CONTRIBUTING.md`](guides/GUIDE_CONTRIBUTING.md)
- **适用**：描述"现在是什么样、怎么用"的常青文档，随代码同步更新
- **不加**日期或版本号——它永远代表当前状态

### `DESIGN_` —— 设计与数值

- **模板**：`DESIGN_<TOPIC>.md` 或 `DESIGN_<DOMAIN>_<TOPIC>.md`
- **示例**：[`DESIGN_FACTORY.md`](design/DESIGN_FACTORY.md)、[`DESIGN_GALAXY_MAP.md`](design/galaxy/DESIGN_GALAXY_MAP.md)、[`DESIGN_ICON_SYSTEM_V2.md`](design/icons/DESIGN_ICON_SYSTEM_V2.md)
- **适用**：玩法机制、数值标定、视觉规范、系统设计稿
- **成组时**用领域名做二级前缀（如 5 篇星系设计统一 `DESIGN_GALAXY_*`）
- **有版本迭代时**加 `_V<n>`（如 `DESIGN_ICON_SYSTEM_V2.md`）
- **去掉冗余词**：前缀已含 `DESIGN_`，主题内不再重复 `_DESIGN`、`_SPEC`、`_DETAIL`

### `OPS_` —— 运行与运营

- **模板**：`OPS_<TOPIC>.md`
- **示例**：[`OPS_MULTIPLAYER.md`](ops/OPS_MULTIPLAYER.md)、[`OPS_DEPLOY_DOCKER.md`](ops/OPS_DEPLOY_DOCKER.md)、[`OPS_CAPACITY_BASELINE.md`](ops/OPS_CAPACITY_BASELINE.md)
- **适用**：部署、联机协议、账号与后台、容量基线、模组分发、商业化边界
- 主题内可保留领域词（`MOD_DISTRIBUTION`），但前缀始终是 `OPS_`——**看的是"怎么运营"，不是"属于哪个模块"**

### `MOD_` —— 内容包与插件

- **模板**：`MOD_<TOPIC>.md` 或 `MOD_<TOPIC>_PHASE<n>.md`
- **示例**：[`MOD_OVERVIEW.md`](modding/MOD_OVERVIEW.md)、[`MOD_PLUGIN_SDK.md`](modding/MOD_PLUGIN_SDK.md)、[`MOD_PLUGIN_PHASE3.md`](modding/MOD_PLUGIN_PHASE3.md)
- **适用**：内容包格式、插件 ABI、迁移步骤、阶段实现记录
- `MOD_OVERVIEW.md` 固定为该分类入口文档

### `REVIEW_` —— 时间点审查报告

- **模板**：`REVIEW_<TOPIC>_<YYYY-MM-DD>.md`
- **示例**：[`REVIEW_ARCHITECTURE_2026-12-07.md`](reviews/REVIEW_ARCHITECTURE_2026-12-07.md)、[`REVIEW_UI_2026-12-05.md`](reviews/REVIEW_UI_2026-12-05.md)
- **适用**：代码 / 架构 / 设计 / 性能 / 战略的审查、审计、评估
- **日期必填**，取审查完成日；正文未标注时取该文档首次提交日
- **只增不改**：结论只对当时代码有效，不随后续改动回填
- 不再区分 `_AUDIT` / `_REVIEW` / `_ASSESSMENT` 三种后缀，统一由 `REVIEW_` 前缀承载，细分说明写在标题里

### `HISTORY_` —— 历史改造记录

- **模板**：`HISTORY_<TOPIC>.md` 或 `HISTORY_<TOPIC>_PHASE<n>.md`
- **示例**：[`HISTORY_GALAXY_REDESIGN.md`](history/HISTORY_GALAXY_REDESIGN.md)、[`HISTORY_CONTENT_PACK_PHASE1.md`](history/HISTORY_CONTENT_PACK_PHASE1.md)
- **适用**：已实施完成的改造方案、决策记录与实施过程
- **日期可选**：有阶段号（`_PHASE<n>`）时不必再加日期
- 必须写明**替代它的现行文档**，否则不应留在 `history/`

## 1.5 日期、版本号与阶段号

| 类型 | 格式 | 位置 | 示例 |
| --- | --- | --- | --- |
| 日期 | `YYYY-MM-DD`（ISO 8601） | 文件名最后一段 | `REVIEW_UI_2026-12-05.md` |
| 版本 | `_V<n>`，无前导零 | 紧跟主题 | `DESIGN_ICON_SYSTEM_V2.md` |
| 阶段 | `_PHASE<n>` | 紧跟主题 | `HISTORY_CONTENT_PACK_PHASE1.md` |

- 日期是**唯一允许出现 `-` 的位置**；其余位置一律 `_`
- 不要写成 `2026_12_05`、`20261205`、`2026年12月5日`

## 1.6 豁免文件

以下文件名由外部约定固定，不套用本规范：

- `README.md` —— 目录索引（本文件即 `doc/README.md`）
- `AGENTS.md` —— Agent 工具约定文件
- 源码树内的目录说明：`mods/README.md`、`public/icons/README.md`、`src/content/packs/core/README.md`、`src/assets/planets/README.md`（跟随各自目录，不迁入 `doc/`）

## 1.7 反例对照

| 不推荐 | 问题 | 正确写法 |
| --- | --- | --- |
| `architecture.md` | 小写、无分类前缀 | `GUIDE_ARCHITECTURE.md` |
| `ARCHITECTURE-REVIEW.md` | 用 `-` 作分隔符、无日期 | `REVIEW_ARCHITECTURE_2026-12-07.md` |
| `UI_AUDIT.md` | 无分类前缀、无日期 | `REVIEW_UI_2026-12-05.md` |
| `GALAXY_MAP_DESIGN.md` | 缺分类前缀，且与 `DESIGN_` 语义重复 | `DESIGN_GALAXY_MAP.md` |
| `PLUGIN_SDK.md` | 缺分类前缀 | `MOD_PLUGIN_SDK.md` |
| `REVIEW_UI_2026_12_05.md` | 日期分隔符错误 | `REVIEW_UI_2026-12-05.md` |
| `DESIGN_icon-system-v2.md` | 大小写与分隔符混用 | `DESIGN_ICON_SYSTEM_V2.md` |
| `配方清单.md` | 中文文件名、无分类前缀 | `DESIGN_RECIPES.md` |

---

# 二、新增文档时的操作规则

## 2.1 分类判断

**先判时效性，再判主题。** 按以下顺序问，命中即停：

1. 它记录的是"某个时间点得出的结论"吗？→ `reviews/`，前缀 `REVIEW_`
2. 它记录的是"已经做完的改造"吗？→ `history/`，前缀 `HISTORY_`
3. 它描述"现在怎么跑、怎么用、怎么贡献"吗？→ `guides/`，前缀 `GUIDE_`
4. 它讲"玩法 / 数值 / 视觉怎么设计"吗？→ `design/`，前缀 `DESIGN_`
5. 它讲"部署 / 联机 / 账号 / 容量 / 分发 / 商业化怎么运营"吗？→ `ops/`，前缀 `OPS_`
6. 它讲"内容包与插件怎么写"吗？→ `modding/`，前缀 `MOD_`

判据说明：

- **同一主题可以分属多个分类**。星系设计的现行稿在 `design/galaxy/`，星系改造的旧方案在 `history/`，星系的架构评审在 `reviews/`——按"文档性质"分，不按"业务模块"分。
- **"现行"不是分类，是状态**。`GUIDE_` / `OPS_` / `MOD_` 都是现行文档；状态写在索引表和文首，不写进文件名。
- **拿不准时**：如果它三个月后大概率会被新版本取代 → `design/`；如果它只是描述已经稳定的现状 → `guides/`。

## 2.2 命名

1. 按 2.1 确定分类，取得前缀与目标目录
2. 写主题：1–3 个英文单词，全大写，`_` 连接；成组文档加领域二级前缀（`GALAXY_`、`PLUGIN_`）
3. 按需加限定词：版本 `_V<n>` / 阶段 `_PHASE<n>` / 日期 `_YYYY-MM-DD`
4. 自检清单：
   - [ ] 前缀与所在目录一致
   - [ ] 全大写，无中文、无空格
   - [ ] 分隔符只有 `_`（日期内除外）
   - [ ] 无连续下划线、无重复扩展名
   - [ ] 主题内不重复前缀语义（不出现 `DESIGN_*_DESIGN`）
5. 在本文第三节索引中登记

## 2.3 归档

状态变化时，**移动目录、改前缀、改索引**三件事必须同批完成：

| 场景 | 动作 |
| --- | --- |
| 设计已落地实现 | `design/` → `history/`，前缀改 `HISTORY_`，文首写明替代它的现行文档 |
| 现行文档被新版本取代 | 旧稿进 `history/`；新稿沿用原名或升版本号（`_V2` → `_V3`） |
| 新增审查报告 | 直接进 `reviews/`，带日期；**旧报告不迁移、不回填** |
| 文档失去价值 | 先确认无引用、内容已被现行文档覆盖，再删除；删除单独提交，不与移动混在一起 |
| 拆分类目录 | 新增目录必须同步更新本文 1.3 的映射表 |

## 2.4 引用更新

重命名或移动文档，必须**同批**更新所有引用，不允许留断链。引用分三类：

1. **Markdown 链接与内嵌图片**：行内链接、`![]` 图片语法、内嵌 `<img>` 标签 —— 均为相对路径，按文件新位置重算层级
2. **源码注释中的仓库相对路径**：如 `src/logic/galaxyGen.ts` 注释里的 `doc/design/galaxy/DESIGN_GALAXY_MAP.md` —— 随重命名同步，只改路径文字，不动代码
3. **本索引**：登记路径、"替代文档"列、分类表

提交前必须校验：

- 全仓库 Markdown 链接与 `<img src>` 断链数为 **0**
- `node scripts/check-doc-counts.mjs` 通过（校验根 `README.md` 的数量口径）
- 源码注释引用无残留旧路径

断链自检（仓库根执行，已跳过代码块，示例不会被误判）：

```bash
node -e "
const fs=require('fs'),path=require('path');const R=process.cwd();
const FENCE=String.fromCharCode(96,96,96);
const skip=['node_modules','.git','docs','server-dist','coverage','.local'];
const walk=(d,o=[])=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){if(skip.includes(e.name))continue;
const p=path.join(d,e.name);e.isDirectory()?walk(p,o):(e.name.endsWith('.md')&&o.push(p));}return o};
let bad=0;
for(const f of walk(R)){
const t=fs.readFileSync(f,'utf8').split(FENCE).filter((_,i)=>i%2===0).join('');
const dir=path.dirname(f),ts=[];
for(const m of t.matchAll(/\]\(([^)\s]+)/g))ts.push(m[1]);
for(const m of t.matchAll(/<img[^>]*src=\"([^\"]+)\"/g))ts.push(m[1]);
for(const x of ts){if(/^(https?:|mailto:|#)/i.test(x))continue;const p=x.split('#')[0];if(!p)continue;
if(!fs.existsSync(path.resolve(dir,decodeURI(p)))){bad++;console.log(path.relative(R,f)+' -> '+x)}}}
console.log('断链 '+bad+' 条');"
```

原则：**只改路径，不改被引用文档的内容**。

---

# 三、文档索引

## 3.1 快速入口

| 我想… | 先看 |
| --- | --- |
| 了解游戏玩什么 | [玩法概览](guides/GUIDE_GAMEPLAY.md) |
| 在本地跑起来 | [开发与测试](guides/GUIDE_DEVELOPMENT.md) |
| 部署到飞牛 fnOS | [飞牛 fnOS Docker 部署](ops/OPS_DEPLOY_DOCKER.md) |
| 理解代码怎么分层 | [项目架构](guides/GUIDE_ARCHITECTURE.md) · [功能与代码地图](guides/GUIDE_FEATURE_MAP.md) |
| 写内容包或插件 | [内容包与插件](modding/MOD_OVERVIEW.md) |
| 查配方与数值 | [《星火》规划书](design/DESIGN_FACTORY.md) · [配方清单](design/DESIGN_RECIPES.md) |
| 看最近的架构问题 | [架构与模块化评估报告](reviews/REVIEW_ARCHITECTURE_2026-12-07.md) |
| 参与贡献 | [参与贡献](guides/GUIDE_CONTRIBUTING.md) |
| 确认许可与素材来源 | [来源、许可与法律声明](guides/GUIDE_LEGAL.md) |

## 3.2 `GUIDE_` —— 入门与现行基线

| 文档 | 状态 | 内容 |
| --- | --- | --- |
| [项目 README](../README.md) | 现行 | 项目简介、核心特性、快速开始与文档导航 |
| [玩法概览](guides/GUIDE_GAMEPLAY.md) | 现行 | 核心循环、基地六页签、星门、POI、星系与联机玩法 |
| [开发与测试](guides/GUIDE_DEVELOPMENT.md) | 现行 | 环境要求、安装、构建、脚本、测试与调试 |
| [项目架构](guides/GUIDE_ARCHITECTURE.md) | 现行 | 分层、单机 / 联机链路、内容与插件运行时、目录结构 |
| [功能与代码地图](guides/GUIDE_FEATURE_MAP.md) | 现行 | 功能到入口文件的对照表与快捷键说明 |
| [参与贡献](guides/GUIDE_CONTRIBUTING.md) | 现行 | 提交流程、代码与文档要求、Issue 模板 |
| [来源、许可与法律声明](guides/GUIDE_LEGAL.md) | 现行 | CC BY-NC 4.0、素材、商标、运营与免责声明 |

## 3.3 `DESIGN_` —— 玩法与系统设计

| 文档 | 状态 | 内容 |
| --- | --- | --- |
| [《星火》规划书](design/DESIGN_FACTORY.md) | 设计 | 材料、建筑、配方、运行机制、科技、塔防、战役与数值基线 |
| [配方清单](design/DESIGN_RECIPES.md) | 现行 | 67 条配方的输入、产出、时间、功率与解锁条件 |
| [新手聚焦引导](design/DESIGN_ONBOARDING.md) | 设计（已实现） | 7 屏 Spotlight 引导的交互、文案与触发规则 |
| [图标设计规范 v2](design/icons/DESIGN_ICON_SYSTEM_V2.md) | 设计 | 图标风格、分类、绘制规则与总览图（含 [可视化总览页](design/icons/DESIGN_ICON_SYSTEM_V2.html)） |
| [图标投放说明](../public/icons/README.md) | 现行 | 图标格式、尺寸、命名与 120 个文件清单 |
| [界面视觉体系规范](design/DESIGN_UI_SYSTEM.md) | 现行 | 三层视觉模型、色彩 / 字号 / 间距 / 圆角 / 阴影 / 图标 / 栅格 / 响应式 / 状态令牌表，组件规则、落地约定与评审口径（含第十五章后台控制台层） |
| [后台控制台功能扩展设计](design/DESIGN_ADMIN_CONSOLE.md) | 设计（第一梯队已落地） | 态势感知、配置、存档、账号权限、模组、审计、GM 工具、运维自动化、多实例等 13 个模块的扩展项、适用场景与逐项落地状态 |
| [进度系统模块化设计](design/DESIGN_PROGRESSION.md) | 设计（待实施） | 战役任务、成就、排行榜的模块边界与依赖方向；Catalog / State 模型、同步事实总线、后台可视化全量 CRUD、JSON 落盘与原版自动备份、分阶段落地与迁移风险 |

### 星系设计（`design/galaxy/`）

| 文档 | 状态 | 内容 |
| --- | --- | --- |
| [星图与航线设计](design/galaxy/DESIGN_GALAXY_MAP.md) | 设计 | 自由布局星图、星区、航道与确定性生成 |
| [周目系统设计](design/galaxy/DESIGN_GALAXY_CYCLES.md) | 设计 | 多周目宇宙、共享层与周目切换 |
| [星系玩法与结算](design/galaxy/DESIGN_GALAXY_SYSTEMS.md) | 设计 | 航行、星门争夺、扫描、派系经济与世界事件 |
| [星系数值表](design/galaxy/DESIGN_GALAXY_BALANCE.md) | 设计 | 星系系统的数值标定与配置建议 |
| [星图 UI 交互稿](design/galaxy/DESIGN_GALAXY_UI.md) | 设计 | 2.5D 三级星图的页面结构、交互与视觉规格 |

> 星图相关文档保留了改造期的推导过程；当前实现与最终数值以 `src/config/galaxyConfig.ts`、`src/logic/galaxyGen.ts` 和 [《星火》规划书](design/DESIGN_FACTORY.md) 为准。

## 3.4 `OPS_` —— 联机、部署与运营

| 文档 | 状态 | 内容 |
| --- | --- | --- |
| [联机架构](ops/OPS_MULTIPLAYER.md) | 现行 | 服务端权威世界、协议、可见性、离线结算与持久化 |
| [账号、设备与后台](ops/OPS_ACCOUNT_ADMIN.md) | 现行 | 设备绑定、账号资料、后台管理 API、配置与验收标准 |
| [飞牛 fnOS Docker 部署](ops/OPS_DEPLOY_DOCKER.md) | 现行 | 一键源码部署、镜像导入、环境变量、反代与排障 |
| [容量与负载基线](ops/OPS_CAPACITY_BASELINE.md) | 现行 | C4 压测环境、公开基线与回归阈值（tick P95、存档/读档、CCU） |
| [模组分发、同步与上传](ops/OPS_MOD_DISTRIBUTION.md) | 现行 | C3 清单/下载接口、SHA-256 与 Ed25519 校验、暂存审核与回滚 |
| [商业化前置协调](ops/OPS_COMMERCIAL_ALIGNMENT.md) | 暂缓（DEFERRED） | C6 决策边界、接口清单与依赖图；不含任何支付或计费代码 |

> C3 / C4 / C6 为 [架构评估报告](reviews/REVIEW_ARCHITECTURE_2026-12-07.md) 与 [战略评估报告](reviews/REVIEW_STRATEGY_2026-12-07.md) 派生的落地项。

## 3.5 `MOD_` —— 内容包与插件

| 文档 | 状态 | 内容 |
| --- | --- | --- |
| [内容包与插件](modding/MOD_OVERVIEW.md) | 现行 | 两层模组模型、目录结构、构建命令与安全边界（分类入口） |
| [内容包工作区说明](../mods/README.md) | 现行 | `mods/` 目录格式、`pack.json`、插件 manifest 与示例 |
| [插件 SDK（阶段三）](modding/MOD_PLUGIN_SDK.md) | 现行 | ABI v1、能力、Host imports、声明式 UI、签名与配置 |
| [插件迁移指南](modding/MOD_PLUGIN_MIGRATION.md) | 现行 | 阶段一内容包升级到阶段三插件的步骤与检查清单 |
| [插件阶段三实现记录](modding/MOD_PLUGIN_PHASE3.md) | 现行 | Worker 硬终止、Ed25519 信任、strict / compat 内容策略 |
| [core 内容包说明](../src/content/packs/core/README.md) | 现行 | 官方内容数据源、文件清单与修改约定 |

## 3.6 `REVIEW_` —— 审查与审计报告

| 文档 | 审查日 | 内容 |
| --- | --- | --- |
| [架构与模块化评估报告](reviews/REVIEW_ARCHITECTURE_2026-12-07.md) | 2026-12-07 | 前端 / 后端分层、依赖方向、超大模块与 CI 缺口的评级与整改路线 |
| [四方向战略评估报告](reviews/REVIEW_STRATEGY_2026-12-07.md) | 2026-12-07 | 模组基座、核心玩法、玩家创作、账号授权的成熟度与优先级 |
| [规划书审查报告](reviews/REVIEW_DESIGN_2026-12-02.md) | 2026-12-02 | 对 `DESIGN_FACTORY.md` 的可执行性、数值与结构审查 |
| [视觉规范一致性审计](reviews/REVIEW_UI_2026-12-05.md) | 2026-12-05 | 全路由页面的 AnyGui 视觉规范检查与修复记录 |
| [后期性能审计](reviews/REVIEW_PERFORMANCE_2026-12-05.md) | 2026-12-05 | 900+ 实体场景下的响应式、tick 与联机性能测量 |

> `reviews/` 下的结论反映审查当时代码；后续改动请以当前代码与对应现行文档为准。

## 3.7 `HISTORY_` —— 历史改造记录

| 文档 | 状态 | 替代它的现行文档 |
| --- | --- | --- |
| [星系改造总方案](history/HISTORY_GALAXY_REDESIGN.md) | 历史背景 | [星图与航线设计](design/galaxy/DESIGN_GALAXY_MAP.md) |
| [星系改造前置决策](history/HISTORY_GALAXY_DECISIONS.md) | 历史 | [星图与航线设计](design/galaxy/DESIGN_GALAXY_MAP.md) · [周目系统设计](design/galaxy/DESIGN_GALAXY_CYCLES.md) |
| [阶段一：内容包化改造](history/HISTORY_CONTENT_PACK_PHASE1.md) | 历史（已实施） | [内容包与插件](modding/MOD_OVERVIEW.md) |
| [阶段二：模组插件化改造](history/HISTORY_MOD_PLUGIN_PHASE2.md) | 历史（已完成） | [插件 SDK](modding/MOD_PLUGIN_SDK.md) · [插件阶段三](modding/MOD_PLUGIN_PHASE3.md) |
| [AnyGui 六区布局迁移](history/HISTORY_LAYOUT_MIGRATION_ANYGUI.md) | 历史（已实施） | [项目架构](guides/GUIDE_ARCHITECTURE.md) |

---

# 四、维护约定

1. **按目录归档**：新文档按第二节流程判断分类、命名、归档，并在第三节索引登记；根目录只保留 `README.md` 与 `AGENTS.md`。
2. **标题层级**：每篇文档一个 `#` 标题，章节用 `##`，子章节用 `###`，不跳级。
3. **状态标注**：在文档开头或索引中注明 `现行` / `设计` / `历史` / `审计`；历史文档要写明替代它的现行文档。
4. **链接有效**：相对链接从当前文件所在目录计算；改名或移动时按 2.4 同批更新引用。
5. **数据口径**：材料、配方、建筑、科技数量以 `src/content/packs/core/*.json` 为准；任务数量以 `src/config/factory/campaign.ts` 为准；脚本以 `package.json` 为准。
6. **过期处理**：旧计划、旧路线图和已下线玩法不再作为现行说明；保留时归入 `history/` 并注明状态。`reviews/` 只增不改。
