# 界面视觉体系规范（UI System）

> **状态：现行**：本文描述代码中已经落地的视觉规则，可直接作为实现依据。
> 基线版本：`v2.0.0` · 核对日期：2026-12-08 · 核对范围：`src/views`、`src/components`、`src/styles`、`src/style.css`
> 前序审计：[AnyGui 视觉规范一致性审计](../reviews/REVIEW_UI_2026-12-05.md)（2026-12-05，结论只对当时代码有效）
> 相关文档：[图标设计规范 v2](icons/DESIGN_ICON_SYSTEM_V2.md) · [项目架构](../guides/GUIDE_ARCHITECTURE.md) · [功能与代码地图](../guides/GUIDE_FEATURE_MAP.md)

---

## 一、使用说明

### 1.1 权威来源顺序

出现冲突时，按以下顺序判定"哪个算规范"：

1. `src/styles/shell/tokens.css` —— 语义值的**唯一来源**
2. `src/styles/shell/tailwind-bridge.css` —— 语义值到 Tailwind 颜色名的**单向映射**
3. `src/styles/shell/shell.css` —— 壳层结构、控件与响应式
4. `src/style.css` —— `@theme` 映射、图表色、科技分支色、全局焦点环
5. 页面皮肤 `src/views/OverviewView.css`、`src/views/GalaxyView.css`、`src/styles/settings.css`
6. 组件内 `<style scoped>` 与 Tailwind 工具类

**反向覆盖是被禁止的**：桥接层不得重写 `--accent` 等基础令牌，否则会形成循环引用，让令牌在计算值阶段整体失效。

### 1.2 不适用范围

- `docs/` 是 `vite build` 产物，不属于文档体系，也不参与视觉规范。
- `public/icons/` 下的图标**素材**规范见 [图标设计规范 v2](icons/DESIGN_ICON_SYSTEM_V2.md)，本文只规定**界面内图标的尺寸与配对**。
- 后台控制台（`server/admin`）不参与 Vue 运行时，但仍在同一体系内，规则见[第十五章](#十五后台控制台serveradmin)。

---

## 二、设计原则

以下七条可以从现有代码直接读出来，不是事后总结的口号——每条都对应具体的实现约束。

### P1 · 单一令牌源，禁止硬编码语义色

所有语义色必须来自 `tokens.css`。内容组件通过 `tailwind-bridge.css` 使用 `bg-card` / `text-muted-foreground` / `border-border`，壳层使用 `var(--text-1)` 等原生变量。两套名字指向同一批值。

> 依据：[tokens.css](../../src/styles/shell/tokens.css) 第 1–2 行注释、[tailwind-bridge.css](../../src/styles/shell/tailwind-bridge.css) 第 1–4 行注释。

### P2 · 三层视觉语言，各有归属

界面不是一套皮肤，而是**三层叠加**（见第三章）。层与层之间靠"壳层令牌收敛"衔接，不靠复制样式。

### P3 · 中性优先，强调色只承担"状态"

大面积背景永远是中性表面（`--surface*`）。强调色只出现在：当前项、主操作、进度条、选中指示器、链接。列表选中态甚至刻意改用中性底（`--selection-bg` = 文字色 12%），避免品牌色铺成大色块。

> 依据：tokens.css 第 193–194 行注释"列表选中态：中性底，避免把品牌色当作大面积背景"。

### P4 · 信息密度是产品性格

这是工厂模拟游戏，同屏要读产量、功率、库存、科技、订单。默认正文 **13px**、辅助 **11px**、微标签 **10px**、密集画布 **9px**，控件默认高 **30px**。密度优先于留白，但**不允许用透明度换层级**（见 P5）。

### P5 · 层级靠色阶与字号，不靠 opacity

`--text-1/2/3` 三级文字色已经覆盖层级需求。禁用态用 `--disabled-bg/--disabled-ink`，而不是 `opacity: 0.5`——整体压暗会让禁用控件本身难以辨认，也让对比度不可控。

> 依据：`--disabled-*` 令牌与 Button / Input / Select 的禁用实现。全仓 `opacity-*` 只用于装饰（17 处 `opacity-10`）与 Switch 原生控件豁免（5 处 `opacity-60`）。

### P6 · 主题是三维可配置，不是两套皮肤

`data-theme`（light/dark/auto）× `data-accent`（5 套）× `data-platform`（win/mac）三轴独立；叠加 `data-material`（on/off）、`--win-opacity`、`--win-blur`、`--motion-duration` 四个连续参数。

**推论**：任何新样式必须在这 3×5×2 组合下都成立，不允许出现"只在深色好看"的写法。

> 依据：[prefsStore.ts](../../src/stores/prefsStore.ts) `applyAppearance()`。

### P7 · 动效克制且可关闭

默认时长 **150ms**（`--dur`），缓动 `cubic-bezier(0.2, 0.75, 0.25, 1)`（`--ease`）。装饰性动画（星尘、扫描线、呼吸）只出现在沉浸页，且必须响应 `prefers-reduced-motion` 与 `data-reduced`。

---

## 三、视觉分层模型

这是理解整个界面的关键：仓库里同时存在三套视觉语言，它们不是"没统一"，而是**分工不同**。

| 层 | 载体 | 语言特征 | 令牌来源 | 典型文件 |
| --- | --- | --- | --- | --- |
| **L1 壳层** | 导航轨道、抽屉、标题栏、状态栏、右抽屉、活动日志、工具面板 | 精确像素、5/8px 圆角、11–14px 字号、`--hover` 中性悬停 | `tokens.css` 原生变量 + `.app-*` 类 | `shell.css`、`components/shell/*` |
| **L2 内容** | 基地六个子页、对话框、表单、卡片列表 | Tailwind 工具类 + shadcn 原语，被壳层令牌**收敛** | `tailwind-bridge.css` → `bg-card`/`text-muted-foreground` | `views/Factory*`、`components/factory/*` |
| **L3 沉浸** | 启动台、总览甲板、星图 | 展示级字号、玻璃材质、氛围渐变、装饰动画 | 令牌 + 页面私有变量（`--planet-accent`、`--galaxy-panel-bg`） | `HomeView.vue`、`OverviewView.css`、`GalaxyView.css` |

### 3.1 层间边界规则

- **L1 不进 L2**：内容页不使用壳层的内容皮肤类（`shell.css` 只定义壳层结构，不提供内容排版），L2 一律用 shadcn 原语与 Tailwind 栅格。
- **L2 不改 L1**：内容组件不得覆盖 `.app-rail`、`.app-titlebar` 等结构类。
- **L3 必须自证**：沉浸页允许自建字体阶梯与阴影，但**颜色仍须来自令牌**，且必须提供浅色分支。
- **跨层收敛点**：`shell.css` 的 `.app-main-card [data-slot="card"]` 一段是 L1 收敛 L2 的唯一合法入口——它把 shadcn Card 的 24px 内边距、12px 圆角、`shadow-sm` 压成壳层几何。

### 3.2 判定新组件属于哪层

```
它是否承载导航/窗口框架？        → L1（用 .app-* 与原生令牌）
它是否位于 .app-main-card 内？    → L2（用 shadcn 原语 + 语义工具类）
它是否独占整屏画布？             → L3（自建皮肤，但颜色走令牌）
```

---

## 四、色彩

### 4.1 令牌分层

`tokens.css` 把颜色分成 8 组，组内浅/深各一套。**不要跨组借用**——例如不要用 `--nav-solid` 当卡片底。

| 组 | 令牌 | 用途 |
| --- | --- | --- |
| 窗口 | `--window-solid` | 应用最底层背景 |
| 表面 | `--surface-solid`、`--surface`、`--surface-2`、`--surface-3` | 卡片、面板、内嵌块（4 级由实到透） |
| 导航 | `--nav-solid`、`--rail-solid`、`--chrome-solid`、`--glass-nav` | 抽屉 / 轨道 / 标题栏与状态栏 / 玻璃导航 |
| 文本 | `--text-1`、`--text-2`、`--text-3` | 主 / 次 / 辅助 |
| 描边 | `--line`、`--line-strong` | 常规边框 / 强调边框与浮层边框 |
| 交互底 | `--hover`、`--active`、`--selection-bg`、`--selection-bg-hover` | 悬停 / 按下 / 选中 |
| 状态 | `--success`、`--warn`、`--danger`、`--info`（各带 `-soft`） | 语义反馈 |
| 强调 | `--accent`、`--accent-hover`、`--accent-ink`、`--on-accent`、`--accent-soft`、`--accent-softer` | 品牌与主操作 |

### 4.2 中性表面与文本实测值

| 令牌 | 浅色 | 深色 | 典型用途 |
| --- | --- | --- | --- |
| `--window-solid` | `#f5f7f9` | `#171d25` | `body` / `.app-desktop` 底 |
| `--surface-solid` | `#ffffff` | `#202731` | 右抽屉、对话框、浮层实底 |
| `--surface` | `rgba(255,255,255,.78)` | `rgba(32,39,49,.78)` | 主内容卡、顶部抽屉、活动日志 |
| `--surface-2` | `rgba(246,248,250,.88)` | `rgba(255,255,255,.035)` | 统计块、面板、搜索框、次级卡 |
| `--surface-3` | `rgba(31,41,55,.055)` | `rgba(255,255,255,.065)` | 徽标底、进度槽、键帽、内嵌格 |
| `--nav-solid` | `#edf1f5` | `#141b23` | 导航抽屉 |
| `--rail-solid` | `#e6ebf1` | `#11171f` | 导航轨道 |
| `--chrome-solid` | `#fcfdff` | `#151b24` | 标题栏、状态栏 |
| `--text-1` | `#20252d` | `#edf1f6` | 标题、数值、主文本 |
| `--text-2` | `#525e6d` | `#b3bdc9` | 正文、次级标签 |
| `--text-3` | `#667180` | `#98a4b2` | 说明、单位、时间戳 |
| `--line` | `rgba(28,38,50,.11)` | `rgba(255,255,255,.1)` | 所有 1px 分隔与描边 |
| `--line-strong` | `rgba(28,38,50,.2)` | `rgba(255,255,255,.2)` | 浮层边框、悬停边框 |

### 4.3 状态色

| 语义 | 浅色 | 深色 | `-soft`（浅 / 深） | 用于 |
| --- | --- | --- | --- | --- |
| `--success` | `#1f6f3f` | `#69d493` | 12% / 13% | 运行中、在线、已完成 |
| `--warn` | `#8a5a00` | `#efbf62` | 13% / 13% | 待机、缺料、注意事项 |
| `--danger` | `#b4232f` | `#ff858d` | 10% / 13% | 故障、离线、危险操作 |
| `--info` | `#1f5f9e` | `#8bbcf0` | —— | 提示性信息 |
| `--on-danger` | `#ffffff` | `#2b0d10` | —— | 危险实心底上的文字 |

**规则**：状态色永远"前景色 + 同色 soft 底"成对使用，不单独用状态色做边框（需要边框时用 `color-mix(in srgb, var(--success) 32%, var(--line))`）。

### 4.4 强调色五套

`data-accent` 控制，浅/深各有一套独立取值（深色不是简单提亮，而是降低饱和度并反转前景）：

| 名称 | 浅色 `--accent` | 深色 `--accent` | 深色 `--on-accent` |
| --- | --- | --- | --- |
| `blue`（默认） | `#2f5fc4` | `#9ab6ff` | `#15213b` |
| `teal` | `#0f766e` | `#75d5cb` | `#102c29` |
| `green` | `#287a42` | `#8bd5a0` | `#14301d` |
| `orange` | `#a85108` | `#efba7d` | `#36200c` |
| `pink` | `#a93670` | `#eca0c2` | `#391326` |

派生关系（自动计算，不要手写数值）：

```css
--accent-soft:   color-mix(in srgb, var(--accent) 13%, transparent)  /* 强调底 */
--accent-softer: color-mix(in srgb, var(--accent) 7%,  transparent)  /* 极轻强调底 */
--accent-ink:    各套硬编码，保证在 soft 底上达到 4.5:1             /* 强调文字 */
```

**`--accent` 与 `--accent-ink` 不可互换**：前者是色块（可低对比），后者是文字（必须可读）。

### 4.5 图表、科技与资源色

| 组 | 令牌 | 说明 |
| --- | --- | --- |
| 图表 | `--chart-1..5`（oklch） | 仅统计图使用 |
| 图表语义 | `--chart-emerald`、`--chart-orange`、`--chart-amber` | 与状态色分离，避免"图表红=危险"的误读 |
| 科技分支 | `--tech-branch-energy/logistics/materials/engineering/military/space` | 六分支识别色，浅深各一套 |
| 科技状态 | `--tech-state-done`、`--tech-state-infinite` | 已完成 / 可无限研究 |
| 星球 | `--planet-accent`、`--planet-secondary` | 由 `config/planetVisuals.ts` 按星球注入，L3 专属 |
| 资源 | `--resource-color` | 由资源定义注入，用于资源标签与条 |

科技分支色是**身份色**，不是状态色：不要用它表达成功/失败，也不要替换成 `--success`。

### 4.6 色彩使用规则

| 场景 | 正确写法 | 禁止写法 |
| --- | --- | --- |
| 卡片底 | `bg-card` / `var(--surface-2)` | `bg-white`、`bg-slate-800` |
| 次级文字 | `text-muted-foreground` / `var(--text-3)` | `text-gray-400`、`opacity-60` |
| 分隔线 | `border-border` / `var(--line)` | `border-gray-200` |
| 危险文字 | `text-[var(--danger)]` | `text-red-500`、`text-red-600 dark:text-red-400` |
| 当前项 | `var(--accent-soft)` 底 + `var(--accent-ink)` 字 + 2px `var(--accent)` 左标 | 整块 `var(--accent)` 实心 |
| 禁用 | `var(--disabled-bg)` / `var(--disabled-ink)` | `opacity-50` |

---

## 五、字体与字号

### 5.1 字族

唯一 UI 字族是 `--font-ui`，按平台切换，业务代码**不要**声明 `font-family`：

| 平台 | 取值 |
| --- | --- |
| 默认 / `data-platform="win"` | `"Segoe UI Variable Text", "Segoe UI", system-ui, "Microsoft YaHei UI", "Microsoft YaHei", sans-serif` |
| `data-platform="mac"` | `-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", "Microsoft YaHei", sans-serif` |

例外（合法）：等宽场景用 `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`，出现在坐标、ID、计数、`.app-kbd` 等"机器读数"位置。

> 注意：`style.css` 的 `body` 仍写着 `system-ui, -apple-system, ...` 一套独立栈，但会被 `tailwind-bridge.css` 的 `html:root body { font-family: var(--font-ui) }` 覆盖——**实际生效的是 `--font-ui`**。

### 5.2 令牌字号

8 档，定义在 `tokens.css`；`@theme` 里把内容区字号工具类映射到同一批令牌：

| 令牌 | 值 | 用途 | Tailwind 工具类 |
| --- | --- | --- | --- |
| `--fs-9` | 9px | 密集画布：建筑格、科技节点 | `text-4xs` |
| `--fs-10` | 10px | 微标签：单位、计数、时间、图例、徽标 | `text-3xs` |
| `--fs-11` | 11px | 辅助说明、卡片描述、状态栏、键帽 | `text-2xs` |
| `--fs-12` | 12px | 壳层正文、控件文字、表格 | `text-xs` |
| `--fs-13` | 13px | 应用根字号、页面标题栏文字 | `text-[var(--fs-13)]` |
| `--fs-14` | 14px | 抽屉标题、卡片标题 | —— |
| `--fs-16` | 16px | 页面主标题 | —— |
| `--fs-20` | 20px | 统计大数值 | —— |

### 5.3 字号落地现状

内容区不写死像素：全仓库 `text-[Npx]` 为 **0 处**，一律使用 5.2 的令牌工具类。

L3 页面仍保留更细的阶梯（`8 / 8.5 / 9 / 9.5 / 10 / 10.5 / 11 / 11.5 / 12 / 13 / 14 / 15 / 17 / 18+` + `clamp()`），集中在 `OverviewView.css` 与 `GalaxyView.css`；这是沉浸页的展示级例外，不进入内容区阶梯。

**结论**：项目字号阶梯为 **9 / 10 / 11 / 12 / 13 / 14 / 16 / 20**，令牌与工具类一一对应。

### 5.4 层级用法

| 层级 | 字号 / 字重 | 色 | 示例 |
| --- | --- | --- | --- |
| 页面标题 | 16px / 650 | `--text-1` | `FactoryPageHeader` 的 `h1` |
| 页面副标题 | 11px / 400 | `--text-3` | `.ph-sub` |
| 区块标题 | 12px / 650 | `--text-2` | 面板头、`h3.text-sm.font-semibold` |
| 卡片标题 | 14px / 650 | `--text-1` | `.app-main-card [data-slot="card-title"]` |
| 正文 | 12–13px / 400 | `--text-2` | 列表行、说明 |
| 微标签 | 10px / 400–600 | `--text-3` | 单位、计数、图例 |
| 大数值 | 20px / 650 + `tabular-nums` | `--text-1` | 统计卡 `.val` |

### 5.5 字重与数字

字重固定 **400 / 500 / 600 / 650 / 700** 五档，不使用 `550` / `680` 这类非标准值。

- 五档语义：400 正文 / 500 次级强调 / 600 区块标题 / 650 主标题与数值 / 700 极少数强调。
- 所有数值必须加 `font-variant-numeric: tabular-nums`（或 Tailwind `tabular-nums`），否则资源跳动时列会抖。

---

## 六、间距

### 6.1 两套节奏

存在两套并行的间距节奏，各有其合理性：

| 层 | 基础 | 实测常用值 | 来源 |
| --- | --- | --- | --- |
| L1 壳层 | 8px | 8 / 12 / 14 / 18 / 22 / 24 / 26 | `shell.css` 手写值 |
| L2 内容 | 4px | 2 / 4 / 6 / 8 / 12 / 16 | Tailwind `p-1`…`p-4` |

### 6.2 关键实测值

| 位置 | 值 | 依据 |
| --- | --- | --- |
| 窗口外边距（轨道 / 抽屉 / 主区） | 8px | `.app-rail`、`.app-drawer`、`.app-main` 的 `margin` / `padding` |
| 壳层模块间距 | 8px | `.app-main { gap: 8px }`、`.app-content { gap: 8px }` |
| 页面内容内边距 | `22px 24px 26px` | `.app-page-scroll` |
| 移动端页面内边距 | `16px 14px 24px` | `@media (max-width: 640px)` |
| 卡片头 / 卡片体 | `11px 13px 8px` / `0 13px 13px` | `.app-main-card [data-slot="card-*"]`、浮层内同款 |
| 抽屉条目 | `7px 10px`，最小高 36px | `.app-drawer-item` |
| 轨道按钮 | 44×44 | `.app-rail-btn` |
| 表单控件 | 32px 高，水平内边距 10px | `Input` / `SelectTrigger` |

### 6.3 间距阶梯

新增代码按 4px 网格取值，L1 允许 8px 网格的 2px 偏移（如 10px、14px 用于垂直微调）。存量与新增代码统一按此表取值：

```
2 · 4 · 6 · 8 · 10 · 12 · 14 · 16 · 20 · 24 · 32
```

禁止出现 3 / 5 / 7 / 9 / 11 / 13 / 15px 这类奇数间距——它们会让 1x 屏出现半像素模糊。

---

## 七、圆角

### 7.1 令牌

三个语义圆角，随平台变化：

| 令牌 | 默认 / win | mac | 语义 |
| --- | --- | --- | --- |
| `--r-card` | 8px | 10px | 卡片、面板、窗口分区、浮层 |
| `--r-ctl` | 5px | 7px | 按钮、输入框、下拉、键帽 |
| `--r-nav` | 5px | 8px | 导航条目 |
| `--radius` | = `--r-card` | = `--r-card` | shadcn 体系的基准半径 |

Tailwind 侧通过 `@theme` 派生：`--radius-sm: calc(--radius - 4px)` → 4px，`--radius-md` → 6px，`--radius-lg` → 8px，`--radius-xl` → 12px。

### 7.2 实际分布

允许出现的固定数值只有下列档位；其他值（如 7 / 9 / 10 / 11px）一律并入相邻档位：

| 值 | 典型位置 | 判定 |
| --- | --- | --- |
| 4px | 徽标、键帽、小标签（`rounded` / `rounded-sm`） | 微 |
| 5px | 壳层控件（令牌） | 规范值 |
| 6px | 内容区按钮、输入、内嵌块（`rounded-md` → `--r-ctl`） | 控件 |
| 8px | 卡片、面板（`rounded-lg` → `--r-card`） | 容器 |
| 12px | 对话框、气泡、浮层面板（`rounded-xl`） | 浮层 |
| 14 / 15 / 16 / 18 / 22px | 总览 pod、页脚、星图面板、pod 光晕 | L3 专属，文件内需注释 |

### 7.3 卡片单一几何

同一个 `Card` 组件在所有 L2 祖先下渲染出同一几何：

| 上下文 | 圆角 | 内边距 | 阴影 | 依据 |
| --- | --- | --- | --- | --- |
| `.app-main-card` 内 | `--r-card` | `11px 13px 8px`（头）/ `0 13px 13px`（体） | 无 | `shell.css` 收敛段 |
| 对话框 / 抽屉内 | `--r-card` | 同上 | 无 | `shell.css` 收敛段（同一选择器组） |

收敛选择器覆盖 `[data-slot="dialog-content"]`、`[data-slot="scrollable-dialog-content"]`、`[data-slot="alert-dialog-content"]`、`[data-slot="sheet-content"]` 四种浮层祖先，登录页走 `.app-main-card.is-login` 的沉浸例外。

### 7.4 圆角语义表

| 语义 | 值 | 用于 |
| --- | --- | --- |
| 微 | 4px | 徽标、键帽、内嵌小格 |
| 控件 | 6px | 按钮、输入、下拉、标签页 |
| 容器 | 8px | 卡片、面板、分区 |
| 浮层 | 12px | 对话框、气泡、浮层面板 |
| 胶囊 | 999px | 状态徽标、进度条、分段控件 |
| L3 装饰 | 14–18px | 仅沉浸页，且需在文件内注释说明 |

---

## 八、阴影与材质

### 8.1 阴影

两个阴影令牌，按「浮层 / 窗口」分工：

```css
--shadow-pop:    0 14px 38px rgba(22,31,44,.22), 0 2px 8px rgba(22,31,44,.10);   /* 浅色 · 浮层 */
--shadow-window: 0 24px 70px rgba(22,31,44,.25), 0 3px 14px rgba(22,31,44,.12);  /* 浅色 · 窗口 */
--shadow-pop:    0 16px 44px rgba(0,0,0,.50),    0 2px 8px rgba(0,0,0,.35);      /* 深色 · 浮层 */
--shadow-window: 0 26px 80px rgba(0,0,0,.52),    0 3px 16px rgba(0,0,0,.35);     /* 深色 · 窗口 */
```

使用点：`--shadow-pop` 用于 `.app-right-card`（窄屏浮层化）、`[data-slot="dialog-content"]`、`[data-slot="popover-content"]`、`[data-slot="select-content"]`、`[data-slot="tooltip-content"]`；`--shadow-window` 用于设置窗口 `.sw-window`、`.sw-dlg` 及其内部叠加的 `[data-slot="dialog-content"]`。

**规则**：内容区卡片**不加阴影**（`box-shadow: none`），层级靠 `--surface-2` 底 + `--line` 边框表达。阴影只用于"脱离文档流"的浮层。L3 的 `-34px ~ -40px` 大负扩散是刻意的景深感，保留固定值并在使用点注释，不并入令牌。

### 8.2 材质系统

材质是可选装饰层，开关是 `data-material="on|off"`，连续参数由 `prefsStore` 写入：

| 参数 | 默认 | 范围 | 作用 |
| --- | --- | --- | --- |
| `--win-opacity` | 94 | 60–100 | 材质浓度基数 |
| `--win-blur` | 22px | 0–40 | 背景模糊半径 |
| `--material-main-mix` | 0.84%（深）/ 0.70%（浅） | 固定 | 主卡浓度系数 |
| `--material-chrome-mix` | 0.84% | 固定 | 标题栏 / 状态栏 |
| `--material-nav-mix` | 0.78% | 固定 | 轨道 / 抽屉 |

实际混合比例 = `--win-opacity × 系数`，结果是一个百分比：`94 × 0.84% = 78.96%`，即主卡底色约为 `color-mix(surface-solid 79%, transparent)`。用户把浓度调到 60 时约为 50%，调到 100 时约为 84%。

**关键行为**：材质开关会改变控件语义色的**表现形态**（不是换色，是换策略）：

| 控件 | `data-material="off"` | `data-material="on"` |
| --- | --- | --- |
| 普通按钮底 | `--surface-solid`（实心） | `--surface-3`（半透） |
| 主按钮 | `--accent` 实心 + `--on-accent` 白字 | `--accent-soft` 底 + `--accent-ink` 字 + 56% 强调边框 |
| 危险按钮 | `--danger` 实心 + 白字 | `--danger-soft` 底 + `--danger` 字 |
| 浮层底 | `--surface-solid` | `--pop-bg` + `--pop-blur` |

> **这是最容易误判的一条**：同一颗 `.app-btn.primary` 在两种材质下看起来完全不同，但都是"正确"的。不要为了统一而写死其中一种。

### 8.3 浮层材质白名单

只有登记在 `shell.css` 的 `:where(...)` 列表里的浮层才享受 popover 材质，内容卡与输入控件**刻意不享受**，否则整页会失去可读性：

```
[data-slot="dialog-content"]、[data-slot="scrollable-dialog-content"]、
[data-slot="alert-dialog-content"]、[data-slot="sheet-content"]、
[data-slot="popover-content"]、[data-slot="select-content"]、
.factory-float-panel、.chat-float、.tech-popover、
.factory-context-menu、.market-sheet、.guide-card、.guide-toolbar、.hint-toast
```

新增浮层必须加入该列表，否则材质开启时会是一块不透明色板。

**聊天浮层例外**：`.chat-float` 保留在名单内以继承 `--pop-blur`，但实底比例按 `--win-opacity` 1:1 计算（默认 94%），不再套用浮层的 0.84 系数。通讯站是长文本高频阅读面板，搜索、会话列表和消息区不能隔着星球背景阅读；该例外只调整实底浓度，不取消模糊材质。

### 8.4 阴影取值分布

| 位置 | 值 | 判定 |
| --- | --- | --- |
| `settings.css` | `var(--shadow-window)` | 窗口级令牌 |
| `OverviewView.css` | `0 26px 64px -40px`、`0 30px 70px -40px` | L3 景深，刻意 |
| `GalaxyView.css` | `0 24px 60px -34px`、`0 32px 90px -34px` | L3 景深，刻意 |

**规则**：窗口级浮层只允许 `--shadow-window`，普通浮层只允许 `--shadow-pop`。

---

## 九、图标

### 9.1 图标库

界面图标统一 `lucide-vue-next`（`components.json` 中 `"iconLibrary": "lucide"`），线性风格，默认 `stroke-width: 2`，`currentColor` 着色。

**规则**：图标颜色永远继承文字色（`color: inherit`），不单独设色。需要强调时给**父容器**设 `--accent-ink`，而不是给 `svg` 加 class。

### 9.2 尺寸阶梯

壳层图标固定 `11 / 12 / 14 / 16 / 21` 五档（11px 只用于 16px 徽标容器内）：

| 上下文 | 尺寸 | 依据 |
| --- | --- | --- |
| 轨道主图标 | 21px | `.app-rail-btn svg` |
| 标题栏图标 | 16px | `.app-tb-btn svg` |
| 抽屉条目图标 | 16px | `.app-drawer-item svg` |
| 页面头图标 | 16px（容器 30×30） | `.app-page-head .ph-ic svg` |
| 标题徽标 | 11px（容器 16×16） | `.app-title .app-ic svg` |
| 状态栏 / 工具坞 | 14px | `.app-tool-btn svg` |
| 徽标内图标 | 12px | `.app-badge svg` |
| 内容区通用 | 16px（`w-4 h-4` / `size-4`） | 按钮、列表项、区块标题 |
| 内容区紧凑 | 14px（`w-3.5 h-3.5`） | 表格行、紧凑按钮、状态栏 |
| 内容区最小 | 12px（`w-3 h-3`） | 徽标内、行内提示、计数旁 |

### 9.3 三级图标尺寸

| 级别 | 尺寸 | 用于 |
| --- | --- | --- |
| 主 | 16px | 按钮内、列表项、区块标题、页面头、标题栏 |
| 辅 | 14px | 徽标旁、表格行、紧凑按钮、状态栏 |
| 微 | 12px | 徽标内、行内提示、计数旁 |

21px 只用于轨道（图标是唯一视觉标识，需要更大触达面积）；11px 只用于 16px 的标题徽标容器，是唯一低于 12px 的界面图标。

### 9.4 图标与文字的配对

图标与文字间距用 `gap`，不用 margin：

| 组合 | 间距 |
| --- | --- |
| 按钮内图标 + 文字 | `gap: 6px`（壳层）/ `gap-1.5`、`gap-2`（内容） |
| 徽标内 | `gap: 4px` |
| 标题 + 图标 | `gap: 7px` |
| 列表项 | `gap: 9px` |

图标**不做垂直微调**，靠 `align-items: center` 对齐；`align-items: baseline` 仅用于活动日志行（`.app-log-row`），让时间戳与正文基线对齐。

### 9.5 内容图标（非界面图标）

`public/icons/` 下的材料/建筑图标是**美术资源**，走 `FactoryIcon` 组件，规格见 [图标设计规范 v2](icons/DESIGN_ICON_SYSTEM_V2.md)。它们与 lucide 图标不共享尺寸体系，`FactoryIcon` 的 `size` 属性为 `xs/sm/md/lg`，fallback 字号 9px。

---

## 十、布局与栅格

### 10.1 六区壳层

`AppShell.vue` 固定结构，六个区域 + 浮层：

```
.app-desktop  (flex column, 100dvh)
└─ .app-window  (flex row, flex:1)
   ├─ .app-rail          64px   轨道：启动台 / 6 个页面 / 账户
   ├─ .app-drawer        248px  抽屉：页面内二级导航（可收起）
   └─ .app-main          flex:1 主列（padding 8, gap 8）
      ├─ .app-titlebar   40px   标题栏：抽屉开关 / 面包屑 / 搜索 / 主题 / 通知 / 设置
      ├─ .app-topdrawer  ≤210px 快捷操作（可折叠）
      ├─ .app-content    flex:1 内容行（gap 8）
      │  ├─ .app-main-card  flex:1  主内容卡
      │  │  └─ .app-page-scroll     滚动容器
      │  └─ .app-right-card 292px   右侧事件抽屉（可收起）
      ├─ .app-log        ≤210px 活动日志（可折叠）
      └─ .app-statusbar  30px   状态栏：电力 / 仓储 / 建筑 / 科技 / 联机 / 存档
```

浮层：`.app-side-scrim`（抽屉遮罩，z-30）、`ToolPanels`、`CommandPalette`、`SettingsWindow`、`GuideOverlay`、`HintToast`、`Sonner`。模态遮罩由 `[data-slot="dialog-overlay"]` / `alert-dialog-overlay` / `sheet-overlay` 承载并统一取 `--scrim`。

### 10.2 尺寸令牌

| 令牌 | 值 | 移动端（≤640） |
| --- | --- | --- |
| `--rail-w` | 64px | 56px（轨道转为底部横条，高 56） |
| `--drawer-w` | 248px | 224px（转为左侧抽屉，宽 `min(320px, 86vw)`） |
| `--right-w` | 292px | `min(340px, 92vw)`（转为右侧抽屉） |
| `--tb-h` | 40px（win）/ 46px（mac） | 52px |
| `--status-h` | 30px | 40px |

### 10.3 页面容器三种模式

`AppShell.vue` 按路由返回不同 `pageClass`：

| 路由 | class | 含义 |
| --- | --- | --- |
| `/base`、`/galaxy`、`/overview` | `app-page-scroll--flush app-page-scroll--contain` | 无内边距、不滚动，页面自管布局 |
| `/` | `app-page-scroll--flush` | 无内边距，但可滚动（登录页） |
| 其余 | `app-page-scroll` | 标准 `22px 24px 26px` 内边距 |

### 10.4 内容栅格

内容页使用 Tailwind 栅格，实际惯例：

| 场景 | 栅格 | 示例 |
| --- | --- | --- |
| 卡片列表 | `1 → md:2 → xl:3` | `FactoryOutpostView` 前哨卡 |
| 表单行 | `md:grid-cols-[1fr_12rem_auto]` | 新建前哨表单 |
| 指标组 | `grid grid-cols-2/3` + `bg-[var(--surface-3)]` 内嵌块 | `FactoryOutpostView` 产出/待运/运回 |
| 内容页栅格 | 一律用 Tailwind 栅格，壳层不提供内容皮肤类 | —— |

### 10.5 全屏模式

三种路由级全屏，通过 `.app-desktop` 的状态类实现：

| 类 | 路由 | 隐藏 | 目的 |
| --- | --- | --- | --- |
| `.is-login` | `/` | 轨道、抽屉、标题栏、快捷操作、日志、状态栏 | 沉浸式启动台 |
| `.is-galaxy` | `/galaxy` | 同上 + 右抽屉 | 星图需要完整画布 |
| `.is-overview` | `/overview` | 仅把主卡变透明 + 铺氛围层 | 让壁纸透出 |

**规则**：新增全屏页面必须在此处登记，并在 `shell.css` 补对应规则；不要用页面内 `position: fixed` 覆盖壳层。

### 10.6 内容页标准骨架

基地子页统一按此顺序组装（`FactoryOutpostView`、`FactoryCombatView` 等即按此实现）：

```vue
<FactoryPageHeader title="…" description="…" :icon="…">   <!-- 唯一页头 -->
  <template #badges>…</template>                          <!-- 状态徽标 -->
  <template #actions>…</template>                          <!-- 主操作 -->
</FactoryPageHeader>

<Card>…</Card>            <!-- 主操作卡 -->
<div class="grid …">…</div> <!-- 列表 / 详情 -->
```

页头之外不再出现第二个 `h1`；区块标题用 `h3.text-sm.font-semibold`，不用 `h2`。

---

## 十一、响应式

### 11.1 壳层三档

断点定义在 `shell.css`，与 `uiStore.ts` 的 `matchMedia` **必须保持一致**（后者决定 JS 侧的浮层行为）：

| 断点 | 行为 | JS 对应 |
| --- | --- | --- |
| `≤1360px` | 右抽屉从"常驻栏"变为"浮层"，`--shadow-pop` + 绝对定位 | `RIGHT_MQ` |
| `≤1100px` | 抽屉变为浮层，`.app-hide-1100` 隐藏次要元素 | `DRAWER_MQ` |
| `≤640px` | 轨道转底部横条、标题栏加高、卡片去圆角、内边距收紧 | `MOBILE_MQ` |
| `≤380px` | 隐藏启动台图标 | —— |
| `≤340px` | 轨道按钮 44→38px | —— |

### 11.2 页面级断点

页面皮肤只使用 Tailwind 标准档位中的 `640 / 768 / 1024` 三档（壳层另有 `1360 / 1100 / 380 / 340`）：

| 来源 | 断点 |
| --- | --- |
| 壳层 `shell.css` | 1360 / 1100 / 640 / 380 / 340 |
| 总览甲板 `OverviewView.css` | 1024 / 768 / 640 |
| 星图 `GalaxyView.css` | 1024 / 768 / 640 |
| 设置窗口 `settings.css` | 768 / 640 |
| 首页与聊天（`HomeView`、`HomeBriefing`、`HeroOrbitScene`、`ChatPanel`） | 640（桌面分支用 `min-width: 641px`） |
| Tailwind 默认 | 640 / 768 / 1024 / 1280 / 1536 |

页面皮肤的 640 与 Tailwind 的 `sm:` 同值，移动/桌面切换与内容排版在同一点发生。

### 11.3 移动与桌面分支

移动断点固定 **640px**：壳层 `MOBILE_MQ`、`shell.css` 移动段、`settings.css`、首页系与聊天浮层同值。桌面分支一律写 `min-width: 641px`，不要用 `min-width: 640px` 与移动分支产生 1px 重叠。`uiStore.ts` 的 `matchMedia` 必须与 CSS 同值，否则 JS 侧浮层行为会与布局错拍。

### 11.4 断点约定

| 名称 | 值 | 语义 |
| --- | --- | --- |
| `sm` | 640px | 移动 / 桌面分界（壳层同步） |
| `md` | 768px | 双列 → 三列 |
| `lg` | 1024px | 侧栏常驻可行 |
| `xl` | 1280px | 完整三栏 |
| `2xl` | 1536px | 宽屏增强 |

页面皮肤如需额外断点，只允许取上表值，并在文件头注释说明用途。

---

## 十二、组件状态与交互反馈

### 12.1 状态全集

任何可交互元素必须定义以下状态，缺一不可：

| 状态 | 视觉表达 | 令牌 |
| --- | --- | --- |
| 默认 | 边框 `--line`，底 `--ctl-bg` | —— |
| 悬停 | 边框 `--line-strong`；或底 `--hover` | `--hover` |
| 按下 | 底 `--active` | `--active` |
| 焦点 | 键盘：2px `--focus` 外环；表单控件：1px `--focus` 描边（见 12.2） | `--focus` |
| 选中 | 底 `--selection-bg` + 2px `--accent` 左标 | `--selection-bg` |
| 展开 | 底 `--accent-soft`，字 `--accent-ink` | `--accent-soft` |
| 禁用 | 底 `--disabled-bg`，字 `--disabled-ink`，`cursor: not-allowed`，**不压 opacity** | `--disabled-*` |
| 错误 | 边框 `--danger`，`aria-invalid="true"` | `--danger` |
| 加载 | 图标旋转 / 骨架屏，禁用交互 | —— |
| 空 | 图标 + 一句说明 + 可选操作 | `--text-3` |

### 12.2 焦点环

全局规则，三层保障：

```css
/* 1. 全局兜底：Teleport 到 body 的浮层也生效 */
:where(:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }

/* 2. 紧凑浮层向内收，避免被圆角/overflow 裁切 */
:where(.chat-float, .app-account-menu, .app-palette, .sw-dlg-layer) :focus-visible {
  outline-offset: -2px;
}

/* 3. 文本输入不显示外环，只保留光标与错误边框 */
input:not([type='checkbox'])…, textarea { outline: none; }
```

**规则**：
- 焦点环颜色永远是 `--focus`（浅 `#1f5fcc` / 深 `#a9c3ff`），不跟随强调色。
- 输入框、文本域**不显示**外环；它们的焦点态靠光标 + `aria-invalid` 边框表达。
- **选择器与输入框同策略**：`[data-slot="select-trigger"]` 与 `[data-slot="select-item"]` 均豁免外环，触发器改用 1px `--focus` 描边，选项改用中性高亮底。这样指针点开下拉不会出现"突兀的蓝框"，键盘操作仍有可见反馈。
- 复选框、单选框、开关、标签页、按钮**保留**外环。

### 12.3 禁用态

禁用态全部走令牌，禁止 `opacity`：

| 控件 | 禁用样式 | 依据 |
| --- | --- | --- |
| Button | `--disabled-bg` / `--disabled-ink` / `border-transparent` / `opacity-100` | `ui/button/index.ts` |
| Input / SelectTrigger | `--surface-3` 底 / `--text-2` 字 / `--line` 描边 / `opacity-100` | `ui/input/Input.vue`、`ui/select/SelectTrigger.vue` |
| `.app-btn` | `--surface-3` / `--text-2` / `opacity: 1` | `shell.css` |
| `.app-quick-act` | 同上 | `shell.css` |
| Checkbox | `--surface-2` 底 / `--line` 描边 / checked 时 `--accent` 实心 + `--on-accent` 字 | `ui/checkbox/Checkbox.vue` |
| Switch | `disabled:opacity-60`（**唯一 opacity 豁免**），轨道 checked 时 `--accent` | `ui/switch/Switch.vue` |

### 12.4 选中态

五类语义，按"是否列表"区分：

| 场景 | 底 | 文字 | 指示器 |
| --- | --- | --- | --- |
| 导航项（轨道 / 抽屉） | `--accent-soft` | `--accent-ink` | 2–3px `--accent` 左标（抽屉 2px、轨道 3px） |
| 列表行（聊天、星图名单） | `--selection-bg`（中性 12%） | `--text-1` | 2px `--accent` 内阴影左标 |
| 分段控件（星图视图切换） | `--accent` 实心 | `--on-accent` | 无 |
| 标签页 | `--surface-solid` + `--line` 描边 | `--text-1` | 无 |
| **下拉选项（Select）** | `--selection-bg`（中性 12%） | `--text-1` | 2px `--accent` 左标 + 右侧 `--accent-ink` 勾选 |

**不要**把列表选中做成 `--accent-soft`：品牌色铺满整行会让层级失效，浅色下对比度也不足。

**下拉选项的悬停与选中必须分开**：悬停/键盘高亮用 `--hover`（比选中更浅），选中用 `--selection-bg`；两者都不使用品牌色大面积底。

### 12.5 动效

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--dur` | 150ms | 默认过渡 |
| `--ease` | `cubic-bezier(0.2, 0.75, 0.25, 1)` | 默认缓动 |
| `--motion-duration` | 150ms（用户可调 0–500） | 全站动效偏好，`--dur` 直接引用 |

`--dur: var(--motion-duration, 150ms)`，因此壳层 CSS 与 Tailwind `transition-*`（`@theme --default-transition-duration`）都跟随同一偏好；用户把时长调到 0 时全站动画同时停用。

常用档位：`--dur`（150ms 默认，hover / 按下 / 面板进出）、`400ms` + `cubic-bezier(0.22, 1, 0.36, 1)`（进度条等数值动画）。

### 12.6 降低动效

双通道，两者都必须存在：

```css
@media (prefers-reduced-motion: reduce) { … animation-duration: 0.01ms !important; }
html[data-reduced="true"] { … animation-duration: 0.01ms !important; }
```

L3 页面另需单独关闭装饰动画（`.galaxy-aurora`、`.galaxy-scanlines`、`.galaxy-dossier-reticle` 等），因为它们的 `animation` 是长周期无限循环。

### 12.7 反馈层级

按"打断程度"分四级，不要越级：

| 级别 | 载体 | 用于 | 自动消失 |
| --- | --- | --- | --- |
| 0 内联 | 字段下方文字、`aria-invalid` | 表单校验、字段说明 | 否 |
| 1 提示 | `HintToast`、`Sonner`（top-center） | 操作成功、轻量提醒 | 是 |
| 2 面板 | `RightDrawer`、`ActivityLog` | 事件流、可回溯记录 | 否 |
| 3 阻断 | `Dialog` / `AlertDialog` | 危险确认、必须决策 | 否 |

**规则**：破坏性操作必须走级别 3，且主按钮用 `destructive` 变体；成功类反馈走级别 1，不弹 Dialog。

---

## 十三、核心组件规则

### 13.1 按钮

两套按钮并存，按层选择：

| 层 | 组件 | 高度 | 圆角 | 字号 |
| --- | --- | --- | --- | --- |
| L1 | `.app-btn` | 30px（`.sm` 26px） | `--r-ctl` | 12px（`.sm` 11px） |
| L2 | `<Button>` | 32px（`default`）/ 28px（`sm`）/ 36px（`lg`） | `rounded-md` → 6px | 12px（`text-xs`） |

**变体语义**（两套一致）：

| 语义 | L1 | L2 | 用于 |
| --- | --- | --- | --- |
| 主操作 | `.primary` | `default` | 每屏**最多一个** |
| 次操作 | 默认 | `outline` | 并列操作 |
| 弱操作 | `.ghost` | `ghost` | 工具、行内操作 |
| 危险 | `.danger` | `destructive` | 删除、拆除、重置 |
| 纯文字 | —— | `link` | 跳转 |

内容区三档：**24px（行内，`h-6` 显式覆盖）/ 28px（紧凑，`size="sm"`）/ 32px（默认）**；`lg` 为 36px，仅供登录页等展示级场景。与壳层 26/30px 保持"同一节奏、不同基准"的观感。

**规则**：
- 图标按钮必须带 `aria-label` 与 `title`。
- 按钮内图标 16px，与文字间距 6px。
- 同一行内不出现两个主操作按钮。

### 13.2 表单

| 控件 | 高度 | 圆角 | 字号 | 焦点 |
| --- | --- | --- | --- | --- |
| `Input` | 32px（`h-8`） | `--r-ctl`（5px） | 12px（全断点一致） | 无外环，1px `--focus` 描边 + `aria-invalid` 变红边 |
| `SelectTrigger` | 32px（默认）/ 28px（`sm`） | `--r-ctl` | 12px | 无外环，1px `--focus` 描边（与 Input 完全同几何） |
| `.app-btn` | 30px / 26px（`.sm`） | `--r-ctl` | 12px / 11px | 无外环，`--focus` 描边 |
| `Checkbox` | 16px | 4px | —— | 保留外环 |
| `Switch` | 24×44 | 999px | —— | 保留外环 |

**规则**：
- 标签用 `<Label>`，与控件间距 `6px`；必填不标星号，改为在说明里写"（必填）"。
- 校验信息紧贴字段下方，字号 11px，色 `--danger`；**不要**用 Toast 报字段错误。
- 输入框内不要放图标按钮，需要时用右侧独立按钮。
- 数字输入统一右对齐 + `tabular-nums`。

Input 与 SelectTrigger 全断点统一 12px（`text-xs`）、32px 高、`--r-ctl` 圆角、`--surface-2` 底、`--line` 描边，两者几何完全一致，同一表单里混排不会错位。壳层 `.app-btn`（30px / 12px）保持"同一节奏、不同基准"。

### 13.2.1 选择器（Select）

全仓**不允许使用原生 `<select>`**：原生弹出的选项列表由操作系统绘制，无法套用令牌，在深色主题下会渲染成浅灰底并附带系统蓝色焦点框。统一使用 `components/ui/select`。

| 部件 | 规则 |
| --- | --- |
| `SelectTrigger` | 与 `Input` 同几何（32/28px、`--r-ctl`、`--surface-2`、`--line`）；悬停 `--line-strong`；焦点 1px `--focus` 描边、**无外环**；禁用 `--surface-3`/`--text-2`/`opacity-100` |
| `SelectContent` | `--surface-solid` 实底 + `--line` 描边 + `--r-card` + `--shadow-pop`；材质开启时由 `shell.css` 浮层白名单接管为 `--pop-bg` + `--pop-blur` |
| `SelectItem` | 12px；内边距 `py-1.5 pr-8 pl-2`；悬停/键盘高亮 `--hover`；选中 `--selection-bg` + 2px `--accent` 左标 + 右侧 `--accent-ink` 勾选 |
| `SelectLabel` / `SelectSeparator` | 11px `--text-3` / 1px `--line` |
| 占位符 | `--text-3`，用 `placeholder` 属性而非空字符串选项 |

**注意**：reka-ui 禁止 `<SelectItem value="">`。需要"不选择"语义时（如新建区域不会被合并）用显式哨兵值并在业务侧换算，不要退化成原生 select。

### 13.3 卡片

三种卡片语义，**不要混用**：

| 语义 | 载体 | 视觉 | 用于 |
| --- | --- | --- | --- |
| 主卡 | `.app-main-card` | 1px `--line` + `--surface` + `--r-card` | 页面唯一大容器 |
| 内容卡 | `<Card>` | 被收敛为 `--surface-2` + `--r-card` + 无阴影 | 列表项、表单块 |
| 内嵌块 | `div.rounded-md.border` + `--surface-3` 底 | 6px + `--surface-3` 半透 | 卡片内的小指标组 |

**规则**：
- 卡片不嵌套超过两层（主卡 → 内容卡 → 内嵌块，到此为止）。
- 卡片标题 14px/650，描述 11px/`--text-3`，正文 12–13px。
- 卡片**不加阴影**；需要突出时加深边框或换 `--surface-solid` 底。
- 卡片列表用 `grid`，不用 `flex-wrap`，避免宽度不齐。

### 13.4 导航

四级导航：

| 级别 | 载体 | 选中表达 | 依据 |
| --- | --- | --- | --- |
| 一级 | `.app-rail` 轨道（6 项 + 账户） | `--accent-soft` 底 + 3px 左标 | `NavRail.vue` |
| 二级 | `.app-drawer` 抽屉（页面内分组） | `--accent-soft` 底 + 2px 左标 + 字重 600 | `NavDrawer.vue` |
| 三级 | 基地六个子页签（`/base?tab=`） | 由路由 query 驱动 | `BaseView.vue` |
| 全局 | `CommandPalette`（`Ctrl/⌘ K`） | —— | `CommandPalette.vue` |

**规则**：
- 导航项**必须**用 `aria-current="page"` 表达选中，不要用 class 切换——壳层样式直接挂在属性选择器上。
- 导航项图标 16px，与文字间距 9px；文字 12px。
- 面包屑放在标题栏 `.app-title .crumb`，用 `--text-3` + 字重 400，`·` 分隔。

### 13.5 浮层

| 类型 | 组件 | 圆角 | 阴影 | 材质 |
| --- | --- | --- | --- | --- |
| 对话框 | `DialogContent` | `--r-card + 2` | `--shadow-pop` | 是 |
| 可滚动对话框 | `ScrollableDialogContent` | 同上 | 同上 | 是 |
| 确认框 | `AlertDialogContent` | 同上 | 同上 | 是 |
| 抽屉面板 | `SheetContent` | 同上 | 同上 | 是 |
| 气泡 | `PopoverContent` | `--r-card` | `--shadow-pop` | 是 |
| 下拉 | `SelectContent` | `--r-card` | `--shadow-pop` | 是 |
| 提示 | `TooltipContent` | `--r-ctl` | `--shadow-pop` | 否（实底） |
| 浮动面板 | `.factory-float-panel` | 12px | `shadow-2xl` | 是 |
| Toast | `Sonner` | `--radius` | 库默认 | 是 |
| 设置窗口 | `.sw-window` / `.sw-dlg` | `--r-card` / 12px | `--shadow-window` | 是 |

**规则**：
- 遮罩统一 `--scrim`（浅 30% / 深 52%），**禁止** `bg-black/50` 之类的固定黑：Dialog、AlertDialog、Sheet、ModSyncDialog 与移动端市场遮罩全部直接写 `bg-[var(--scrim)]`。
- 浮层层级：侧栏遮罩 30 → 抽屉 55 → 模态遮罩 200 → 对话框 240 → Toast 最高。
- 对话框宽度：`sm:max-w-lg` 起步，表单类可到 `max-w-2xl`，不再更宽。
- 关闭按钮固定在右上角，图标 16px，色 `--text-2`，**不加 opacity**。

### 13.6 数据展示

| 组件 | 规则 |
| --- | --- |
| 数据行 | `flex flex-wrap items-center` + `border-b` + `px-2 py-1.5` + `text-2xs`；末行 `last:border-b-0`；行内数值 `tabular-nums` |
| `Badge` | 高 18px、圆角 999px、11px、`padding: 0 7px`；语义变体用"前景色 + 同色 soft 底"（`default` = accent-soft/accent-ink，`secondary` = surface-3/text-2，`destructive` = danger-soft/danger，`outline` = line 描边/text-2） |
| `Progress` | 高 6px（可 `h-1`/`h-2` 覆盖），圆角 999px，槽 `--surface-3`，条 `--accent`，数值动画 400ms |
| 指标卡 | `FactoryMetric`：`rounded-lg` + `--surface-2` 半透底 + `px-2 py-1.5`；标签 10px 大写 `--text-3`，数值 12px + `tabular-nums` |
| 统计卡 | 标签 11px/`--text-3`，数值 20px/650，单位 11px |

**规则**：数值必须等宽；单位用 `--text-3` 且字号小一档；增减用 `--success` / `--danger`，**不要**用 `--accent`。

### 13.7 空状态与骨架

- 空状态：居中、`--text-3`、字号 11–12px、可选一个次操作按钮；图标 24–32px，**不加 opacity**。
- 骨架屏：`Skeleton` 组件，底 `--surface-3`，不做闪烁动画（用 `pulse` 时需尊重 `prefers-reduced-motion`）。
- 空状态**不使用**插画，保持信息密度一致。

---

## 十四、落地约定

### 14.1 新增页面检查清单

- [ ] 路由在 `AppShell.vue` 的 `pageClass` 中登记（标准 / flush / contain）
- [ ] 页头用 `FactoryPageHeader`，全页只有一个 `h1`
- [ ] 颜色只用语义令牌或 `bg-card` / `text-muted-foreground` 等桥接类
- [ ] 下拉/选择器一律用 `components/ui/select`，**不写原生 `<select>`**（原生面板无法令牌化）
- [ ] 字号用 5.2 的令牌工具类（`text-4xs`/`text-3xs`/`text-2xs`/`text-xs`），不新增 8.5 / 10.5 / 11.5 这类半档
- [ ] 间距落在 4px 网格
- [ ] 圆角取 7.4 的五档语义值
- [ ] 交互元素具备 12.1 的十个状态
- [ ] 数值加 `tabular-nums`
- [ ] 在 640 / 768 / 1024 / 1280 四个宽度下无溢出、无重叠
- [ ] 浅色 + 深色 + 5 套强调色下无对比度问题
- [ ] `prefers-reduced-motion` 下无残留动画
- [ ] 键盘可完整操作，焦点环可见

### 14.2 命名约定

| 对象 | 约定 | 示例 |
| --- | --- | --- |
| 壳层结构类 | `app-` 前缀 + 短名 | `.app-rail`、`.app-titlebar` |
| 壳层子元素 | `app-` 前缀 + 语义后缀 | `.app-drawer-head`、`.app-page-head .ph-tt` |
| L3 页面皮肤 | 页面名 + 短名，BEM 风格修饰 | `.overview-deck`、`.pod--registry`、`.galaxy-panel` |
| 设置窗口 | `sw-` 前缀 | `.sw-nav-item`、`.sw-theme-preview` |
| 状态修饰 | `is-` 前缀 | `.is-active`、`.is-open`、`.is-locked` |
| 工具类 | 不新增自定义工具类，用 Tailwind | —— |

### 14.3 评审口径

新增或修改界面时，按以下顺序自检，任一项不通过则退回：

1. **令牌**：有没有新增硬编码颜色/字号/圆角？有没有出现原生 `<select>` / `<input type=date>` 这类由系统绘制的控件？
2. **状态**：hover / focus / disabled / selected 是否都有？
3. **对比度**：正文 ≥ 4.5:1，大字 ≥ 3:1（口径见 [审计第 2 节](../reviews/REVIEW_UI_2026-12-05.md#2-审计与验证方法)）
4. **主题**：浅色 / 深色 / 5 套强调色 / 材质开关 是否都成立？
5. **响应**：640 / 1024 / 1360 三个临界宽度是否错位？
6. **密度**：是否为了"好看"牺牲了信息密度？

### 14.4 提交与文档

- 视觉改动提交信息用 `style(scope): 中文描述` 或 `fix(ui): …`。
- 本文档随代码同步更新：新增令牌、变更断点、调整组件规则时**同批**修改本文对应章节。
- 本文档不记录"某次审查发现了什么"——那属于 `doc/reviews/`。

---

## 十五、后台控制台（`server/admin`）

后台是独立的运维控制台：零构建、单文件、独立端口、独立登录通道，**不复用 Vue 运行时**。视觉上它属于同一体系的第四层。

| 层 | 载体 | 语言特征 | 令牌来源 |
| --- | --- | --- | --- |
| **L4 控制台** | `server/admin/adminStyles.ts`、`adminUi.ts` | 壳层几何 + 内容卡 + 密集表格；无氛围层、无材质 | `tokens.css`（构建期 `?raw` 内联） |

### 15.1 单一令牌源的内联方式

`adminStyles.ts` 用 `import tokensCss from '../../src/styles/shell/tokens.css?raw'` 把令牌文件**原文**拼进后台样式。因此后台里的 `--accent`、`--text-1`、`--fs-12`、`--dur` 与主界面是同一个值，不存在第二份色表。

- 后台**不得**新增硬编码颜色、字号、圆角；需要新尺寸时先在 `tokens.css` 定义再引用。
- 固定档位（后台无偏好存储）：`data-theme` 跟随 `prefers-color-scheme`、`data-accent="blue"`、`data-material="off"`。
- 材质关闭是有意的：控制台只保留 P3/P5 的实心层级，不做玻璃与模糊。

### 15.2 结构映射

六区壳层在后台收敛为"抽屉 + 主卡"两栏：

| 壳层 | 后台等价物 | 值 |
| --- | --- | --- |
| `.app-desktop` 外边距 | `.shell` 的 `padding` / `gap` | 8px |
| `.app-drawer` 248px | `.side` | `--drawer-w`，`--nav-solid` 底 |
| `.app-drawer-item` | `.nav-item` | 36px 高、`7px 10px`、`--r-nav`、2px `--accent` 左标 |
| `.app-main-card` | `.main` | `--surface` 底 + `--line` 边框 + `--r-card` |
| `.app-titlebar` 40px | `.topbar` | `--tb-h`，`--chrome-solid` 底 |
| `.app-page-scroll` | `.view` | `22px 24px 26px`，`overflow: auto` |
| `.app-statusbar` 30px | `.statusbar` | `--status-h`，`--chrome-solid` 底 |

内容区规则直接沿用 L2：卡片 `--surface-2` + `--line` + `--r-card` 且无阴影；数据行 11px、`--text-2`、`tabular-nums`、末行去边框；徽标 18px 胶囊、语义"前景 + 同色 soft 底"。

### 15.3 记录在案的偏差

| 偏差 | 原因 | 边界 |
| --- | --- | --- |
| 保留原生 `<select>` | 零构建、零依赖约束下无法内联 reka-ui | 用 `appearance: none` + 自绘 chevron 保证与 Input 同几何；靠 `color-scheme` 让原生弹层跟随主题 |
| 行内危险操作使用 `danger-soft` | 密集表格行不能出现成片实心红 | 对话框里的破坏性主操作同样用 soft，符合 8.2 的 `material="on"` 形态 |
| 浮层用 `--shadow-window` | 改密 / 迁移 / 合并是阻断级决策，按窗口级处理 | 不用 `--shadow-pop` |
| 断点只取 1100 / 640 / 380 | 后台无右侧抽屉与活动日志，1360 档无对应结构 | 页面级栅格仍按 1024 / 768 / 640 收敛 |
| 密度轴 `data-density`（compact / cozy） | 控制台要在同一屏里比表格与日志，密度是使用习惯不是风格档 | 只改行高与内边距，不动字号阶梯；唯一落到 `localStorage` 的后台偏好，主题 / 强调色 / 材质仍固定 |
| 宽版浮层 760px | 差异表与批量计划需要四列，520px 装不下 | 仅变更预演与批量计划两类浮层加宽；圆角、阴影、遮罩与 520px 版一致 |

### 15.4 新增模块的落位

后台第一梯队扩展（告警、事件流、命令面板、批量治理、配置预演）落在 L4 的既有几何里：

| 组件 | 载体 | 关键几何 |
| --- | --- | --- |
| 指标带 | `.meter-strip` + `.meter` | 6 列栅格（1100px 起 3 列、640px 起 2 列）、卡片 `--surface-2` + `--r-card`、数值 `--fs-16` / `tabular-nums` |
| 趋势折线 | `.spark` | 内联 SVG，`viewBox="0 0 100 14"`，描边取 `--chart-emerald` / `--chart-amber` / `--danger` |
| 告警条 | `.alert-bar` | `--warn-soft` / `--danger-soft` 底 + 同色 32% 描边，11px 数据行 |
| 健康卡 | `.health-item` | `--surface-3` 内嵌块 + `--r-ctl`，5px 状态点 |
| 命令面板 | `.cmd-box` | 浮层圆角 12px + `--shadow-window`，输入 44px，条目 `--r-ctl` + 2px `--accent` 左标 |
| 批量条 | `.batch-bar` | 吸底 + `--shadow-pop`，控件沿用 `.btn sm` |
| 差异表 | `table` + `.diff-before/.diff-after` | 11px 数据行；旧值 `--danger` 删除线，新值 `--success` |

浮层宽度默认 520px；变更预演与批量计划用 `.modal.wide`（760px），其余不变。

### 15.5 自检

修改后台视觉时，除 14.3 的六项外，额外确认：浅色与深色都成立、`prefers-reduced-motion` 下无残留动画、表格在 640px 宽度下横向滚动而非撑破卡片。

---

## 十六、附录


### A. 令牌速查

```css
/* 尺寸 */
--rail-w: 64px   --drawer-w: 248px   --right-w: 292px
--status-h: 30px --tb-h: 40px
--r-card: 8px    --r-ctl: 5px        --r-nav: 5px
--fs-9  --fs-10  --fs-11 … --fs-20
--ease: cubic-bezier(.2,.75,.25,1)
--motion-duration: 150ms   --dur: var(--motion-duration, 150ms)

/* 表面 */
--window-solid  --surface-solid  --surface  --surface-2  --surface-3
--nav-solid     --rail-solid     --chrome-solid  --glass-nav

/* 文本 */
--text-1  --text-2  --text-3

/* 线 */
--line  --line-strong  --hover  --active

/* 状态 */
--success(+soft)  --warn(+soft)  --danger(+soft)  --info  --on-danger

/* 强调 */
--accent  --accent-hover  --accent-ink  --on-accent  --accent-soft  --accent-softer

/* 选择与禁用 */
--selection-bg  --selection-bg-hover  --selection-border
--disabled-bg   --disabled-ink        --disabled-border

/* 控件（随材质切换） */
--ctl-bg  --ctl-selected-bg  --ctl-primary-bg  --ctl-primary-ink
--ctl-primary-hover  --ctl-primary-border
--ctl-danger-bg  --ctl-danger-ink  --ctl-danger-hover  --ctl-danger-border

/* 浮层 */
--pop-bg  --pop-blur  --shadow-pop  --shadow-window  --scrim  --focus

/* L3 氛围（--galaxy-* 为页面私有，见 GalaxyView.css） */
--ambient-cool
```

### B. 文件索引

| 关注点 | 文件 |
| --- | --- |
| 语义令牌（唯一来源） | [tokens.css](../../src/styles/shell/tokens.css) |
| 令牌 → Tailwind 映射 | [tailwind-bridge.css](../../src/styles/shell/tailwind-bridge.css) |
| 壳层结构、控件、响应式 | [shell.css](../../src/styles/shell/shell.css) |
| `@theme`、图表色、科技分支色、全局焦点环 | [style.css](../../src/style.css) |
| 设置窗口皮肤 | [settings.css](../../src/styles/settings.css) |
| 总览甲板皮肤 | [OverviewView.css](../../src/views/OverviewView.css) |
| 星图皮肤 | [GalaxyView.css](../../src/views/GalaxyView.css) |
| 壳层组件 | [components/shell/](../../src/components/shell/) |
| UI 原语 | [components/ui/](../../src/components/ui/) |
| 外观偏好与应用 | [prefsStore.ts](../../src/stores/prefsStore.ts) |
| 断点与浮层状态 | [uiStore.ts](../../src/stores/uiStore.ts) |
| 导航配置 | [config/nav.ts](../../src/config/nav.ts) |

### C. 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-08 | 首版：基于 `v2.0.0` 代码普查，建立三层视觉模型、令牌表与落地约定 |
| 2026-12-08 | 新增第十五章"后台控制台"：`server/admin` 经 `?raw` 内联 `tokens.css`，结构映射六区壳层，登记四处偏差；附录顺延为第十六章 |
| 2026-12-08 | 同步代码现状：补齐字号（`--fs-9/--fs-10`）、阴影（`--shadow-window`）、环境色（`--ambient-cool`）令牌；卡片几何统一；断点收敛 640 / 768 / 1024；状态栏、告警与星图改语义色；组件全面令牌化并移除原生 `<select>`；补页面过渡；`--dur` 接入动效偏好；移除零引用壳层皮肤 |
