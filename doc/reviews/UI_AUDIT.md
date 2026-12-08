# AnyGui 视觉规范一致性审计与修复报告

> **状态：审计快照**：结论反映 2026-12-05 的代码与视觉规范；后续改动请以当前代码和 [图标设计规范](../design/icons/ICON_SYSTEM_V2.md) 为准。

> 项目：`Factory-Vue`（分支 `rework-mainpage`）  
> 基准：`D:\ReworkPRG\any-gui` 的 AnyGui 视觉规范与当前 `src/styles/shell/tokens.css`  
> 日期：2026-12-05  
> 范围：全部路由页面、设置分页、登录/联机表单、Shell 浮层、工厂交互态、移动端 390×844  
> 分级：**P0** 系统性/阻断、**P1** 高可见或弱对比、**P2** 一致性与细节

---

## 1. 结论

本轮不是单点改色，而是先修掉了两个会放大所有问题的系统性根因：

1. **主题令牌循环引用**：浅色下 `--accent` / `--accent-soft` / `--primary` 变成无效值，登录页背景声明整条失效、深色下 `--accent` 又变成品牌基色，导致聊天选中行整块亮绿。
2. **焦点环作用域缺失**：聊天、账户菜单、命令面板 Teleport 到 `body` 后，脱离 `.app-desktop :focus-visible`，回落到浏览器默认黄色焦点框。

根因修复后，再逐个处理页面/组件/状态层的硬编码色、低透明度文字、过小字号、移动端科技树缩放和 HUD 遮挡。最终对 8 条路由 × 浅/深、11 个设置分页 × 浅/深、登录校验/协议、聊天/账户/命令面板/Toast/统计弹窗、Select 真正打开态、建筑库、科技详情、工厂 hover/右键/实例面板、390px 移动端主要页面做了 DOM 对比度扫描，**最终全部 `count=0`**。

---

## 2. 审计与验证方法

- **真实主题切换**：通过 Pinia `prefs.saved.theme/draft.theme` 后调用 `prefs.applyAppearance()`，并在每次扫描输出 `document.documentElement.dataset.theme`，避免出现“浅色壳 + 深色组件”的假阳性截图。
- **真实交互**：Select 使用 CDP 鼠标事件打开（`element.click()` 不会触发 Reka 的打开态）；聊天、账户菜单、命令面板、Toast、统计弹窗、建筑库、科技详情、工厂右键菜单、hover tooltip、实例面板均从产品入口进入。
- **对比度口径**：正文 4.5:1；≥18.66px 粗体或 ≥24px 常规大字 3.0:1；合成祖先背景，Canvas 取色；同时检查 `aria-invalid`、`aria-pressed`、禁用态、键盘焦点环。
- **响应式**：390×844 移动端实机页面重新加载验证，避免先桌面加载再改视口导致媒体查询/缩放状态不真实。

### 最终验证结果

| 验证项 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `pnpm check:i18n` | 通过，zh-CN 2158 keys，星系/周目文案齐全 |
| `pnpm build` | 通过，2699 modules，PWA 135 entries，输出 `docs/` |
| 8 条路由 × 浅/深 | 16/16 `count=0` |
| 11 个设置分页 × 浅/深 | 22/22 `count=0` |
| 登录表单/密码错误/URL 错误/隐私 Dialog/协议 AlertDialog × 浅/深 | 全部 `count=0`，错误字段 `aria-invalid=true` |
| 聊天/账户菜单/命令面板/Toast/统计 Dialog × 浅/深 | 全部 `count=0` |
| Select 真正打开态 × 浅/深 | `open=true`，`count=0` |
| 建筑库/科技详情/工厂 hover/右键/实例面板 × 浅/深 | 全部 `count=0` |
| 390px 移动端 overview/tech/market/outpost/chat/settings × 浅/深 | 全部 `count=0`；科技树节点在 0.95 缩放下可读 |

---

## 3. 最容易被遗漏的弱对比项（优先看）

| 位置 | 修复前 | 触发方式 | 处理 |
| --- | --- | --- | --- |
| `AccountMenu.vue` `.acc-meta` | 浅色下昵称/头像说明 **4.32:1** | 打开左下角账户菜单 | 改为 `--text-2`，复扫 0 |
| `TechDetailPanel.vue` 科技序号徽标 | 能源分支浅色下 **4.25:1**（10px/600） | 桌面科技 popover / 移动端详情 Sheet | 序号色改为 `color-mix(branchColor 78%, --text-1)`，复扫 0 |
| `FactoryTechView.vue` 底部分支计数 | 深色 **4.49:1**（10px） | 科技树底部图例 | `--tech-text-faint` 深色 `#6f8098 → #75869e`（约 4.88:1） |
| `SelectTrigger.vue` 下拉箭头 | `opacity-50`，深浅色都偏淡 | 任意 Select 关闭/打开 | 去掉透明度，使用 `--text-2` |
| `DialogContent.vue` / `ScrollableDialogContent.vue` 关闭按钮 | `opacity-70`，浮层右上角易被忽略 | 任意 Dialog | 去掉透明度，`--text-2` + hover `--surface-3` |
| `ChatPanel.vue` 空状态图标 | `text-muted-foreground/50` | 无会话/无联系人 | 改为 `--text-3`，不再叠加透明度 |
| `ChatPanel.vue` 发送/侧栏禁用态 | `opacity: 0.45/0.5` 直接压暗 | 未连接/空输入 | 改用 `--disabled-bg` / `--disabled-ink` / `--text-3` |
| `GalaxyView.vue` 底部图例 | `text-white/55`、硬编码 `bg-blue-400/bg-cyan-300` | 星系页 | 提升到 `/75`、分隔线 `/55`，画布色显式 `#5aa9ff/#67e8f9` |

---

## 4. 问题清单（按文件/组件）

### P0 · 系统性与阻断

| ID | 文件/组件 | 触发场景 | 模式/状态 | 影响范围 | 修复建议与已实施 |
| --- | --- | --- | --- | --- | --- |
| P0-01 | `src/styles/shell/tokens.css`、`tailwind-bridge.css`、`src/style.css`、`src/assets/main.css`、`src/styles/settings.css` | 首次加载、切换浅/深、打开设置、登录页 | 浅色/深色，全局 | `--accent` 与 `--accent-soft` 循环引用；浅色下强调色/主色为空，`HomeView` 背景简写整条失效，登录页透明、壁纸直透、文字发灰；深色下强调色变成品牌基色 | `tailwind-bridge.css` 不再覆盖 `--accent`，只桥接 `--color-accent: var(--accent-soft)` 等 Tailwind 颜色名；`style.css` 的 `@theme inline` 改为 `@theme`；删除 `main.css`/`style.css`/`settings.css` 中重复的 shadcn/warm/深色变量块；`tokens.css` 增加强调色兜底及 `--on-danger`、`--selection-*`、`--disabled-*`、`--info`、`--chart-*` |
| P0-02 | `src/style.css` | 键盘 Tab 进入聊天、账户菜单、命令面板、Dialog | 浅色/深色，`:focus-visible` | Teleport 到 `body` 的浮层回落到浏览器默认黄色焦点框，与 AnyGui 蓝色焦点体系冲突，部分圆角容器还会裁切 | 增加全局 `:where(:focus-visible)` 使用 `--focus` 蓝色 2px 环；`.chat-float/.app-account-menu/.app-palette/.sw-dlg-layer` 内 `outline-offset:-2px`；文本框不显示外环，仅保留错误边框/光标 |
| P0-03 | `src/views/HomeView.vue` | 设置自定义图片/幻灯片壁纸后回到 Home；浅色/深色登录 | 浅色/深色，默认/自定义壁纸 | 品牌标题、说明、登录卡片直接压在深色模糊照片上，浅色下几乎不可读 | 为 `html[data-plugin-bg='image'/'slideshow'] .home-shell` 增加主题化不透明衬底 + `backdrop-filter: blur(18px)`；状态点/协议/在线标识从 `emerald/amber` 改为 `--success/--warn`；主操作按钮文字统一 `--primary-foreground`，禁用态不覆盖 |
| P0-04 | `src/components/chat/ChatPanel.vue` | 打开聊天浮窗，选中银河/频道，深色模式 | 深色，`selected` | `bg-accent` 被解析为品牌基色，整行亮绿色，文字对比弱；浅色下选中行也缺少明确层级 | 选中行改用 `--selection-bg` + 左侧 2px `--accent` 内阴影；文字固定 `--foreground`；hover 用 `--selection-bg-hover`；侧栏/标题栏 hover、激活、禁用分别使用 `--accent-soft`/`--accent-ink`/`--disabled-*` |

### P1 · 高可见与弱对比

| ID | 文件/组件 | 触发场景 | 模式/状态 | 影响范围 | 修复建议与已实施 |
| --- | --- | --- | --- | --- | --- |
| P1-05 | `src/components/shell/AccountMenu.vue` | 打开左下角账户菜单 | 浅色/深色，默认 | `.acc-meta` 浅色 4.32:1，昵称/头像说明偏灰 | 改用 `--text-2`，保留弱层级但不低于 4.5 |
| P1-06 | `src/components/ui/select/SelectTrigger.vue` | 任意 Select | 浅色/深色，关闭/打开 | 箭头 `opacity-50`，在浅色卡片上几乎看不见 | 箭头使用完整 `--text-2`，不再叠加透明度 |
| P1-07 | `src/components/ui/dialog/DialogContent.vue`、`ScrollableDialogContent.vue` | 任意 Dialog / 可滚动 Dialog | 浅色/深色，默认 | 关闭按钮 `opacity-70`；浮层右上角是易漏检区域 | 去掉透明度，`--text-2`；hover 使用 `--surface-3` + `--foreground` |
| P1-08 | `src/components/chat/ChatPanel.vue` | 无会话、无联系人、未连接服务器 | 浅色/深色，空/离线 | 空状态图标 50% 透明度；9px 计数/头像首字母偏小；离线提示用 `amber` 硬编码 | 图标改 `--text-3`；计数/首字母 9→10px；离线提示 `--warn`；玩家/群计数统一 10px |
| P1-09 | `src/components/chat/ChatPanel.vue` | 空输入发送、未连接侧栏按钮 | 浅色/深色，`disabled` | `opacity:0.45/0.5` 使禁用控件本身也难辨认，且与按钮 token 不一致 | 发送按钮 `--disabled-bg/--disabled-ink`；侧栏按钮 `--surface-3 + --text-2` 或 `--text-3`；不再用整体透明度 |
| P1-10 | `src/components/factory/TechDetailPanel.vue` | 点击科技节点、打开 popover 或移动端详情 Sheet | 浅色（尤其能源分支），默认 | 序号徽标直接使用分支色，`#b45309` 在 12% 同色底上仅 4.25:1（10px/600） | 徽标色改为 `color-mix(in oklab, branchColor 78%, var(--text-1))`，保留分支识别但达到正文阈值 |
| P1-11 | `src/views/FactoryTechView.vue` | 390px 手机打开科技页 | 浅色/深色，移动端初始/重置视图 | 原 `fitBoard` 把整棵树压到约 3px，节点文字不可读；重置/自动 fit 还会回到缩略图 | 新增 `MOBILE_MIN_ZOOM=0.34`、`MOBILE_READABLE_ZOOM=0.95`；手机 `fitBoard` 改为 `focusMobileStart()`，优先居中当前研究/可研究节点；`watch(fitZoom)` 在手机不自动重 fit；`focusTech` 手机缩放 0.95；提示文案改“双指缩放 · 拖动浏览 · 点击节点查看详情” |
| P1-12 | `src/views/FactoryTechView.vue` | 科技树平移到下方、打开详情 popover | 浅色/深色，底部 HUD 悬浮 | 左下分支图例、底部搜索/筛选、右下缩放没有实底，节点文字与 HUD 重叠；深色分支计数 4.49:1 | 三块 HUD 增加 `--tech-hud-border` + `--tech-hud-bg` + `backdrop-blur-md` + 内边距；图例说明 9.5→10px、`--tech-text-faint`→`--tech-text-muted`；深色 faint 提到 `#75869e` |
| P1-13 | `src/components/factory/BuildingStatusLayer.vue` | 工厂画布显示建筑状态点，切换主题/强调色 | 浅色/深色，运行/待机/缺料/故障/禁用 | 状态点硬编码 `#10b981/#f59e0b/#f97316/#ef4444/#94a3b8`，不随主题/强调色变化；切主题后 Canvas 不会自动重绘 | 改读 `--success/--warn/--chart-orange/--danger/--text-3`；新增 `MutationObserver` 监听 `data-theme/data-accent/class/style` 并重绘；禁用建筑 alpha 0.45→0.65 |
| P1-14 | `src/components/factory/BuildingTile.vue` | 拖拽建筑、选中/查看等级 | 浅色/深色，drag target/selected/default | 拖拽目标 `outline-amber-500` 与主题警告色不一致；Lv 文本 `opacity-80` 叠加后偏弱 | 拖拽 outline 改 `--warn`；Lv 去掉 `opacity-80`；根字号保留 9px 以适配高密度格子 |
| P1-15 | `src/utils/format.ts` | 资源占用/成本/产出格式化 | 浅色/深色，资源提示 | `text-red-600 dark:text-red-400`、`text-yellow-600...` 与语义色 token 脱节，深色下发暗 | 改为 `text-[var(--danger)]`、`text-[var(--warn)]`，由 tokens 统一保证两套主题对比度 |
| P1-16 | `src/views/GalaxyView.vue` | 星系页底部图例 | 浅色/深色，默认 | `text-white/55` 在亮色画布上过淡；`bg-blue-400/bg-cyan-300` 与画布实际图例色不一致 | 文本 `/75`、分隔线 `/55`；图例点显式 `#5aa9ff/#67e8f9`；保留 Canvas 沉浸感 |
| P1-17 | `src/components/factory/FactoryCampaign.vue` | 战役章节列表，非当前章节 | 浅色/深色，默认 | 整章 `opacity-80` 把标题、正文、奖励一起降对比，非当前章节读起来像禁用 | 移除整章透明度，层级改由背景/边框/当前章节强调表达 |

### P2 · 一致性与细节

| ID | 文件/组件 | 触发场景 | 模式/状态 | 影响范围 | 修复建议与已实施 |
| --- | --- | --- | --- | --- | --- |
| P2-18 | `ChatPanel.vue`、`HomeBriefing.vue`、`HomeView.vue`、`FactoryLaunchView.vue`、`FactoryOutpostView.vue`、`FactoryMarketView.vue`、`FactoryView.vue`、`FactoryMarketOrders.vue`、`FactoryRecipeCatalog.vue`、`BuildLibraryDialog.vue`、`FactoryIcon.vue`、`PlayerRoster.vue` 等 | 密集信息区的小号辅助文字 | 浅色/深色，默认/hover | 大量 9px 标签在 1x 屏和深色下偏小、偏淡 | 可提升项统一 9→10px；`FactoryIcon` fallback 8→9px、`BuildingTile` 根字号与 `TechTreeNode` 等级/`+1` 徽标保留 9px（密集画布排版，当前对比度达标） |
| P2-19 | `src/components/ui/button/index.ts`、`badge/index.ts`、`input/Input.vue`、`label/Label.vue`、`select/SelectItem.vue`、`tabs/TabsTrigger.vue`、`sonner/Sonner.vue`、`checkbox/Checkbox.vue`、`switch/Switch.vue` | 危险操作、禁用、表单校验、Toast 描述 | 浅色/深色，`disabled`/`destructive`/`aria-invalid` | destructive 用 `text-white` 而不是 `--destructive-foreground/--on-danger`；禁用按钮靠 `opacity-50`；Toast 描述只在 `.dark` 下覆盖颜色；Checkbox/Switch 仍用 `opacity-60` | 按钮/徽标 destructive 改语义前景；Button 禁用改 `--disabled-bg/--disabled-ink`；Input 禁用改 `--surface-3/--text-2`；Label/SelectItem/TabsTrigger 禁用改 `--text-3`；Toast 描述统一 `--text-2`；Checkbox/Switch 保留 0.6（原生控件豁免，避免 checked 态被 token 覆盖） |
| P2-20 | `src/style.css` | 任意 popover/tooltip | 浅色/深色，默认 | 遗留 `.popover-content-custom` / `.tooltip-content-custom` 用 `!important` 硬编码两套 oklch 色，覆盖组件 token | 删除硬编码块，统一走 `--popover/--popover-foreground/--border` 与 `--surface-*` |
| P2-21 | `src/components/factory/FactoryIcon.vue`、`FactoryMetric.vue`、`FactoryStatsDialog.vue`、`StatChart.vue`、`ZoneDialog.vue`、`TechTreeLane.vue`、`TechTreeNode.vue` | 图标 fallback、指标卡、统计图、区域弹窗、科技树节点 | 浅色/深色，默认/选中/禁用 | 图标 fallback 8px、图表/指标使用固定色或低透明文字，和外壳语义色不完全一致 | fallback 8→9px；指标/图表改用 `--chart-*`/`--text-*`；节点等级/前置徽标保持 9px 但提高底色/文字 token；`SelectItem` 禁用不再整体压暗 |
| P2-22 | `src/components/galaxy/Galaxy25DMap.vue`、`src/components/guide/GuideOverlay.vue`、`src/components/shell/CommandPalette.vue`、`RightDrawer.vue`、`ToolPanels.vue` | 星系 Canvas 标签、引导遮罩、命令面板、右抽屉、工具面板 | 浅色/深色，默认/hover/选中 | Canvas 文字无法被 DOM 扫描；引导/抽屉使用半透明白字，个别状态依赖背景明度 | 已加深/提亮 `labelMuted/regionMuted/unknown/compassText` 并放大字号；抽屉/面板统一 surface/border/text token；Canvas 仍需像素级复验（见遗留） |

---

## 5. 根因与修复要点

### 5.1 主题令牌循环

修复前存在三套同名变量：

- `main.css` 的 shadcn `:root/.dark`
- `style.css` 的暖色 shadcn 变量
- `tokens.css` 的 AnyGui 语义变量

同时 `tailwind-bridge.css` 写了：

```css
html:root {
  --accent: var(--accent-soft);
}
```

而 `tokens.css` 又写：

```css
--accent-soft: color-mix(in srgb, var(--accent) 13%, transparent);
```

CSS 自定义属性形成循环后，相关属性在计算值阶段变为无效。浅色下桥接层胜出，`--accent`、`--accent-soft`、`--primary` 为空；深色下 `html[data-theme='dark'][data-accent]` specificity 更高，`--accent` 变成品牌基色。

**修复原则：单一来源。** `tokens.css` 负责语义值；`tailwind-bridge.css` 只负责把语义值映射成 Tailwind 颜色名，不再反向覆盖基础 token；`style.css` 只保留 `@theme` 映射、图表色、科技分支色和动画。

### 5.2 焦点环作用域

聊天面板、账户菜单、命令面板、Dialog 通过 Teleport 挂到 `body`，不在 `.app-desktop` 内，因此原来的 `.app-desktop :focus-visible` 不生效，浏览器默认黄色 outline 出现。

**修复：** 在 `style.css` 增加全局 `:where(:focus-visible)`，使用 `--focus`；对紧凑浮层使用负 `outline-offset`，避免圆角/overflow 裁切；输入框保留错误边框而不叠加外环。

---

## 6. 改动文件

共修改 54 个源码/样式文件（不含本报告）：

- 主题与全局样式：`src/styles/shell/tokens.css`、`tailwind-bridge.css`、`shell.css`、`src/style.css`、`src/assets/main.css`、`src/styles/settings.css`
- Shell 与浮层：`AccountMenu.vue`、`CommandPalette.vue`、`RightDrawer.vue`、`ToolPanels.vue`
- 聊天：`ChatPanel.vue`、`PlayerRoster.vue`
- Home / 总览：`HomeView.vue`、`HomeBriefing.vue`、`OverviewView.vue`
- 工厂：`FactoryView.vue`、`FactoryTechView.vue`、`FactoryMarketView.vue`、`FactoryOutpostView.vue`、`FactoryLaunchView.vue`、`FactoryCombatView.vue`、`FactoryCampaign.vue`、`FactoryDiagnostics.vue`、`FactoryAchievements.vue`、`FactoryIcon.vue`、`FactoryMetric.vue`、`FactoryStatsDialog.vue`、`FactoryMarketOrders.vue`、`FactoryRecipeCatalog.vue`、`BuildingTile.vue`、`BuildingStatusLayer.vue`、`BuildLibraryDialog.vue`、`InstancePanel.vue`、`StatChart.vue`、`TechDetailPanel.vue`、`ZoneDialog.vue`、`tech-tree/TechTreeLane.vue`、`tech-tree/TechTreeNode.vue`
- 星系/引导：`GalaxyView.vue`、`Galaxy25DMap.vue`、`GuideOverlay.vue`
- UI 原语：`ui/button/index.ts`、`ui/badge/index.ts`、`ui/input/Input.vue`、`ui/label/Label.vue`、`ui/checkbox/Checkbox.vue`、`ui/switch/Switch.vue`、`ui/tabs/TabsTrigger.vue`、`ui/select/SelectTrigger.vue`、`ui/select/SelectItem.vue`、`ui/dialog/DialogContent.vue`、`ui/dialog/ScrollableDialogContent.vue`、`ui/sonner/Sonner.vue`
- 工具：`src/utils/format.ts`

> 注：`docs/` 是 `vite build` 产物且被 `.gitignore` 忽略；提交只包含源码与本报告。

---

## 7. 遗留风险与建议

1. **原生 `title` tooltip 无法主题化**：仍由浏览器渲染，颜色/圆角/字号不受 CSS 控制。项目内 `Tooltip` 组件目前只被未引用的 `BackToTop` 使用，`BackToTop` 只监听 `window.scroll`，属于不可达代码。建议后续统一替换为项目 Tooltip，或接受原生提示。
2. **Galaxy Canvas 文字**：DOM 对比度扫描无法读取 Canvas 内绘制文字；本轮已加深/提亮并放大，但建议补一个像素级截图回归（固定主题 + 固定分辨率）再确认。
3. **9px 密集排版**：`BuildingTile` 根字号、`FactoryIcon` fallback、`TechTreeNode` 等级/`+1` 徽标保留 9px，属于高密度画布/节点排版；当前对比度达标，不建议继续缩小。
4. **Checkbox/Switch 禁用态**：仍使用 `opacity: 0.6`。原生控件属于 WCAG 对比度豁免项；若后续要求所有控件完全 token 化，可改为 `--disabled-bg/--disabled-border`，但需要额外验证 checked + disabled 的组合。
5. **构建警告**：`Browserslist` 提示 caniuse-lite 数据已 12 个月，非本次改动引入，可按需执行 `npx update-browserslist-db@latest`。

---

## 8. 复现命令

```bash
pnpm typecheck
pnpm check:i18n
pnpm build
```

视觉巡检脚本（本地 workspace，未入库）：

```text
contrast-pages.mjs          # 8 条路由 × 浅/深
contrast-settings.mjs       # 11 个设置分页 × 浅/深
contrast-overlays.mjs       # 聊天/账户/命令面板/Select/Toast/统计弹窗
login-audit.mjs             # 登录表单/校验/隐私/协议
select-open-audit.mjs       # CDP 真实鼠标打开 Select
state-matrix.mjs            # 活跃游戏内状态矩阵
factory-tooltip-audit.mjs   # 工厂 hover tooltip / 右键菜单
instance-panel-check.mjs    # 实例面板
mobile-tech-final-check.mjs # 390px 科技树 0.95 缩放
```
