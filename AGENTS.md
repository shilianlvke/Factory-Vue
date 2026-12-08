# AGENTS.md

面向在本仓库工作的 AI Agent。本文是**规则索引**：每条规则一句话，细节指向权威文档，不在此重复展开。

## 索引

| 主题 | 权威位置 |
| --- | --- |
| 文档规范：目录、命名、标题层级、写作风格、覆盖范围、同步要求、检查项 | [`doc/README.md`](doc/README.md) |
| 环境、依赖与命令 | [`GUIDE_DEVELOPMENT`](doc/guides/GUIDE_DEVELOPMENT.md) · `package.json` |
| 代码分层与模块边界 | [`GUIDE_ARCHITECTURE`](doc/guides/GUIDE_ARCHITECTURE.md) · [`GUIDE_FEATURE_MAP`](doc/guides/GUIDE_FEATURE_MAP.md) |
| 联机协议与账号后台 | [`OPS_MULTIPLAYER`](doc/ops/OPS_MULTIPLAYER.md) · [`OPS_ACCOUNT_ADMIN`](doc/ops/OPS_ACCOUNT_ADMIN.md) |
| 部署与排障 | [`OPS_DEPLOY_DOCKER`](doc/ops/OPS_DEPLOY_DOCKER.md) |
| 内容包与插件 | [`MOD_OVERVIEW`](doc/modding/MOD_OVERVIEW.md) · [`MOD_PLUGIN_SDK`](doc/modding/MOD_PLUGIN_SDK.md) |
| 玩法与数值 | [`DESIGN_FACTORY`](doc/design/DESIGN_FACTORY.md) · [`DESIGN_RECIPES`](doc/design/DESIGN_RECIPES.md) |

## 规则

新增规则时接着编号追加，一条一句，细节放文档。

- **R1** `docs/` 是前端构建产物（vite `outDir`），不是文档目录；文档只在 `doc/`。
- **R2** 不修改构建与测试产物，不提交 `OtherTools/`、`.local/`、`*.ini`、`*.bak`。
- **R3** 不假设 `pnpm` 在 PATH；缺失时用 `node_modules/.bin/*` 或 `node scripts/*.mjs`。
- **R4** 仓库以 LF 存储、CRLF 检出；比较文件内容前先归一化行尾。
- **R5** 文档改名或移动，同批更新全部链接、源码注释路径与 `doc/README.md` 索引。
- **R6** 文档整理只改路径；源码注释只改路径文字，不动代码逻辑。
- **R7** 提交信息用中文，格式 `type(scope): 中文描述`；只提交与本次改动相关的文件。
- **R8** 推送失败如实报告，不静默跳过、不改写历史。
