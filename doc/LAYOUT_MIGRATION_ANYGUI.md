# Factory-Vue → AnyGui 六区布局迁移实施计划（终版）

> 目标：把 Factory-Vue 的应用壳迁移为 AnyGui Base 的「六区 + 两条次级条 + 全局浮层」结构，并用 AnyGui 背景插件替换原沉浸式外壳。
> 范围：只改 UI 层（壳、页面外壳、视觉皮肤、设置与背景）；`core / logic / net / services / stores` 的业务逻辑不动。
> 约束：**登录界面不改**——保留现有 hero、登录卡、模式切换、隐私协议与全部交互，只做容器适配。
> 本文件是唯一实施方案，不含备选项。

---

## 1. 目标结构

### 1.1 布局层级

```
.desktop（壁纸层：背景插件驱动）
└─ .window
   ├─ NavRail               ① 64px，通高
   ├─ NavDrawer             ② 248px，通高，默认收起
   └─ main.app              padding 8 / gap 8
      ├─ TitleBar           ③ 40px
      ├─ QuickActionsBar    ⑦ 默认收起
      ├─ .content
      │  ├─ main-card       ⑥ 内容区
      │  └─ RightDrawer     ⑤ 292px，仅事件，默认收起
      ├─ ActivityLog        ⑧ 默认收起
      └─ StatusBar          ④ 30px + 工具坞
```

几何约束：
- Rail 与 Drawer **整窗通高**，在 TitleBar/StatusBar 左侧之外。
- TitleBar、StatusBar 只属于右侧 app 列，不横跨 Rail/Drawer。
- RightDrawer 在内容列内部，位于 TitleBar 与 StatusBar 之间，不通高。
- 各面板 8px 外边距 + 卡片圆角；`.window`、`main.app`、`.content` 透明，由各面板负责底色。

### 1.2 区域职责

| 区域 | 常驻 | 断点行为 | 职责 |
|---|---|---|---|
| ① NavRail | 是 | <680px 变底部标签栏 | 品牌、总览/基地/星图、账户、存档状态点 |
| ② NavDrawer | 否 | ≥1100 内联；<1100 覆盖 | `/base` 六子页签、`/overview` 快捷入口、`/galaxy` 视图层级、星球/周目/储量、引导/快捷键 |
| ③ TitleBar | 是 | 移动 52px | 抽屉开关、标题面包屑、命令面板、主题三态、快捷操作、事件、设置 |
| ④ StatusBar | 是 | 移动 40px | 引擎/时间/速度、电力/仓储/建筑/科技、联机/存档、日志、版本、工具坞 |
| ⑤ RightDrawer | 否 | ≥1360 内联；<1360 覆盖 | 仅事件：筛选、分组、详情、已读、跳转 |
| ⑥ Content | 是 | 移动端去卡片圆角 | 路由页面、统一页头、全幅画布 |
| ⑦ QuickActionsBar | 否 | 标题栏打开 | 暂停/速度、勿扰、主题、背景开关、自动锈群、导出、WebDAV、引导 |
| ⑧ ActivityLog | 否 | 状态栏打开 | 引擎/市场/联机/存档日志 |
| 壁纸层 | 是 | 全窗 | 图片/纯色/幻灯片/模糊 |
| 浮层 | — | — | SettingsWindow、CommandPalette、ConfirmDialog、Toast、Tooltip、AccountMenu、Scrim |

### 1.3 登录界面约束

- 保留全部登录视觉与交互：`OrbitalBackdrop`、`HeroOrbitScene`、登录卡、单机/联机模式切换、服务器/呼号/密码表单、隐私协议弹窗、Briefing、滚动提示、`100svh` 布局。
- 只做容器适配：移入内容区；不改任何登录样式；仅把视差滚动监听从 `window` 改为内容滚动容器，保证视差与滚动提示仍然生效。
- `.home-shell` 保留自有背景，因此**登录页不显示壁纸**；这是有意为之，其他页面正常显示壁纸。
- 未同意隐私协议时，rail 的总览/基地/星图禁用；设置、背景、命令面板中的“打开设置”可用。

---

## 2. 现状与改造范围

| 项 | 现状 | 目标 | 处置 |
|---|---|---|---|
| 应用壳 | `SidebarProvider + Sidebar + SidebarInset` | 六区 + 两次级条 | 重写 |
| 左侧导航 | 一个 shadcn 侧边栏混合四种职责 | Rail（一级）+ Drawer（上下文） | 拆分重写 |
| 顶部 | 无标题栏 | TitleBar | 新增 |
| 底部 | 无状态栏 | StatusBar + 工具坞 | 新增 |
| 右侧 | 无 | RightDrawer（仅事件） | 新增 |
| 背景 | Stars/Particles + 昼夜动态主题 | AnyGui 背景插件 | 替换 |
| 设置 | `/settings` 路由页 | 全窗口覆盖层 | 重写 |
| 基地导航 | 内容区 6 段页签 | 左抽屉 6 子页签 | 重写 |
| 星图 | `fixed inset-0` 全屏 | 内容区全幅 + HUD | 重写 |
| 浮动工具 | 右下角 6 个浮窗/按钮 | 状态栏工具坞 | 迁移 |
| 视觉 | Tailwind + shadcn | AG tokens + 原生 CSS | 全量收敛 |
| 登录页 | 独立沉浸页 | 内容区，视觉与交互不变 | 仅容器适配 |
| 业务内核 | — | — | 不动 |

删除项：
- `src/components/ui/sidebar/*`
- `src/components/layout/ResourceBar.vue`（无引用）
- `src/components/ui/bg-stars`、`src/components/ui/particles-bg` 的引用（文件可随后删除）
- `useDayNightTheme`、`dayNightTheme` / `backgroundEnabled` 的设置入口
- `style.css` 的 `html.immersive-ui` 与 `html.galaxy-immersive` 规则块

---

## 3. 功能映射

> 处置：**【必须迁移】** 保留功能、换入口/容器；**【可保留】** 原样保留、仅容器适配；**【需重写】** 重写或新增。

### 3.1 NavRail

| 编号 | 功能 | 现状 | 处置 | 目标 |
|---|---|---|---|---|
| R-01 | 品牌 Logo / 回首页 | SidebarHeader | 必须迁移 | rail 顶部 `app-mark` → `/` |
| R-02 | 总览入口 | Sidebar 导航 | 必须迁移 | rail 一级按钮 |
| R-03 | 基地入口 | Sidebar 导航 | 必须迁移 | rail 一级按钮；子页签进 Drawer |
| R-04 | 星图入口 | Sidebar 导航 | 必须迁移 | rail 一级按钮 |
| R-05 | 设置入口 | Sidebar 导航 | 必须迁移 | 账户菜单 + TitleBar 齿轮 |
| R-06 | 账户/头像菜单 | 无 | 需重写（新增） | 设置/主题/背景/引导/关于/断开联机 |
| R-07 | 存档/更新状态点 | 无 | 需重写（新增） | 头像右上角 |
| R-08 | 侧栏折叠 | SidebarFooter | 需重写 | TitleBar 抽屉开关 |

### 3.2 NavDrawer

| 编号 | 功能 | 现状 | 处置 | 目标 |
|---|---|---|---|---|
| D-01 | 星球切换器 | SidebarGroup | 必须迁移 | 抽屉「当前星球」 |
| D-02 | 星球重命名 | App.vue Dialog | 可保留 | 弹窗不动 |
| D-03 | 星球储量 | Sidebar Popover | 必须迁移 | 抽屉常驻进度条；状态栏关键值 |
| D-04 | 周目/昼夜/天数/建筑数 | SidebarGroup | 必须迁移 | 抽屉「本局」；时间/速度上状态栏 |
| D-05 | 6 个基地子页签 | BaseView 6 段滑槽 | 需重写 | 抽屉二级导航；内容区删除页签条 |
| D-06 | 总览 6 个快捷入口 | Overview 卡 | 必须迁移 | `/overview` 抽屉 + 页内快捷卡 |
| D-07 | 星图三级视图 | Galaxy 顶部 | 必须迁移 | 抽屉「视图」 |
| D-08 | 星图图例/扫描 | Galaxy 底部 | 必须迁移 | 抽屉「图例」 |
| D-09 | 引导入口 | SidebarFooter | 必须迁移 | 抽屉底部 + 账户菜单 |
| D-10 | 快捷键说明 | 设置页 | 必须迁移 | 抽屉底部 → 设置快捷键页 |
| D-11 | 联机状态/服务器 | 首页/设置 | 必须迁移 | 抽屉底部状态 |

### 3.3 TitleBar

| 编号 | 功能 | 现状 | 处置 | 目标 |
|---|---|---|---|---|
| T-01 | 抽屉开关 | 各页 Trigger | 需重写 | 唯一入口；删除页面内 Trigger |
| T-02 | 标题/面包屑 | 无 | 需重写（新增） | `APP_TITLE · 路由 · 星球[坐标]` |
| T-03 | 命令面板 | 无 | 需重写（新增） | `Ctrl/⌘+K` |
| T-04 | 主题三态 | SidebarFooter | 必须迁移 | light → dark → auto |
| T-05 | 快捷操作 | 无 | 需重写（新增） | 打开 QuickActionsBar |
| T-06 | 事件铃铛 + 未读 | 无 | 需重写（新增） | 打开 RightDrawer |
| T-07 | 设置齿轮 | Sidebar 导航 | 必须迁移 | 打开 SettingsWindow |
| T-08 | 窗口控制 | 无（Web） | 需重写 | 仅桌面壳显示 |
| T-09 | 速度/暂停 | 设置页 | 必须迁移 | 标题栏紧凑控件或快操 |
| T-10 | 当前目标 | 总览页 | 可保留 | 留在内容页 |

### 3.4 StatusBar + 工具坞

| 编号 | 功能 | 现状 | 处置 | 目标 |
|---|---|---|---|---|
| B-01 | 引擎运行/暂停 | 无 | 需重写（新增） | 状态点 + 文案 |
| B-02 | 第 N 天 HH:MM / 昼夜 | SidebarGroup | 必须迁移 | 左侧 |
| B-03 | 游戏速度 | 设置页 | 必须迁移 | 显示 `x1`，可切 |
| B-04 | 电力 已用/装机 | 各页页头 | 必须迁移 | 从页头上移 |
| B-05 | 仓储上限 | 页头 | 必须迁移 | 上移 |
| B-06 | 建筑数 / 科技数 | 侧栏/页头 | 必须迁移 | 上移 |
| B-07 | 联机状态 + 人数 | 首页/聊天 | 必须迁移 | 右侧 |
| B-08 | 存档状态 | 设置页 | 必须迁移 | 本地/云 |
| B-09 | 活动日志开关 | 无 | 需重写（新增） | 控制 ActivityLog |
| B-10 | 版本号 | 设置页 | 必须迁移 | 最右 |
| B-11 | 统计工具 | 右下按钮 | 必须迁移 | 工具坞 → `FactoryStatsDialog` |
| B-12 | 装备工具 | FloatingPanel | 必须迁移 | 工具坞 → 状态栏上方浮窗 |
| B-13 | 进度工具 | FloatingPanel | 必须迁移 | 工具坞 + 徽标 |
| B-14 | 配方工具 | FloatingPanel | 必须迁移 | 工具坞 |
| B-15 | 通讯 | ChatPanel | 需重写 | 工具坞 + 未读徽标；浮窗/大面板 |
| B-16 | 工具坞溢出 | 无 | 需重写（新增） | 窄屏「工具」Popover |

状态栏响应式优先级：
- ≥1360：全部指标 + 5 个工具按钮。
- 1100–1360：隐藏仓储、科技、平台；工具只留图标 + tooltip。
- 680–1100：隐藏中段指标与版本；保留状态点、时间、速度、联机、日志、工具菜单。
- <680：只保留状态点、时间、日志、工具菜单；rail 在状态栏下方。

### 3.5 RightDrawer（仅事件）

| 编号 | 功能 | 现状 | 处置 | 目标 |
|---|---|---|---|---|
| E-01 | 事件流 | 仅 toast | 需重写（新增 feedStore） | 建造/研究/解锁/成就/市场/波次/离线/自动锈群 |
| E-02 | 状态筛选 | 无 | 需重写（新增） | 全部/未读/需关注 |
| E-03 | 分类筛选 | 无 | 需重写（新增） | 生产/科技/战斗/市场/系统 |
| E-04 | 时间分组 | 无 | 需重写（新增） | 今天/昨天/更早 |
| E-05 | 已读/未读/全部已读/撤销 | 无 | 需重写（新增） | 只改阅读状态，不删记录 |
| E-06 | 详情/跳转 | 无 | 需重写（新增） | 跳 `/base?tab=`、设置页、定位建筑/科技 |

### 3.6 Content

| 编号 | 功能 | 现状 | 处置 | 目标 |
|---|---|---|---|---|
| C-01 | 路由渲染 | SidebarInset > main | 需重写 | `main-card > RouterView`，唯一滚动容器 |
| C-02 | 页面切换动画 | Transition | 可保留 | 只作用于内容区 |
| C-03 | 背景动画 | Stars/Particles | 需重写 | 删除，由背景插件替代 |
| C-04 | 登录页 | HomeView 独立全屏 | 需重写（仅容器） | 移入内容区；视觉/交互不变；保留自有背景 |
| C-05 | 总览 | OverviewView | 需重写 | `page-head + stat-grid + ledger` |
| C-06 | 基地 6 段页签 | BaseView | 需重写 | 移到抽屉 |
| C-07 | 工厂画布/工具栏 | FactoryView | 可保留（内部） | 外层壳重写 |
| C-08 | 工厂工具弹窗 | FactoryToolDialog | 可保留 | 入口进页头 actions |
| C-09 | 实例/建筑库/区域/批量弹窗 | 4 个 Dialog | 可保留 | 不动 |
| C-10 | 科技树 | FactoryTechView | 需重写 | 适配内容区高度；HUD 绝对定位 |
| C-11 | 战斗/前哨/市场/发射 | 4 视图 | 可保留（内部） | 页头统一替换 |
| C-12 | 市场双栏/移动端抽屉 | FactoryMarketView | 可保留 | 桌面双栏保留 |
| C-13 | 星图 | GalaxyView | 需重写 | 去 fixed/滚动锁/useSidebar |
| C-14 | 设置页 | SettingsView | 需重写 | SettingsWindow |
| C-15 | 404 | NotFoundView | 可保留 | 内容区 |
| C-16 | 返回顶部 | 右下角 | 可保留 | 内容滚动容器内 |
| C-17 | 昼夜动态主题 | useDayNightTheme | 需重写 | 删除 |

### 3.7 次级条与浮层

| 编号 | 功能 | 现状 | 处置 | 目标 |
|---|---|---|---|---|
| X-01 | 快捷操作条 | 无 | 需重写（新增） | 暂停/速度/勿扰/主题/背景开关/自动锈群/导出/WebDAV/引导 |
| X-02 | 活动日志 | 无 | 需重写（新增） | logStore，分级、清空 |
| X-03 | 设置覆盖层 | 路由页 | 需重写 | 全窗口 + 分组 + 保存/放弃/恢复 |
| X-04 | 命令面板 | 无 | 需重写（新增） | 跳转/开关/打开工具 |
| X-05 | 账户菜单 | 无 | 需重写（新增） | rail 头像弹出 |
| X-06 | 确认框 | AlertDialog | 可保留 | 迁入新壳 |
| X-07 | Toast | Sonner | 可保留 | 标题栏下偏移 |
| X-08 | 弱提示 | HintToast | 可保留 | 避让工具坞 |
| X-09 | Tooltip | reka | 可保留 | 统一 delay |
| X-10 | 隐私协议 | PrivacyDialog | 可保留 | 登录页不变 |
| X-11 | 新手引导 | GuideOverlay + guide.ts | 需重写 | 锚点改为 rail/drawer/工具坞/画布 |
| X-12 | WebDAV 弹窗 | 2 Dialog | 可保留 | 进设置数据页 |
| X-13 | 联机面板 | OnlinePanel | 可保留 | 进设置联机页 |
| X-14 | 重命名星球 | App.vue Dialog | 可保留 | 入口随星球卡 |

### 3.8 背景插件（完整移植）

| 编号 | 能力 | 处置 | 实现 |
|---|---|---|---|
| P-01 | 图片/纯色/幻灯片三模式 | 需重写（移植） | `features/background/schema.ts` |
| P-02 | 图片选择 + 最近 5 张 | 需重写（移植） | 缩略图进 prefs，原图进 IndexedDB |
| P-03 | 适配 fill/fit/stretch/tile/center/span | 需重写（移植） | CSS background-size/position/repeat |
| P-04 | 24 色 + 自定义颜色 | 需重写（移植） | 含亮度判断选中勾 |
| P-05 | 相册 ≤50 张 + 间隔 + 随机 + 电池 | 需重写（移植） | `webkitdirectory` 优先，多选回退 |
| P-06 | 0–40px 模糊 | 需重写（移植） | `.desktop::before` + backdrop-filter |
| P-07 | 草稿实时预览 | 需重写（移植） | 设置打开读 draft，关闭读 saved |
| P-08 | IndexedDB 图片仓库 | 需重写（移植） | 新库 `factory-vue-background` |
| P-09 | 清空最近/清空相册 | 需重写（新增） | 删除对应 IDB 记录并回收孤儿图 |
| P-10 | 设置内 16:9 预览 | 需重写（新增） | `runtime` 暴露 `wallpaperState` |

### 3.9 处置汇总

| 处置 | 数量（含新增项，共 92 项） |
|---|---|
| 必须迁移 | 29 |
| 可保留 | 18 |
| 需重写 | 45 |

---

## 4. 逐区实施

### 4.1 NavRail

新增 `src/components/shell/NavRail.vue`：
- 64px 竖栏、卡片圆角、8px 外边距；`app-mark`；一级导航；spacer；账户头像；状态点。
- `aria-current` + Win 平台 3px 强调条。
- <680px 变底部标签栏。

删除：`SidebarHeader` 品牌区、`Sidebar` 4 个导航按钮。

验收：各断点方向/宽度正确；Tab 顺序为品牌 → 一级导航 → 账户。

### 4.2 NavDrawer

新增 `src/components/shell/NavDrawer.vue`：
- 头部（标题/副标题/关闭）、滚动区、静态底区。
- `/base`：6 子页签（图标/名称/徽标/当前态）+ 当前星球 + 周目 + 储量。
- `/overview`：6 快捷入口 + 当前任务摘要。
- `/galaxy`：三级视图 + 图例 + 扫描。
- `/`：不提供额外上下文，登录页保持原样；抽屉仅显示静态底区。
- 静态底区：引导、快捷键、联机状态、版本。

删除：三个 `SidebarGroup` 与 `SidebarFooter`。

验收：≥1100 内联、<1100 覆盖 + scrim；Esc 关闭恢复焦点；`?tab=` 同步。

### 4.3 TitleBar

新增 `src/components/shell/TitleBar.vue`：
- 抽屉开关、标题面包屑、命令面板入口、主题三态、快捷操作、事件铃铛、设置。
- Web 隐藏窗口控制；桌面壳显示。
- 移动端隐藏主题/快操，标题精简。

删除：所有 `SidebarTrigger`（Overview/FactoryPageHeader/SettingsView/App 移动端浮动）。

验收：标题省略；未读角标与右抽屉同步；Ctrl+K 打开面板。

### 4.4 StatusBar + 工具坞

新增 `src/components/shell/StatusBar.vue`、`ToolDock.vue`：
- 左：引擎状态点、第 N 天 HH:MM、昼夜、速度。
- 中：电力、仓储、建筑数、科技数。
- 右：联机状态 + 人数、存档状态、活动日志开关、平台、版本。
- 工具坞：统计（T）、装备、进度（J）、配方（R）、通讯（仅联机，未读徽标）。
- 面板定位：`bottom: calc(var(--status-h) + 8px); right: 16px;`
- 统计打开 `FactoryStatsDialog`；装备/进度/配方复用 `FloatingPanel`；通讯浮窗宽度 `min(760px, 100vw - 32px)`，移动端全屏底部面板。
- 窄屏（<1100）收进「工具」Popover。
- 快捷键 R/J/T 由 `useShellShortcuts` 分发到同一开关函数。
- **定位原则**：工具坞固定驻留状态栏，不迁入账户菜单。高频游戏工具需要常驻可达、独立徽标与 R/J/T 直达；账户菜单只承载低频的身份、设置、背景、引导、关于、断开联机。

删除：`App.vue` 右下固定工具列、各页页头统计槽位。

验收：1280 不换行；<680 只保留状态点/时间/日志/工具菜单；面板不遮挡状态栏。

### 4.5 RightDrawer + feedStore

新增 `src/components/shell/RightDrawer.vue`、`src/stores/feedStore.ts`：
- 仅事件：头部、未读数、全部已读、关闭；状态/分类筛选；今天/昨天/更早分组；详情/跳转；空状态。
- 数据写入：引擎事件（队列完成/解锁/成就/材料奖励/toast）、市场 notices、波次开始/结果、自动锈群、离线结算、联机断线/重连、campaignReady/achievements 增量。
- 上限 30，仅内存，不持久化；toast 与 feed 一对一。
- 已读只改状态，可撤销；不删除记录。

不承载：资源、通讯、进度、装备、配方、快捷开关。

验收：未读角标与 TitleBar 一致；跳转后覆盖层关闭；Esc 关闭。

### 4.6 Content

新增 `src/components/page/PageHead.vue`：
- 统一页头：`h1` + 副标题 badges + 右侧 actions。
- 内容区唯一滚动容器；`BackToTop` 绑定该容器。

页面调整：
- **登录页**：移入内容区；保持 `100svh` 与全部样式；仅将视差滚动监听从 `window` 改为内容滚动容器，Briefing 由内容区滚动承载；hero、OrbitalBackdrop、登录卡、模式切换、隐私弹窗、滚动提示全部保持原样；`.home-shell` 自有背景保留，登录页不显示壁纸。
- `OverviewView`：改 `stat-grid + sec-tt + ledger`。
- `BaseView`：删除 6 段滑槽，只渲染当前 `?tab=` 子页。
- `FactoryPageHeader`：删除 `SidebarTrigger` 与统计槽，保留标题/徽标/动作，并入 `PageHead`。
- `FactoryTechView`：去全屏假设，`h-full` 适配内容区；HUD 绝对定位。
- `GalaxyView`：去 `fixed inset-0 z-[45]`、`html.galaxy-immersive`、`useSidebar`；改 `absolute inset-0`。
- `FactoryView` / 战斗 / 前哨 / 市场 / 发射：业务卡与弹窗保留，外层改用 `PageHead` 与内容滚动。
- `SettingsView` → `SettingsWindow`。
- `NotFoundView`：放进内容区。
- 删除 `style.css` 的 `html.immersive-ui` 与 `html.galaxy-immersive` 规则。

验收：无双重滚动；画布/科技/星图在 1280×800、1440×900 不溢出；登录页视觉与交互不变。

### 4.7 次级条与浮层

**QuickActionsBar**
- 暂停/继续、速度 1x/2x/4x、勿扰、主题三态、背景启用开关（打开背景设置）、自动锈群、导出存档、WebDAV 上传/下载、重新开始引导。
- 由 TitleBar zap 按钮控制，默认收起。

**ActivityLog**
- `logStore`：引擎 tick 摘要（节流）、建造/研究完成、市场成交、联机、存档/云同步、错误。
- 级别 chip（info/ok/warn/err）、清空、上限 90。

**SettingsWindow**
- 全窗口覆盖层：左侧分组 + 右侧滚动 + 底部保存/放弃/恢复默认 + 脏标记 + 搜索；背景约 92% 底色 + 模糊，关闭后壁纸显现。
- 分组：
  1. 账号与联机
  2. 外观：主题三态、平台、强调色、材质、不透明度、模糊、动效时长
  3. 背景：完整背景插件 UI + 16:9 预览
  4. 游戏：速度、自动锈群间隔、供电优先级（即时生效，不参与草稿）
  5. 通知（草稿）
  6. 快捷键（即时生效）
  7. 数据：导出/导入/WebDAV/清档
  8. 提示与引导
  9. 关于
- `/settings` 保留入口路由：打开覆盖层后 `router.replace` 回来源页。

**CommandPalette**
- `Ctrl/⌘+K`；命令：跳转总览/基地 6 子页/星图、暂停、导出、打开设置、打开统计/装备/进度/配方/通讯、开始引导、切换主题、开/关背景。
- 输入框聚焦时禁用面板快捷键。

**AccountMenu**
- rail 头像弹出：账户与联机、设置、主题、背景设置、引导、关于、断开联机。

### 4.8 背景插件完整移植

目标目录：

```
src/features/background/
├─ schema.ts            # 常量、默认值、normalize、类型
├─ imageStore.ts        # IndexedDB 原图/缩略图/objectURL/删除
├─ runtime.ts           # 壁纸应用、幻灯片、电池/可见性、wallpaperState
├─ background.css       # .desktop 壁纸层与模糊遮罩
└─ BackgroundSettings.vue
```

源文件映射：

| AnyGui 源 | Factory-Vue 目标 | 适配 |
|---|---|---|
| `plugins/background/schema.js` | `features/background/schema.ts` | 去插件依赖，改 `prefsStore` |
| `plugins/background/image-store.js` | `features/background/imageStore.ts` | 新 DB 名；新增 `deleteImage`/`clearImages`/孤儿回收 |
| `plugins/background/runtime.js` | `features/background/runtime.ts` | 改 `.desktop`；启用开关；暴露 `wallpaperState` |
| `plugins/background/background.css` | `features/background/background.css` | 选择器改 `.desktop` |
| `plugins/background/BackgroundSettings.vue` | `features/background/BackgroundSettings.vue` | 去插件 props；AG 风格原生控件；`t('background.*')` |
| `plugin.json` 的 labels/defaults | `schema.ts` + `zh-CN.ts` | 模式/适配/间隔/颜色/文案全量迁入 |

完整功能：
1. 模式：图片 / 纯色 / 幻灯片。
2. 图片：文件选择、最近 5 张、选中高亮、6 种适配。
3. 纯色：24 色 + 自定义取色 + 亮度选中勾。
4. 幻灯片：相册 ≤50 张、相册名、间隔 1/5/10/30/60/360/1440 分钟、随机、电池策略、适配。
5. 模糊 0–40px，只糊壁纸。
6. 草稿预览：设置打开读 draft，保存生效，放弃恢复。
7. 持久化：偏好进 `prefsStore`；原图进 IndexedDB；缩略图进偏好。
8. 生命周期：`visibilitychange` 重应用；电池 `chargingchange`；页面隐藏跳过轮播；卸载清理定时器与 objectURL。
9. 启用开关：关闭时清除 `data-plugin-bg` 与全部 `--plugin-bg-*`。
10. 清空最近/清空相册：删除对应 IDB 记录；回收未被引用的孤儿图。
11. 16:9 预览：读取 `wallpaperState`；幻灯片随定时器更新当前帧。
12. 设置搜索：标题/描述/标签参与过滤。

与主题/材质/导出：
- `applyAppearance` 写 `data-theme`、`.dark`、`data-accent`、`data-material`、`data-platform`、`--win-opacity`、`--win-blur`、`--motion-duration`。
- 默认 `material=on`、`opacity=94`、`blur=22`、`theme=auto`、`accent=blue`。
- 材质关闭时按 AG 规则隐藏图片壁纸，只留纯色窗口底；设置页显示提示。
- **导出/云同步只含 `background.*` 偏好，不含原图**；导入时校验图片 ID，缺失则清空对应 image/album 并显示空状态。
- 壁纸可见性：`.window`/`main.app`/`.content` 必须透明；`.desktop` 是唯一壁纸层；浮层独立 stacking context。
- `theme=auto` 监听系统主题变化；卸载时移除监听。
- 初始化顺序：`initPrefs()` → `setupBackgroundRuntime()` → `app.mount()`；首帧用纯色兜底，图片异步替换。

验收：三模式即时生效；刷新恢复；轮播/随机/电池策略正确；模糊只作用于壁纸；放弃后恢复；关闭后清除；清空最近/相册生效；导出/导入不含原图。

### 4.9 AG 视觉皮肤

- AG tokens 为唯一视觉源；Shell 使用原生 CSS 类：`.rail/.drawer/.titlebar/.statusbar/.right-card/.main-card/.btn/.field/.seg/.switch/.badge/.card/.dialog/.pop/.tooltip`。
- reka-ui 保留 Dialog/Popover/Tooltip 的行为（焦点、定位、portal），视觉用 AG 类覆盖。
- 组件映射：Button→`.btn`、Card→`.card`、Input→`.field`、Badge→`.badge`、Switch→`.switch`、Tabs→`.seg`、Dialog→`.dialog`、Sheet→`.sheet`、Popover→`.pop-menu`、Tooltip→`.tooltip`、Progress→`.progress`。
- 字号 11/12/13/14/16/20/28；图标 14/18/21；圆角 `--r-card/--r-ctl/--r-nav`。
- 第三方画布（VueFlow、Galaxy25DMap）保留内部自绘与交互，仅外壳与配色向 AG 靠拢。

---

## 5. 状态、路由、样式

### 5.1 路由

| 现状 | 目标 |
|---|---|
| `/` | 内容区登录页（视觉/交互不变） |
| `/overview` | 内容页 |
| `/base?tab=` | 保留 query；页签 UI 在抽屉 |
| `/galaxy` | 内容区全幅 |
| `/settings` | 入口路由 + SettingsWindow |
| 旧地址重定向 | 保留 |
| 404 | 内容区 |

- 隐私守卫不变。
- 未同意协议时禁用游戏导航，设置/背景可用。
- 关闭 SettingsWindow 时 `router.replace` 回来源路由。

### 5.2 Stores

| Store | 内容 | 持久化 |
|---|---|---|
| `uiStore` | drawer/right/top/bottom/settings/palette 开关、断点、焦点记忆、工具坞当前面板 | 仅 drawer 默认值 |
| `prefsStore` | saved/draft、dirty、save/discard/reset；外观、背景、通知 | localStorage `factory-vue.prefs.v1` |
| `feedStore` | 事件、未读数、筛选 | 内存 |
| `logStore` | 日志 | 内存 |
| `gameStore` / `factoryStore` / `netStore` | 业务状态 | 不动 |

`prefsStore` 键：

```
theme, platform, accent, material, opacity, blur, motionDuration,
background.enabled, background.mode, background.image, background.recent,
background.fit, background.solid, background.blur, background.slideshow,
notification.*
```

草稿边界：
- 草稿：外观、背景、通知。
- 即时：游戏运行设置（暂停/速度/自动锈群/供电优先级）、快捷键。
- 无草稿页面的“保存/放弃/恢复默认”禁用或隐藏。

首次启动迁移：
- `theme` 缺失：`gameStore.isDark` → light/dark。
- `background.enabled` 缺失：`player.backgroundEnabled`。
- `notification.*` 缺失：复制 `gameStore.notificationSettings`。
- `dayNightTheme`：忽略并清理。

### 5.3 组件依赖调整

| 组件 | 动作 |
|---|---|
| `components/ui/sidebar/*` | 删除 |
| `FactoryPageHeader` | 去 Trigger/统计，并入 `PageHead` |
| `OverviewView` / `SettingsView` | 去 `SidebarTrigger` |
| `GalaxyView` | 去 `useSidebar` / `galaxy-immersive` |
| `GuideOverlay` | 去 `useSidebar`，改 `uiStore`；删 `expandSidebar` |
| `ChatPanel` | 改工具坞浮窗 |
| `FloatingPanel` | 改状态栏上方定位 |
| `BackToTop` | 改内容容器 |
| `Sonner` | 标题栏下偏移 |
| `useTheme` | `prefsStore.theme` 薄封装，保留 `isDark`/`toggleTheme`，扩展 auto |
| `useDayNightTheme` | 删除 |
| `useFactoryShortcuts` | 合并进 `useShellShortcuts`（保留 localStorage key） |
| `App.vue` 通知处理 | 改读 `prefsStore.notification`；旧字段保留兼容 |
| `SettingsView` 通知卡 | 绑 `prefsStore` 草稿 |
| `ResourceBar.vue` | 删除 |
| `config/guide.ts` | 锚点重写 |

### 5.4 样式令牌

- 引入 AG `tokens.css`：尺寸、颜色、材质、平台、强调色、动效。
- AG 为源，Tailwind 变量桥接：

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

- 断点：1360/1100/680，Shell 用自定义媒体查询。
- 材质公式只用于 Shell 面板；模糊只在 `.desktop::before`。
- `data-theme` 与 `.dark` 双写；`data-theme=auto` 监听系统。
- 强调色同时写 AG `--accent` 与桥接后的 `--primary`。

### 5.5 i18n / 可访问性

- 新增命名空间：`shell.*`、`events.*`、`status.*`、`tools.*`、`appearance.*`、`background.*`、`settings.*`。
- 背景插件全部 labels 迁入 `zh-CN.ts`。
- 抽屉覆盖：主区 inert；右抽屉覆盖：内容 inert；设置打开：全壳 inert。
- Esc 关闭并恢复焦点；scrim 点击关闭；路由切换焦点到页面 `h1`。
- 壁纸为装饰层 `aria-hidden`。

---

## 6. 实施顺序

### Phase 0：基础设施
- 新增 `uiStore`、`prefsStore`、`feedStore`、`logStore`。
- 新增 `features/background/{schema,imageStore,runtime}.ts` 与 `background.css`；先挂到 `body/#app`。
- 新增 AG `tokens.css`、`tailwind-bridge.css`、`applyAppearance`。
- 抽 `useGameRuntime`。
- 验收：构建通过；壁纸可预览；无行为回归。

### Phase 1：Shell 骨架 + 壁纸层
- 新建 `AppShell.vue`：`.desktop` + `.window` + `main.app` 六区空壳 + 两次级条 + scrim。
- 背景运行时切到 `.desktop`；删除 Stars/Particles/useDayNightTheme 引用。
- 内容区先放现有 `RouterView`，旧 Sidebar 暂留导航。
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
- `feedStore` 写入点；筛选/分组/已读/跳转；TitleBar 未读角标。
- 验收：toast 与事件一对一；已读可撤销；跳转后关闭覆盖层。

### Phase 5：SettingsWindow
- 全窗口覆盖层 + 分组 + 搜索 + 草稿/保存/放弃/恢复。
- 外观页、背景页（含预览与清空操作）。
- 迁移联机、WebDAV、快捷键、通知、游戏、提示、关于。
- `/settings` 入口路由。
- 验收：背景草稿实时预览；保存/放弃正确；脏标记；书签可用。

### Phase 6：内容页外壳
- Overview → stat-grid/ledger。
- Base 去 6 段条；PageHead 统一。
- Tech 适配内容高度；Galaxy 去 fixed/滚动锁。
- 登录页仅容器适配，视觉与交互不变。
- 验收：全页无溢出；星图/科技交互正常；登录页无视觉变化。

### Phase 7：引导 / 命令面板 / 清理
- 重写 `guide.ts` 锚点：`navigation→rail`、`base-tabs→drawer`、`floating-tools→ToolDock`。
- `GuideOverlay` 去 `useSidebar`。
- CommandPalette 命令集。
- 删除 `components/ui/sidebar`、`ResourceBar.vue`、旧 `immersive-ui` 规则、未引用背景动画组件。
- 验收：引导 7 步走通；命令面板可用；全量 `pnpm test`。

### Phase 8：AG 皮肤收敛
- shadcn 视觉组件逐页替换为 AG 类；Tailwind 仅留布局。
- Dialog/Sheet/Popover/Tooltip 视觉统一。
- 验收：Shell 与内容页视觉一致。

---

## 7. 实施注意事项

| 编号 | 事项 | 处理 |
|---|---|---|
| K-01 | 壁纸被不透明层遮挡 | `.window`/`main.app`/`.content` 透明；登录页除外（保留自有背景） |
| K-02 | 全窗口设置遮住壁纸 | 背景页 16:9 预览 + 设置窗口半透明 |
| K-03 | 初始化闪烁 | `initPrefs → setupBackgroundRuntime → mount`；纯色兜底 |
| K-04 | 大图/40px 模糊性能 | 限制建议尺寸；模糊只作用于壁纸层 |
| K-05 | IndexedDB 配额/孤儿图 | 相册 ≤50；清空最近/相册；回收未引用图片 |
| K-06 | 材质关闭隐藏壁纸 | 跟随 AG；设置页提示，不视为 bug |
| K-07 | 星图/科技画布尺寸 | 去 fixed/100svh，改内容区 `h-full min-h-0` |
| K-08 | 双重滚动 | `.page` 唯一滚动；画布 `overflow-hidden` |
| K-09 | 引导锚点失效 | 重写 rail/drawer/tool dock 锚点；`queue-button` 死查询删除 |
| K-10 | 状态栏拥挤 | 1360/1100/680 三档隐藏；工具坞窄屏收菜单 |
| K-11 | 聊天/面板与状态栏重叠 | 面板 `bottom` 基于 `--status-h`；移动端全屏 sheet |
| K-12 | Dialog/Popover 行为退化 | 保留 reka-ui 行为层，仅替换视觉 |
| K-13 | toast 与事件重复 | 写入点收敛，一对一 |
| K-14 | 旧偏好迁移 | theme/background/notification 一次性映射；dayNightTheme 忽略 |
| K-15 | 登录页被误改 | 只改容器；hero/登录卡/表单/隐私/滚动提示保持 |
| K-16 | VueFlow/星图无法完全 AG 化 | 保留画布自绘，仅外壳与配色靠拢 |

---

## 8. 目标组件树

```
src/
├─ App.vue
├─ components/
│  ├─ shell/
│  │  ├─ AppShell.vue
│  │  ├─ NavRail.vue
│  │  ├─ NavDrawer.vue
│  │  ├─ TitleBar.vue
│  │  ├─ QuickActionsBar.vue
│  │  ├─ RightDrawer.vue
│  │  ├─ ActivityLog.vue
│  │  ├─ StatusBar.vue
│  │  ├─ ToolDock.vue
│  │  ├─ ContentHost.vue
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
└─ styles/shell/
   ├─ tokens.css
   ├─ tailwind-bridge.css
   ├─ shell.css
   ├─ regions.css
   └─ responsive.css
```

---

## 9. 关键文件索引

**Factory-Vue**
- 壳层：[src/App.vue](file:///d:/PyPRG/Factory-Vue/src/App.vue)
- 路由：[src/router/index.ts](file:///d:/PyPRG/Factory-Vue/src/router/index.ts)
- 登录页：[src/views/HomeView.vue](file:///d:/PyPRG/Factory-Vue/src/views/HomeView.vue)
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

**AnyGui 壳层**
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

**AnyGui 背景插件**
- 清单：[plugin.json](file:///D:/PyPRG/AnyGui/src/plugins/builtin/packages/com.anygui.background/plugin.json)
- schema：[schema.js](file:///D:/PyPRG/AnyGui/src/plugins/background/schema.js)
- 图片仓库：[image-store.js](file:///D:/PyPRG/AnyGui/src/plugins/background/image-store.js)
- 运行时：[runtime.js](file:///D:/PyPRG/AnyGui/src/plugins/background/runtime.js)
- 设置 UI：[BackgroundSettings.vue](file:///D:/PyPRG/AnyGui/src/plugins/background/BackgroundSettings.vue)
- 样式：[background.css](file:///D:/PyPRG/AnyGui/src/plugins/background/background.css)
- 外观设置：[SettingsAppearance.vue](file:///D:/PyPRG/AnyGui/src/components/settings/SettingsAppearance.vue)
