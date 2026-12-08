# AGENTS.md

本文件面向在本仓库工作的 AI Agent。

**文档规范的唯一权威是 [`doc/README.md`](doc/README.md)** —— 完整的命名模板、各分类适用场景、分类判断流程与归档规则都在那里。本文只写 Agent 必须知道的**操作约束、命令与检查项**，不复制规范细节，避免两处描述漂移。

---

## 1. 项目速览

Vue 3 + TypeScript 工厂经营与太空探索游戏，单机走浏览器，联机走 Node 权威服务端。

| 路径 | 职责 | 可改？ |
| --- | --- | --- |
| `src/` | 前端：`core/` 无头世界与协议、`logic/` 规则、`config/` 配置、`views/` 页面、`components/`、`content/` 内容运行时 | 是 |
| `server/` | Node 联机服务端：权威房间、账号、后台、持久化 | 是 |
| `scripts/` | 构建、校验、smoke 与压测脚本 | 是 |
| `mods/`、`plugins-src/` | 内容包与 Rust → WASM 插件源码 | 是 |
| `doc/` | **项目文档**（分 6 个分类子目录，见第 3 节） | 是 |
| `docs/` | **前端构建产物**（`vite.config.ts` 的 `outDir`），已 gitignore | **否** |
| `server-dist/`、`coverage/`、`node_modules/` | 构建与测试产物，已 gitignore | **否** |

> ⚠️ **`docs/` 不是文档目录。** 它是 `pnpm build` 输出的静态站点（已被 gitignore，不会进提交，但改动会在下次构建时被覆盖）。任何"整理文档"的指令都只作用于 `doc/`。

---

## 2. 环境与命令

要求 Node.js **22+**、pnpm **10+**。CI 见 `.github/workflows/ci.yml`。

| 目的 | 命令 |
| --- | --- |
| 类型检查 | `pnpm run typecheck` |
| 文档计数校验 | `pnpm run check:docs` |
| 内容包校验 | `pnpm run content:validate` |
| i18n key 校验 | `pnpm run check:i18n` |
| Lint / 格式 | `pnpm run lint` / `pnpm run format:check` |
| 构建 | `pnpm run build`（= 内容校验 + 类型检查 + 打包到 `docs/`） |
| 全量测试 | `pnpm run test`（类型检查 + 各 smoke） |

### Shell 约定

- 使用宿主提供的 shell 工具执行命令；本仓库命令均为 POSIX 兼容写法，不要用 `cmd.exe` 专有语法。
- **不要假设 `pnpm` 在 PATH 中。** 若 `pnpm: command not found`，直接调用本地二进制或脚本：
  - `./node_modules/.bin/vue-tsc -b`（等价于 `pnpm run typecheck`）
  - `node scripts/check-doc-counts.mjs`（等价于 `pnpm run check:docs`）
- Windows 原生操作（注册表、服务、COM、.NET）用 PowerShell；其余一律用 POSIX shell。
- 路径用正斜杠（`D:/PyPRG/Factory-Vue`），避免转义问题。

### 行尾与 diff

仓库以 **LF** 存储，工作区检出为 **CRLF**（`core.autocrlf`）。比较文件内容时先归一化 `\r\n` → `\n`，否则会把整篇文件误判为全量改动。

### 临时文件

`.local/` 已 gitignore，适合放一次性脚本；用完删除，不要提交。

---

## 3. 文档规范

### 3.1 目录与命名

6 个分类目录，前缀与目录**强绑定**，不一致即为错误：

| 前缀 | 目录 | 模板 |
| --- | --- | --- |
| `GUIDE_` | `doc/guides/` | `GUIDE_<TOPIC>.md` |
| `DESIGN_` | `doc/design/`（含 `galaxy/`、`icons/`） | `DESIGN_[<DOMAIN>_]<TOPIC>[_V<n>].md` |
| `OPS_` | `doc/ops/` | `OPS_<TOPIC>.md` |
| `MOD_` | `doc/modding/` | `MOD_<TOPIC>[_PHASE<n>].md` |
| `REVIEW_` | `doc/reviews/` | `REVIEW_<TOPIC>_<YYYY-MM-DD>.md`（日期必填） |
| `HISTORY_` | `doc/history/` | `HISTORY_<TOPIC>[_PHASE<n>].md` |

- 全大写 UPPER_SNAKE，`_` 分隔，文件名英文、正文中文
- `-` **只允许**出现在 ISO 日期内部
- 豁免：`README.md`、`AGENTS.md`，以及源码目录内的目录说明 `README.md`
- 根目录只保留 `README.md` 与 `AGENTS.md`

### 3.2 标题层级

- 每篇**恰好一个** `#` 标题，语义与文件名一致
- `##` 章节、`###` 子章节，**不跳级**（不出现 `#` 下直接 `####`）
- 文首用 `>` 引用块写状态、基线版本、适用范围与替代关系
- 章内用 `1.` `1.1` 编号时保持连续

### 3.3 写作风格

- 简体中文；术语首次出现给出英文原词，如「内容包（content pack）」
- **结论先行**：先给判断，再给依据
- 对照关系用表格，步骤用有序列表，并列项用无序列表
- 命令放围栏代码块（标注 `bash`）；路径、标识符、字段名用反引号
- 数字必须写口径来源（哪个文件、哪个脚本），不写无法核对的数量
- 不写「我觉得」「大概」「可能」；确实未验证的要显式标注「未验证」
- 不写空壳章节和「待补充」占位
- 不复制其他文档已有的内容，用链接引用

### 3.4 内容覆盖范围

| 分类 | 该写什么 | 不该写什么 |
| --- | --- | --- |
| `GUIDE_` | 当前事实：怎么装、怎么跑、怎么分层、怎么贡献 | 未实现的设计、历史方案 |
| `DESIGN_` | 设计意图、机制、数值标定、视觉规格 | 已落地后的实现细节（指向 `GUIDE_`） |
| `OPS_` | 部署步骤、协议、账号链路、容量基线、分发与商业化边界 | 玩法设计 |
| `MOD_` | 内容包格式、插件 ABI、迁移步骤、阶段边界 | 通用开发流程（指向 `GUIDE_DEVELOPMENT`） |
| `REVIEW_` | 某个时间点的审查结论、证据、整改建议 | 后续回填的结论 |
| `HISTORY_` | 已完成的改造方案、决策理由、实施过程 | 当作现行说明使用 |

`doc/` 不放：构建产物、截图堆、临时笔记、个人草稿。

### 3.5 更新同步要求

改了代码或配置，按下表同步文档，**同一次提交内完成**：

| 改动 | 必须同步 |
| --- | --- |
| 内容包条目增删（`src/content/packs/core/*.json`） | 根 `README.md` 的数量口径（跑 `check:docs` 确认）、`DESIGN_RECIPES`、`DESIGN_FACTORY` |
| 战役任务（`src/config/factory/campaign.ts`） | 根 `README.md` 数量口径、`GUIDE_GAMEPLAY` |
| 协议 / 接口 / 握手字段 | `OPS_MULTIPLAYER`、`OPS_ACCOUNT_ADMIN` |
| `package.json` 脚本增删 | `GUIDE_DEVELOPMENT` 的命令表 |
| 目录或模块边界调整 | `GUIDE_ARCHITECTURE`、`GUIDE_FEATURE_MAP` |
| 插件 ABI、能力、签名策略 | `MOD_PLUGIN_SDK`、`MOD_PLUGIN_MIGRATION` |
| 部署方式、端口、环境变量 | `OPS_DEPLOY_DOCKER`、根 `README.md` 快速开始 |
| 重命名或移动文档 | 全仓库 Markdown 链接与 `<img src>`、源码注释中的 `doc/...` 路径、`doc/README.md` 索引 |

`REVIEW_` 文档**只增不改**：新结论写新文件，不回填旧报告。

### 3.6 示例

**新建一篇运维文档**

1. 判断分类：讲「怎么部署到 Docker」→ `ops/`，前缀 `OPS_`
2. 命名：`doc/ops/OPS_DEPLOY_K8S.md`
3. 文首写状态块：

```md
# Kubernetes 部署

> 状态：**现行** · 基线版本：`v2.0.0`
> 适用：自建 K8s 集群；fnOS 单机部署见 [OPS_DEPLOY_DOCKER.md](./OPS_DEPLOY_DOCKER.md)。
```

4. 在 `doc/README.md` 第 3.4 节的表格中登记

**反面示例**

| 写法 | 问题 | 改法 |
| --- | --- | --- |
| `doc/DEPLOY_K8S.md` | 缺分类前缀，放在错误目录 | `doc/ops/OPS_DEPLOY_K8S.md` |
| `doc/ops/deploy-k8s.md` | 小写 + 短横线 | `OPS_DEPLOY_K8S.md` |
| `doc/reviews/K8S_AUDIT.md` | 评审类缺日期 | `REVIEW_K8S_2026-12-08.md` |
| 正文写「约 60 个配方」 | 数量无口径、易过期 | 「67 条配方（`src/content/packs/core/recipes.json`）」 |

### 3.7 维护前检查项

提交文档改动前逐项确认：

- [ ] 文件名符合 `<CATEGORY>_...`，且前缀与所在目录一致
- [ ] 全大写、无中文、无空格、无连续下划线，`-` 只出现在日期中
- [ ] 已在 `doc/README.md` 索引登记（新增、改名、迁移都要）
- [ ] 全仓库链接断链为 **0**（含 Markdown 链接、`![]` 图片、`<img src>`）
- [ ] 源码注释中的 `doc/...` 路径无残留旧名（仅改注释，不动代码）
- [ ] `node scripts/check-doc-counts.mjs` 通过
- [ ] 涉及源码注释改动时 `./node_modules/.bin/vue-tsc -b` 通过
- [ ] 未改动 `docs/`、`server-dist/`、`coverage/` 等构建产物
- [ ] 历史文档仍能指明「替代它的现行文档」

**断链自检**（在仓库根执行，输出断链清单；已跳过代码块，避免示例被误判）：

```bash
node -e "
const fs=require('fs'),path=require('path');const R=process.cwd();
const FENCE=String.fromCharCode(96,96,96); // 代码围栏，避免与示例自引用冲突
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

---

## 4. 硬性约束

- **不改 `docs/`**：它是构建产物，改动会在下次 `pnpm build` 时被覆盖；要改前端产物请改 `src/` 后重新构建。
- **不提交构建与测试产物**：`docs/`、`server-dist/`、`coverage/`、`scripts/.smoke-out/`、`plugins-src/*/target/`、`data/`。
- **不提交本地第三方工具与临时文件**：`OtherTools/`、`.local/`、`*.ini`、`*.bak`。
- **文档整理只改路径**：重命名或移动文档时，除链接目标与显示文字外不改正文内容。
- **源码注释只改路径文字**：不得借文档整理之名改动代码逻辑、类型或字符串字面量。
- **提交信息用中文**，格式 `type(scope): 中文描述`，如 `docs(galaxy): 补充周目切换说明`；需要时用正文列出改动点与影响面。
- **分批提交保证每批可独立构建**；只提交与本次改动相关的文件，无关脏文件不要顺手带上。
- **推送失败要如实报告**，不静默跳过、不改写历史。

---

## 5. 常见任务入口

| 任务 | 先读 |
| --- | --- |
| 加内容包条目或配方 | [`MOD_OVERVIEW`](doc/modding/MOD_OVERVIEW.md) · [`DESIGN_RECIPES`](doc/design/DESIGN_RECIPES.md) |
| 写 WASM 插件 | [`MOD_PLUGIN_SDK`](doc/modding/MOD_PLUGIN_SDK.md) · [`MOD_PLUGIN_MIGRATION`](doc/modding/MOD_PLUGIN_MIGRATION.md) |
| 改联机协议或服务端 | [`OPS_MULTIPLAYER`](doc/ops/OPS_MULTIPLAYER.md) · [`GUIDE_ARCHITECTURE`](doc/guides/GUIDE_ARCHITECTURE.md) |
| 改账号与后台 | [`OPS_ACCOUNT_ADMIN`](doc/ops/OPS_ACCOUNT_ADMIN.md) |
| 调整玩法数值 | [`DESIGN_FACTORY`](doc/design/DESIGN_FACTORY.md) · [`DESIGN_GALAXY_BALANCE`](doc/design/galaxy/DESIGN_GALAXY_BALANCE.md) |
| 部署与排障 | [`OPS_DEPLOY_DOCKER`](doc/ops/OPS_DEPLOY_DOCKER.md) |
| 新增或整理文档 | [`doc/README.md`](doc/README.md) |
