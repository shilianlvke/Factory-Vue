# 界面视觉体系规范（UI System）

> **状态：现行 + 推导建议**：第一至十三章描述**代码中已经落地**的视觉规则，第十四章为**偏差清单**，第十五章为**推导约定**。
> 基线版本：`v2.0.0` · 核对日期：2026-12-08 · 核对范围：`src/views`、`src/components`、`src/styles`、`src/style.css`
> 前序审计：[AnyGui 视觉规范一致性审计](../reviews/REVIEW_UI_2026-12-05.md)（2026-12-05，结论只对当时代码有效）
> 相关文档：[图标设计规范 v2](icons/DESIGN_ICON_SYSTEM_V2.md) · [项目架构](../guides/GUIDE_ARCHITECTURE.md) · [功能与代码地图](../guides/GUIDE_FEATURE_MAP.md)

---

## 一、使用说明

### 1.1 标记体系

本文每一节都在标题或段落首标注证据等级，不要混读：

| 标记 | 含义 | 处理方式 |
| --- | --- | --- |
| **【现行】** | 代码中已稳定实现，有明确的令牌或组件承载 | 直接依赖，不要另起写法 |
| **【建议】** | 由现状推导出的一致化约定，尚未全面落地 | 新代码遵守；存量按第十四章分批收敛 |
| **【偏差】** | 现状与规范冲突，已定位到文件 | 登记在第十四章，标注影响范围与统一方向 |
| **【空缺】** | 当前没有明确规则 | 按第十五章的可执行约定补齐 |

### 1.2 权威来源顺序

出现冲突时，按以下顺序判定"哪个算规范"：

1. `src/styles/shell/tokens.css` —— 语义值的**唯一来源**
2. `src/styles/shell/tailwind-bridge.css` —— 语义值到 Tailwind 颜色名的**单向映射**
3. `src/styles/shell/shell.css` —— 壳层结构、控件与响应式
4. `src/style.css` —— `@theme` 映射、图表色、科技分支色、全局焦点环
5. 页面皮肤 `src/views/OverviewView.css`、`src/views/GalaxyView.css`、`src/styles/settings.css`
6. 组件内 `<style scoped>` 与 Tailwind 工具类

**反向覆盖是被禁止的**：桥接层不得重写 `--accent` 等基础令牌（这正是 [审计 P0-01](../reviews/REVIEW_UI_2026-12-05.md#5-根因与修复要点) 修掉的循环引用）。

### 1.3 不适用范围

- `docs/` 是 `vite build` 产物，不属于文档体系，也不参与视觉规范。
- `public/icons/` 下的图标**素材**规范见 [图标设计规范 v2](icons/DESIGN_ICON_SYSTEM_V2.md)，本文只规定**界面内图标的尺寸与配对**。

---

## 二、设计原则

**【现行】** 以下六条可以从现有代码直接读出来，不是事后总结的口号——每条都对应具体的实现约束。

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

> 依据：审计 [P1-09](../reviews/REVIEW_UI_2026-12-05.md)、[P2-19](../reviews/REVIEW_UI_2026-12-05.md)；现网 `opacity-*` 仅剩 17 处 `opacity-10`（装饰）与 5 处 `opacity-60`（原生控件豁免）。

### P6 · 主题是三维可配置，不是两套皮肤

`data-theme`（light/dark/auto）× `data-accent`（5 套）× `data-platform`（win/mac）三轴独立；叠加 `data-material`（on/off）、`--win-opacity`、`--win-blur`、`--motion-duration` 四个连续参数。

**推论**：任何新样式必须在这 3×5×2 组合下都成立，不允许出现"只在深色好看"的写法。

> 依据：[prefsStore.ts](../../src/stores/prefsStore.ts) `applyAppearance()`。

### P7 · 动效克制且可关闭

默认时长 **150ms**（`--dur`），缓动 `cubic-bezier(0.2, 0.75, 0.25, 1)`（`--ease`）。装饰性动画（星尘、扫描线、呼吸）只出现在沉浸页，且必须响应 `prefers-reduced-motion` 与 `data-reduced`。

---

## 三、视觉分层模型

**【现行】** 这是理解整个界面的关键：仓库里同时存在三套视觉语言，它们不是"没统一"，而是**分工不同**。

| 层 | 载体 | 语言特征 | 令牌来源 | 典型文件 |
| --- | --- | --- | --- | --- |
| **L1 壳层** | 导航轨道、抽屉、标题栏、状态栏、右抽屉、活动日志、工具面板 | 精确像素、5/8px 圆角、11–14px 字号、`--hover` 中性悬停 | `tokens.css` 原生变量 + `.app-*` 类 | `shell.css`、`components/shell/*` |
| **L2 内容** | 基地六个子页、对话框、表单、卡片列表 | Tailwind 工具类 + shadcn 原语，被壳层令牌**收敛** | `tailwind-bridge.css` → `bg-card`/`text-muted-foreground` | `views/Factory*`、`components/factory/*` |
| **L3 沉浸** | 启动台、总览甲板、星图 | 展示级字号、玻璃材质、氛围渐变、装饰动画 | 令牌 + 页面私有变量（`--planet-accent`、`--galaxy-panel-bg`） | `HomeView.vue`、`OverviewView.css`、`GalaxyView.css` |

### 3.1 层间边界规则

- **L1 不进 L2**：内容页不要用 `.app-panel`、`.app-stat` 这类壳层内容皮肤（它们实际已无人使用，见 [D-10](#d-10-壳层内容皮肤整层失效)）。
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

**【现行】** `tokens.css` 把颜色分成 8 组，组内浅/深各一套。**不要跨组借用**——例如不要用 `--nav-solid` 当卡片底。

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

**【现行】** `data-accent` 控制，浅/深各有一套独立取值（深色不是简单提亮，而是降低饱和度并反转前景）：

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

**【现行】** 唯一 UI 字族是 `--font-ui`，按平台切换，业务代码**不要**声明 `font-family`：

| 平台 | 取值 |
| --- | --- |
| 默认 / `data-platform="win"` | `"Segoe UI Variable Text", "Segoe UI", system-ui, "Microsoft YaHei UI", "Microsoft YaHei", sans-serif` |
| `data-platform="mac"` | `-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", "Microsoft YaHei", sans-serif` |

例外（合法）：等宽场景用 `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`，出现在坐标、ID、计数、`.app-kbd` 等"机器读数"位置。

> 注意：`style.css` 的 `body` 仍写着 `system-ui, -apple-system, ...` 一套独立栈，但会被 `tailwind-bridge.css` 的 `html:root body { font-family: var(--font-ui) }` 覆盖——**实际生效的是 `--font-ui`**。

### 5.2 令牌字号

**【现行】** 7 档，定义在 `tokens.css`：

| 令牌 | 值 | 用途 | 实际引用次数 |
| --- | --- | --- | --- |
| `--fs-11` | 11px | 辅助说明、徽标、状态栏、键帽 | 41 |
| `--fs-12` | 12px | 壳层正文、控件文字、表格 | 41 |
| `--fs-13` | 13px | 应用根字号、页面标题栏文字 | 7 |
| `--fs-14` | 14px | 抽屉标题、卡片标题 | 2 |
| `--fs-16` | 16px | 页面主标题 | 3 |
| `--fs-20` | 20px | 统计大数值 | 2 |
| `--fs-28` | 28px | 预留 | **0（未使用）** |

### 5.3 实际字号普查（关键偏差）

**【偏差】** 内容区几乎不使用令牌字号，而是写死像素。全仓库 `text-[Npx]` 共 452 处：

| 写法 | 次数 | 实际语义 |
| --- | --- | --- |
| `text-[10px]` | **307** | 微标签：单位、计数、时间、图例、徽标 |
| `text-[11px]` | 133 | 辅助说明、卡片描述 |
| `text-[9px]` | 5 | 密集画布（`BuildingTile`、`TechTreeNode`） |
| `text-[13px]` | 4 | 列表主标题（聊天会话名） |
| `text-[12px]` | 2 | 偶发 |
| `text-[15px]` | 1 | 首页品牌标语 |

L3 页面另有一套更细的阶梯（`8 / 8.5 / 9 / 9.5 / 10 / 10.5 / 11 / 11.5 / 12 / 13 / 14 / 15 / 17 / 18+` + `clamp()`），集中在 `OverviewView.css` 与 `GalaxyView.css`。

**结论**：项目事实上的字号阶梯是 **9 / 10 / 11 / 12 / 13 / 14 / 16 / 20**，而令牌只承认 7 档且缺 10px 这一最常用档位。这是 [D-01](#d-01-字号令牌缺-10px-档)。

### 5.4 层级用法（现行惯例）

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

**【偏差】** 字重使用了非标准值：`650`（最常用）、`680`（L3 标题）、`550`（`.app-mini-info b`）。CSS 允许 1–1000 任意整数，可变字体下有效，但 `system-ui` 在部分 Windows 版本会回落到 700。

- 【建议】统一到 **400 / 500 / 600 / 650 / 700** 五档；`680` 收敛为 `650`，`550` 收敛为 `500`。
- **【现行】** 所有数值必须加 `font-variant-numeric: tabular-nums`（或 Tailwind `tabular-nums`），否则资源跳动时列会抖。

---

## 六、间距

### 6.1 两套节奏

**【现行】** 存在两套并行的间距节奏，各有其合理性：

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
| 移动端页面内边距 | `16px 14px 24px` | `@media (max-width: 680px)` |
| 统计卡内边距 | `10px 12px` | `.app-stat` |
| 面板头 / 面板体 | `9px 12px` / `10px 12px` | `.app-panel-hd` / `.app-panel-bd` |
| 抽屉条目 | `7px 10px`，最小高 36px | `.app-drawer-item` |
| 轨道按钮 | 44×44 | `.app-rail-btn` |

### 6.3 【建议】间距阶梯

新增代码按 4px 网格取值，L1 允许 8px 网格的 2px 偏移（如 10px、14px 用于垂直微调）：

```
2 · 4 · 6 · 8 · 10 · 12 · 14 · 16 · 20 · 24 · 32
```

禁止出现 3 / 5 / 7 / 9 / 11 / 13 / 15px 这类奇数间距——它们会让 1x 屏出现半像素模糊。

---

## 七、圆角

### 7.1 令牌

**【现行】** 三个语义圆角，随平台变化：

| 令牌 | 默认 / win | mac | 语义 |
| --- | --- | --- | --- |
| `--r-card` | 8px | 10px | 卡片、面板、窗口分区、浮层 |
| `--r-ctl` | 5px | 7px | 按钮、输入框、下拉、键帽 |
| `--r-nav` | 5px | 8px | 导航条目 |
| `--radius` | = `--r-card` | = `--r-card` | shadcn 体系的基准半径 |

Tailwind 侧通过 `@theme` 派生：`--radius-sm: calc(--radius - 4px)` → 4px，`--radius-md` → 6px，`--radius-lg` → 8px，`--radius-xl` → 12px。

### 7.2 实际分布

**【偏差】** 全仓库出现 **14 种**圆角值：

| 值 | 出现次数 | 典型位置 | 判定 |
| --- | --- | --- | --- |
| 4px | 36（`rounded` / `rounded-sm`） | 徽标、键帽、小标签 | 可归入 `--r-sm` |
| 5px | 令牌 | 壳层控件 | 规范值 |
| 6px | 128（`rounded-md`） | 内容区按钮、输入、内嵌块 | 应映射 `--r-ctl` |
| 7px | 少量 | 星图紧凑按钮 | 应归入 6 或 8 |
| 8px | 79（`rounded-lg`） | 卡片、面板 | 规范值 `--r-card` |
| 9px | 4 | 设置页按钮 | 应归入 8 |
| 10px | 少量 | 抽屉条目、星图条目 | mac 的 `--r-nav`，win 下越界 |
| 11px | 2 | `.app-mark`、总览 pod 移动端 | 应归入 12 |
| 12px | 22（`rounded-xl`） | shadcn Card 默认、浮层 | 浮层规范值 |
| 14px | 多处 | 总览 pod / 页脚 / 星图图例 | L3 专属 |
| 15px | 1 | 星图名单面板 | L3 专属 |
| 16px | 3（`rounded-2xl`） | 移动端星图面板 | L3 专属 |
| 18px | 1 | 星图详情面板 | L3 专属 |
| 22px | 1 | pod 光晕 | 装饰 |

### 7.3 【偏差】卡片双几何

同一个 `Card` 组件在两种祖先下渲染出不同几何：

| 上下文 | 圆角 | 内边距 | 阴影 | 依据 |
| --- | --- | --- | --- | --- |
| `.app-main-card` 内 | 8px | `11px 13px 8px`（头）/ `0 13px 13px`（体） | 无 | `shell.css` 收敛段 |
| 对话框 / 登录页内 | 12px | 24px（`py-6` + 默认） | `shadow-sm` | `Card.vue` 原始类 |

**影响范围**：所有在 Dialog 里放 Card 的组件（`BatchConfigDialog`、`FactoryStatsDialog`、`ZoneDialog`、`BuildLibraryDialog`）与登录页的卡片，视觉比页面内卡片"更松、更圆"。

**统一方向**：Dialog 内也应视为 L2，建议把收敛选择器从 `.app-main-card [data-slot="card"]` 扩展为 `:where(.app-main-card, [data-slot="dialog-content"]) [data-slot="card"]`，或在 Dialog 内改用 `app-panel` 语义（需先解决 D-10）。

### 7.4 【建议】圆角语义表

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

**【现行】** 只有**一个**阴影令牌：

```css
--shadow-pop: 0 14px 38px rgba(22,31,44,.22), 0 2px 8px rgba(22,31,44,.10);  /* 浅色 */
--shadow-pop: 0 16px 44px rgba(0,0,0,.50),   0 2px 8px rgba(0,0,0,.35);     /* 深色 */
```

使用点：`.app-right-card`（窄屏浮层化）、`[data-slot="dialog-content"]`、`[data-slot="popover-content"]`、`[data-slot="select-content"]`、`[data-slot="tooltip-content"]`。

**规则**：内容区卡片**不加阴影**（`box-shadow: none`），层级靠 `--surface-2` 底 + `--line` 边框表达。阴影只用于"脱离文档流"的浮层。

### 8.2 材质系统

**【现行】** 材质是可选装饰层，开关是 `data-material="on|off"`，连续参数由 `prefsStore` 写入：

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

**【现行】** 只有登记在 `shell.css` 的 `:where(...)` 列表里的浮层才享受 popover 材质，内容卡与输入控件**刻意不享受**，否则整页会失去可读性：

```
[data-slot="dialog-content"]、[data-slot="scrollable-dialog-content"]、
[data-slot="alert-dialog-content"]、[data-slot="sheet-content"]、
[data-slot="popover-content"]、[data-slot="select-content"]、
.factory-float-panel、.chat-float、.tech-popover、
.factory-context-menu、.market-sheet、.guide-card、.guide-toolbar、.hint-toast
```

新增浮层必须加入该列表，否则材质开启时会是一块不透明色板。

### 8.4 【偏差】非令牌阴影

| 位置 | 值 | 问题 |
| --- | --- | --- |
| `settings.css`（6 处） | `0 24px 70px rgba(22,31,44,.25)` / `0 26px 80px rgba(0,0,0,.52)` | 设置窗口用独立阴影对，与 `--shadow-pop` 并行 |
| `OverviewView.css` | `0 26px 64px -40px`、`0 30px 70px -40px` | L3 大负扩散，可接受但未标注 |
| `GalaxyView.css` | `0 24px 60px -34px`、`0 32px 90px -34px` | 同上 |

**统一方向**：`settings.css` 的两对阴影提升为 `--shadow-window`（窗口级）与 `--shadow-pop` 并列，纳入令牌；L3 阴影保留但需在每个使用点加注释说明"大负扩散是刻意的景深感"。

---

## 九、图标

### 9.1 图标库

**【现行】** 界面图标统一 `lucide-vue-next`（`components.json` 中 `"iconLibrary": "lucide"`），线性风格，默认 `stroke-width: 2`，`currentColor` 着色。

**规则**：图标颜色永远继承文字色（`color: inherit`），不单独设色。需要强调时给**父容器**设 `--accent-ink`，而不是给 `svg` 加 class。

### 9.2 尺寸阶梯

**【偏差】** 实测尺寸：`11 / 12 / 13 / 14 / 15 / 16 / 17 / 21`（壳层 CSS 硬编码）+ `w-3 / w-3.5 / w-4 / size-4`（内容区 Tailwind）。

| 上下文 | 现行尺寸 | 依据 |
| --- | --- | --- |
| 轨道主图标 | 21px | `.app-rail-btn svg` |
| 标题栏图标 | 15px | `.app-tb-btn svg` |
| 抽屉条目图标 | 16px | `.app-drawer-item svg` |
| 页面头图标 | 16px（容器 30×30） | `.app-page-head .ph-ic svg` |
| 区块标题图标 | 15px | `.app-sec-tt svg` |
| 面板头 / 键值 / 台账 | 14px | `.app-panel-hd svg`、`.app-kv`、`.app-ledger-row .k svg` |
| 状态栏 / 工具坞 | 14px | `.app-tool-btn svg` |
| 统计标签 | 13px | `.app-stat .lb svg` |
| 徽标内图标 | 12px | `.app-badge svg` |
| 内容区通用 | 16px（`w-4 h-4`） | 105 处 |
| 内容区紧凑 | 14px（`w-3.5 h-3.5`） | 75 处 |
| 内容区最小 | 12px（`w-3 h-3`） | 64 处 |

### 9.3 【建议】三级图标尺寸

| 级别 | 尺寸 | 用于 |
| --- | --- | --- |
| 主 | 16px | 按钮内、列表项、区块标题、页面头 |
| 辅 | 14px | 徽标旁、表格行、紧凑按钮、状态栏 |
| 微 | 12px | 徽标内、行内提示、计数旁 |

21px 只用于轨道（图标是唯一视觉标识，需要更大触达面积），15px 与 17px 收敛到 16px。

### 9.4 图标与文字的配对

**【现行】** 图标与文字间距用 `gap`，不用 margin：

| 组合 | 间距 |
| --- | --- |
| 按钮内图标 + 文字 | `gap: 6px`（壳层）/ `gap-1.5`、`gap-2`（内容） |
| 徽标内 | `gap: 4px` |
| 标题 + 图标 | `gap: 7px` |
| 列表项 | `gap: 9px` |

图标**不做垂直微调**，靠 `align-items: center` 对齐；`align-items: baseline` 仅用于台账行（`.app-ledger-row`）。

### 9.5 内容图标（非界面图标）

`public/icons/` 下的材料/建筑图标是**美术资源**，走 `FactoryIcon` 组件，规格见 [图标设计规范 v2](icons/DESIGN_ICON_SYSTEM_V2.md)。它们与 lucide 图标不共享尺寸体系，`FactoryIcon` 的 `size` 属性为 `xs/sm/md/lg`，fallback 字号 9px。

---

## 十、布局与栅格

### 10.1 六区壳层

**【现行】** `AppShell.vue` 固定结构，六个区域 + 浮层：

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

浮层：`.app-side-scrim`（抽屉遮罩）、`.app-modal-scrim`（z-200）、`.app-dialog-scrim`（z-240）、`ToolPanels`、`CommandPalette`、`SettingsWindow`、`GuideOverlay`、`HintToast`、`Sonner`。

### 10.2 尺寸令牌

| 令牌 | 值 | 移动端（≤680） |
| --- | --- | --- |
| `--rail-w` | 64px | 56px（轨道转为底部横条，高 56） |
| `--drawer-w` | 248px | 224px（转为左侧抽屉，宽 `min(320px, 86vw)`） |
| `--right-w` | 292px | `min(340px, 92vw)`（转为右侧抽屉） |
| `--tb-h` | 40px（win）/ 46px（mac） | 52px |
| `--status-h` | 30px | 40px |

### 10.3 页面容器三种模式

**【现行】** `AppShell.vue` 按路由返回不同 `pageClass`：

| 路由 | class | 含义 |
| --- | --- | --- |
| `/base`、`/galaxy`、`/overview` | `app-page-scroll--flush app-page-scroll--contain` | 无内边距、不滚动，页面自管布局 |
| `/` | `app-page-scroll--flush` | 无内边距，但可滚动（登录页） |
| 其余 | `app-page-scroll` | 标准 `22px 24px 26px` 内边距 |

### 10.4 内容栅格

**【现行】** 内容页使用 Tailwind 栅格，实际惯例：

| 场景 | 栅格 | 示例 |
| --- | --- | --- |
| 统计条（壳层） | `repeat(6, 1fr)` → 3（≤1100）→ 2（≤680） | `.app-stat-grid` |
| 键值对（壳层） | `repeat(2, 1fr)` | `.app-kv-grid` |
| 快捷磁贴（壳层） | `repeat(3, 1fr)` → 2（≤680） | `.app-quick-grid` |
| 卡片列表 | `1 → md:2 → xl:3` | `FactoryOutpostView` 前哨卡 |
| 表单行 | `md:grid-cols-[1fr_12rem_auto]` | 新建前哨表单 |

### 10.5 全屏模式

**【现行】** 三种路由级全屏，通过 `.app-desktop` 的状态类实现：

| 类 | 路由 | 隐藏 | 目的 |
| --- | --- | --- | --- |
| `.is-login` | `/` | 轨道、抽屉、标题栏、快捷操作、日志、状态栏 | 沉浸式启动台 |
| `.is-galaxy` | `/galaxy` | 同上 + 右抽屉 | 星图需要完整画布 |
| `.is-overview` | `/overview` | 仅把主卡变透明 + 铺氛围层 | 让壁纸透出 |

**规则**：新增全屏页面必须在此处登记，并在 `shell.css` 补对应规则；不要用页面内 `position: fixed` 覆盖壳层。

### 10.6 【建议】内容页标准骨架

新增基地子页按此顺序组装，避免每个页面各自发明结构：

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

**【现行】** 断点定义在 `shell.css`，与 `uiStore.ts` 的 `matchMedia` **必须保持一致**（后者决定 JS 侧的浮层行为）：

| 断点 | 行为 | JS 对应 |
| --- | --- | --- |
| `≤1360px` | 右抽屉从"常驻栏"变为"浮层"，`--shadow-pop` + 绝对定位 | `RIGHT_MQ` |
| `≤1100px` | 抽屉变为浮层，`.app-hide-1100` 隐藏次要元素 | `DRAWER_MQ` |
| `≤680px` | 轨道转底部横条、标题栏加高、卡片去圆角、内边距收紧 | `MOBILE_MQ` |
| `≤380px` | 隐藏启动台图标 | —— |
| `≤340px` | 轨道按钮 44→38px | —— |

### 11.2 页面级断点

**【偏差】** 全仓库共 **15 个**不同媒体查询断点，页面皮肤各自为政：

| 来源 | 断点 |
| --- | --- |
| 壳层 `shell.css` | 1360 / 1100 / 680 / 380 / 340 |
| 总览甲板 `OverviewView.css` | 1180 / 980 / 820 / 640 / 480 |
| 星图 `GalaxyView.css` | 1180 / 900 / 720 / 460 |
| 设置窗口 `settings.css` | 760 / 720 / 680 |
| 首页与聊天（`HomeView`、`HomeBriefing`、`HeroOrbitScene`、`ChatPanel`） | 639 |
| Tailwind 默认 | 640 / 768 / 1024 / 1280 / 1536 |

注意 `639` 与 `640` 同时存在：首页系用 639，总览用 640，相差 1px 却分属两套写法。

### 11.3 【偏差】680 与 640 错位

壳层在 **680px** 切换到移动布局（底部导航、卡片去圆角），但 Tailwind 的 `sm:` 在 **640px** 生效。在 641–680px 区间，页面已经按桌面排版（`sm:grid-cols-2` 生效），壳层却仍是移动态，会出现"底部导航 + 双列卡片"的挤压组合。

**影响范围**：所有使用 `sm:` 前缀的内容页（123 处），在 641–680px 的窄窗口/分屏下最明显。

**统一方向**：把 `MOBILE_MQ` 与壳层断点统一到 **640px**（与 Tailwind 对齐，改动面最小），或反向在 `@theme` 里把 `--breakpoint-sm` 覆写为 680px。**推荐前者**：壳层只需改 3 处 `@media`，而 Tailwind 侧 123 处不用动。

### 11.4 【建议】断点约定

| 名称 | 值 | 语义 |
| --- | --- | --- |
| `sm` | 640px | 移动 / 桌面分界（壳层同步） |
| `md` | 768px | 双列 → 三列 |
| `lg` | 1024px | 侧栏常驻可行 |
| `xl` | 1280px | 完整三栏 |
| `2xl` | 1536px | 宽屏增强 |

页面皮肤如需额外断点，只允许取上表值，并在文件头注释说明用途。`1180`、`980`、`820`、`720`、`460` 等存量值逐步向最近的档位迁移。

---

## 十二、组件状态与交互反馈

### 12.1 状态全集

**【现行】** 任何可交互元素必须定义以下状态，缺一不可：

| 状态 | 视觉表达 | 令牌 |
| --- | --- | --- |
| 默认 | 边框 `--line`，底 `--ctl-bg` | —— |
| 悬停 | 边框 `--line-strong`；或底 `--hover` | `--hover` |
| 按下 | 底 `--active` | `--active` |
| 焦点 | 2px `--focus` 环，offset 2px | `--focus` |
| 选中 | 底 `--selection-bg` + 2px `--accent` 左标 | `--selection-bg` |
| 展开 | 底 `--accent-soft`，字 `--accent-ink` | `--accent-soft` |
| 禁用 | 底 `--disabled-bg`，字 `--disabled-ink`，`cursor: not-allowed`，**不压 opacity** | `--disabled-*` |
| 错误 | 边框 `--danger`，`aria-invalid="true"` | `--danger` |
| 加载 | 图标旋转 / 骨架屏，禁用交互 | —— |
| 空 | 图标 + 一句说明 + 可选操作 | `--text-3` |

### 12.2 焦点环

**【现行】** 全局规则，三层保障：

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
- 复选框、单选框、开关**保留**外环。

### 12.3 禁用态

**【现行】** 已 token 化，禁止 `opacity`：

| 控件 | 禁用样式 | 依据 |
| --- | --- | --- |
| Button | `--disabled-bg` / `--disabled-ink` / `border-transparent` / `opacity-100` | `ui/button/index.ts` |
| Input / SelectTrigger | `--surface-3` / `--text-2` / `opacity-100` | `ui/input/Input.vue` |
| `.app-btn` | `--surface-3` / `--text-2` / `opacity: 1` | `shell.css` |
| `.app-quick-act` | 同上 | `shell.css` |
| Checkbox / Switch | `opacity: 0.6`（**唯一豁免**） | 原生控件，避免覆盖 checked 态 |

### 12.4 选中态

**【现行】** 两套语义，按"是否列表"区分：

| 场景 | 底 | 文字 | 指示器 |
| --- | --- | --- | --- |
| 导航项（轨道 / 抽屉） | `--accent-soft` | `--accent-ink` | 2–3px `--accent` 左标（抽屉 2px、轨道 3px） |
| 列表行（聊天、星图名单） | `--selection-bg`（中性 12%） | `--text-1` | 2px `--accent` 内阴影左标 |
| 分段控件（星图视图切换） | `--accent` 实心 | `--on-accent` | 无 |
| 标签页 | `--background` + 阴影 | `--text-1` | 无 |

**不要**把列表选中做成 `--accent-soft`——审计 P0-04 修的就是这个问题。

### 12.5 动效

**【现行】**

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--dur` | 150ms | 默认过渡 |
| `--ease` | `cubic-bezier(0.2, 0.75, 0.25, 1)` | 默认缓动 |
| `--motion-duration` | 220ms（用户可调 0–500） | **仅设置窗口消费** |

实测过渡时长：`150ms` × 48、`200ms` × 4、`180ms` × 3、`160ms` × 3、`420ms` × 2（进度条宽度）、`360ms` × 1。

**【建议】** 三档即可：`120ms`（微反馈：hover、按下）、`150ms`（默认）、`240ms`（面板进出）。进度条等数值动画允许 `400ms` 并配 `cubic-bezier(0.22, 1, 0.36, 1)`。

### 12.6 降低动效

**【现行】** 双通道，两者都必须存在：

```css
@media (prefers-reduced-motion: reduce) { … animation-duration: 0.01ms !important; }
html[data-reduced="true"] { … animation-duration: 0.01ms !important; }
```

L3 页面另需单独关闭装饰动画（`.galaxy-aurora`、`.galaxy-scanlines`、`.galaxy-dossier-reticle` 等），因为它们的 `animation` 是长周期无限循环。

### 12.7 反馈层级

**【现行】** 按"打断程度"分四级，不要越级：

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

**【现行】** 两套按钮并存，按层选择：

| 层 | 组件 | 高度 | 圆角 | 字号 |
| --- | --- | --- | --- | --- |
| L1 | `.app-btn` | 30px（`.sm` 26px） | `--r-ctl` | 12px（`.sm` 11px） |
| L2 | `<Button>` | 36px（`default`）/ 32px（`sm`）/ 40px（`lg`） | `rounded-md` → 6px | 14px（`text-sm`） |

**变体语义**（两套一致）：

| 语义 | L1 | L2 | 用于 |
| --- | --- | --- | --- |
| 主操作 | `.primary` | `default` | 每屏**最多一个** |
| 次操作 | 默认 | `outline` | 并列操作 |
| 弱操作 | `.ghost` | `ghost` | 工具、行内操作 |
| 危险 | `.danger` | `destructive` | 删除、拆除、重置 |
| 纯文字 | —— | `link` | 跳转 |

**尺寸实测问题**：`size="sm"` 用了 159 次，`h-6`（24px）覆盖 28 次、`h-7`（28px）21 次、`h-8` 5 次。即内容区实际有 **24 / 28 / 32 / 36** 四档按钮高度。

**【建议】** 收敛为三档：**24px（行内）/ 28px（紧凑）/ 32px（默认）**，去掉 36px 默认档（内容区几乎无人使用），与壳层 26/30px 保持"同一节奏、不同基准"的观感。

**规则**：
- 图标按钮必须带 `aria-label` 与 `title`。
- 按钮内图标 16px，与文字间距 6px。
- 同一行内不出现两个主操作按钮。

### 13.2 表单

**【现行】**

| 控件 | 高度 | 圆角 | 字号 | 焦点 |
| --- | --- | --- | --- | --- |
| `Input` | 36px（`h-9`） | 6px | 16px（移动）/ 14px（`md:`） | 无外环，`aria-invalid` 变红边 |
| `SelectTrigger` | 36px / 32px（`sm`） | 6px | 14px | 无外环 |
| `.app-field` | 30px | 5px | 12px | 无外环 |
| `Checkbox` | 16px | 4px | —— | 保留外环 |
| `Switch` | 24×44 | 999px | —— | 保留外环 |

**规则**：
- 标签用 `<Label>`，与控件间距 `6px`；必填不标星号，改为在说明里写"（必填）"。
- 校验信息紧贴字段下方，字号 11px，色 `--danger`；**不要**用 Toast 报字段错误。
- 输入框内不要放图标按钮，需要时用右侧独立按钮。
- 数字输入统一右对齐 + `tabular-nums`。

**【偏差】** Input 默认 `text-base`（16px）只在移动端生效（`md:text-sm`），导致桌面 14px / 移动 16px 的跳变；而壳层 `.app-field` 恒为 12px。同一个表单里混用两种控件会出现明显字号差。

### 13.3 卡片

**【现行】** 三种卡片语义，**不要混用**：

| 语义 | 载体 | 视觉 | 用于 |
| --- | --- | --- | --- |
| 主卡 | `.app-main-card` | 1px `--line` + `--surface` + `--r-card` | 页面唯一大容器 |
| 内容卡 | `<Card>` | 被收敛为 `--surface-2` + `--r-card` + 无阴影 | 列表项、表单块 |
| 内嵌块 | `div.rounded-md.border` + `bg-muted/20` | 6px + `--surface-3` 半透 | 卡片内的小指标组 |

**规则**：
- 卡片不嵌套超过两层（主卡 → 内容卡 → 内嵌块，到此为止）。
- 卡片标题 14px/650，描述 11px/`--text-3`，正文 12–13px。
- 卡片**不加阴影**；需要突出时加深边框或换 `--surface-solid` 底。
- 卡片列表用 `grid`，不用 `flex-wrap`，避免宽度不齐。

### 13.4 导航

**【现行】** 四级导航：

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

**【现行】**

| 类型 | 组件 | 圆角 | 阴影 | 材质 |
| --- | --- | --- | --- | --- |
| 对话框 | `DialogContent` | 10px（`--r-card + 2`） | `--shadow-pop` | 是 |
| 可滚动对话框 | `ScrollableDialogContent` | 同上 | 同上 | 是 |
| 确认框 | `AlertDialogContent` | 同上 | 同上 | 是 |
| 抽屉面板 | `SheetContent` | 同上 | 同上 | 是 |
| 气泡 | `PopoverContent` | 8px | `--shadow-pop` | 是 |
| 下拉 | `SelectContent` | 8px | `--shadow-pop` | 是 |
| 提示 | `TooltipContent` | 5px | `--shadow-pop` | 否（实底） |
| 浮动面板 | `.factory-float-panel` | 12px | `shadow-2xl` | 是 |
| Toast | `Sonner` | `--radius` | 库默认 | 是 |

**规则**：
- 遮罩统一 `--scrim`（浅 30% / 深 52%），不要用 `bg-black/50`。
- 浮层层级：侧栏遮罩 30 → 抽屉 55 → 模态遮罩 200 → 对话框 240 → Toast 最高。
- 对话框宽度：`sm:max-w-lg` 起步，表单类可到 `max-w-2xl`，不再更宽。
- 关闭按钮固定在右上角，图标 16px，色 `--text-2`，**不加 opacity**。

### 13.6 数据展示

**【现行】**

| 组件 | 规则 |
| --- | --- |
| `Table` | 表头 11px/`--text-3`，单元格 12px；行高 36px；数字列右对齐 + `tabular-nums` |
| `Badge` | 高度 18px，圆角 999px，字号 11px，`padding: 0 7px` |
| `Progress` | 高 4–6px，圆角 999px，槽 `--surface-3`，条 `--accent` |
| 统计卡 | 标签 11px/`--text-3`，数值 20px/650，单位 11px |
| 台账行 | 虚线分隔 `--line`，键 `--text-2`，值 `--text-1` + 600 + `tabular-nums` |

**规则**：数值必须等宽；单位用 `--text-3` 且字号小一档；增减用 `--success` / `--danger`，**不要**用 `--accent`。

### 13.7 空状态与骨架

**【现行】**

- 空状态：居中、`--text-3`、字号 11–12px、可选一个次操作按钮；图标 24–32px，**不加 opacity**。
- 骨架屏：`Skeleton` 组件，底 `--surface-3`，不做闪烁动画（用 `pulse` 时需尊重 `prefers-reduced-motion`）。
- 空状态**不使用**插画，保持信息密度一致。

---

## 十四、偏差总表

**【偏差】** 以下 13 项为本次核对确认的现存冲突，按影响面排序。ID 供后续提交引用（如 `fix(ui): 收敛 D-01 字号令牌`）。

### D-01 字号令牌缺 10px 档

| 项 | 内容 |
| --- | --- |
| 现状 | `--fs-*` 最小档为 11px，但内容区 `text-[10px]` 用了 **307 处**，另有 `text-[9px]` 5 处 |
| 冲突对象 | `tokens.css` 的 7 档字号阶梯 |
| 影响范围 | 全部内容页与工厂组件（`FactoryView` 42、`InstancePanel` 31、`FactoryOutpostView` 27、`TechDetailPanel` 22、`FactoryDiagnostics` 22…） |
| 统一方向 | 在 `tokens.css` 增加 `--fs-10: 10px`（密集画布再增 `--fs-9: 9px` 并注明仅限画布），Tailwind 侧补 `text-2xs` / `text-3xs` 工具类，逐步替换 `text-[Npx]` |
| 优先级 | P1（改动面最大，收益最直接） |

### D-02 卡片双几何

| 项 | 内容 |
| --- | --- |
| 现状 | `Card` 在 `.app-main-card` 内为 8px/13px 内边距/无阴影；在 Dialog 与登录页内为 12px/24px 内边距/`shadow-sm` |
| 冲突对象 | 第七章圆角、第八章阴影 |
| 影响范围 | `BatchConfigDialog`、`FactoryStatsDialog`、`ZoneDialog`、`BuildLibraryDialog`、`HomeView` 内的所有 Card |
| 统一方向 | 扩展收敛选择器到 `[data-slot="dialog-content"]`，或在 Dialog 内改用内嵌块语义 |
| 优先级 | P1（对话框是最常打开的表面） |

### D-03 控件高度 8 档

| 项 | 内容 |
| --- | --- |
| 现状 | 24（`h-6`）/ 26（`.app-btn.sm`）/ 28（`h-7`）/ 30（`.app-btn`）/ 32（`sm`）/ 36（`default`）/ 40（`lg`）/ 44（轨道） |
| 冲突对象 | 6.3 间距阶梯、13.1 按钮尺寸 |
| 影响范围 | 全部表单与操作区；同一行出现 24 与 32 并排时基线不齐 |
| 统一方向 | L2 收敛为 24/28/32 三档；L1 保留 26/30；轨道 44 视为触达面积例外 |
| 优先级 | P1 |

### D-04 断点三套并存

| 项 | 内容 |
| --- | --- |
| 现状 | 全仓库 15 个媒体查询断点：壳层 1360/1100/680/380/340、总览 1180/980/820/640/480、星图 1180/900/720/460、设置 760/720/680、首页系 639、Tailwind 640/768/1024/1280/1536 |
| 冲突对象 | 第十一章 |
| 影响范围 | 所有页面；641–680px 区间壳层与内容布局错位 |
| 统一方向 | 壳层 `MOBILE_MQ` 与 `@media` 从 680 改为 640；页面断点向 640/768/1024/1280 靠拢 |
| 优先级 | P1 |

### D-05 状态栏使用 Tailwind 调色板

| 项 | 内容 |
| --- | --- |
| 现状 | `StatusBar.vue` 用 `!text-amber-500`、`!text-cyan-500`、`!text-blue-500`、`!text-purple-500`、`!text-teal-500`、`!text-indigo-500`、`!text-emerald-500` 为 7 个指标着色，并用 `!` 强制覆盖 |
| 冲突对象 | P1 单一令牌源、4.6 色彩使用规则 |
| 影响范围 | 全局常驻状态栏；切换强调色/主题时颜色不变，且浅色下 `-500` 对比度偏低 |
| 统一方向 | 改为语义令牌：电力 `--warn`、仓储 `--info`、建筑 `--text-2`、科技 `--accent-ink`、联机 `--success`/`--danger`、存档 `--text-2`、终端 `--text-2` |
| 优先级 | P2（可见但非阻断） |

### D-06 告警文字硬编码 amber

| 项 | 内容 |
| --- | --- |
| 现状 | `InstancePanel.vue`（3 处）、`FactoryView.vue`（1 处）使用 `text-amber-600 dark:text-amber-400` |
| 冲突对象 | 4.3 状态色 |
| 影响范围 | 工厂实例面板的槽位告警、悬浮提示的产能问题 |
| 统一方向 | 改 `text-[var(--warn)]`，深色由令牌自动提亮 |
| 优先级 | P2 |

### D-07 星图图例色脱离语义

| 项 | 内容 |
| --- | --- |
| 现状 | `GalaxyView.css` 的 `.galaxy-legend-dot--own` 用 `#60a5fa`、`--scanned` 用 `#67e8f9`，与 `--success`/`--warn`/`--accent` 体系并行；`.galaxy-tab.is-active` 用 `--accent` 实心 |
| 冲突对象 | 4.6、12.4 |
| 影响范围 | 星图底部图例；切换强调色后图例与地图节点色不一致 |
| 统一方向 | 己方 `--accent`、信号 `--warn`、已扫描 `--info`；如需固定识别色，提取为 `--galaxy-own` / `--galaxy-scanned` 并纳入令牌 |
| 优先级 | P2 |

### D-08 总览浅色主题硬编码

| 项 | 内容 |
| --- | --- |
| 现状 | `OverviewView.css` 在 `html[data-theme='light']` 下写死 `#52657d`、`#3f5368`、`#566a82`、`#e8f1fc`、`#f3f7fc`、`#e7eef8`、`rgba(207,222,240,.55)` |
| 冲突对象 | P1、4.2 |
| 影响范围 | 总览页浅色模式；与 `--text-3`、`--window-solid` 的浅色取值形成两套灰阶，切换主题时色温跳变 |
| 统一方向 | 换成 `--text-3` / `--window-solid` 的 `color-mix` 表达；若确需更冷的灰，新增 `--text-3-cool` 令牌而非页面内写死 |
| 优先级 | P2 |

### D-09 阴影非令牌

| 项 | 内容 |
| --- | --- |
| 现状 | `settings.css` 6 处使用 `0 24px 70px rgba(22,31,44,.25)` / `0 26px 80px rgba(0,0,0,.52)` 两对窗口级阴影；L3 页面多处 `-40px` 大负扩散 |
| 冲突对象 | 8.1 |
| 影响范围 | 设置窗口、总览 pod、星图面板；与对话框的 `--shadow-pop` 观感不一致 |
| 统一方向 | 新增 `--shadow-window` 令牌承载设置窗口；L3 阴影保留但在使用点加注释 |
| 优先级 | P3 |

### D-10 壳层内容皮肤整层失效

| 项 | 内容 |
| --- | --- |
| 现状 | `shell.css` 定义了 `.app-stat`、`.app-stat-grid`、`.app-panel`、`.app-panel-hd/bd`、`.app-ledger`、`.app-kv-grid`、`.app-kv`、`.app-quick-grid`、`.app-quick-tile`、`.app-note`、`.app-progress`、`.app-section`、`.app-sec-tt`，**全部 0 引用**；`--fs-28` 亦 0 引用 |
| 冲突对象 | 3.1 层间边界 |
| 影响范围 | 维护成本与阅读误导：新人会以为内容页应该用这些类，实际页面用的是 shadcn Card |
| 统一方向 | 二选一：① 删除这批类，内容页统一走 L2；② 反向把内容页迁到这批类。**推荐 ①**，改动小且符合现有 90% 页面的写法 |
| 优先级 | P2（无功能影响，但影响可维护性） |

### D-11 页面切换过渡未定义

| 项 | 内容 |
| --- | --- |
| 现状 | `AppShell.vue` 使用 `<Transition name="page" mode="out-in">`，但全仓库无 `.page-enter-*` / `.page-leave-*` 定义 |
| 冲突对象 | 12.5 |
| 影响范围 | 所有路由切换；`mode="out-in"` 会让旧页面先卸载、再挂载新页面，中间有一帧空白 |
| 统一方向 | 补 150ms 淡入（`opacity 0→1` + `translateY(4px)→0`），并在 `prefers-reduced-motion` 下禁用；或移除 `Transition` 避免误导 |
| 优先级 | P2 |

### D-12 动效偏好只在设置页生效

| 项 | 内容 |
| --- | --- |
| 现状 | `--motion-duration` 由 `prefsStore` 写入，全仓库 42 处 `var(--motion-duration)` **全部集中在 `settings.css`**；`shell.css`（10 处 `var(--dur)`）与内容区 Tailwind `transition-*`（默认 150ms）均忽略该偏好 |
| 冲突对象 | P7、12.5 |
| 影响范围 | 用户把"动效时长"调到 0 或 500ms 时，只有设置窗口响应，其余界面不变——设置项失效 |
| 统一方向 | 把 `--dur` 改为 `var(--motion-duration, 150ms)`，让壳层与内容区共享同一偏好；或明确该设置仅作用于设置窗口并改文案 |
| 优先级 | P2（属"设置不生效"，用户可感知） |

### D-13 悬停色两套语义

| 项 | 内容 |
| --- | --- |
| 现状 | 壳层用中性底 `var(--hover)`（`--text-1` 6.5%），内容区用 `hover:bg-accent`（**30 处**，即 `--accent-soft`，强调色 13%）。同一个"悬停"在轨道上是灰、在卡片里是淡蓝 |
| 冲突对象 | 12.1 状态全集 |
| 影响范围 | 所有 shadcn `ghost` / `outline` 变体（按钮、下拉项、标签页、命令面板条目）；切换强调色时内容区悬停色跟着变，壳层不变 |
| 成因 | `hover:bg-accent` 是 shadcn 默认配方，`tailwind-bridge.css` 把 `--color-accent` 指向 `--accent-soft` 后，它变成了品牌色淡底 |
| 统一方向 | 二选一并写进规范：① 把桥接层的 `--color-accent` 改为 `var(--hover)`，让内容区悬停回归中性（改动 1 行，影响 30 处）；② 承认"内容区悬停带品牌色"是有意设计，在 12.1 补一行例外说明。**推荐 ①**，与 P3「中性优先」一致 |
| 优先级 | P2 |

---

## 十五、落地约定（【空缺】补齐）

### 15.1 新增页面检查清单

- [ ] 路由在 `AppShell.vue` 的 `pageClass` 中登记（标准 / flush / contain）
- [ ] 页头用 `FactoryPageHeader`，全页只有一个 `h1`
- [ ] 颜色只用语义令牌或 `bg-card` / `text-muted-foreground` 等桥接类
- [ ] 字号从 5.3 的阶梯取值，不新增 8.5 / 10.5 / 11.5 这类半档
- [ ] 间距落在 4px 网格
- [ ] 圆角取 7.4 的五档语义值
- [ ] 交互元素具备 12.1 的十个状态
- [ ] 数值加 `tabular-nums`
- [ ] 在 640 / 768 / 1024 / 1280 四个宽度下无溢出、无重叠
- [ ] 浅色 + 深色 + 5 套强调色下无对比度问题
- [ ] `prefers-reduced-motion` 下无残留动画
- [ ] 键盘可完整操作，焦点环可见

### 15.2 命名约定

| 对象 | 约定 | 示例 |
| --- | --- | --- |
| 壳层结构类 | `app-` 前缀 + 短名 | `.app-rail`、`.app-titlebar` |
| 壳层子元素 | `app-` 前缀 + 语义后缀 | `.app-drawer-head`、`.app-panel-hd` |
| L3 页面皮肤 | 页面名 + 短名，BEM 风格修饰 | `.overview-deck`、`.pod--registry`、`.galaxy-panel` |
| 设置窗口 | `sw-` 前缀 | `.sw-nav-item`、`.sw-theme-preview` |
| 状态修饰 | `is-` 前缀 | `.is-active`、`.is-open`、`.is-locked` |
| 工具类 | 不新增自定义工具类，用 Tailwind | —— |

### 15.3 评审口径

新增或修改界面时，按以下顺序自检，任一项不通过则退回：

1. **令牌**：有没有新增硬编码颜色/字号/圆角？
2. **状态**：hover / focus / disabled / selected 是否都有？
3. **对比度**：正文 ≥ 4.5:1，大字 ≥ 3:1（口径见 [审计第 2 节](../reviews/REVIEW_UI_2026-12-05.md#2-审计与验证方法)）
4. **主题**：浅色 / 深色 / 5 套强调色 / 材质开关 是否都成立？
5. **响应**：640 / 1024 / 1360 三个临界宽度是否错位？
6. **密度**：是否为了"好看"牺牲了信息密度？

### 15.4 提交与文档

- 视觉改动提交信息用 `style(scope): 中文描述` 或 `fix(ui): …`，涉及偏差修复时在正文引用 `D-xx`。
- 本文档随代码同步更新：新增令牌、变更断点、调整组件规则时**同批**修改本文对应章节与第十四章状态。
- 本文档不记录"某次审查发现了什么"——那属于 `doc/reviews/`。

---

## 十六、附录

### A. 令牌速查

```css
/* 尺寸 */
--rail-w: 64px   --drawer-w: 248px   --right-w: 292px
--status-h: 30px --tb-h: 40px
--r-card: 8px    --r-ctl: 5px        --r-nav: 5px
--fs-11 … --fs-28
--ease: cubic-bezier(.2,.75,.25,1)   --dur: 150ms   --motion-duration: 220ms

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
--pop-bg  --pop-blur  --shadow-pop  --scrim  --focus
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
| 2026-12-08 | 首版：基于 `v2.0.0` 代码普查，建立三层视觉模型、令牌表、偏差清单（D-01–D-13）与落地约定 |
