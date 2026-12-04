# Factory-Vue → AnyGui 六区布局迁移评估（v2 · 决策落地版）

> 评估对象：`d:\PyPRG\Factory-Vue`（下称 **FV**）与 `D:\PyPRG\AnyGui`（下称 **AG**）
> 评估日期：2026-12-04
> 方案版本：**v2**（按用户 12 项决策重写；v1 遗漏项见第 12 节）
> 迁移策略：最激进改造——Shell 全量重写、页面外壳重写、完全 AG 视觉令牌化；业务内核保持不动。
> 本文件只描述方案，不包含代码改动。

---

## 0. 决策记录与结论

### 0.1 已确认决策（Q1–Q12）

| 编号 | 决策 | 落地方式 |
|---|---|---|
| Q1 | **A，且不保留沉浸式外壳** | `/` 进入内容区成为启动台；删除壳外首页、`StarsBackground`/`ParticlesBg`、`useDayNightTheme` 与 `immersive-ui`；改用 **AG 背景插件完整移植**作为全窗壁纸层 |
| Q2 | **A** | 星图改内容区全幅 + HUD；去掉 `fixed inset-0`、`html.galaxy-immersive` 滚动锁与 `useSidebar` |
| Q3 | **A** | 设置改为全窗口覆盖层 `SettingsWindow`；`/settings` 仅作入口路由 |
| Q4 | **A** | 左抽屉为路由上下文型：`/base` 显示 6 个基地子页签 |
| Q5 | **B** | 右抽屉**只做事件**；资源并入左抽屉与状态栏；进度/装备/配方/统计/通讯迁至状态栏工具坞 |
| Q6 | **A** | 完全 AG 化：AG design tokens + 原生 CSS 为唯一视觉源；shadcn 仅保留行为层，最终移除其视觉组件 |
| Q7 | **A** | 支持移动端：rail 变底部标签栏，抽屉/右卡覆盖层，工具坞收进“工具”菜单 |
| Q8 | **A** | 新增命令面板 `Ctrl/⌘+K` |
| Q9 | **A** | 删除内容区 6 段页签条，只由左抽屉驱动，URL `?tab=` 仍为单一事实源 |
| Q10 | **浮动工具嵌入底部状态栏** | 状态栏新增“工具坞”：统计、装备、进度、配方、通讯；面板锚定在状态栏上方 |
| Q11 | **A** | 引擎/循环/联机逻辑从 `App.vue` 抽到 `useGameRuntime` |
| Q12 | **A** | 主题三态：`light / dark / auto`（auto 跟随系统） |

### 0.2 结论摘要

1. **六区划分核对通过。**
   AG 主壳层共有 8 个布局面：Rail、Drawer、TitleBar、Content、RightCard、StatusBar，以及内容列内的 TopDrawer（快捷操作）和 BottomDrawer（活动日志）。前 6 个即“6 大区域”；后两个是默认收起的次级条。

2. **几何关系是本次迁移最容易做错的地方。**
   - Rail 与 Drawer **整窗通高**，在标题栏/状态栏左侧之外；
   - TitleBar 与 StatusBar 只属于右侧 app 列；
   - RightDrawer 在内容列内部，位于 TitleBar 与 StatusBar 之间，不通高；
   - 面板之间有 8px 外边距与卡片圆角。

3. **FV 当前只实现了内容区 + 一个 shadcn 侧边栏，缺 5 区。**
   侧边栏同时承担 rail、drawer、星球信息、全局入口四种职责，必须拆分。

4. **背景层成为“第 0 层”。**
   按 Q1，沉浸式外壳整体移除；AG 的 `com.anygui.background` 内置插件被完整移植到 FV，负责图片 / 纯色 / 幻灯片 / 模糊 / 适配 / 最近图片 / 轮播 / 电池策略，壁纸绘制在新壳的 `.desktop` 底层。为了让壁纸透过面板可见，必须同时移植 AG 的材质体系（`data-material`、`--win-opacity`、`--win-blur`）与强调色体系。

5. **右抽屉与浮动工具彻底分家。**
   右抽屉只承载事件流（筛选、分组、已读、跳转）；暂停/勿扰/主题/背景/自动锈群等开关移到标题栏下的 QuickActionsBar；统计/装备/进度/配方/通讯移到状态栏工具坞。

6. **新增基础设施：**
   `uiStore`（区域开关/断点/焦点）、`prefsStore`（外观与背景草稿/保存/脏标记）、`feedStore`（事件流）、`logStore`（活动日志）、`features/background/*`（背景插件移植）、Shell 组件目录、AG 令牌与皮肤层。

7. **改动分层：**
   - 业务内核（`core/logic/net/services/stores`）零改动；
   - UI 外壳全部重写；
   - 页面外壳（页头/滚动/全幅画布）重写；
   - 业务面板（工厂画布、科技树、市场表、战斗/前哨/发射卡、各弹窗）保留内部逻辑，仅换容器与皮肤。

---

## 1. 两个项目前端结构与布局对比

### 1.1 技术栈对比

| 维度 | Factory-Vue（FV） | AnyGui（AG） |
|---|---|---|
| 框架 | Vue 3.5 + TypeScript | Vue 3.5 + JavaScript |
| 构建 | Vite（rolldown-vite 7）+ vue-tsc | Vite 6 |
| 路由 | vue-router 4，hash history，`/`、`/overview`、`/base`、`/galaxy`、`/settings` + 重定向 | 无 vue-router，`S.route` + `navigate()`，仅 home/plugins/surface |
| 状态 | Pinia + persistedstate（加密存档） | `reactive(S)` + `store/app.js` + localStorage |
| 样式 | Tailwind v4 + shadcn-vue（reka-ui）+ lucide | 原生 CSS + design tokens + SVG sprite |
| 组件 | `src/components/ui/*` | `.btn/.field/.seg/.switch/.ui-select` 等原生控件 |
| 图标 | lucide 24px 网格 | sprite 14/18/21px 三档 |
| 桌面壳 | 纯 Web | Tauri 2（自定义窗控/托盘/吉祥物） |
| 国际化 | 仅 `zh-CN` | 多语言包 + 插件语言包 |
| 主题 | `.dark` + Tailwind oklch 变量 | `data-theme/data-accent/data-material` + `--win-opacity/--win-blur` |
| 断点 | Tailwind 默认 640/768/1024/1280 | **680 / 1100 / 1360** |

### 1.2 目录结构对比

**FV（UI 相关）**

```
src/
├─ App.vue                     # 唯一壳层：Sidebar + SidebarInset + 右下浮动工具 + 全局弹窗
├─ main.ts
├─ style.css                   # Tailwind + 语义色 + immersive-ui 覆盖
├─ router/index.ts             # 6 个真实路由（含 404）+ 重定向 + 隐私守卫
├─ views/                      # Home/Overview/Base/Galaxy/Settings/404
├─ components/
│  ├─ ui/sidebar/              # shadcn 侧边栏（将被删除）
│  ├─ ui/*                     # dialog/sheet/popover/tabs/card/…（行为层保留）
│  ├─ factory/                 # 工厂业务面板 + Dialog 包装
│  ├─ chat/                    # 联机聊天浮窗
│  ├─ home/                    # 首页 hero / 轨道 / briefing
│  ├─ settings/                # WebDAV、联机面板
│  ├─ guide/                   # 新手引导
│  └─ layout/ResourceBar.vue   # 无引用死代码
├─ stores/                     # game / factory / universe / net
├─ composables/                # theme / day-night / shortcuts / floatingPanel / guide / hints…
└─ core / logic / net / services
```

**AG（UI 相关）**

```
src/
├─ App.vue                     # 壳层装配
├─ main.js                     # 15 个 CSS 按原型顺序引入
├─ components/
│  ├─ shell/                   # NavRail/NavDrawer/TitleBar/QuickActionsBar/ActivityLog/EventsPanel/StatusBar
│  ├─ pages/                   # Home/Plugins/Surface
│  ├─ settings/                # SettingsWindow + 分页
│  ├─ overlays/                # CommandPalette/Confirm/Install/AccountMenu/Toast/Tooltip
│  ├─ icons/                   # UiIcon + Sprite
│  └─ controls/                # UiSelect
├─ store/
│  ├─ state.js                 # S / DEFAULTS / SET_PAGES / mq
│  ├─ app.js                   # 行为层
│  └─ settings-registry.js
├─ plugins/
│  ├─ background/              # 背景插件 UI/运行时/schema/图片仓库/CSS
│  └─ builtin/packages/com.anygui.background/plugin.json
├─ styles/                     # tokens/base/desktop/nav/titlebar/panels/pages/overlays/responsive/mobile…
└─ i18n/
```

### 1.3 根组件结构对比

**FV 当前**

```
App
├─ v-if isHomePage → RouterView（无壳层、可滚动、沉浸）
└─ v-else SidebarProvider
   ├─ Sidebar（shadcn）
   │  ├─ Header：Logo + APP_TITLE
   │  ├─ Content：星球切换/储量/周目 + 导航（总览/基地/星图/设置）
   │  └─ Footer：引导/昼夜主题/折叠
   └─ SidebarInset
      └─ main → 背景动画（Stars/Particles）+ RouterView
   + 移动端浮动 SidebarTrigger
   + 右下工具列：统计/返回顶部/装备/进度/配方/聊天
   + AlertDialog / GuideOverlay / HintToast / Sonner / 重命名 Dialog
```

**AG 当前**

```
App
├─ IconSprite
└─ .desktop（壁纸层）
   └─ .window（flex row）
      ├─ NavRail（64px，通高）
      ├─ NavDrawer（248px，通高，默认收起）
      ├─ main.app（flex column，padding 8 / gap 8）
      │  ├─ TitleBar（40px）
      │  ├─ QuickActionsBar（可折叠）
      │  ├─ .content
      │  │  ├─ .main-card → 页面
      │  │  └─ EventsPanel（292px，事件）
      │  ├─ ActivityLog（可折叠）
      │  └─ StatusBar（30px）
      └─ .side-scrim
   + TooltipHost / AccountMenu / modal-scrim / SettingsWindow / CommandPalette /
     dialog-scrim / ConfirmDialog / InstallDialog / ToastHost / announcer
```

### 1.4 六区核对

```
┌───────┬─────────────┬─────────────────────────────────────────────────┐
│       │             │ ① TitleBar（40px）                               │
│ ②Rail │ ③NavDrawer  ├─────────────────────────────────────────────────┤
│ 64px  │ 248px       │ ⑦QuickActionsBar（默认收起）                      │
│ 通高  │ 通高        ├──────────────────────────────┬──────────────────┤
│       │             │ ⑥ Content / main-card        │ ⑤ RightDrawer    │
│       │             │                              │ 292px（仅事件）   │
│       │             ├──────────────────────────────┴──────────────────┤
│       │             │ ⑧ActivityLog（默认收起）                          │
│       │             ├─────────────────────────────────────────────────┤
│       │             │ ④ StatusBar（30px）+ 工具坞                       │
└───────┴─────────────┴─────────────────────────────────────────────────┘
                        底色：壁纸层（data-plugin-bg，背景插件驱动）
```

| 用户描述 | AG 实际 | 尺寸/行为 | v2 职责 |
|---|---|---|---|
| 左侧菜单栏 | `.rail` | 64px，通高 | 品牌、总览/基地/星图一级导航、账户、存档状态点 |
| 左侧导航抽屉 | `.drawer` | 248px，≥1100 内联，<1100 覆盖 | 路由上下文导航、星球/周目/储量、引导与快捷键入口 |
| 顶部标题栏 | `.titlebar` | 40px | 抽屉开关、标题面包屑、命令面板、主题、快捷操作、事件、设置 |
| 底部状态栏 | `.statusbar` | 30px | 引擎/时间/电力/仓储/建筑/科技/联机/存档/日志/版本 + **工具坞** |
| 右侧抽屉 | `.right-card` | 292px，≥1360 内联 | **仅事件流**：筛选、分组、已读、跳转 |
| 内容区域 | `.main-card` | 自适应 | 路由页面、统一页头、全幅画布 |
| 顶部快捷条 | `#topDrawer` | 默认收起 | 暂停/速度/勿扰/昼夜/背景开关/自动锈群/导出/引导 |
| 底部日志条 | `#bottomDrawer` | 默认收起 | 引擎/市场/联机/存档日志 |
| 壁纸层 | `.desktop` + `data-plugin-bg` | 全窗底层 | 图片/纯色/幻灯片 + 模糊 |

### 1.5 设计令牌与主题体系对比（v2 改为 AG 优先）

| 类别 | FV | AG | v2 策略 |
|---|---|---|---|
| 主题 | `.dark` | `data-theme` | `applyAppearance` 同时写 `.dark` 与 `data-theme` |
| 强调色 | `--primary` | `data-accent` → `--accent` | **AG 为源**；Tailwind `--primary` 由 AG `--accent` 派生 |
| 材质 | `immersive-ui` `!important` | `data-material` + `--win-opacity/--win-blur` | 删除旧覆盖，完整移植 AG 材质 |
| 颜色 | oklch 语义变量 | `--text-1..3/--line/--surface*` | 引入 AG tokens；旧 shadcn 组件通过桥接层取值 |
| 尺寸 | Tailwind + `--radius` | `--rail-w/--drawer-w/--right-w/--status-h/--tb-h/--r-*` | 直接采用 AG 尺寸令牌 |
| 字体 | system-ui | `--font-ui` 平台化 | 引入 `--font-ui`，默认 Windows/macOS 分支 |
| 动效 | 无统一时长 | `--motion-duration` | 引入并提供设置项 |

---

## 2. 当前主页面功能 / 组件 / 交互清单

### 2.1 Shell 级（`src/App.vue`）

| 编号 | 功能 | 组件/实现 | 交互 | 依赖 |
|---|---|---|---|---|
| S-01 | 首页无壳层 | `isHomePage` | 进入 `/` | router |
| S-02 | 品牌入口 | `BrandLogo` + `APP_TITLE` | → `/overview` | brand |
| S-03 | 星球切换 | `Popover` + `planets` | 切换 / 重命名 | gameStore |
| S-04 | 星球储量 | `Popover` + 进度条 | 查看 6 矿 | factoryStore |
| S-05 | 周目/昼夜/天数/建筑数 | 侧栏信息块 | 秒级刷新 | factoryStore |
| S-06 | 主导航 | 总览/基地/星图/设置 | push | router |
| S-07 | 引导入口 | `useGuide` | 启动/继续 | guide |
| S-08 | 昼夜主题开关 | `useTheme` + `useDayNightTheme` | 切 `.dark` | gameStore |
| S-09 | 侧栏折叠 | shadcn Sidebar | 图标态 | sidebar |
| S-10 | 移动端菜单 | 浮动 Trigger | 非 /base /overview /settings | sidebar |
| S-11 | 页面切换动画 | `Transition` | 路由切换 | router |
| S-12 | 背景动画 | StarsBackground / ParticlesBg | `player.backgroundEnabled` | gameStore |
| S-13 | 右下工具列 | 统计/返回顶部/装备/进度/配方/聊天 | 互斥浮窗、R/J/T | useFloatingPanel |
| S-14 | 全局确认框 | `AlertDialog` | Promise 式 | — |
| S-15 | 全局提示 | `Sonner` / `HintToast` | toast/弱提示 | — |
| S-16 | 引导遮罩 | `GuideOverlay` | 7 步锚点 | guide + sidebar |
| S-17 | 重命名星球 | `Dialog` + 命令 | 输入 | core/runtime |
| S-18 | 引擎与循环 | `tick` / 自动锈群 / Konami | 1s tick | core |
| S-19 | 联机桥接 | `netStore.setHandlers` | 事件/拒绝/错误 | netStore |
| S-20 | 版本检测 | `useAppUpdate` | 轮询 | services |

### 2.2 路由页清单

| 路由 | 视图 | 主要内容 | 关键组件 | 主要交互 |
|---|---|---|---|---|
| `/` | `HomeView` | 沉浸 hero、轨道场景、单机/联机终端、隐私协议、Briefing | OrbitalBackdrop / HeroOrbitScene / HomeBriefing / PrivacyDialog | 模式切换、连接、进入、滚动视差 |
| `/overview` | `OverviewView` | 标题条、6 指标、当前任务、资源速览、生产/战斗/市场、成就、快捷入口 | Card/Badge/Progress/FactoryIcon | 领奖、跳 6 子页 |
| `/base?tab=` | `BaseView` | 6 段滑槽 + KeepAlive 子视图 | 6 个业务视图 | 页签切换 |
| `factory` | `FactoryView` | 36×36 画布、区域、工具栏、实例/建筑库/区域/批量弹窗 | InstancePanel / BuildLibraryDialog / ZoneManager / ZoneDialog / BatchConfigDialog | 建/拆/移动/框选/批量/缩放/平移/快捷键 |
| `tech` | `FactoryTechView` | 整页科技树、浮动 HUD、节点详情 | VueFlow / TechDetailPanel / Sheet | 研究/取消/无限研究 |
| `combat` | `FactoryCombatView` | 波次列表、战斗、结果、提示 | Card/FactoryPageHeader | 开始/放弃/超载 |
| `outpost` | `FactoryOutpostView` | 建前哨、前哨卡、舰船建造/拆解 | Card/FactoryIcon | 殖民/建造/货舱/造船 |
| `market` | `FactoryMarketView` | 行情、买卖、挂单、右列交易面板、派系 | Card/FactoryFactions | 交易/挂单/撤单/蓝图 |
| `launch` | `FactoryLaunchView` | 发射井、载荷、确认、周目 | Card/FactoryIcon | 装配/发射 |
| `/galaxy` | `GalaxyView` | 全屏 2.5D 星图、三级视图、聚焦面板 | Galaxy25DMap | 切换/选中/扫描/信号/返回 |
| `/settings` | `SettingsView` | 快捷键/数据/联机/游戏/通知/提示/显示/关于 | Card/Switch/Dialog/OnlinePanel | 保存/导入/云同步/清档 |
| 其它 | 重定向 | 旧地址收敛 | — | 书签兼容 |
| 404 | `NotFoundView` | 空状态 | — | — |

### 2.3 全局浮层与跨页组件

| 组件 | 现状 | 触发 | v2 去向 |
|---|---|---|---|
| `FactoryStatsDialog` | 1180px Dialog + 嵌套明细 | 右下按钮 / T | 状态栏工具坞 → 打开 Dialog |
| `FloatingPanel`（装备/进度/配方） | fixed 460px | 右下按钮 / R/J | 状态栏工具坞 → 状态栏上方浮窗 |
| `ChatPanel` | fixed QQ 式浮窗 | 右下（联机） | 状态栏工具坞 → 状态栏上方浮窗/大面板 |
| `BackToTop` | 右下按钮 | 滚动 | 内容滚动容器内浮按钮 |
| `GuideOverlay` | 全屏遮罩 + 锚点 | 侧栏/设置 | 重写锚点：rail/drawer/statusbar 工具坞/画布 |
| `HintToast` | 右下弱提示 | 业务 | 保留，避让工具坞 |
| `Sonner` | 顶部居中 | 全局 | 保留，偏移到标题栏下方 |
| `PrivacyDialog` | Dialog | 首页/设置 | 保留 |
| WebDAV 弹窗 | Dialog | 设置 | 进 SettingsWindow 数据页 |
| `OnlinePanel` | 设置卡 | 设置 | 进 SettingsWindow 联机页 |
| `AccountMenu` | 无 | — | 新增：rail 头像 |
| `CommandPalette` | 无 | — | 新增：标题栏搜索 |

### 2.4 状态与持久化清单

| 存储 | 机制 | 内容 | v2 影响 |
|---|---|---|---|
| 存档 | `saveStorage`（IndexedDB + 加密） | gameStore 全量 | 不动 |
| 工厂账户 | `Player.factory` | 工厂权威状态 | 不动 |
| 网络设置 | `netStore.persist` | enabled/serverUrl/name/token | 不动 |
| 快捷键 | localStorage | 面板/画布快捷键 | 由 `useShellShortcuts` 统一接管 |
| 主题 | `gameStore.isDark` | light/dark | 迁移到 `prefsStore`，支持 auto |
| 背景动画 | `player.backgroundEnabled` | 开/关 | 删除 UI；字段保留兼容 |
| 昼夜主题 | `gameStore.dayNightTheme` | 开/关 | 删除 UI；字段保留兼容 |
| 侧栏开合 | 局部 `sidebarOpen` | 不持久化 | `uiStore.drawerOpen` + `sidebarDefault` |
| 新增 | localStorage | 外观/背景/通知/游戏偏好 | `prefsStore` |
| 新增 | IndexedDB | 背景原图 Blob + 缩略图 | `features/background/imageStore` |
| 新增 | 内存 | 事件流 / 活动日志 | `feedStore` / `logStore` |

---

## 3. 目标结构（v2）

### 3.1 布局层级

```
.desktop（壁纸层：data-plugin-bg / --plugin-bg-* / 模糊遮罩）
└─ .window
   ├─ NavRail               ① 通高
   ├─ NavDrawer             ② 通高
   └─ main.app
      ├─ TitleBar           ③
      ├─ QuickActionsBar    ⑦（收起）
      ├─ .content
      │  ├─ main-card       ⑥
      │  └─ RightDrawer     ⑤（仅事件，收起）
      ├─ ActivityLog        ⑧（收起）
      └─ StatusBar          ④ + 工具坞
```

### 3.2 区域职责（v2）

| 区域 | 常驻 | 断点行为 | 职责 |
|---|---|---|---|
| ① NavRail | 是 | <680px 变底部标签栏 | 品牌、总览/基地/星图、账户、存档状态 |
| ② NavDrawer | 否 | ≥1100 内联；<1100 覆盖 | `/base` 六子页签、`/overview` 快捷入口、`/galaxy` 视图层级、星球/周目/储量、引导/快捷键 |
| ③ TitleBar | 是 | 移动 52px，隐藏主题/快操 | 抽屉开关、标题、命令面板、主题三态、快捷操作、事件、设置、窗控（Web 隐藏） |
| ④ StatusBar | 是 | 移动 40px，隐藏平台/版本 | 引擎/时间/速度、电力/仓储/建筑/科技、联机/存档、日志、版本、**工具坞** |
| ⑤ RightDrawer | 否 | ≥1360 内联；<1360 覆盖 | **仅事件**：状态/分类筛选、分组、详情、已读、跳转 |
| ⑥ Content | 是 | 移动端去卡片圆角 | 路由页、统一页头、全幅画布 |
| ⑦ QuickActionsBar | 否 | 标题栏打开 | 暂停/速度、勿扰、主题、背景开关、自动锈群、导出、WebDAV、引导 |
| ⑧ ActivityLog | 否 | 状态栏打开 | 引擎/市场/联机/存档日志 |
| 壁纸层 | 是 | 全窗 | 图片/纯色/幻灯片/模糊（背景插件） |
| 浮层 | — | — | SettingsWindow、CommandPalette、ConfirmDialog、Toast、Tooltip、AccountMenu、Scrim |

---

## 4. 功能 → 目标区域映射表（v2）

> 处置图例：
> **【必须迁移】** 功能保留，入口/容器搬到目标区域；
> **【可保留】** 组件与逻辑原样保留，仅容器适配；
> **【需重写】** 与新结构不兼容，需重写或新增。
> 本表包含新增能力，故数量大于现有功能数。

### 4.1 左侧菜单栏（NavRail）

| 编号 | 当前功能 | 现状 | 处置 | 说明 |
|---|---|---|---|---|
| R-01 | 品牌 Logo / 回首页 | SidebarHeader | **必须迁移** | rail 顶部 `app-mark` → `/` |
| R-02 | 总览入口 | Sidebar 导航 | **必须迁移** | rail 一级按钮 |
| R-03 | 基地入口 | Sidebar 导航 | **必须迁移** | rail 一级；6 子页签进抽屉 |
| R-04 | 星图入口 | Sidebar 导航 | **必须迁移** | rail 一级 |
| R-05 | 设置入口 | Sidebar 导航 | **必须迁移** | 移到账户菜单 + 标题栏齿轮 |
| R-06 | 账户/头像菜单 | 无 | **需重写（新增）** | 设置/主题/引导/关于/断开联机 |
| R-07 | 存档/更新状态点 | 无 | **需重写（新增）** | 头像右上角状态点 |
| R-08 | 侧栏折叠 | SidebarFooter | **需重写** | 改为标题栏抽屉开关 |

### 4.2 左侧导航抽屉（NavDrawer）

| 编号 | 当前功能 | 现状 | 处置 | 说明 |
|---|---|---|---|---|
| D-01 | 星球切换器 | SidebarGroup | **必须迁移** | 抽屉静态区「当前星球」 |
| D-02 | 星球重命名 | App.vue Dialog | **可保留** | 弹窗不动 |
| D-03 | 星球储量（6 矿） | Sidebar Popover | **必须迁移** | 抽屉「储量」常驻进度条；状态栏只放关键值 |
| D-04 | 周目/昼夜/天数/建筑数 | SidebarGroup | **必须迁移** | 抽屉「本局」；时间/速度上状态栏 |
| D-05 | 6 个基地页签 | BaseView 6 段滑槽 | **需重写** | 移到抽屉；内容区删除 6 段条 |
| D-06 | 总览 6 个快捷入口 | Overview 卡 | **必须迁移** | 合并进 `/overview` 抽屉 + 保留页内快捷卡 |
| D-07 | 星图三级视图 | Galaxy 顶部 | **必须迁移** | 抽屉「视图」组 |
| D-08 | 星图图例/扫描说明 | Galaxy 底部 | **必须迁移** | 抽屉「图例」组 |
| D-09 | 引导入口 | SidebarFooter | **必须迁移** | 抽屉底部 + 账户菜单 |
| D-10 | 快捷键说明 | 设置页 | **必须迁移** | 抽屉底部 → 打开设置快捷键页 |
| D-11 | 联机状态/服务器 | 首页/设置 | **必须迁移** | 抽屉底部状态；点击进联机设置 |

### 4.3 顶部标题栏（TitleBar）

| 编号 | 当前功能 | 现状 | 处置 | 说明 |
|---|---|---|---|---|
| T-01 | 抽屉开关 | 各页 Trigger | **需重写** | 唯一入口；删除页面内 Trigger |
| T-02 | 标题/面包屑 | 无 | **需重写（新增）** | `APP_TITLE · 路由 · 星球[坐标]` |
| T-03 | 命令面板 | 无 | **需重写（新增）** | `Ctrl/⌘+K` |
| T-04 | 主题三态 | SidebarFooter | **必须迁移** | light → dark → auto |
| T-05 | 快捷操作 | 无 | **需重写（新增）** | 打开 ⑦ |
| T-06 | 事件铃铛 + 未读 | 无 | **需重写（新增）** | 打开 ⑤ |
| T-07 | 设置齿轮 | Sidebar 导航 | **必须迁移** | 打开 SettingsWindow |
| T-08 | 窗口控制 | 无（Web） | **需重写（可选）** | 仅桌面壳显示 |
| T-09 | 速度/暂停 | 设置页 | **必须迁移** | 标题栏紧凑控件或 ⑦ |
| T-10 | 当前目标 | 总览页 | **可保留** | 留在内容页 |

### 4.4 底部状态栏 + 工具坞（StatusBar / ToolDock）

| 编号 | 当前功能 | 现状 | 处置 | 说明 |
|---|---|---|---|---|
| B-01 | 引擎运行/暂停 | 无 | **需重写（新增）** | 状态点 + 文案 |
| B-02 | 第 N 天 HH:MM / 昼夜 | SidebarGroup | **必须迁移** | 状态栏左侧 |
| B-03 | 游戏速度 | 设置页 | **必须迁移** | 显示 `x1`，可切 |
| B-04 | 电力 已用/装机 | 各页页头 | **必须迁移** | 从页头上移 |
| B-05 | 仓储上限 | FactoryView 页头 | **必须迁移** | 上移 |
| B-06 | 建筑数 / 科技数 | 侧栏/页头 | **必须迁移** | 上移 |
| B-07 | 联机状态 + 人数 | 首页/聊天 | **必须迁移** | 右侧 |
| B-08 | 存档状态 | 设置页 | **必须迁移** | 本地/云 |
| B-09 | 活动日志开关 | 无 | **需重写（新增）** | 控制 ⑧ |
| B-10 | 版本号 | 设置页 | **必须迁移** | 最右 |
| B-11 | 统计工具 | 右下按钮 | **必须迁移** | 工具坞按钮 → `FactoryStatsDialog` |
| B-12 | 装备工具 | 右下 FloatingPanel | **必须迁移** | 工具坞 → 状态栏上方浮窗 |
| B-13 | 进度工具（任务/成就/排行） | 右下 FloatingPanel | **必须迁移** | 工具坞 + 徽标 |
| B-14 | 配方工具 | 右下 FloatingPanel | **必须迁移** | 工具坞 |
| B-15 | 通讯（聊天/通讯录） | 右下 ChatPanel | **需重写** | 工具坞 + 未读徽标；浮窗/大面板 |
| B-16 | 工具坞溢出 | 无 | **需重写（新增）** | 窄屏收进「工具」菜单 |

### 4.5 右侧抽屉（RightDrawer，仅事件）

| 编号 | 当前功能 | 现状 | 处置 | 说明 |
|---|---|---|---|---|
| E-01 | 事件流（建造/研究/解锁/成就/市场/波次/离线/自动锈群） | 仅 toast | **需重写（新增 feedStore）** | 内存事件流，上限 30，右抽屉展示 |
| E-02 | 状态筛选（全部/未读/需关注） | 无 | **需重写（新增）** | 计数按当前分类范围统计 |
| E-03 | 分类筛选（生产/科技/战斗/市场/系统） | 无 | **需重写（新增）** | 独立维度 |
| E-04 | 分组（今天/昨天/更早） | 无 | **需重写（新增）** | 时间分组 |
| E-05 | 已读/未读/全部已读/撤销 | 无 | **需重写（新增）** | 只改阅读状态，不删记录 |
| E-06 | 事件详情/跳转 | 无 | **需重写（新增）** | 跳 `/base?tab=`、打开设置页、定位建筑/科技 |

> v1 中的 E-05~E-16 已按 Q5-B/Q10 重新分配：快捷开关 → 4.7 X-15；装备/进度/配方/统计/通讯 → 4.4 B-11~B-15；储量 → 4.2 D-03；返回顶部 → 4.6 C-17。

### 4.6 内容区域（Content）

| 编号 | 当前功能 | 现状 | 处置 | 说明 |
|---|---|---|---|---|
| C-01 | 路由渲染 | SidebarInset > main | **需重写** | `main-card > RouterView`，唯一滚动容器 |
| C-02 | 页面切换动画 | Transition | **可保留** | 只作用于内容区 |
| C-03 | 背景动画（星/粒子） | 包 RouterView | **需重写** | **删除**，由背景插件替代 |
| C-04 | 首页沉浸 hero | HomeView 全屏 | **需重写** | 内容区启动台；保留 hero 作为卡内装饰，去掉 `min-h-svh`/滚动提示/全屏 backdrops |
| C-05 | 总览卡片堆叠 | OverviewView | **需重写** | `page-head + stat-grid + sec-tt + ledger` |
| C-06 | 基地 6 段页签 | BaseView | **需重写** | 移到抽屉；内容区只渲染当前子页 |
| C-07 | 工厂画布/工具栏 | FactoryView | **可保留（内部）** | 外层壳重写，逻辑保留 |
| C-08 | 工厂工具弹窗 | FactoryToolDialog | **可保留** | 入口进页头 actions |
| C-09 | 实例/建筑库/区域/批量弹窗 | 4 个 Dialog | **可保留** | 不动 |
| C-10 | 科技树全屏 | FactoryTechView | **需重写** | 适配 main-card 高度；HUD 绝对定位 |
| C-11 | 战斗/前哨/市场/发射 | 4 视图 | **可保留（内部）** | 页头统一替换 |
| C-12 | 市场双栏/移动端抽屉 | FactoryMarketView | **可保留** | 桌面双栏保留 |
| C-13 | 星图全屏 | GalaxyView | **需重写** | 去 fixed、去滚动锁、去 useSidebar |
| C-14 | 设置页 | SettingsView | **需重写** | 改 SettingsWindow |
| C-15 | 404 | NotFoundView | **可保留** | 放进内容区 |
| C-16 | `ResourceBar.vue` | layout | **可保留（清理）** | 无引用，删除 |
| C-17 | 返回顶部 | 右下角 | **可保留** | 内容滚动容器内 |
| C-18 | 昼夜动态主题 | useDayNightTheme | **需重写** | 删除；主题改三态静态切换 |

### 4.7 次级条与全局浮层

| 编号 | 当前功能 | 现状 | 处置 | 说明 |
|---|---|---|---|---|
| X-01 | 快捷操作条 | 无 | **需重写（新增）** | 暂停/速度/勿扰/主题/背景开关/自动锈群/导出/WebDAV/引导 |
| X-02 | 活动日志 | 无 | **需重写（新增）** | logStore，分级、清空 |
| X-03 | 设置覆盖层 | 路由页 | **需重写（新增窗口）** | 全窗口 + 分组 + 保存/放弃/恢复 |
| X-04 | 命令面板 | 无 | **需重写（新增）** | 跳转/开关/打开工具 |
| X-05 | 账户菜单 | 无 | **需重写（新增）** | rail 头像弹出 |
| X-06 | 确认框 | AlertDialog | **可保留** | 迁入新壳 |
| X-07 | Toast | Sonner | **可保留（微调）** | 标题栏下偏移 |
| X-08 | 弱提示 | HintToast | **可保留** | 避让工具坞 |
| X-09 | Tooltip | reka | **可保留** | 统一 delay |
| X-10 | 隐私协议 | PrivacyDialog | **可保留** | 同意后仍跳 `/overview` |
| X-11 | 新手引导 | GuideOverlay + guide.ts | **需重写** | 锚点改为 rail/drawer/statusbar 工具坞/画布 |
| X-12 | WebDAV 弹窗 | 2 Dialog | **可保留** | 进设置数据页 |
| X-13 | 联机面板 | OnlinePanel | **可保留** | 进设置联机页 |
| X-14 | 重命名星球 | App.vue Dialog | **可保留** | 入口随星球卡 |
| X-15 | 快捷开关（暂停/勿扰/昼夜/背景/自动锈群） | 设置页/侧栏 | **必须迁移** | 移到 QuickActionsBar（右抽屉不再承载） |

### 4.8 背景插件移植（新增，完整功能）

| 编号 | AG 能力 | 源文件 | v2 处置 | 说明 |
|---|---|---|---|---|
| P-01 | 三种模式：图片/纯色/幻灯片 | plugin.json + schema.js | **需重写（移植）** | 无插件宿主，改为设置页内“启用背景”开关 |
| P-02 | 图片选择 + 最近 5 张 | BackgroundSettings + image-store | **需重写（移植）** | 缩略图进 prefs，原图 Blob 进 IndexedDB |
| P-03 | 适配模式 fill/fit/stretch/tile/center/span | schema.js + runtime.js | **需重写（移植）** | CSS background-size/position/repeat |
| P-04 | 24 色纯色 + 自定义颜色 | plugin.json colors + Vue | **需重写（移植）** | 含亮度判断选中勾颜色 |
| P-05 | 幻灯片相册（≤50 张）+ 间隔 + 随机 + 电池策略 | BackgroundSettings + runtime | **需重写（移植）** | `webkitdirectory` 优先，多选回退 |
| P-06 | 背景模糊 0–40px | runtime + background.css | **需重写（移植）** | `.desktop::before` + backdrop-filter |
| P-07 | 设置草稿预览 | currentBackgroundPrefs | **需重写（移植）** | 设置打开读 draft，关闭读 saved |
| P-08 | IndexedDB 图片仓库 | image-store.js | **需重写（移植）** | 新库名，类型化 |
| P-09 | 材质/不透明度/模糊/强调色/平台 | SettingsAppearance | **需重写（移植）** | 壁纸可见的前置条件 |
| P-10 | 可见性/电池事件重应用 | runtime.js | **需重写（移植）** | visibilitychange + chargingchange |

### 4.9 处置汇总

| 处置 | 数量（含新增项，共 94 项） | 代表 |
|---|---|---|
| 必须迁移 | 30 | 导航、星球/储量/周目、状态指标、工具坞入口、快捷开关、主题 |
| 可保留 | 19 | 业务弹窗、画布内部、市场双栏、Toast/Tooltip、WebDAV、联机面板、404 |
| 需重写 | 45 | Shell、页签、科技/星图/设置/首页、事件流、背景插件、材质、命令面板 |

---

## 5. 每个区域的改动项（逐区实施清单）

### 5.1 NavRail（新增 `src/components/shell/NavRail.vue`）

**新增**
- 64px 竖栏、卡片圆角、8px 外边距；`app-mark`；一级导航；spacer；账户头像；状态点。
- `aria-current` + Win 平台 3px 强调条。
- <680px 变底部标签栏。

**删除**
- `SidebarHeader` 品牌区、`Sidebar` 4 个导航按钮。

**验收**
- 各断点方向/宽度正确；Tab 顺序为品牌 → 一级导航 → 账户。

### 5.2 NavDrawer（新增 `src/components/shell/NavDrawer.vue`）

**新增**
- 头部（标题/副标题/关闭）、滚动区、静态底区。
- 路由上下文（`config/nav.ts`）：
  - `/base`：6 子页签（图标/名称/徽标/当前态）+ 当前星球 + 周目 + 储量；
  - `/overview`：6 快捷入口 + 当前任务摘要；
  - `/galaxy`：三级视图 + 图例 + 扫描；
  - `/`：单机/联机入口 + 本地存档。
- 静态底区：引导、快捷键、联机状态、版本。

**删除**
- 侧栏三个 `SidebarGroup` 与 `SidebarFooter`。

**验收**
- ≥1100 内联、<1100 覆盖 + scrim；Esc 关闭恢复焦点；`?tab=` 同步。

### 5.3 TitleBar（新增 `src/components/shell/TitleBar.vue`）

**新增**
- 抽屉开关、标题面包屑、命令面板、主题三态、快捷操作、事件铃铛、设置。
- Web 隐藏窗口控制；桌面壳显示。
- 移动端隐藏主题/快操，标题精简。

**删除**
- 所有 `SidebarTrigger`（Overview/FactoryPageHeader/SettingsView/App 移动端浮动）。

**验收**
- 标题省略；未读角标与右抽屉同步；Ctrl+K 打开面板。

### 5.4 StatusBar + ToolDock（新增 `src/components/shell/StatusBar.vue` / `ToolDock.vue`）

**StatusBar 左**
- 引擎状态点（运行/暂停/离线）、第 N 天 HH:MM、昼夜、速度 `x1`。

**StatusBar 中**
- 电力 `used/installed`、仓储、建筑数、科技 `n/42`。

**StatusBar 右**
- 联机状态 + 人数、存档状态、活动日志开关 + 条数、平台、版本。

**ToolDock（Q10）**
- 按钮顺序：统计（T）、装备、进度（J）、配方（R）、通讯（仅联机，未读徽标）。
- 面板锚定：`bottom: calc(var(--status-h) + 8px); right: 16px;`
  - 统计：打开 `FactoryStatsDialog`；
  - 装备/进度/配方：复用 `FloatingPanel`，改定位与 z-index；
  - 通讯：`ChatPanel` 从 `fixed bottom-4 right-4` 改为状态栏上方浮窗，宽度 `min(760px, 100vw - 32px)`，移动端全屏底部面板。
- 窄屏（<1100）收进「工具」Popover 菜单；徽标汇总到菜单按钮。
- 快捷键 R/J/T 由 `useShellShortcuts` 统一分发到同一开关函数。

**删除**
- 右下固定工具列（`App.vue` 245–289）。
- 各页页头统计槽位。

**响应式优先级**
- ≥1360：全部指标 + 5 个工具按钮（图标 + 文本仅统计保留）。
- 1100–1360：隐藏仓储、科技、平台；工具按钮只留图标 + tooltip。
- 680–1100：隐藏中段指标与版本；保留状态点、时间、速度、联机、日志、工具菜单。
- <680：只保留状态点、时间、日志、工具菜单；rail 在状态栏下方作为底部标签栏。

**验收**
- 1280 不换行；<680 只保留状态点/时间/日志/工具菜单；面板不遮挡状态栏。

### 5.5 RightDrawer（新增 `src/components/shell/RightDrawer.vue` + `stores/feedStore.ts`）

**只做事件**
- 头部：标题、未读数、全部已读、关闭。
- 筛选：状态（全部/未读/需关注）+ 分类（生产/科技/战斗/市场/系统）。
- 列表：今天/昨天/更早分组；条目含图标、标题、摘要、分类、时间、优先级、未读点、展开详情、跳转。
- 空状态：全部为空/筛选为空 + 清除筛选。

**数据源**
- `useGameRuntime` 的引擎事件写入：队列完成、解锁、成就、材料奖励、toast 事件。
- 市场 notices、波次开始/结果、自动锈群、离线结算、联机断线/重连。
- `campaignReady` / `achievements` 增量。
- 上限 30，仅内存，不持久化；toast 与 feed 一对一，避免重复。
- 已读只改状态，可撤销；不删除记录。

**不承载**
- 资源、通讯、进度、装备、配方、快捷开关（分别去抽屉/工具坞/快操）。

**验收**
- 未读角标与标题栏一致；跳转后覆盖层关闭；Esc 关闭。

### 5.6 Content（重构 `src/App.vue` 内容列 + 页面外壳）

**新增**
- `.content > .main-card`；统一 `PageHead`（h1 + 副标题 badges + actions）。
- 唯一滚动容器；`BackToTop` 绑定该容器。
- 壁纸层在 `.desktop`，内容区不再放背景动画。

**删除/替换**
- `SidebarProvider / Sidebar / SidebarInset`。
- `BaseView` 6 段滑槽（Q9）。
- `FactoryPageHeader` 的 Trigger 与统计槽，保留标题/徽标/动作；重命名 `PageHead`。
- `OverviewView` → `stat-grid + ledger`。
- `GalaxyView`：去 `fixed inset-0 z-[45]`、`html.galaxy-immersive`、`useSidebar`；改 `absolute inset-0`。
- `FactoryTechView`：去全屏假设，改 `h-full`；HUD 定位基于内容卡。
- `HomeView`：去 `min-h-[100svh]`、滚动提示、全屏 backdrop；保留 Hero/Orbital 作为卡内装饰；Briefing 作为页面 section；视差滚动监听从 `window.scrollY` 改为内容滚动容器 ref；`.home-shell` 的自绘径向渐变背景必须移除或改半透明，`OrbitalBackdrop` 若保留需用 `mix-blend-mode`/透明度避免整页遮挡壁纸，否则删除。
- `SettingsView` → `SettingsWindow`。
- `style.css` 删除 `html.immersive-ui` 与 `html.galaxy-immersive` 规则块。

**验收**
- 无双重滚动；画布/科技/星图在 1280×800、1440×900 不溢出；壁纸在面板缝隙与玻璃后可见。

### 5.7 次级条与浮层

**QuickActionsBar（X-01 + X-15）**
- 暂停/继续、速度 1x/2x/4x、勿扰、主题三态、背景启用开关（打开背景设置）、自动锈群、导出存档、WebDAV 上传/下载、重新开始引导。
- 由标题栏 zap 按钮控制；默认收起。

**ActivityLog（X-02）**
- `logStore`：引擎 tick 摘要（节流）、建造/研究完成、市场成交、联机、存档/云同步、错误。
- 级别 chip（info/ok/warn/err）、清空、上限 90。

**SettingsWindow（X-03）**
- 全窗口覆盖层：左侧分组 + 右侧滚动 + 底部保存/放弃/恢复默认 + 脏标记 + 搜索。
- 分组：
  1. 账号与联机
  2. 外观：主题三态、平台、强调色、材质、不透明度、模糊、动效时长
  3. 背景：完整背景插件 UI（见 5.8）
  4. 游戏：速度、自动锈群间隔、供电优先级（**即时生效，不参与草稿**；暂停为即时开关）
  5. 通知：浏览器/应用内/类型/勿扰
  6. 快捷键
  7. 数据：导出/导入/WebDAV/清档
  8. 提示与引导
  9. 关于
- 草稿模型：打开时 `saved → draft`；背景实时预览读 draft；保存写 saved + localStorage；放弃恢复 saved；关闭前脏检查。
- `/settings` 保留入口路由：打开覆盖层后 `router.replace` 回来源页；书签可用。

**CommandPalette（X-04）**
- `Ctrl/⌘+K`；命令：跳转总览/基地 6 子页/星图、暂停、导出、打开设置、打开统计/装备/进度/配方/通讯、开始引导、切换主题、开/关背景。
- 输入框聚焦时禁用面板快捷键。

**AccountMenu（X-05）**
- rail 头像弹出：账户与联机、设置、主题、背景设置、引导、关于、断开联机。

### 5.8 背景插件完整移植（Q1 核心）

**目标目录**

```
src/features/background/
├─ schema.ts            # 模式/适配/间隔常量、默认值、normalize、类型
├─ imageStore.ts        # IndexedDB：原图 Blob、缩略图 dataURL、objectURL 缓存
├─ runtime.ts           # 应用壁纸、幻灯片定时器、电池/可见性监听、清理
├─ background.css       # .desktop 壁纸层与模糊遮罩
└─ BackgroundSettings.vue
```

**源文件映射**

| AG 源 | FV 目标 | 适配 |
|---|---|---|
| `plugins/background/schema.js` | `features/background/schema.ts` | 去 `S.plugins` 依赖，改为 `prefsStore`；保留全部常量与 normalize |
| `plugins/background/image-store.js` | `features/background/imageStore.ts` | 新 DB 名 `factory-vue-background`；保留 160×90 缩略图、objectURL 缓存 |
| `plugins/background/runtime.js` | `features/background/runtime.ts` | 去插件 enabled 判定，改 `prefs.background.enabled`；根节点改 `.desktop` |
| `plugins/background/background.css` | `features/background/background.css` | 选择器改 `.desktop`；保留材质关闭时隐藏壁纸 |
| `plugins/background/BackgroundSettings.vue` | `features/background/BackgroundSettings.vue` | 去插件 props/i18n 插件文案，改 `t('background.*')`；控件改 AG 风格原生类 |
| `plugins/builtin/packages/com.anygui.background/plugin.json` | `features/background/schema.ts` + i18n | 模式/适配/间隔/颜色/默认值迁入代码与语言包 |

**完整功能清单（必须全部保留）**
1. 模式：图片 / 纯色 / 幻灯片。
2. 图片：文件选择、最近 5 张缩略图、选中高亮、适配模式 6 种。
3. 纯色：24 个预设色 + 自定义取色器 + 选中勾（按亮度选黑/白）。
4. 幻灯片：相册选择（最多 50 张，`webkitdirectory` 优先，多选回退）、相册名、间隔 1/5/10/30/60/360/1440 分钟、随机顺序、电池供电时是否继续、适配模式。
5. 模糊：0–40px，仅糊壁纸不糊界面。
6. 预览：设置打开时用草稿实时预览，保存后生效，放弃恢复。
7. 持久化：偏好进 `prefsStore`（localStorage）；原图进 IndexedDB；缩略图进偏好。
8. 生命周期：`visibilitychange` 重新应用；电池 `chargingchange` 重新判断；幻灯片定时器在页面隐藏时跳过；组件卸载清理定时器与 objectURL。
9. 启用开关：设置页「启用背景」；关闭时清除 `data-plugin-bg` 与全部 `--plugin-bg-*`。
10. 设置搜索：背景卡片的标题、描述与全部标签参与 SettingsWindow 的行级过滤。
11. 实时预览：`runtime.ts` 暴露只读 `wallpaperState`（mode/url/color/fit/blur/currentIndex），背景设置页顶部渲染 16:9 预览卡。原因：全窗口 SettingsWindow 会遮住真实壁纸，必须让用户在设置内看到草稿效果；SettingsWindow 同时采用半透明材质（约 92% 底色 + 模糊），关闭后壁纸自然显现。

**与主题/材质的联动**
- `applyAppearance(prefs)` 写：
  - `html.dataset.theme = light|dark`（auto 时按系统）；
  - `html.classList.toggle('dark')`；
  - `html.dataset.accent`、`html.dataset.material`、`html.dataset.platform`；
  - `--win-opacity`、`--win-blur`、`--motion-duration`。
- 背景运行时只看 `prefs.background.*`；材质关闭时按 AG 规则隐藏图片壁纸（只保留纯色窗口底）。
- 默认：`material=on`、`opacity=94`、`blur=22`、`theme=auto`、`accent=blue`。

**壁纸可见性硬约束**
- `.desktop` 是唯一壁纸承载层；`.window`、`main.app`、`.content` 必须保持透明，由各面板卡片提供底色。若其中任一层保留不透明底色，壁纸只会在 8px 缝隙露出。
- 浮层（SettingsWindow/Dialog/Popover）独立 stacking context，scrim 覆盖壁纸但不应把壁纸层重复模糊。
- `theme=auto` 需监听 `matchMedia('(prefers-color-scheme: dark)')` 变化并重新 `applyAppearance`。

**初始化顺序**
- `initPrefs()` → `setupBackgroundRuntime()` → `app.mount('#app')`。
- 背景图片异步加载；首帧先使用纯色兜底，加载完成后替换，避免闪白。
- 组件卸载/应用销毁时清理定时器与 objectURL。

**删除**
- `StarsBackground` / `ParticlesBg` 组件引用（可保留文件但不再引用，最终删除）。
- `useDayNightTheme` 与 `dayNightTheme`/`backgroundEnabled` 的设置 UI。
- `style.css` 的 `html.immersive-ui` 规则。
- `HomeView` 的 `StarsBackground`/`ParticlesBg` 使用（`App.vue` 中）。

**验收**
- 三种模式切换即时生效；
- 刷新后壁纸与最近图片恢复；
- 幻灯片按间隔切换、随机与电池策略生效；
- 模糊只作用于壁纸；
- 设置放弃后壁纸恢复原值；
- 关闭背景后壁纸完全清除。

### 5.9 AG 视觉皮肤落地（Q6 A）

**原则**
- AG tokens 为唯一视觉源；Shell 使用原生 CSS 类（`.rail/.drawer/.titlebar/.statusbar/.right-card/.main-card/.btn/.field/.seg/.switch/.badge/.card/.dialog/.pop/.tooltip`）。
- Tailwind 只保留布局原子类作为过渡；最终移除 shadcn 视觉组件。
- reka-ui 保留行为（Dialog/Popover/Tooltip 的焦点、定位、portal），视觉用 AG 类覆盖。

**组件皮肤映射**

| 现组件 | 目标 |
|---|---|
| `Button` | `.btn` / `.btn.primary` / `.btn.ghost` / `.btn.danger` / `.btn.sm` |
| `Card` | `.card` / `.sw-card` |
| `Input` / `Label` | `.field` / 表单行 |
| `Badge` | `.badge`（ok/busy/off） |
| `Switch` | `.switch` |
| `Tabs` | `.seg` |
| `Dialog` | `.dialog` + `.modal-scrim` |
| `Sheet` | `.sheet`（移动端底部/右侧） |
| `Popover` | `.pop-menu` |
| `Tooltip` | `.tooltip` |
| `Progress` | `.progress` |
| `ScrollArea` | 原生滚动 + thin scrollbar |

**字号/图标/圆角**
- 字号：11/12/13/14/16/20/28。
- 图标：14/18/21 三档；lucide 默认 24 在 Shell 内覆盖。
- 圆角：`--r-card/--r-ctl/--r-nav`。

---

## 6. 依赖与状态 / 路由 / 样式影响

### 6.1 路由改造表

| 现状 | 目标 | 处置 |
|---|---|---|
| `/` HomeView | `/` 内容区启动台 | 需重写 |
| `/overview` | 内容页 | 外壳重写 |
| `/base?tab=` | 保留 query；页签 UI 进抽屉 | 保留 |
| `/galaxy` | 内容区全幅 | 需重写 |
| `/settings` | 入口路由 + SettingsWindow | 需重写 |
| 旧地址重定向 | 保留 | 可保留 |
| 404 | 内容区 | 可保留 |

- 隐私守卫不变。
- **隐私未同意时的 Shell 行为**：首页在壳内渲染，rail 的总览/基地/星图按钮置灰或点击回 `/`；设置、背景、命令面板中的“打开设置”仍可用；标题栏副标题显示“未开始”。
- 关闭 SettingsWindow 时 `router.replace` 回来源路由（若来源是 `/settings` 则回 `/overview`）。

### 6.2 状态与持久化改造

| Store | 内容 | 持久化 |
|---|---|---|
| `uiStore` | drawer/right/top/bottom/settings/palette 开关、断点、焦点记忆、工具坞当前面板 | 仅 drawer 默认值可持久化 |
| `prefsStore` | saved/draft、dirty、save/discard/reset；外观、背景、通知 | localStorage `factory-vue.prefs.v1` |
| `feedStore` | 事件数组、未读数、筛选 | 内存 |
| `logStore` | 日志数组 | 内存 |
| `gameStore` | 游戏存档 | 不动 |
| `factoryStore` / `netStore` | 业务状态 | 不动 |

**prefsStore 键**
```
theme, platform, accent, material, opacity, blur, motionDuration,
background.enabled, background.mode, background.image, background.recent,
background.fit, background.solid, background.blur, background.slideshow,
notification.*
```

**草稿边界（重要）**
- `prefsStore` 的 saved/draft 只覆盖：外观、背景、通知。
- 游戏运行设置（暂停、速度、自动锈群间隔、供电优先级）直接写 `gameStore` / `factoryStore` 命令层，**不参与草稿**；设置页对应控件为即时生效。
- 快捷键沿用现有 `useFactoryShortcuts` 的 localStorage，直接生效，不参与草稿。
- 设置窗口底部“保存/放弃/恢复默认”在无草稿页面自动禁用或隐藏。

**首次启动迁移**
- `prefs.theme` 缺失：读 `gameStore.isDark` 映射为 `light/dark`。
- `prefs.background.enabled` 缺失：读 `player.backgroundEnabled`（旧背景动画开关）作为初始值。
- `prefs.notification.*` 缺失：从 `gameStore.notificationSettings` 复制。
- `dayNightTheme` 为 true：忽略并清理，不再生效。

**settings 草稿规则**
- 打开 SettingsWindow：`draft = clone(saved)`。
- 背景控件写 `draft.background.*`；`backgroundRuntime` 在设置打开时读 draft，否则读 saved。
- 保存：`saved = draft` → 写 localStorage → `applyAppearance(saved)`。
- 放弃/关闭：`draft = saved` → `applyAppearance(saved)`。
- 脏标记按分组计算；恢复默认按分组。

### 6.3 组件依赖改造

| 组件 | 依赖 | 动作 |
|---|---|---|
| `components/ui/sidebar/*` | SidebarProvider | 删除 |
| `FactoryPageHeader` | SidebarTrigger | 去 Trigger/统计，改 `PageHead` |
| `OverviewView` / `SettingsView` | SidebarTrigger | 去 Trigger |
| `GalaxyView` | useSidebar / galaxy-immersive | 去 |
| `GuideOverlay` | useSidebar | 重写 |
| `ChatPanel` | fixed 浮窗 | 改工具坞浮窗 |
| `FloatingPanel` | fixed bottom-4 | 改状态栏上方定位 |
| `BackToTop` | window 滚动 | 改内容容器 |
| `Sonner` | fixed 顶部 | 标题栏下偏移 |
| `useTheme` | light/dark | 改为 `prefsStore.theme` 的薄封装，保留 `isDark`/`toggleTheme`，扩展 auto |
| `useDayNightTheme` | immersive-ui | 删除 |
| `App.vue` 通知处理 | `gameStore.notificationSettings` | 改读 `prefsStore.notification`；旧字段保留兼容 |
| `SettingsView` 通知卡 | `gameStore.notificationSettings` | 改绑 `prefsStore` 草稿 |
| `useFactoryShortcuts` | window 监听 | 合并进 `useShellShortcuts` |
| `ResourceBar.vue` | 无引用 | 删除 |
| `config/guide.ts` | 旧锚点 | 重写 |

### 6.4 样式体系（AG 优先）

**令牌来源**
- 引入 AG `tokens.css` 的核心：尺寸、颜色、材质、平台、强调色、动效。
- 不再从 Tailwind 变量派生 AG，而是反向：AG 为源，Tailwind 变量桥接。

**`tailwind-bridge.css`（示例）**
```css
:root {
  --radius: var(--r-card);
  --background: var(--window-solid);
  --foreground: var(--text-1);
  --card: var(--surface-solid);
  --card-foreground: var(--text-1);
  --popover: var(--surface-solid);
  --popover-foreground: var(--text-1);
  --primary: var(--accent);
  --primary-foreground: var(--on-accent);
  --secondary: var(--surface-3);
  --secondary-foreground: var(--text-1);
  --muted: var(--surface-3);
  --muted-foreground: var(--text-2);
  --accent: var(--accent-soft);
  --accent-foreground: var(--accent-ink);
  --destructive: var(--danger);
  --border: var(--line);
  --input: var(--line);
  --ring: var(--focus);
  --sidebar: var(--nav-solid);
  --sidebar-foreground: var(--text-1);
}
```

**必须遵守**
1. `data-theme` 与 `.dark` 双写；`data-theme=auto` 时监听系统变化。
2. 断点新增 1360/1100/680，并避免与 Tailwind 断点冲突（Shell 用自定义媒体查询）。
3. 材质公式只用于 Shell 面板；内容区卡片可选用。
4. 壁纸层 `z-index: 0`；`.window` 与浮层在其上；SettingsWindow/Dialog 的 scrim 覆盖壁纸。
5. 模糊 `backdrop-filter` 只在 `.desktop::before`，避免每个面板重复采样。
6. 强调色同时设置 AG `--accent` 与桥接后的 `--primary`。
7. 删除 `immersive-ui` 的 `!important` 覆盖，避免与材质规则冲突。

### 6.5 i18n 影响

- 新增命名空间：`shell.*`、`events.*`、`status.*`、`tools.*`、`appearance.*`、`background.*`、`settings.*`。
- 背景插件文案从 AG `plugin.json` 的 labels 迁入 `zh-CN.ts`；保留全部字段（模式/适配/间隔/最近/相册/模糊/错误）。
- 内容页硬编码中文列入技术债，不阻塞本次迁移。

### 6.6 可访问性 / 焦点 / inert

- 抽屉覆盖：主区 inert；右抽屉覆盖：内容 inert；设置打开：全壳 inert。
- `Esc` 关闭并恢复焦点；scrim 点击关闭。
- 路由切换后焦点到页面 `h1`。
- 壁纸为装饰层 `aria-hidden`。
- 幻灯片在 `prefers-reduced-motion` 下仍按间隔切换（用户显式开启），但可加“减少动态”提示；不强制暂停。

### 6.7 构建 / 测试影响

| 项 | 影响 |
|---|---|
| `pnpm typecheck` | 捕获 sidebar/day-night/Background 类型残留 |
| `pnpm smoke*` | 无头引擎测试，不受影响 |
| `pnpm check:i18n` | 新增文案需同步 |
| 视觉回归 | 1440/1360/1280/1100/860/680 六档人工验收 |
| 存储 | IndexedDB 新库；localStorage 新键；需验证配额与清理 |

---

## 7. 迁移顺序建议（v2）

### Phase 0：基础设施（无视觉破坏）
- 新增 `uiStore`、`prefsStore`、`feedStore`、`logStore`。
- 新增 `features/background/{schema,imageStore,runtime}.ts` 与 `background.css`；运行时先挂到 `body`/`#app`（旧壳可用）。
- 新增 AG `tokens.css` 与 `tailwind-bridge.css`；`applyAppearance` 双写主题/材质/强调色。
- 抽 `useGameRuntime`（引擎/循环/联机/事件）。
- 验收：构建通过；壁纸可在旧壳下预览；无行为回归。

### Phase 1：Shell 骨架 + 壁纸层
- 新建 `AppShell.vue`：`.desktop` + `.window` + `main.app` 六区空壳 + 两次级条 + scrim。
- 背景运行时切到 `.desktop`；删除 `StarsBackground`/`ParticlesBg`/`useDayNightTheme` 引用。
- 内容区先放现有 `RouterView`，旧 Sidebar 暂留作导航。
- 验收：壁纸全窗可见；六区布局在 6 档宽度正确；无双重滚动。

### Phase 2：NavRail + NavDrawer
- rail 一级导航 + 账户菜单。
- drawer 上下文导航（先 `/base` 与 `/overview`）。
- 删除 `Sidebar*` 与所有 `SidebarTrigger`。
- 迁移星球/储量/周目/引导/快捷键入口。
- 验收：导航全链路；`?tab=` 同步；移动端 rail 变底栏。

### Phase 3：TitleBar + StatusBar + ToolDock
- 标题栏工具组；状态栏指标；工具坞五个入口与浮窗定位。
- 删除旧右下工具列；统计/装备/进度/配方/通讯接入。
- 删除页头统计槽。
- 验收：工具坞面板不遮状态栏；R/J/T 与按钮一致；窄屏溢出菜单。

### Phase 4：RightDrawer 事件流
- `feedStore` 写入点；筛选/分组/已读/跳转；标题栏未读角标。
- 验收：toast 与事件一对一；已读可撤销；跳转后关闭覆盖层。

### Phase 5：SettingsWindow
- 全窗口覆盖层 + 分组 + 搜索 + 草稿/保存/放弃/恢复。
- 外观页（主题/平台/强调色/材质/透明度/模糊/动效）。
- 背景页（完整 `BackgroundSettings`）。
- 迁移联机、WebDAV、快捷键、通知、游戏、提示、关于。
- `/settings` 入口路由。
- 验收：背景草稿实时预览、保存/放弃正确；脏标记；书签可用。

### Phase 6：内容页外壳
- Overview → stat-grid/ledger。
- Base 去 6 段条；PageHead 统一。
- Tech 适配内容高度；Galaxy 去 fixed/滚动锁；Home 启动台化。
- 验收：全页无溢出；星图/科技交互正常；首页在内容区内完整可用。

### Phase 7：引导 / 命令面板 / 清理
- 重写 `guide.ts` 锚点：`navigation`→rail；`base-tabs`→drawer 的基地组；`floating-tools`→statusbar ToolDock；画布锚点保留。
- `GuideOverlay` 去 `useSidebar`，改 `uiStore`。
- CommandPalette 命令集。
- 删除 `components/ui/sidebar`、`ResourceBar.vue`、旧 `immersive-ui` 规则、未引用背景动画组件。
- 验收：引导 7 步走通；命令面板可用；全量 `pnpm test`。

### Phase 8：AG 皮肤收敛
- shadcn 视觉组件逐页替换为 AG 类；Tailwind 仅留布局。
- Dialog/Sheet/Popover/Tooltip 视觉统一。
- 验收：Shell 与内容页视觉一致；无“半 AG 半 shadcn”。

---

## 8. 风险点

| 编号 | 风险 | 影响 | 缓解 |
|---|---|---|---|
| K-01 | 引导锚点失效 | 新手引导不可用 | Phase 7 重写锚点；保留 `data-tutorial` 约定 |
| K-02 | 星图 fixed 与 Shell 冲突 | 遮挡/滚动锁死 | 去 fixed 与 `galaxy-immersive` |
| K-03 | 工厂画布高度写死 | 溢出/留白 | `h-full min-h-0`，由 main-card 约束 |
| K-04 | 双重滚动 | 体验劣化 | `.page` 唯一滚动；画布 `overflow-hidden` |
| K-05 | 双主题变量冲突 | 颜色错乱 | AG 为源 + Tailwind 桥接；双写 `.dark/data-theme` |
| K-06 | 昼夜主题移除 | 旧存档字段残留 | 保留字段但不再读取；设置页移除入口；迁移说明 |
| K-07 | 断点不一致 | 抽屉/右卡错误内联 | 新增 1360/1100/680 |
| K-08 | 移动端能力回退 | Sheet/底部抽屉失效 | 保留 AG mobile 规则；逐页验收 <680 |
| K-09 | 快捷键冲突 | 面板与输入/Dialog 冲突 | `useShellShortcuts` 统一；输入态禁用 |
| K-10 | Toast/Hint 遮挡 | 反馈不可见 | z-index 分级；Sonner 偏移；Hint 避让工具坞 |
| K-11 | 聊天迁移丢状态 | 未读/会话丢失 | 状态在 netStore；只换容器 |
| K-12 | `/settings` 语义变化 | 书签失效 | 入口路由 + 覆盖层 + replace 来源页 |
| K-13 | 删除 sidebar 连锁引用 | 构建失败 | Phase 2 一次清理；typecheck |
| K-14 | 事件流重复/噪音 | 右抽屉不可用 | 写入点收敛；toast/feed 一对一 |
| K-15 | i18n 硬编码扩散 | 多语言成本 | Shell/背景文案必须 `t()` |
| K-16 | 1s tick + feed/log 频繁写 | 渲染抖动 | 节流；上限 30/90 |
| K-17 | Web 窗口控制 | 无效按钮 | 运行时检测桌面壳 |
| K-18 | 工具坞与市场右列竞争 | 布局挤压 | 工具坞浮窗覆盖内容，不挤压；市场右列保留 |
| K-19 | 壁纸大图/40px 模糊性能 | 掉帧/显存 | 限制上传尺寸建议；模糊仅壁纸层；必要时提示 |
| K-20 | IndexedDB 配额/孤儿图片 | 存储膨胀 | 相册上限 50；提供清空相册/最近；导出不含原图 |
| K-21 | `webkitdirectory`/Battery API 兼容 | 相册选择/电池策略失效 | 多选回退；无电池 API 视为接通电源 |
| K-22 | 材质关闭隐藏壁纸 | 用户以为设置失效 | 跟随 AG；设置页提示“材质关闭时壁纸不显示” |
| K-23 | 壁纸模糊层与 fixed 浮层 stacking | 浮层被糊/壁纸断裂 | 模糊层只在 `.desktop::before`；浮层独立 stacking context |
| K-24 | 幻灯片页面隐藏/休眠 | 定时器漂移 | 隐藏跳过；visible 重新应用 |
| K-25 | objectURL 泄漏 | 内存增长 | 切换/卸载时 revoke；缓存按 id 管理 |
| K-26 | 设置草稿与即时游戏状态混杂 | 暂停被草稿覆盖 | 暂停为即时开关；其余偏好走草稿 |
| K-27 | 完全 AG 皮肤替换 shadcn | Dialog/Popover 行为退化 | 保留 reka-ui 行为层，仅换视觉 |
| K-28 | 背景偏好未进入存档导出 | 换设备丢壁纸 | 明确“背景不进游戏存档”；可选单独导出 |
| K-29 | VueFlow/星图画布难以完全 AG 化 | 视觉不一致 | 保留画布内部自绘与交互，仅外壳/配色向 AG 靠拢；不强改第三方渲染 |
| K-30 | 工具坞浮窗与移动端底部 rail 叠放 | 遮挡 | 移动端工具面板全屏底部 sheet；z-index 高于 rail/statusbar |

---

## 9. 决策状态与剩余待确认

### 9.1 已确认（不再询问）

| 编号 | 结论 |
|---|---|
| Q1 | 内容区启动台；不保留沉浸式外壳；背景插件完整移植 |
| Q2 | 星图内容区全幅 + HUD |
| Q3 | 设置全窗口覆盖层 |
| Q4 | 抽屉上下文型，基地 6 子页签 |
| Q5 | 右抽屉只做事件 |
| Q6 | 完全 AG tokens + 原生 CSS |
| Q7 | 支持移动端 |
| Q8 | 新增命令面板 |
| Q9 | 删除内容区 6 段页签 |
| Q10 | 浮动工具嵌入底部状态栏工具坞 |
| Q11 | 引擎逻辑抽 composable |
| Q12 | 主题 light/dark/auto |

### 9.2 新增待确认（本次复查找出的细节）

| 编号 | 问题 | 选项 | 建议 |
|---|---|---|---|
| R1 | 背景设置与图片是否进入存档导出/WebDAV？ | A. 仅导出 prefs（不含原图）；B. 打包图片；C. 不导出 | **A**：原图体积大，prefs 轻量 |
| R2 | 是否为背景增加“清空最近/清空相册” | A. 增加；B. 完全照 AG（无删除） | **A**：避免 IndexedDB 膨胀 |
| R3 | 材质关闭时是否隐藏壁纸 | A. 跟随 AG 隐藏；B. 始终显示 | **A**：与 AG 一致，设置页提示 |
| R4 | 窄屏工具坞溢出方式 | A. 「工具」Popover；B. 横向滚动 | **A** |
| R5 | 首页 Hero 装饰保留程度 | A. 保留轨道/极光作为卡内装饰；B. 全部删除只留终端 | **A** |
| R6 | 是否保留“昼夜动态主题” | A. 删除（Q1 已隐含）；B. 保留但仅作为主题预设 | **A** |

---

## 10. 目标组件树（v2）

```
src/
├─ App.vue                         # 只装配 AppShell + 全局浮层
├─ components/
│  ├─ shell/
│  │  ├─ AppShell.vue              # .desktop/.window/main.app
│  │  ├─ NavRail.vue               # ①
│  │  ├─ NavDrawer.vue             # ②
│  │  ├─ TitleBar.vue              # ③
│  │  ├─ QuickActionsBar.vue       # ⑦
│  │  ├─ RightDrawer.vue           # ⑤（仅事件）
│  │  ├─ ActivityLog.vue           # ⑧
│  │  ├─ StatusBar.vue             # ④
│  │  ├─ ToolDock.vue              # ④ 工具坞
│  │  ├─ ContentHost.vue           # ⑥ + RouterView
│  │  ├─ SettingsWindow.vue
│  │  ├─ CommandPalette.vue
│  │  ├─ AccountMenu.vue
│  │  └─ SideScrim.vue
│  └─ page/
│     └─ PageHead.vue
├─ features/background/
│  ├─ schema.ts
│  ├─ imageStore.ts
│  ├─ runtime.ts
│  ├─ background.css
│  └─ BackgroundSettings.vue
├─ stores/
│  ├─ uiStore.ts
│  ├─ prefsStore.ts
│  ├─ feedStore.ts
│  └─ logStore.ts
├─ config/
│  ├─ nav.ts
│  └─ routeMeta.ts
├─ composables/
│  ├─ useGameRuntime.ts
│  └─ useShellShortcuts.ts
└─ styles/
   └─ shell/
      ├─ tokens.css               # AG 令牌
      ├─ tailwind-bridge.css
      ├─ shell.css
      ├─ regions.css
      └─ responsive.css
```

---

## 11. 关键文件索引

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

**AnyGui 壳层规范**
- 装配：[src/App.vue](file:///D:/PyPRG/AnyGui/src/App.vue)
- Rail：[NavRail.vue](file:///D:/PyPRG/AnyGui/src/components/shell/NavRail.vue)
- Drawer：[NavDrawer.vue](file:///D:/PyPRG/AnyGui/src/components/shell/NavDrawer.vue)
- TitleBar：[TitleBar.vue](file:///D:/PyPRG/AnyGui/src/components/shell/TitleBar.vue)
- StatusBar：[StatusBar.vue](file:///D:/PyPRG/AnyGui/src/components/shell/StatusBar.vue)
- Events：[EventsPanel.vue](file:///D:/PyPRG/AnyGui/src/components/shell/EventsPanel.vue)
- QuickActions：[QuickActionsBar.vue](file:///D:/PyPRG/AnyGui/src/components/shell/QuickActionsBar.vue)
- ActivityLog：[ActivityLog.vue](file:///D:/PyPRG/AnyGui/src/components/shell/ActivityLog.vue)
- 令牌：[tokens.css](file:///D:/PyPRG/AnyGui/src/styles/tokens.css)
- 材质：[desktop.css](file:///D:/PyPRG/AnyGui/src/styles/desktop.css)
- 区域：[nav.css](file:///D:/PyPRG/AnyGui/src/styles/nav.css)、[titlebar.css](file:///D:/PyPRG/AnyGui/src/styles/titlebar.css)、[panels.css](file:///D:/PyPRG/AnyGui/src/styles/panels.css)
- 响应式：[responsive.css](file:///D:/PyPRG/AnyGui/src/styles/responsive.css)、[mobile.css](file:///D:/PyPRG/AnyGui/src/styles/mobile.css)
- 行为层：[store/app.js](file:///D:/PyPRG/AnyGui/src/store/app.js)

**AnyGui 背景插件（移植源）**
- 清单：[plugin.json](file:///D:/PyPRG/AnyGui/src/plugins/builtin/packages/com.anygui.background/plugin.json)
- schema：[schema.js](file:///D:/PyPRG/AnyGui/src/plugins/background/schema.js)
- 图片仓库：[image-store.js](file:///D:/PyPRG/AnyGui/src/plugins/background/image-store.js)
- 运行时：[runtime.js](file:///D:/PyPRG/AnyGui/src/plugins/background/runtime.js)
- 设置 UI：[BackgroundSettings.vue](file:///D:/PyPRG/AnyGui/src/plugins/background/BackgroundSettings.vue)
- 样式：[background.css](file:///D:/PyPRG/AnyGui/src/plugins/background/background.css)
- 外观设置：[SettingsAppearance.vue](file:///D:/PyPRG/AnyGui/src/components/settings/SettingsAppearance.vue)

---

## 12. 本次修订与遗漏补齐清单

> 这一节回答“再次查看有没有遗漏的地方”。以下均为 v1 未覆盖或与 v2 决策冲突、现已在方案中补齐的点。

| 编号 | v1 状态 | v2 补齐 |
|---|---|---|
| G-01 | 只写“背景动画迁入内容区” | 删除沉浸式背景动画，完整移植 AG 背景插件（三模式/适配/颜色/最近/相册/轮播/电池/模糊/预览/IndexedDB） |
| G-02 | 未提设置草稿模型 | 新增 `prefsStore`：saved/draft/dirty/save/discard/reset；背景实时预览 |
| G-03 | 未提材质体系 | 移植 `data-material`、`--win-opacity`、`--win-blur`，否则壁纸被不透明面板遮住 |
| G-04 | 未提强调色/平台/动效 | 移植 `data-accent`、`data-platform`、`--motion-duration` 与设置项 |
| G-05 | 未提主题三态实现 | `applyAppearance` 双写 `data-theme` 与 `.dark`，auto 监听系统 |
| G-06 | 右抽屉含快捷开关 | 按 Q5-B 移到 QuickActionsBar；右抽屉只留事件 |
| G-07 | 浮动工具进右抽屉 | 按 Q10 改为状态栏工具坞；面板锚定状态栏上方 |
| G-08 | 聊天进右抽屉 | 随工具坞走；定义宽度/移动端全屏/未读徽标 |
| G-09 | 未提工具坞溢出 | 新增窄屏「工具」Popover |
| G-10 | 未提快捷键集中 | `useShellShortcuts` 统一 R/J/T、Ctrl+K、Esc，避免多处监听 |
| G-11 | 引导锚点只写“重写” | 明确 `navigation→rail`、`base-tabs→drawer`、`floating-tools→ToolDock` |
| G-12 | 未提事件去重 | toast 与 feed 一对一；已读可撤销；上限 30 |
| G-13 | 未提日志节流 | 引擎 tick 摘要节流；上限 90 |
| G-14 | 未提背景存储配额 | IndexedDB 原图 + 缩略图分离；相册上限 50；建议清空入口 |
| G-15 | 未提相册选择兼容 | `webkitdirectory` 优先，多选回退 |
| G-16 | 未提电池 API 兼容 | 无 `getBattery` 视为接通电源 |
| G-17 | 未提壁纸模糊 stacking | 模糊只在 `.desktop::before`；浮层独立层 |
| G-18 | 未提 objectURL 生命周期 | 切换/卸载 revoke；按 id 缓存 |
| G-19 | 未提导出/云同步边界 | 明确背景不进游戏存档；R1 待定 |
| G-20 | 未提材质关闭隐藏壁纸 | 跟随 AG；设置页提示 |
| G-21 | 未提 Toast/Hint 避让 | Sonner 下移；Hint 避让工具坞 |
| G-22 | 未提 `ResourceBar` 死代码 | 迁移时删除 |
| G-23 | 未提 `immersive-ui`/`galaxy-immersive` 清理 | 随 Q1/Q2 删除 |
| G-24 | 未提完全 AG 皮肤的组件替换路径 | 新增组件皮肤映射表与 Phase 8 |
| G-25 | 未提背景在原首页/设置页的可见性 | 壁纸层在 `.desktop`，所有路由与覆盖层之上正确分层 |
| G-26 | 未提移动端工具坞 | 工具坞收进菜单；聊天全屏底部面板 |
| G-27 | 未提壁纸可见性层约束 | `.window`/`main.app`/`.content` 必须透明；否则壁纸只在缝隙可见 |
| G-28 | 未提初始化顺序与旧偏好迁移 | `initPrefs → setupBackgroundRuntime → mount`；theme/background/notification 一次性迁移 |
| G-29 | 未提首页滚动监听改造 | `window.scrollY` 改为内容滚动容器 ref |
| G-30 | 未提草稿边界 | 外观/背景/通知走草稿；游戏运行设置与快捷键即时生效 |
| G-31 | 未提移动端 rail 与状态栏叠放 | rail 为底部标签栏，statusbar 在其上；工具坞收进菜单 |
| G-32 | 未提 GuideOverlay 的 sidebar 状态依赖 | 删除 `expandSidebar`；改为 `uiStore.openDrawer`；`mobile-menu` 锚点移到 TitleBar 抽屉按钮 |
| G-33 | 未提 `useQueueAnimation` 的 `queue-button` 死查询 | 当前无对应 DOM；迁移时删除该查询或补齐锚点，避免误判为布局回归 |
| G-34 | 未提背景设置参与设置搜索 | 背景卡片按标题/描述/标签参与 SettingsWindow 搜索过滤 |
| G-35 | 未提系统主题监听清理 | `matchMedia` 监听在应用卸载时移除，避免热更新重复绑定 |
| G-36 | 未提全窗口设置遮挡壁纸预览 | 背景页增加 16:9 实时预览卡；`runtime` 暴露 `wallpaperState`；SettingsWindow 用半透明材质 |
| G-37 | 未提预览与幻灯片同步 | 预览读取 `wallpaperState.currentIndex`，随定时器更新，而不是只显示首图 |
| G-38 | 未提状态栏指标优先级 | 定义 1360/1100/680 三档隐藏顺序；工具按钮窄屏退化为图标 + 菜单 |
| G-39 | 未提首页进壳后的隐私门禁交互 | 未同意协议时禁用游戏导航；设置/背景可用；标题栏显示“未开始” |
| G-40 | 未提首页自绘背景遮挡壁纸 | 移除 `.home-shell` 径向渐变；OrbitalBackdrop 改半透明/混合或删除 |
