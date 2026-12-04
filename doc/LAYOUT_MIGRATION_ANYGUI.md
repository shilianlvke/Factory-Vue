# Factory-Vue → AnyGui 六区布局迁移评估

> 评估对象：`d:\PyPRG\Factory-Vue`（下称 **FV**）与 `D:\PyPRG\AnyGui`（下称 **AG**）
> 评估日期：2026-12-04
> 结论适用范围：仅做结构与布局迁移评估，本文件不包含代码改动。
> 迁移策略：按用户要求采用**最激进改造**——Shell 全量重写、页面外壳重写、业务内核保持不动；不优先考虑重构成本。

---

## 0. 结论摘要

1. **六区划分核对通过，但 AG 实际比“六区”多两条可折叠横条。**
   AG 的主壳层一共有 **8 个布局面**：左侧菜单栏（rail）、左侧导航抽屉（drawer）、顶部标题栏（titlebar）、内容区（main-card）、右侧抽屉（right-card）、底部状态栏（statusbar），以及内容列内的**顶部快捷操作条**（topDrawer）和**底部活动日志条**（bottomDrawer）。前 6 个即用户定义的“6 大区域”；后两个默认隐藏、属于内容列内部的次级条，不计入六区，但迁移时应一并实现，否则 AG 的标题栏/状态栏按钮无落点。

2. **几何关系是本次迁移最容易做错的地方。**
   - Rail 与 Drawer 是**整窗通高**，位于标题栏/状态栏的左侧之外；标题栏、状态栏只属于右侧 app 列，不会横跨 rail/drawer。
   - RightDrawer 在**内容列内部**，位于 titlebar 之下、statusbar 之上，不通高。
   - 各面板有 8px 外边距与卡片圆角，不是无缝拼接。

3. **FV 当前只有“内容区 + 一个 shadcn 侧边栏”，6 区里只实现了内容区，缺 5 区。**
   缺：左侧菜单栏、左侧导航抽屉、顶部标题栏、底部状态栏、右侧抽屉；现有侧边栏同时承担了 rail + drawer + 页面信息 + 全局入口四种职责，必须拆分。

4. **改动量集中在 UI 层，业务层几乎零改动。**
   `src/core`、`src/logic`、`src/stores`（除 UI 状态）、`src/net`、`src/services`、存档/联机协议全部可保留；`src/App.vue`、`src/views/*` 的页面外壳、`src/components/ui/sidebar` 需要重写或删除。

5. **最激进的方案会带来 3 个架构级变更，需要先确认：**
   - 设置页从“路由页”改为“全窗口覆盖层”（AG 的 SettingsWindow 不是路由）；
   - `BaseView` 的 6 段页签从内容区移到左侧抽屉，内容区一次只显示一个基地子页；
   - `/`（首页）与 `/galaxy`（星图）的沉浸式全屏改为内容区内全幅或独立壳外页面（二者只能选一，见第 9 节 Q1/Q2）。

6. **必须新增的基础设施：**
   `uiStore`（区域开关、断点、焦点记忆）、`feedStore`（事件流，右抽屉数据源）、`logStore`（活动日志）、`config/nav.ts`（导航与抽屉的单一事实源）、Shell 组件目录 `src/components/shell/*`、Shell 样式令牌桥接层。

---

## 1. 两个项目前端结构与布局对比

### 1.1 技术栈对比

| 维度 | Factory-Vue（FV） | AnyGui（AG） |
|---|---|---|
| 框架 | Vue 3.5 + TypeScript | Vue 3.5 + JavaScript |
| 构建 | Vite（rolldown-vite 7）+ vue-tsc | Vite 6 |
| 路由 | vue-router 4，hash history，`/`、`/overview`、`/base`、`/galaxy`、`/settings` + 大量重定向 | **无 vue-router**，`S.route` 字符串 + `navigate()` 手写路由，只有 home/plugins/surface 三页 |
| 状态 | Pinia + persistedstate（加密存档） | 单例 `reactive(S)` + `store/app.js` 行为层 + localStorage |
| 样式 | Tailwind CSS v4 + shadcn-vue（reka-ui）+ lucide 图标 | **原生 CSS + design tokens + SVG icon sprite**，无工具类框架 |
| 组件库 | `src/components/ui/*`（dialog/sheet/popover/tabs/...） | 自研 `.btn/.field/.seg/.switch/.ui-select` 等原生控件 |
| 图标 | lucide-vue-next（24px 网格） | 内联 sprite（14/18/21px 三档） |
| 桌面壳 | 纯 Web（可 Docker 部署） | Tauri 2（自定义窗口控制、托盘、吉祥物） |
| 国际化 | 仅 `zh-CN`（`src/locales/zh-CN.ts`） | 多语言包 + 插件语言包 + 文案覆盖 |
| 主题 | `.dark` class + Tailwind 语义变量（oklch） | `data-theme` + `data-accent` + `data-material` + `--win-opacity/--win-blur` |
| 断点 | Tailwind 默认（640/768/1024/1280） | 自定义：**680 / 1100 / 1360**（`store/state.js` 的 `mq`） |

### 1.2 目录结构对比

**FV（UI 相关）**

```
src/
├─ App.vue                     # 唯一壳层：Sidebar + SidebarInset + 右下浮动工具 + 全局弹窗
├─ main.ts
├─ style.css                   # Tailwind + 语义色 + immersive-ui 覆盖
├─ router/index.ts             # 6 个真实路由（含 404）+ 大量重定向 + 隐私守卫
├─ views/                      # 页面级视图（Home/Overview/Base/Galaxy/Settings/404）
├─ components/
│  ├─ ui/sidebar/              # shadcn 侧边栏（Provider/Sidebar/Inset/Trigger/Menu…）
│  ├─ ui/*                     # dialog/sheet/popover/tabs/card/… （reka-ui）
│  ├─ factory/                 # 工厂业务面板 + 通用 Dialog 包装
│  ├─ chat/                    # 联机聊天（浮动 QQ 面板）
│  ├─ home/                    # 首页 hero / 轨道动画 / briefing
│  ├─ settings/                # WebDAV、联机面板
│  ├─ guide/                   # 新手引导遮罩
│  └─ layout/ResourceBar.vue   # 未被引用（死代码）
├─ stores/                     # game / factory / universe / net
├─ composables/                # theme / day-night / shortcuts / floatingPanel / guide / hints…
└─ core / logic / net / services # 无头引擎、命令层、联机协议、存档
```

**AG（UI 相关）**

```
src/
├─ App.vue                     # 壳层装配：Rail/Drawer/App 列/浮层
├─ main.js                     # 按原型顺序引入 15 个 CSS
├─ components/
│  ├─ shell/                   # NavRail / NavDrawer / TitleBar / QuickActionsBar / ActivityLog / EventsPanel / StatusBar
│  ├─ pages/                   # HomePage / PluginsPage / SurfacePage
│  ├─ settings/                # SettingsWindow + 分页组件
│  ├─ overlays/                # CommandPalette / ConfirmDialog / InstallDialog / AccountMenu / ToastHost / TooltipHost
│  ├─ icons/                   # UiIcon + IconSprite
│  └─ controls/                # UiSelect
├─ store/
│  ├─ state.js                 # S / DEFAULTS / SET_PAGES / mq / 持久化
│  ├─ app.js                   # 行为层：路由、浮层互斥、插件、设置草稿…
│  └─ settings-registry.js
├─ styles/
│  ├─ tokens.css               # 尺寸/颜色/材质/平台 token
│  ├─ base.css / desktop.css   # 基础与窗口布局、玻璃材质
│  ├─ nav.css / titlebar.css / panels.css
│  ├─ pages-home.css / pages-plugins.css
│  ├─ overlays.css / language.css / update.css
│  └─ responsive.css / mobile.css / touch.css
├─ plugins/                    # 插件宿主与内置插件
└─ i18n/                       # 文案与语言包
```

### 1.3 根组件结构对比

**FV 当前（`src/App.vue`）**

```
App
├─ v-if isHomePage
│  └─ RouterView（HomeView 无壳层、可滚动、沉浸）
└─ v-else SidebarProvider
   ├─ Sidebar（shadcn，collapsible="icon"）
   │  ├─ SidebarHeader        Logo + APP_TITLE → /overview
   │  ├─ SidebarContent
   │  │  ├─ SidebarGroup     星球切换 / 星球储量 / 周目·昼夜·天数·建筑数
   │  │  └─ SidebarGroup     导航：总览 / 基地 / 星图 / 设置
   │  └─ SidebarFooter       引导入口 / 昼夜主题 / 折叠
   └─ SidebarInset
      └─ div.h-[100svh].flex.flex-col
         └─ main.flex-1
            └─ Transition → 背景层（StarsBackground / ParticlesBg）→ RouterView
   + 移动端浮动 SidebarTrigger（非 /base /overview /settings）
   + 右下固定工具列：统计 / 返回顶部 / 装备 / 进度 / 配方 / 聊天
   + AlertDialog、GuideOverlay、HintToast、Sonner、重命名星球 Dialog
```

**AG 当前（`src/App.vue`）**

```
App
├─ IconSprite
└─ .desktop
   └─ .window（flex row）
      ├─ NavRail（64px，通高）
      ├─ NavDrawer（248px，通高，默认收起）
      ├─ main.app（flex column，padding 8 / gap 8）
      │  ├─ TitleBar（40px）
      │  ├─ QuickActionsBar（可折叠，默认隐藏）
      │  ├─ .content（flex row）
      │  │  ├─ .main-card → HomePage / PluginsPage / SurfacePage
      │  │  └─ EventsPanel（右卡 292px，默认隐藏）
      │  ├─ ActivityLog（可折叠，默认隐藏）
      │  └─ StatusBar（30px）
      └─ .side-scrim
   + TooltipHost / AccountMenu / modal-scrim / SettingsWindow / CommandPalette /
     dialog-scrim / ConfirmDialog / InstallDialog / ToastHost / announcer
```

### 1.4 六区核对（本评估的核心结论）

```
┌───────┬─────────────┬─────────────────────────────────────────────────┐
│       │             │ ① TitleBar（40px，含抽屉开关/标题/搜索/主题/通知/设置）│
│ ②Rail │ ③NavDrawer  ├─────────────────────────────────────────────────┤
│ 64px  │ 248px       │ ⑦QuickActionsBar（默认收起）                      │
│ 通高  │ 通高        ├──────────────────────────────┬──────────────────┤
│       │             │ ⑥ Content / main-card        │ ⑤ RightDrawer    │
│       │             │   （页面 + 页头 + 滚动容器）   │ 292px，默认收起   │
│       │             ├──────────────────────────────┴──────────────────┤
│       │             │ ⑧ActivityLog（默认收起）                          │
│       │             ├─────────────────────────────────────────────────┤
│       │             │ ④ StatusBar（30px，常驻）                          │
└───────┴─────────────┴─────────────────────────────────────────────────┘
```

| 用户描述 | AG 实际类名 | 尺寸/行为 | 职责 | 备注 |
|---|---|---|---|---|
| 左侧菜单栏 | `.rail` | 64px，通高，图标按钮，可带角标 | 全局一级导航、品牌入口、账户入口 | **整窗通高**，不随 titlebar 下移 |
| 左侧导航抽屉 | `.drawer` | 248px，通高，`display:none` 当关闭；≥1100px 内联，<1100px 覆盖层 | 当前路由的二级导航/上下文信息/静态信息区 | 与 rail 并排，位于 titlebar 左侧之外 |
| 顶部标题栏 | `.titlebar` | 40px（mac 46），卡片圆角，8px 内边距 | 抽屉开关、标题面包屑、搜索/命令、主题、快捷操作、通知、设置、窗口控制 | 只属于 app 列，不横跨 rail/drawer |
| 底部状态栏 | `.statusbar` | 30px，卡片圆角 | 运行状态、插件数、日志开关、平台、版本 | 只属于 app 列 |
| 右侧抽屉 | `.right-card` | 292px，位于 `.content` 内；≥1360px 内联，<1360px 覆盖层 | 事件流 + 快捷开关 | 不通高，在 titlebar 与 statusbar 之间 |
| 内容区域 | `.main-card` | 自适应，卡片圆角，内部滚动 | 路由页面 | 与右卡同一行 |
| （次级）顶部快捷条 | `#topDrawer` | max-height 210px，默认隐藏 | 快捷动作按钮组 | 属内容列，不计入六区 |
| （次级）底部活动日志 | `#bottomDrawer` | 弹性高度，默认隐藏 | 活动日志列表 + 清空 | 属内容列，不计入六区 |

**确认结论**：用户的“6 大区域”定义与 AG 的主壳层完全一致；AG 额外具备两条可折叠横条和一套全局浮层（设置窗口、命令面板、确认框、Toast、Tooltip、账户菜单、遮罩）。迁移时应把“六区 + 两条次级条 + 浮层”作为一个整体实现，否则标题栏/状态栏上的按钮会没有承接面板。

### 1.5 设计令牌与主题体系对比（迁移关键）

| 类别 | FV | AG | 迁移策略 |
|---|---|---|---|
| 主题切换 | `.dark` class + `oklch()` 语义变量 | `html[data-theme]` + `data-accent` + `data-material` | 双写：切换主题时同时设置 `.dark` 与 `data-theme`；以 FV 变量为源，生成 AG 变量 |
| 语义色 | `--background --card --border --foreground --muted-foreground --primary --destructive` | `--text-1..3 --line --surface --surface-2/3 --hover --active --danger --warn --success --accent` | 新增桥接层，见 6.4 |
| 尺寸令牌 | Tailwind 间距 + `--radius: 0.625rem` | `--rail-w --drawer-w --right-w --status-h --tb-h --r-card --r-ctl --r-nav` | 直接引入 AG 尺寸令牌 |
| 玻璃材质 | `html.immersive-ui` 下的 `!important` 覆盖 | `data-material` + `--win-opacity/--win-blur` + `color-mix` | 用 AG 材质公式重写 FV 的 immersive 覆盖 |
| 字体 | `system-ui, -apple-system, …` | 平台化 `--font-ui`（Segoe UI Variable / SF Pro） | 引入 `--font-ui`，保留系统字体回退 |
| 图标 | lucide 24px | sprite 14/18/21px | 保留 lucide，统一三档尺寸（14/18/21），不引入 sprite |

---

## 2. 当前主页面功能 / 组件 / 交互清单

> “主页面”按“应用壳 + 主内容路由页”统计。行号仅用于定位，不作为结论依据。

### 2.1 Shell 级（`src/App.vue`）

| 编号 | 功能 | 组件/实现 | 交互 | 依赖 |
|---|---|---|---|---|
| S-01 | 首页独立渲染（无侧栏） | `isHomePage` + `RouterView` | 直接进入 `/` | router |
| S-02 | 品牌与首页入口 | `BrandLogo` + `APP_TITLE` | 点击 → `/overview` | `config/brand` |
| S-03 | 星球切换 | `Popover` + `gameStore.player.planets` | 点击切换 → `/overview`；重命名弹窗 | gameStore |
| S-04 | 星球储量 | `Popover` + `oreReserve/oreReserveMax` 进度条 | 悬停/点击查看 6 种矿 | factoryStore |
| S-05 | 周目/昼夜/游戏天数/建筑数 | 侧栏信息块 | 秒级刷新（`lastTickAt`） | factoryStore、balance |
| S-06 | 主导航 | `SidebarMenu`：总览/基地/星图/设置 | 点击 `router.push` | router |
| S-07 | 新手引导入口 | `useGuide` | 启动/继续引导 | guide |
| S-08 | 昼夜主题开关 | `useTheme` + `useDayNightTheme` | 切换 `.dark`；昼夜主题开启时锁定 | gameStore |
| S-09 | 侧栏折叠 | `Sidebar` collapsible icon + `toggleSidebar` | 折叠为图标态 | sidebar 状态 |
| S-10 | 移动端菜单入口 | 浮动 `SidebarTrigger` | 非 /base /overview /settings 显示 | sidebar |
| S-11 | 页面切换动画 | `Transition name="page"` | 路由切换淡入 | router |
| S-12 | 背景动画 | `StarsBackground`（暗）/ `ParticlesBg`（亮） | 受 `player.backgroundEnabled` 控制 | gameStore |
| S-13 | 右下工具列 | `FactoryStatsButton` / `BackToTop` / 3×`FloatingPanel` / `ChatPanel` | 互斥浮窗、快捷键 R/J/T | useFloatingPanel |
| S-14 | 全局确认框 | `AlertDialog` + `confirmDialog*` | Promise 式确认 | — |
| S-15 | 全局提示 | `Sonner` + `HintToast` | toast/弱提示 | — |
| S-16 | 引导遮罩 | `GuideOverlay` | 7 步锚点高亮 | guide + sidebar |
| S-17 | 重命名星球 | `Dialog` + `dispatchCommand('planet.rename')` | 输入 → 命令层 | core/runtime |
| S-18 | 引擎与循环 | `createWorld` / `tick` / `dispatchCommand` / 自动锈群 / Konami | 1s tick；事件 → toast | core/engine |
| S-19 | 联机桥接 | `netStore.setHandlers` | 服务器事件/拒绝/错误 → toast | netStore |
| S-20 | 版本检测 | `useAppUpdate` | 轮询 `version.json` | services |

### 2.2 路由页清单

| 路由 | 视图 | 主要内容 | 关键组件 | 主要交互 | 依赖 |
|---|---|---|---|---|---|
| `/` | `HomeView` | 沉浸式 hero、轨道场景、单机/联机模式终端、隐私协议、Briefing | `OrbitalBackdrop`、`HeroOrbitScene`、`HomeBriefing`、`PrivacyDialog` | 模式切换、连接、进入游戏、滚动视差 | gameStore、netStore |
| `/overview` | `OverviewView` | 总览标题条、6 项指标、当前任务、资源速览、生产/战斗/市场卡、成就、快捷入口 | `Card`、`Badge`、`Progress`、`FactoryIcon` | 领取任务奖励、跳转 6 个基地页签 | factoryStore、campaign |
| `/base?tab=` | `BaseView` | 6 段滑槽页签 + KeepAlive 子视图 | `FactoryView / FactoryTechView / FactoryCombatView / FactoryOutpostView / FactoryMarketView / FactoryLaunchView` | 页签切换（query 驱动）、左右键切换 | 6 个视图 |
| `/base?tab=factory` | `FactoryView` | 36×36 格子画布、区域遮罩、工具栏、实例面板、建筑库、区域管理、批量配置、右键菜单 | `InstancePanel`、`BuildLibraryDialog`、`ZoneManager`、`ZoneDialog`、`BatchConfigDialog`、`FactoryToolDialog` | 建/拆/移动/框选/多选/批量启停/升级/清空/自动整理/缩放/平移/快捷键 | factoryStore + 命令层 |
| `/base?tab=tech` | `FactoryTechView` | 整页科技树画布、浮动 HUD、节点详情浮层、移动端底部模态 | `VueFlow`、`TechDetailPanel`、`Sheet` | 研究/取消/无限研究、聚焦节点 | factoryStore |
| `/base?tab=combat` | `FactoryCombatView` | 波次列表、战斗卡、上局结果、作战提示 | `Card`、`FactoryPageHeader` | 开始/放弃/超载波次 | factoryStore |
| `/base?tab=outpost` | `FactoryOutpostView` | 建立前哨、前哨卡（矿机/仓库/太阳能/运力/删除）、舰船建造与拆解 | `Card`、`FactoryIcon` | 殖民、建造、分配货舱、造船/拆船 | factoryStore |
| `/base?tab=market` | `FactoryMarketView` | 材料行情、买入/卖出、公开挂单、右侧交易面板（移动端底部抽屉）、派系与蓝图 | `Card`、`FactoryFactions`、`FactoryToolDialog` | 直接交易、挂单、撤单、买蓝图 | factoryStore |
| `/base?tab=launch` | `FactoryLaunchView` | 发射井装配、载荷卡、发射确认、周目重置说明 | `Card`、`FactoryIcon` | 装配/发射/周目选择 | factoryStore |
| `/galaxy` | `GalaxyView` | 全屏 2.5D 星图、三级视图切换、缩放/复位、聚焦上下文面板、返回 | `Galaxy25DMap`、`Card`、`Badge` | 星系/恒星系/星区切换、选中、扫描、信号、返回 | universeStore、galaxyGen |
| `/settings` | `SettingsView` | 快捷键、数据管理（导出/导入/WebDAV/清除）、联机、游戏设置、通知、提示、显示、关于 | `Card`、`Switch`、`Dialog`、`OnlinePanel`、WebDAV 弹窗 | 保存/导入/云同步/清档/通知权限 | 多 store + services |
| 其它 | 重定向 | 旧地址收敛到 `/base?tab=` 或 `/overview` | — | 书签兼容 | router |
| 404 | `NotFoundView` | 空状态 + 返回 | — | — | router |

### 2.3 全局浮层与跨页组件

| 组件 | 现状形态 | 触发方式 | 迁移关注点 |
|---|---|---|---|
| `FactoryStatsDialog` | 1180px 大 Dialog，含嵌套明细 Dialog | 右下统计按钮 / T | 可作为右抽屉「统计」页或内容页；嵌套 Dialog 可保留 |
| `FloatingPanel`（装备/进度/配方） | `Teleport body` + `fixed bottom-4 right-16` 460px | 右下按钮 / R/J | 与右抽屉职责重叠，必须二选一 |
| `ChatPanel` | `fixed bottom-4 right-4` QQ 式浮窗，含通讯录/会话 | 右下聊天按钮（仅联机） | 应进右抽屉「通讯」，否则与状态栏/通知抢右下角 |
| `BackToTop` | 右下角按钮，监听滚动 | 滚动 > 阈值 | 改为内容滚动容器内 |
| `GuideOverlay` | 全屏遮罩 + 锚点高亮 | 侧栏入口/设置 | 锚点依赖旧侧栏与浮动工具，必须重写 |
| `HintToast` | 右下弱提示 | 业务动作 | 可保留，注意与右抽屉/状态栏避让 |
| `Sonner` | 顶部居中 | 全局 | 改为标题栏之下的右上角或顶部居中偏移 |
| `PrivacyDialog` | Dialog | 首页/设置 | 可保留 |
| WebDAV 配置/文件列表 | Dialog | 设置页 | 移入 SettingsWindow 后保留 |
| `OnlinePanel` | 设置页卡片 | 设置页 | 移入 SettingsWindow 后保留 |
| `AccountMenu` | 无 | — | 需新增（AG 的 rail 头像菜单） |
| `CommandPalette` | 无 | — | 需新增（AG 标题栏搜索） |

### 2.4 状态与持久化清单（迁移时不能破坏）

| 存储 | 键/机制 | 内容 | 迁移影响 |
|---|---|---|---|
| 存档 | `saveStorage`（IndexedDB + 加密） | gameStore 全量（玩家/星球/工厂/成就…） | 不动 |
| 工厂账户 | `Player.factory` | 工厂权威状态 | 不动 |
| 网络设置 | `netStore.persist` | enabled/serverUrl/name/token | 不动 |
| 快捷键 | `localStorage: factorio-production-shortcuts` | 面板/画布快捷键 | 需与标题栏命令面板统一冲突策略 |
| 主题 | `gameStore.isDark` | light/dark | 需同时驱动 `.dark` 与 `data-theme` |
| 提示已读 | `useHints` 内部 | 提示开关 | 不动 |
| 侧栏开合 | 组件内 `sidebarOpen`（不持久化） | 桌面默认开、移动默认关 | 由 `uiStore` 接管，可持久化 `sidebarDefault` |

---

## 3. 目标六区职责定义（落到 FV 语境）

| 区域 | 常驻 | 断点行为（沿用 AG） | FV 职责 |
|---|---|---|---|
| ① NavRail 64px | 是 | <680px 变为底部标签栏（AG mobile 规则） | 品牌入口、总览/基地/星图一级导航、账户菜单、存档状态点 |
| ② NavDrawer 248px | 否（默认收起） | ≥1100px 内联；<1100px 覆盖层 + scrim | 当前路由的二级导航（基地 6 页签、星图视图层级、总览快捷入口）、当前星球/周目/储量、引导入口 |
| ③ TitleBar 40px | 是 | 移动端 52px + 安全区；隐藏主题/快操 | 抽屉开关、标题/星球面包屑、搜索/命令、主题循环、快捷操作、通知、设置、窗口控制（Web 隐藏） |
| ④ StatusBar 30px | 是 | 移动端 40px；隐藏平台/版本 | 引擎状态、时间/速度、电力/仓储/建筑/科技、联机状态与人数、存档状态、日志开关、版本 |
| ⑤ RightDrawer 292px | 否 | ≥1360px 内联；<1360px 覆盖层；移动端全高 | 事件流（生产/科技/战斗/市场/系统）、快捷开关（暂停/勿扰/昼夜/背景/自动锈群）、资源与通讯页签 |
| ⑥ Content | 是 | 移动端去卡片圆角/边框 | 路由页面；统一 `.page` 页头/滚动/全幅画布 |
| ⑦ QuickActionsBar | 否 | 标题栏按钮控制 | 暂停/速度、导出、WebDAV、引导、复位画布、统计 |
| ⑧ ActivityLog | 否 | 状态栏按钮控制 | 引擎/市场/联机/存档日志，分级、清空 |
| 浮层 | — | — | SettingsWindow（全窗口）、CommandPalette、ConfirmDialog、Toast、Tooltip、AccountMenu、Scrim |

---

## 4. 功能 → 目标区域映射表（重点）

> 处置图例：
> **【必须迁移】** 功能保留，但入口/容器必须搬到目标区域；
> **【可保留】** 组件与逻辑原样保留，仅做容器适配或完全不动；
> **【需重写】** 现有实现与新结构不兼容（定位/尺寸/状态/路由耦合），需重写或新增。

### 4.1 左侧菜单栏（NavRail）

| 编号 | 当前功能 | 现状位置 | 处置 | 说明 |
|---|---|---|---|---|
| R-01 | 品牌 Logo / 回首页 | SidebarHeader | **必须迁移** | 改为 rail 顶部 `app-mark`，点击 → `/`（启动台） |
| R-02 | 总览入口 | Sidebar 导航 | **必须迁移** | rail 一级按钮，`aria-current` 高亮 |
| R-03 | 基地入口 | Sidebar 导航 | **必须迁移** | rail 一级按钮；6 个子页签进抽屉 |
| R-04 | 星图入口 | Sidebar 导航 | **必须迁移** | rail 一级按钮 |
| R-05 | 设置入口 | Sidebar 导航 | **必须迁移** | 从 rail 移除，改到账户菜单 + 标题栏齿轮 |
| R-06 | 账户/头像菜单 | 无 | **需重写（新增）** | 头像 + 菜单：设置、主题、引导、关于、断开联机 |
| R-07 | 存档/更新状态点 | 无 | **需重写（新增）** | 头像右上角点：本地存档/云同步/版本更新 |
| R-08 | 侧栏折叠按钮 | SidebarFooter | **需重写** | 折叠语义消失，改为标题栏的抽屉开关 |

### 4.2 左侧导航抽屉（NavDrawer）

| 编号 | 当前功能 | 现状位置 | 处置 | 说明 |
|---|---|---|---|---|
| D-01 | 星球切换器（含坐标） | SidebarGroup | **必须迁移** | 抽屉静态区「当前星球」，保留 Popover |
| D-02 | 星球重命名 | App.vue Dialog | **可保留** | 弹窗不动，入口随 D-01 迁移 |
| D-03 | 星球储量（6 矿进度） | SidebarGroup Popover | **必须迁移** | 抽屉静态区「储量」，改为常驻进度条；状态栏只放关键值 |
| D-04 | 周目 / 昼夜 / 天数 / 建筑数 | SidebarGroup | **必须迁移** | 抽屉「本局」块；时间与速度同时上状态栏 |
| D-05 | 6 个基地页签 | `BaseView` 顶部 6 段滑槽 | **需重写** | 移到抽屉，作为 `/base` 的二级导航；内容区不再有 6 段条 |
| D-06 | 总览页 6 个快捷入口 | `OverviewView` 快捷入口卡 | **必须迁移** | 合并进抽屉（/overview 上下文） + 保留页面内快捷卡 |
| D-07 | 星图三级视图切换 | `GalaxyView` 顶部中央 | **必须迁移** | 抽屉「视图」组；画布内保留浮动切换作为快捷方式 |
| D-08 | 星图图例/扫描说明 | `GalaxyView` 底部 | **必须迁移** | 抽屉「图例」组 |
| D-09 | 新手引导入口 | SidebarFooter | **必须迁移** | 抽屉底部静态区 + 账户菜单双入口 |
| D-10 | 快捷键说明 | 设置页 | **必须迁移** | 抽屉底部「快捷键」入口 → 打开 SettingsWindow 快捷键页 |
| D-11 | 联机状态/服务器 | 首页/设置 | **必须迁移** | 抽屉底部显示状态；点击打开联机设置 |

### 4.3 顶部标题栏（TitleBar）

| 编号 | 当前功能 | 现状位置 | 处置 | 说明 |
|---|---|---|---|---|
| T-01 | 抽屉开关 | 各页 `SidebarTrigger` | **需重写** | 唯一入口收敛到标题栏；删除页面内 Trigger |
| T-02 | 页面标题/面包屑 | 无 | **需重写（新增）** | `APP_TITLE · 路由标题 · 星球名[坐标]` |
| T-03 | 搜索/命令面板 | 无 | **需重写（新增）** | `Ctrl/⌘+K`：跳转、暂停、导出、打开设置、打开面板 |
| T-04 | 主题循环 | SidebarFooter 开关 | **必须迁移** | light → dark → auto（若沿用 FV 双态则 light ↔ dark） |
| T-05 | 快捷操作面板 | 无 | **需重写（新增）** | 打开 QuickActionsBar（⑦） |
| T-06 | 通知铃铛 + 未读数 | 无 | **需重写（新增）** | 打开 RightDrawer（⑤），角标来自 feedStore |
| T-07 | 设置齿轮 | Sidebar 导航 | **必须迁移** | 打开 SettingsWindow |
| T-08 | 窗口控制 | 无（Web） | **需重写（可选）** | 仅桌面打包时显示；浏览器隐藏 |
| T-09 | 游戏速度/暂停 | 设置页/无 | **必须迁移** | 可作为标题栏紧凑控件或快操面板 |
| T-10 | 当前目标/任务提示 | 总览页 | **可保留** | 保留在内容页，标题栏不承载 |

### 4.4 底部状态栏（StatusBar）

| 编号 | 当前功能 | 现状位置 | 处置 | 说明 |
|---|---|---|---|---|
| B-01 | 引擎运行/暂停状态 | 无 | **需重写（新增）** | 绿点/红点 + 文案 |
| B-02 | 游戏时间（第 N 天 HH:MM）/昼夜 | SidebarGroup | **必须迁移** | 状态栏左侧 |
| B-03 | 游戏速度 | 设置页 | **必须迁移** | 状态栏显示 `x1`，点击可切 |
| B-04 | 电力 已用/装机 | 各页页头 | **必须迁移** | 从 `FactoryPageHeader` 上移 |
| B-05 | 仓储上限 | FactoryView 页头 | **必须迁移** | 上移 |
| B-06 | 建筑数 / 科技完成数 | 侧栏/页头 | **必须迁移** | 上移 |
| B-07 | 联机状态 + 在线人数 | 首页/聊天 | **必须迁移** | 状态栏右侧 |
| B-08 | 存档状态（本地/云） | 设置页 | **必须迁移** | 新增轻量状态 |
| B-09 | 活动日志开关 + 条数 | 无 | **需重写（新增）** | 控制 ⑧ |
| B-10 | 版本号 | 设置页关于 | **必须迁移** | 状态栏最右 |

### 4.5 右侧抽屉（RightDrawer）

| 编号 | 当前功能 | 现状位置 | 处置 | 说明 |
|---|---|---|---|---|
| E-01 | 引擎事件（建造/研究完成、解锁、成就、市场成交、波次、离线结算、自动锈群） | 仅 toast，无沉淀 | **需重写（新增 feedStore）** | 事件必须被持久化到内存流，右抽屉分组展示 |
| E-02 | 通知筛选（全部/未读/需关注） | 无 | **需重写（新增）** | 沿用 AG EventsPanel 的筛选模型 |
| E-03 | 事件分类（生产/科技/战斗/市场/系统） | 无 | **需重写（新增）** | 独立维度，不与优先级混用 |
| E-04 | 全部已读/单条已读/未读 | 无 | **需重写（新增）** | 支持撤销 |
| E-05 | 快捷开关：暂停/继续 | 设置页 | **必须迁移** | 右抽屉 footer |
| E-06 | 快捷开关：勿扰（静音非错误 toast） | 无 | **需重写（新增）** | 复用 `notificationSettings` |
| E-07 | 快捷开关：昼夜主题 | 侧栏 | **必须迁移** | 与标题栏主题按钮同源 |
| E-08 | 快捷开关：背景动画 | 设置页 | **必须迁移** | — |
| E-09 | 快捷开关：自动锈群 | 设置页 | **必须迁移** | 显示间隔与下次时间 |
| E-10 | 进度：任务/成就/排行 | 右下 FloatingPanel | **必须迁移** | 右抽屉页签「进度」；徽标保留 |
| E-11 | 装备面板 | 右下 FloatingPanel | **必须迁移** | 右抽屉页签「装备」或内容页 |
| E-12 | 配方图鉴 | 右下 FloatingPanel | **必须迁移** | 右抽屉页签或基地子页 |
| E-13 | 生产统计 | 右下按钮 + 大 Dialog | **必须迁移** | 建议独立内容页/抽屉页签；Dialog 内容可保留 |
| E-14 | 星际通讯（聊天/通讯录/资料） | 右下 ChatPanel 浮窗 | **需重写** | 右抽屉页签「通讯」；QQ 式双栏改为单列 |
| E-15 | 星球储量与关键材料 | 侧栏 Popover | **必须迁移** | 右抽屉页签「资源」 |
| E-16 | 返回顶部 | 右下角 | **可保留** | 改为内容滚动容器内的浮按钮 |

### 4.6 内容区域（Content）

| 编号 | 当前功能 | 现状位置 | 处置 | 说明 |
|---|---|---|---|---|
| C-01 | 路由渲染 | `SidebarInset > main` | **需重写** | 改为 `main-card > RouterView`，统一滚动容器 |
| C-02 | 页面切换动画 | `Transition` | **可保留** | 保留，但只作用于内容区 |
| C-03 | 背景动画（星/粒子） | 包住 RouterView | **必须迁移** | 只包内容区，不包 Shell 面板 |
| C-04 | 首页沉浸式 hero | `HomeView` 全屏 | **需重写（决策 Q1）** | 改为内容区启动台，或壳外独立页 |
| C-05 | 总览指标与卡片 | `OverviewView` | **需重写** | 改为 AG 的 `page-head + stat-grid + sec-tt + ledger` 结构 |
| C-06 | 基地 6 段页签 | `BaseView` | **需重写** | 页签移入抽屉，内容区只渲染当前子页 |
| C-07 | 工厂画布与工具栏 | `FactoryView` | **可保留（内部）** | 外层壳重写；画布/框选/批量/快捷键逻辑保留 |
| C-08 | 工厂工具弹窗（配给/模板/诊断） | `FactoryToolDialog` | **可保留** | 入口移到页头 actions |
| C-09 | 工厂实例/建筑库/区域/批量弹窗 | 4 个 Dialog | **可保留** | 不动 |
| C-10 | 科技树全屏画布 | `FactoryTechView` | **需重写（尺寸/定位）** | 去掉独立全屏假设，适配 main-card 高度；HUD 改绝对定位 |
| C-11 | 战斗/前哨/市场/发射 | 4 个视图 | **可保留（内部）** | 页头统一替换，业务卡保留 |
| C-12 | 市场双栏/移动端底部抽屉 | `FactoryMarketView` | **可保留** | 桌面双栏可保留；右列与右抽屉不冲突 |
| C-13 | 星图全屏沉浸 | `GalaxyView` `fixed inset-0` | **需重写（决策 Q2）** | 去掉 fixed、`html.galaxy-immersive`、`useSidebar`；改内容区全幅 |
| C-14 | 设置页 | `SettingsView` | **需重写（决策 Q3）** | 改为 SettingsWindow 覆盖层 |
| C-15 | 404 | `NotFoundView` | **可保留** | 放进内容区 |
| C-16 | `ResourceBar.vue` | `components/layout` | **可保留（清理）** | 全仓无引用，迁移时删除 |

### 4.7 次级条与全局浮层

| 编号 | 当前功能 | 现状位置 | 处置 | 说明 |
|---|---|---|---|---|
| X-01 | 快捷动作条 | 无 | **需重写（新增）** | 暂停/速度/导出/WebDAV/引导/复位画布 |
| X-02 | 活动日志 | 无（仅 console） | **需重写（新增）** | 引擎、市场、联机、存档写入 logStore |
| X-03 | 设置覆盖层 | 路由页 | **需重写（新增窗口）** | 全窗口 + 左侧设置导航 + 保存/放弃/恢复默认 |
| X-04 | 命令面板 | 无 | **需重写（新增）** | 可先做跳转与常用动作 |
| X-05 | 账户菜单 | 无 | **需重写（新增）** | rail 头像弹出 |
| X-06 | 确认框 | `AlertDialog` | **可保留** | 迁入新壳层 |
| X-07 | Toast | `Sonner` | **可保留（微调）** | 位置避让标题栏 |
| X-08 | 弱提示 | `HintToast` | **可保留** | 位置避让右抽屉 |
| X-09 | 工具提示 | reka `Tooltip` | **可保留** | 统一 delay |
| X-10 | 隐私协议 | `PrivacyDialog` + 首页 AlertDialog | **可保留** | 协议同意后仍跳 `/overview` |
| X-11 | 新手引导 | `GuideOverlay` + `config/guide.ts` | **需重写** | 7 步锚点全部变化 |
| X-12 | WebDAV 弹窗 | 2 个 Dialog | **可保留** | 挂到 SettingsWindow 数据页 |
| X-13 | 联机面板 | `OnlinePanel` | **可保留** | 挂到 SettingsWindow 联机页 |
| X-14 | 重命名星球 | App.vue Dialog | **可保留** | 入口随星球卡迁移 |

### 4.8 处置汇总

| 处置 | 数量（本表） | 代表项 |
|---|---|---|
| 必须迁移 | 35 | 导航、星球信息、储量、周目、主题、进度/装备/配方、通知分类、状态指标、聊天入口 |
| 可保留 | 19 | 业务弹窗、工厂画布内部、市场双栏、Toast/Tooltip、WebDAV、联机面板、404 |
| 需重写 | 31 | App 壳、Base 页签、科技/星图/设置/首页外壳、ChatPanel、引导、事件流、状态栏、标题栏、命令面板 |

---

## 5. 每个区域的改动项（逐区实施清单）

### 5.1 NavRail（新增 `src/components/shell/NavRail.vue`）

**新增**
- 64px 竖栏，卡片圆角、8px 外边距；`app-mark` 品牌按钮；一级按钮组；`rail-spacer`；账户头像；状态点。
- `aria-current="page"` + Win 平台的左侧 3px 强调条（AG `html[data-platform="win"]` 规则）。
- 移动端（<680px）改为底部标签栏（AG `mobile.css` 规则）。

**删除/替换**
- `Sidebar` 的 `SidebarHeader` 品牌区。
- `Sidebar` 的 4 个导航按钮（改由 rail 承载 3 个，设置移入账户菜单）。

**交互**
- 点击 rail 按钮：`router.push`；若目标已是当前路由，则切换抽屉开合（可选）。
- 账户头像：打开 AccountMenu（设置/主题/引导/关于/断开联机）。

**验收**
- 各断点下 rail 宽度/方向正确；键盘 Tab 顺序为 品牌 → 一级导航 → 账户。

### 5.2 NavDrawer（新增 `src/components/shell/NavDrawer.vue`）

**新增**
- 抽屉头（标题 + 副标题 + 关闭）、可滚动 body、静态底区。
- 路由上下文区（`src/config/nav.ts` 驱动）：
  - `/base`：6 个基地子页签（图标/名称/徽标/当前态）+ 当前星球卡 + 周目卡 + 储量。
  - `/overview`：6 个快捷入口 + 当前任务摘要。
  - `/galaxy`：视图层级（银河/星区/恒星系）+ 图例 + 扫描说明。
  - `/`：单机/联机快捷入口 + 本地存档信息。
- 静态底区：引导、快捷键、联机状态、版本。

**删除/替换**
- `SidebarGroup`（星球/储量/周目）整体删除。
- `SidebarGroup`（导航）整体删除。
- `SidebarFooter`（引导/主题/折叠）拆分。

**依赖**
- 复用 `Popover`、`Progress`、`Badge`；新增 `useUiStore` 的 `drawerOpen`。
- 抽屉开合与 rail 的 inert 联动（AG 的 `drawerOverlay` 语义）。

**验收**
- ≥1100px 内联展开；<1100px 覆盖层 + scrim；`Esc` 关闭并恢复焦点。
- `/base` 下 6 个页签可通过键盘切换，URL `?tab=` 同步。

### 5.3 TitleBar（新增 `src/components/shell/TitleBar.vue`）

**新增**
- 抽屉开关按钮（`aria-expanded`/`aria-controls`）。
- 标题区：Logo 方块 + `APP_TITLE` + `· 路由标题`，副标题显示星球名与坐标。
- 工具区：搜索（`Ctrl+K` 提示）、主题循环、快捷操作、通知（未读角标）、设置。
- 窗口控制：仅当检测到 Tauri/Electron 时显示；Web 隐藏。
- 拖动/双击最大化：Web 下不注册。

**删除/替换**
- 所有页面内的 `SidebarTrigger`（`OverviewView`、`FactoryPageHeader`、`SettingsView`、`App.vue` 移动端浮动按钮）。

**依赖**
- `useUiStore`（drawer/top/right/settings/palette 开关）。
- `feedStore.unreadCount`。
- `useTheme` + `useDayNightTheme`。

**验收**
- 标题过长省略；移动端隐藏主题与快捷操作；通知角标与右抽屉未读同步。

### 5.4 StatusBar（新增 `src/components/shell/StatusBar.vue`）

**新增**
- 左：引擎状态点（运行/暂停/离线）、第 N 天 HH:MM、昼夜图标、速度 `x1`。
- 中：电力 `used/installed`、仓储、建筑数、科技 `n/42`。
- 右：联机状态 + 在线人数、存档状态、活动日志开关 + 条数、平台、版本。
- 所有指标来自 `factoryStore` / `netStore` / 新 `logStore`，只读投影。

**删除/替换**
- 各页页头的电力/仓储/科技统计（`FactoryPageHeader` 的 `#stats` 槽位）上移。
- 侧栏的周目/天数/建筑数上移。

**验收**
- 1280px 下不换行；<680px 只保留状态点、时间、日志按钮。

### 5.5 RightDrawer（新增 `src/components/shell/RightDrawer.vue` + `src/stores/feedStore.ts`）

**新增**
- 头部：标题、未读数、全部已读、关闭。
- 筛选：状态（全部/未读/需关注）+ 分类（生产/科技/战斗/市场/系统）。
- 列表：按今天/昨天/更早分组；条目含图标、标题、摘要、分类、时间、未读点、展开详情、跳转目标。
- 页签（建议）：事件 / 资源 / 通讯 / 进度。
- footer：快捷开关（暂停、勿扰、昼夜、背景动画、自动锈群）。

**数据源改造**
- 在 `App.vue` 的 `handleEngineEvent` 中同时写入 `feedStore`（队列完成、解锁、成就、材料奖励、toast 事件）。
- `factoryStore.market.notices` 新增时写入。
- 波次开始/结果、自动锈群、离线结算、联机断线重连写入。
- `campaignReady` / `achievements` 增量写入。
- Toast 仍保留为瞬时反馈；feedStore 为可回看事件流。

**迁移**
- 进度（任务/成就/排行）、装备、配方、统计、聊天从右下浮窗迁入。

**验收**
- 事件不重复（toast 与 feed 一对一）；未读角标与标题栏一致；`Esc` 关闭。

### 5.6 Content（重构 `src/App.vue` 内容列 + 页面外壳）

**新增**
- `.content > .main-card` 容器；统一 `.page` 页头（`h1` + 副标题 badges + 右侧 actions）。
- 内容滚动容器（替代页面各自滚动），`BackToTop` 绑定该容器。
- 背景动画层只包内容区。

**删除/替换**
- `SidebarProvider / Sidebar / SidebarInset`。
- `BaseView` 6 段滑槽（改为抽屉二级导航）。
- `FactoryPageHeader` 的 `SidebarTrigger` 与统计槽位（统计上移状态栏）；保留标题/徽标/动作按钮。
- `OverviewView` 的卡片堆叠 → `stat-grid + sec-tt + ledger`。
- `GalaxyView` 的 `fixed inset-0 z-[45]`、`html.galaxy-immersive` 滚动锁定、`useSidebar`。
- `FactoryTechView` 的全屏假设，改为 `h-full` 内容区画布。
- `SettingsView` → `SettingsWindow`（见 5.7）。

**验收**
- 所有页面在内容区内无双重滚动条；工厂画布/科技树/星图在 1280×800 与 1440×900 下不溢出。

### 5.7 次级条与浮层

**QuickActionsBar**
- 新增组件；按钮：暂停/继续、速度 1x/2x/4x、导出存档、WebDAV 上传/下载、重新开始引导、复位画布（仅 /base?tab=factory）、打开统计。
- 由标题栏 `zap` 按钮控制。

**ActivityLog**
- 新增 `logStore`；记录：引擎 tick 摘要（节流）、建造/研究完成、市场成交、联机事件、存档/云同步、错误。
- 状态栏按钮控制；支持清空；级别 chip（info/ok/warn/err）。

**SettingsWindow**
- 新增全窗口覆盖层，左侧分组导航 + 右侧滚动内容 + 底部保存/放弃/恢复默认 + 脏标记。
- 分组：账号与联机、外观（主题/昼夜/背景/材质）、游戏（速度/暂停/自动锈群/供电优先级）、通知、快捷键、数据（导出/导入/WebDAV/清档）、引导与提示、关于。
- 迁移：`SettingsView` 的全部卡片、`OnlinePanel`、WebDAV 两个 Dialog、`FactoryShortcutSettings`、`PrivacyDialog` 入口。
- 路由：`/settings` 保留为重定向入口（打开覆盖层后回到来源页），避免书签失效（见 Q3）。

**CommandPalette**
- 新增；`Ctrl/⌘+K`；命令：跳转总览/基地 6 页/星图、暂停、导出、打开设置、打开统计/配方/进度、开始引导。
- 与现有面板快捷键（R/J/T）不冲突。

**AccountMenu**
- 新增；rail 头像弹出；项：账户与联机、设置、主题、引导、关于、断开联机。

---

## 6. 依赖与状态 / 路由 / 样式影响

### 6.1 路由改造表

| 现状 | 目标 | 处置 | 说明 |
|---|---|---|---|
| `/` HomeView | `/` 启动台（内容区或壳外，Q1） | 需重写 | 隐私守卫保留 |
| `/overview` | `/overview` 内容页 | 外壳重写 | 业务逻辑保留 |
| `/base?tab=factory…launch` | `/base?tab=` | 保留 | 页签 UI 移到抽屉，query 仍为单一事实源 |
| `/galaxy` | `/galaxy` | 外壳重写 | 去 fixed / 去 sidebar 耦合；`html.galaxy-immersive` 删除 |
| `/settings` | 打开 SettingsWindow | 需重写 | 建议：`/settings` 作为入口路由，挂载壳 + 打开覆盖层，关闭后 `router.replace` 到来源页 |
| 旧地址重定向 | 保留 | 可保留 | 书签兼容 |
| 404 | 内容区 404 | 可保留 | — |

**路由守卫**：隐私协议逻辑不变；新增“设置覆盖层关闭时恢复来源路由”的逻辑。

### 6.2 状态改造

| 状态 | 现状 | 目标 | 说明 |
|---|---|---|---|
| 侧栏开合 | `App.vue` 局部 `sidebarOpen` | `uiStore.drawerOpen` | 可持久化 `sidebarDefault` |
| 右抽屉 | 无 | `uiStore.rightOpen` | 默认关闭 |
| 快操/日志 | 无 | `uiStore.topOpen/bottomOpen` | 默认关闭 |
| 设置 | 路由页 | `uiStore.settingsOpen/settingsPage` | 草稿/脏标记迁移自 SettingsView |
| 搜索/命令 | 无 | `uiStore.paletteOpen/query/index` | — |
| 事件流 | 仅 toast | `feedStore.events` | 上限 30，未读计数 |
| 日志 | 无 | `logStore.logs` | 上限 90 |
| 断点 | 无（Tailwind） | `uiStore.mqState` | 680/1100/1360，与 AG 对齐 |
| 焦点记忆 | 无 | `uiStore.focusMemo` | 关闭抽屉/浮层后恢复 |
| 游戏/工厂/网络 | Pinia | **不动** | 只读投影到 Shell |

**建议新增文件**
```
src/components/shell/{AppShell,NavRail,NavDrawer,TitleBar,StatusBar,RightDrawer,QuickActionsBar,ActivityLog,SettingsWindow,CommandPalette,AccountMenu,SideScrim}.vue
src/stores/{uiStore,feedStore,logStore}.ts
src/config/{nav.ts,routeMeta.ts}
src/styles/shell/{tokens-bridge,shell,regions,responsive}.css
src/composables/useShellShortcuts.ts
```

### 6.3 组件依赖改造

| 组件 | 依赖 | 迁移动作 |
|---|---|---|
| `components/ui/sidebar/*` | `SidebarProvider` 上下文 | 全量删除；同步删除 `useSidebar` 引用（`GalaxyView`、`GuideOverlay`） |
| `FactoryPageHeader` | `SidebarTrigger` | 去掉 Trigger 与统计槽；改名/并入 `PageHead` |
| `OverviewView` / `SettingsView` | `SidebarTrigger` | 去掉 |
| `GalaxyView` | `useSidebar`、`html.galaxy-immersive` | 去掉；改为内容区全幅 |
| `GuideOverlay` | `useSidebar` | 重写为抽屉开合驱动 |
| `ChatPanel` | `Teleport body` + fixed | 重写为右抽屉页签；保留会话/通讯录逻辑 |
| `FloatingPanel` | `useFloatingPanel` | 由右抽屉页签替代；可保留给“装备/配方”过渡 |
| `BackToTop` | `window` 滚动 | 改为内容滚动容器 ref |
| `Sonner` | fixed 顶部 | 位置改为标题栏下方 |
| `ResourceBar.vue` | 无引用 | 删除 |

### 6.4 样式体系影响（最重要的技术风险）

**方案：以 FV 的 Tailwind 语义变量为源，生成 AG 的 Shell 令牌。**

新增 `src/styles/shell/tokens-bridge.css`：

```css
:root {
  /* 尺寸令牌：直接采用 AG */
  --rail-w: 64px;
  --drawer-w: 248px;
  --right-w: 292px;
  --status-h: 30px;
  --tb-h: 40px;
  --r-card: 8px;
  --r-ctl: 5px;
  --r-nav: 5px;

  /* 颜色令牌：从 FV 语义变量派生 */
  --text-1: var(--foreground);
  --text-2: var(--muted-foreground);
  --text-3: color-mix(in oklab, var(--muted-foreground) 72%, transparent);
  --line: var(--border);
  --line-strong: color-mix(in oklab, var(--border) 60%, var(--foreground));
  --surface-solid: var(--card);
  --surface: color-mix(in oklab, var(--card) 78%, transparent);
  --surface-2: color-mix(in oklab, var(--card) 88%, transparent);
  --surface-3: color-mix(in oklab, var(--muted) 55%, transparent);
  --hover: color-mix(in oklab, var(--foreground) 6%, transparent);
  --active: color-mix(in oklab, var(--foreground) 11%, transparent);
  --accent: var(--primary);
  --accent-ink: var(--primary);
  --on-accent: var(--primary-foreground);
  --danger: var(--destructive);
  --warn: oklch(0.72 0.14 78);
  --success: oklch(0.66 0.14 155);
  --chrome-solid: var(--card);
  --glass-nav: var(--sidebar);
  --rail-solid: var(--sidebar);
  --nav-solid: var(--sidebar);
  --win-opacity: 94;
  --win-blur: 22px;
  --font-ui: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
}
```

**关键约束**
1. 主题切换必须同时设置 `.dark`（Tailwind `dark:` 生效）与 `data-theme`（AG Shell CSS 生效）。
2. `useDayNightTheme` 目前直接写 `document.documentElement.style` 的 Tailwind 变量；桥接后自动传导到 Shell，无需改业务逻辑；但需要**移除** `html.immersive-ui` 的全局 `!important` 覆盖，改由 Shell 材质规则接管。
3. AG 的玻璃材质公式（`color-mix` + `backdrop-filter`）只在 Shell 面板使用；内容区继续用 Tailwind 卡片。
4. 圆角/字号需要统一：AG 用 11/12/13/14/16，FV 用 Tailwind `text-xs/sm`；Shell 内使用 AG 字号变量，内容区不改。
5. 断点必须新增 AG 的三档（`max-width: 1360/1100/680`），不能复用 Tailwind 默认断点。
6. 图标尺寸统一三档（14/18/21），lucide 默认类名需在 Shell 内覆盖。

**不建议**：直接把 AG 的 15 个 CSS 文件原样拷入。AG CSS 大量依赖 `.page/.btn/.field` 等自研类名与 sprite 图标，与 FV 的 Tailwind/shadcn 体系冲突。正确做法是**只抽取 tokens + 六区布局 CSS + 材质表达式**，页面内容继续用 FV 组件。

### 6.5 i18n 影响

- FV 只有 `zh-CN`，页面中仍有大量硬编码中文（如 `OverviewView`、`FactoryView`、`FactoryMarketView` 的标题/说明）。
- AG 的 Shell 文案全部走 `t()`，且支持语言包。
- 迁移建议：Shell 文案统一进 `src/locales/zh-CN.ts`（新增 `shell.*`、`events.*`、`status.*`、`settings.*` 命名空间）；内容页硬编码暂不强制清理，但新增 Shell 文案不允许硬编码。

### 6.6 可访问性 / 焦点 / inert

- AG 的每个区域都有 `inert` 联动（抽屉覆盖时主区 inert、右抽屉覆盖时内容 inert、设置打开时全壳 inert）。
- FV 目前依赖 reka-ui Dialog 的焦点陷阱；Shell 层需要补：
  - `aria-expanded` / `aria-controls`；
  - `Esc` 关闭 + 焦点恢复；
  - scrim 点击关闭；
  - 跳转后焦点到页面 `h1`（AG `navigate()` 的做法）。

### 6.7 构建与测试影响

| 项 | 影响 |
|---|---|
| `pnpm typecheck` | 会捕获删除 `SidebarTrigger`/`useSidebar` 后的残留引用 |
| `pnpm smoke` 系列 | 无头引擎测试，不受 UI 影响 |
| `pnpm check:i18n` | 新增 Shell 文案需同步 locale |
| PWA/部署 | 无影响 |
| 视觉回归 | 需人工在 1440/1360/1280/1100/860/680 六档宽度验收 |

---

## 7. 迁移顺序建议（每阶段独立可构建）

> 原则：先建“空壳”，再搬“内容”，最后删“旧壳”。每阶段结束必须 `typecheck` + 相关 smoke 通过。

### Phase 0：基础设施（无视觉变化）
- 新增 `uiStore` / `feedStore` / `logStore` / `config/nav.ts` / `config/routeMeta.ts`。
- 新增 `tokens-bridge.css`，在 `style.css` 中引入；不改现有页面。
- 把 `App.vue` 的引擎/循环/联机/通知逻辑抽到 `src/composables/useGameRuntime.ts`（或 `core/bootstrap`），为 Shell 瘦身。
- 验收：构建通过，行为与现在一致。

### Phase 1：Shell 骨架
- 新建 `AppShell.vue`，装配六区空壳 + 两条次级条 + scrim；内容区先放现有 `RouterView`。
- 保留旧 Sidebar 作为临时导航（或临时顶部条），确保可跳转。
- 验收：六区可见、布局在 6 档宽度下正确、无双重滚动。

### Phase 2：NavRail + NavDrawer
- 实现 rail 一级导航与账户菜单。
- 实现 drawer 上下文导航（先支持 `/base` 6 页签与 `/overview`）。
- 删除 `Sidebar`/`SidebarProvider`/`SidebarInset`；删除各页 `SidebarTrigger`。
- 迁移星球切换/储量/周目/引导入口。
- 验收：导航全链路可用；基地 query 同步；移动端 rail 变底栏。

### Phase 3：TitleBar + StatusBar
- 实现标题栏工具组（搜索占位、主题、快操、通知、设置）。
- 实现状态栏指标（电力/仓储/建筑/科技/时间/联机/存档/日志/版本）。
- 移除 `FactoryPageHeader` 的统计槽与 `OverviewView` 的重复指标。
- 验收：指标与 store 实时同步；断点下不溢出。

### Phase 4：RightDrawer + 事件流
- 实现 `feedStore` 写入点（引擎事件、市场、成就、战役、联机、离线）。
- 实现右抽屉筛选/分组/已读/快捷开关。
- 迁移进度（任务/成就/排行）、装备、配方、统计、聊天。
- 删除右下浮动工具列（保留 BackToTop 到内容区）。
- 验收：toast 与事件一一对应；未读角标联动；聊天可用。

### Phase 5：SettingsWindow
- 将 `SettingsView` 拆为覆盖层 + 分组页；迁移 `OnlinePanel`、WebDAV、快捷键、通知、显示、关于。
- `/settings` 改为打开覆盖层；保留书签兼容。
- 验收：脏标记/保存/放弃/恢复默认；`Esc` 关闭；路由回退正确。

### Phase 6：内容页外壳重写
- `OverviewView` → `page-head + stat-grid + ledger`。
- `BaseView` 去 6 段条；`FactoryPageHeader` 统一为 `PageHead`。
- `FactoryTechView` 适配内容区高度；`GalaxyView` 去 fixed/去 scroll lock；`HomeView` 按 Q1 决策改造。
- 验收：每个子页在内容区无溢出；星图/科技树交互正常。

### Phase 7：引导/命令面板/清理
- 重写 `config/guide.ts` 锚点与 `GuideOverlay`（依赖抽屉开合，不再依赖 sidebar）。
- 新增 CommandPalette（可选）。
- 删除 `ResourceBar.vue`、旧 `components/ui/sidebar`、`html.immersive-ui` 旧规则。
- 验收：引导 7 步可走通；快捷键无冲突；全量 `pnpm test`。

---

## 8. 风险点

| 编号 | 风险 | 影响 | 缓解 |
|---|---|---|---|
| K-01 | 引导锚点全部失效 | 新手引导不可用 | Phase 7 重写 `guide.ts`；锚点改为 rail/drawer/titlebar/content；保留 `data-tutorial` 约定 |
| K-02 | 星图 `fixed inset-0` 与 Shell 冲突 | 遮挡标题栏/状态栏、滚动锁死 | 去掉 fixed 与 `html.galaxy-immersive`；改内容区 `absolute inset-0` |
| K-03 | 工厂画布高度写死 `h-[calc(100svh-3.75rem)]` | 新壳下溢出/留白 | 改为 `h-full min-h-0`，由 main-card 约束 |
| K-04 | 双重滚动条 | 体验劣化 | 统一 `.page` 为唯一滚动容器；画布/科技树用 `overflow-hidden` |
| K-05 | 两套主题变量冲突 | 主题切换后 Shell 颜色错乱 | 双写 `.dark` + `data-theme`；令牌桥接单向派生 |
| K-06 | `useDayNightTheme` 内联变量覆盖 | 昼夜主题下 Shell 不跟随 | 桥接层读取 Tailwind 变量；移除 `immersive-ui !important` |
| K-07 | 断点不一致 | 抽屉/右卡在错误宽度内联 | 新增 1360/1100/680 三档，替换/并存 Tailwind 断点 |
| K-08 | 移动端能力回退 | FV 现有移动端 Sheet/底部抽屉失效 | 保留 AG mobile 规则；逐页验收 <680px |
| K-09 | 快捷键冲突 | 面板 R/J/T 与命令面板/输入框冲突 | 统一 `useShellShortcuts`；输入态与 Dialog 打开时禁用 |
| K-10 | Toast/Hint 被 Shell 遮挡 | 反馈不可见 | z-index 分级；Sonner 偏移到标题栏下；Hint 避让右抽屉 |
| K-11 | ChatPanel 迁移丢状态 | 未读数/会话丢失 | 聊天状态本就在 netStore/本地；迁移只换容器 |
| K-12 | 设置页路由语义变化 | 外部书签 `/settings` 失效 | 保留 `/settings` 入口路由；打开覆盖层后 `replace` 来源页 |
| K-13 | 删除 sidebar 组件引发连锁引用 | 构建失败 | Phase 2 一次性清理 `useSidebar`/`SidebarTrigger`；typecheck 把关 |
| K-14 | 事件流重复/噪音 | 右抽屉不可用 | 事件写入点收敛到 `useGameRuntime`；toast 与 feed 一对一发 |
| K-15 | i18n 硬编码扩散 | 后续多语言成本 | 新增 Shell 文案必须走 `t()`；内容页硬编码列入技术债 |
| K-16 | 性能：1s tick + feed/log 频繁写 | 渲染抖动 | feed/log 写入节流；列表上限 30/90；`shallowRef`/分页 |
| K-17 | Web 环境窗口控制 | 出现无效按钮 | 运行时检测 Tauri/Electron，否则隐藏 traffic/caption |
| K-18 | 右抽屉与市场右列/聊天浮窗空间竞争 | 布局挤压 | 市场页右列保留在内容区；右抽屉覆盖层在 <1360px 时浮于内容之上 |

---

## 9. 待确认事项（需用户拍板）

| 编号 | 问题 | 选项 | 建议 |
|---|---|---|---|
| Q1 | 首页 `/` 是否保留沉浸式（壳外）？ | A. 内容区启动台（六区统一）；B. 保留壳外沉浸页 | **A**：与 AG 一致；hero 压缩为页头 + 模式终端 |
| Q2 | 星图 `/galaxy` 是否保留全屏沉浸？ | A. 内容区全幅 + HUD；B. 壳外全屏 | **A**：避免 Shell 被遮挡；保留 HUD |
| Q3 | 设置是否改为全窗口覆盖层？ | A. 覆盖层（AG 方式）；B. 保留路由页 | **A**：`/settings` 作入口路由 + 覆盖层 |
| Q4 | 左抽屉是“路由上下文型”还是“全局固定导航”？ | A. 上下文型（/base 显示 6 页签）；B. 固定全局 | **A**：否则 6 个基地页签无处安放 |
| Q5 | 右抽屉承载哪些页签？ | A. 事件 + 资源 + 通讯 + 进度；B. 只做事件 | **A**：承接右下浮窗全部职责 |
| Q6 | 视觉是“完全 AG 化”还是“结构对齐、保留 Tailwind 外观”？ | A. 完全 AG 令牌 + 原生 CSS；B. 结构 AG、组件保留 shadcn | **B 起步，A 收敛**：先结构，再逐步替换 Shell 样式 |
| Q7 | 移动端是否继续支持？ | A. 支持（rail 变底栏、抽屉/右卡覆盖）；B. 仅桌面 | **A**：AG 已有 mobile.css 规则可复用 |
| Q8 | 是否新增命令面板 `Ctrl+K`？ | A. 新增；B. 仅保留搜索占位 | **A**：成本低、收益高 |
| Q9 | 内容区是否保留基地 6 段页签条？ | A. 完全移除，只靠抽屉；B. 保留一条紧凑页签 | **A**（最激进）；若担心可发现性选 B |
| Q10 | 右下浮动工具是否保留为“可选模式”？ | A. 全部迁入右抽屉；B. 保留浮动作为快捷方式 | **A**：避免与右抽屉/状态栏抢空间 |
| Q11 | 是否把 `App.vue` 的引擎逻辑抽出？ | A. 抽到 composable；B. 留在 App | **A**：Shell 只做布局 |
| Q12 | 主题是否引入“自动（跟随系统）”？ | A. 引入 light/dark/auto；B. 保持 light/dark | **A**：与 AG 标题栏三态循环一致 |

---

## 10. 附：目标组件树（建议）

```
src/
├─ App.vue                         # 只装配 AppShell + 全局浮层
├─ components/
│  ├─ shell/
│  │  ├─ AppShell.vue              # .desktop/.window/main.app 布局
│  │  ├─ NavRail.vue               # ①
│  │  ├─ NavDrawer.vue             # ②
│  │  ├─ TitleBar.vue              # ③
│  │  ├─ QuickActionsBar.vue       # ⑦
│  │  ├─ RightDrawer.vue           # ⑤（事件/资源/通讯/进度）
│  │  ├─ ActivityLog.vue           # ⑧
│  │  ├─ StatusBar.vue             # ④
│  │  ├─ ContentHost.vue           # ⑥ + 背景动画 + RouterView
│  │  ├─ SettingsWindow.vue        # 全窗口设置
│  │  ├─ CommandPalette.vue
│  │  ├─ AccountMenu.vue
│  │  └─ SideScrim.vue
│  └─ page/
│     └─ PageHead.vue              # 统一页头（替代 FactoryPageHeader 外壳）
├─ stores/
│  ├─ uiStore.ts                   # 区域开关/断点/焦点/设置草稿
│  ├─ feedStore.ts                 # 事件流
│  └─ logStore.ts                  # 活动日志
├─ config/
│  ├─ nav.ts                       # rail + drawer 的单一事实源
│  └─ routeMeta.ts                 # 标题/副标题/图标
├─ composables/
│  ├─ useGameRuntime.ts            # 从 App.vue 抽出的引擎/循环/联机
│  └─ useShellShortcuts.ts         # Ctrl+K、Esc、面板快捷键
└─ styles/
   └─ shell/
      ├─ tokens-bridge.css
      ├─ shell.css                 # .desktop/.window/.app/.content
      ├─ regions.css               # rail/drawer/titlebar/statusbar/right/panels
      └─ responsive.css            # 1360/1100/680
```

---

## 11. 关键文件索引（便于实施时定位）

**Factory-Vue**
- 壳层：[src/App.vue](file:///d:/PyPRG/Factory-Vue/src/App.vue)
- 路由：[src/router/index.ts](file:///d:/PyPRG/Factory-Vue/src/router/index.ts)
- 基地页签：[src/views/BaseView.vue](file:///d:/PyPRG/Factory-Vue/src/views/BaseView.vue)
- 总览：[src/views/OverviewView.vue](file:///d:/PyPRG/Factory-Vue/src/views/OverviewView.vue)
- 工厂：[src/views/FactoryView.vue](file:///d:/PyPRG/Factory-Vue/src/views/FactoryView.vue)
- 科技：[src/views/FactoryTechView.vue](file:///d:/PyPRG/Factory-Vue/src/views/FactoryTechView.vue)
- 星图：[src/views/GalaxyView.vue](file:///d:/PyPRG/Factory-Vue/src/views/GalaxyView.vue)
- 设置：[src/views/SettingsView.vue](file:///d:/PyPRG/Factory-Vue/src/views/SettingsView.vue)
- 页头：[src/components/factory/FactoryPageHeader.vue](file:///d:/PyPRG/Factory-Vue/src/components/factory/FactoryPageHeader.vue)
- 浮窗：[src/components/factory/FloatingPanel.vue](file:///d:/PyPRG/Factory-Vue/src/components/factory/FloatingPanel.vue)
- 聊天：[src/components/chat/ChatPanel.vue](file:///d:/PyPRG/Factory-Vue/src/components/chat/ChatPanel.vue)
- 引导：[src/config/guide.ts](file:///d:/PyPRG/Factory-Vue/src/config/guide.ts)
- 主题样式：[src/style.css](file:///d:/PyPRG/Factory-Vue/src/style.css)
- 昼夜主题：[src/composables/useDayNightTheme.ts](file:///d:/PyPRG/Factory-Vue/src/composables/useDayNightTheme.ts)

**AnyGui（规范参照）**
- 壳层装配：[src/App.vue](file:///D:/PyPRG/AnyGui/src/App.vue)
- 菜单栏：[src/components/shell/NavRail.vue](file:///D:/PyPRG/AnyGui/src/components/shell/NavRail.vue)
- 导航抽屉：[src/components/shell/NavDrawer.vue](file:///D:/PyPRG/AnyGui/src/components/shell/NavDrawer.vue)
- 标题栏：[src/components/shell/TitleBar.vue](file:///D:/PyPRG/AnyGui/src/components/shell/TitleBar.vue)
- 状态栏：[src/components/shell/StatusBar.vue](file:///D:/PyPRG/AnyGui/src/components/shell/StatusBar.vue)
- 右抽屉：[src/components/shell/EventsPanel.vue](file:///D:/PyPRG/AnyGui/src/components/shell/EventsPanel.vue)
- 快捷条：[src/components/shell/QuickActionsBar.vue](file:///D:/PyPRG/AnyGui/src/components/shell/QuickActionsBar.vue)
- 活动日志：[src/components/shell/ActivityLog.vue](file:///D:/PyPRG/AnyGui/src/components/shell/ActivityLog.vue)
- 令牌：[src/styles/tokens.css](file:///D:/PyPRG/AnyGui/src/styles/tokens.css)
- 桌面材质：[src/styles/desktop.css](file:///D:/PyPRG/AnyGui/src/styles/desktop.css)
- 区域样式：[src/styles/nav.css](file:///D:/PyPRG/AnyGui/src/styles/nav.css)、[src/styles/titlebar.css](file:///D:/PyPRG/AnyGui/src/styles/titlebar.css)、[src/styles/panels.css](file:///D:/PyPRG/AnyGui/src/styles/panels.css)
- 响应式：[src/styles/responsive.css](file:///D:/PyPRG/AnyGui/src/styles/responsive.css)、[src/styles/mobile.css](file:///D:/PyPRG/AnyGui/src/styles/mobile.css)
- 行为层：[src/store/app.js](file:///D:/PyPRG/AnyGui/src/store/app.js)
