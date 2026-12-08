# 参与贡献

欢迎提交 Issue 和 Pull Request。提交前请先确认以下约定。

## 提交前

1. 先在本仓库 Issue 中说明问题或方案，避免与现有设计冲突；
2. 涉及联机、安全、存档格式、内容包或插件协议的改动，请同时补充测试与文档；
3. 不要移除许可证链接和必要的版权说明；
4. 不要提交任何商业授权、付费服务或与官方游戏相关的误导性内容。

## 开发流程

```bash
pnpm install
pnpm dev          # 本地开发
pnpm test         # 提交前跑完整测试
pnpm build        # 确认生产构建通过
```

涉及内容包或插件时，额外运行：

```bash
pnpm content:validate
pnpm smoke:content
pnpm smoke:plugin
pnpm smoke:plugin-trust
pnpm smoke:plugin-content
```

详细环境、脚本与测试说明见 [开发与测试](GUIDE_DEVELOPMENT.md)。

## 代码与文档要求

- 游戏写操作必须进入 `src/core/commands.ts`，不要把状态修改散落在视图层；
- 内容数值放在 `src/content/packs/core/*.json`，`src/config/factory/*` 只做适配；
- 新文档放在 `doc/`，使用 `#` 标题 + `##` 章节的层级，并在 [文档索引](../README.md) 中登记；
- 相对链接必须指向真实存在的文件或锚点；
- 不提交 `docs/`、`server-dist/`、`data/`、`scripts/.smoke-out/`、`plugins-src/*/target/` 等构建或测试产物。

## Issue 与 Pull Request

- Bug 反馈：[bug-report.md](../../.github/ISSUE_TEMPLATE/bug-report.md)
- 功能建议：[feature-request.md](../../.github/ISSUE_TEMPLATE/feature-request.md)
- 文档改进：[documentation-improvement.md](../../.github/ISSUE_TEMPLATE/documentation-improvement.md)
- 其他反馈：[feedback-suggestion.md](../../.github/ISSUE_TEMPLATE/feedback-suggestion.md)

PR 请尽量保持单一主题，说明改动范围、验证命令与存档 / 联机兼容性影响。

## 许可

提交代码即表示你同意以本项目的 **CC BY-NC 4.0** 许可发布该贡献。完整条款见 [来源、许可与法律声明](GUIDE_LEGAL.md)。

## 反馈渠道

- GitHub：<https://github.com/shilianlvke/Factory-Vue>
- QQ 交流群：1053031064
