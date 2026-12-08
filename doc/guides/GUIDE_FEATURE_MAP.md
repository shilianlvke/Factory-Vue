# 功能与代码地图

本页以 main 的 40a721a 为核对基线。修改模块入口或快捷键时，同步更新对应条目。玩法和部署说明见 doc/README.md。

| 功能 | 入口 | 继续往下查 |
| --- | --- | --- |
| 游戏外壳 | src/components/shell/ToolPanels.vue | useShellShortcuts.ts 负责全局工具热键 |
| 基地生产 | src/views/FactoryView.vue | 画布位移、选区、建筑菜单和新建入口 |
| 建筑配置 | src/components/factory/InstancePanel.vue | 配方、槽位与设备设置 |
| 配方图鉴 | src/components/factory/FactoryRecipeCatalog.vue | recipeCodex.ts 查询产物来源、消耗用途、解锁条件和原料 |
| 快捷键设置 | src/components/factory/FactoryShortcutSettings.vue | useFactoryShortcuts.ts 定义默认按键，useShortcutPace.ts 控制重复操作 |
| 核心配方与模组内容 | src/config/factory/recipes.ts | src/content/packs/core/recipes.json 与 mods/ 下的内容包 |
| 科技与引导 | src/views/FactoryTechView.vue | src/components/guide/GuideOverlay.vue 处理引导交互 |
| 任务 / 成就 | src/components/factory/FactoryCampaign.vue、FactoryAchievements.vue | src/logic/progression/runtime.ts 提供运行时 Catalog；src/logic/factory/campaignProgress.ts 维护锚点与顺序锁 |
| 排行榜 | src/components/factory/FactoryLeaderboard.vue | src/logic/factory/leaderboard.ts 算分；联机服由 server/progression/leaderboardService.ts 缓存、分页与 CSV 导出 |
| 后台进度运维 | server/admin/adminProgressionUi.ts | server/admin/adminProgressionRoutes.ts、server/progression/adminService.ts、catalogStore.ts |
| 联机与账号 | server/app.ts、server/room.ts | doc/ACCOUNT_ADMIN.md 与 doc/MULTIPLAYER.md |

## 快捷键和图鉴

1. 生产画布支持 WASD 连续平移，N 复用选区新建入口。输入、聊天、设置或弹窗取得焦点时暂停画布按键。默认键和设置在 useFactoryShortcuts.ts。
2. 建筑配置和图鉴内的材料图标支持 R 查看来源、U 查看用途。没有材料目标时，R 沿用图鉴入口，生产画布中的 U 沿用建筑升级。
3. 图鉴用同一套导航支持多配方、上下游跳转、上一步和下一步。查询使用当前启用内容包的数据。

## 联机头像与生产状态

- 联机头像在 src/features/profile/avatar.ts 压缩，公开广播大小上限在 src/core/protocol.ts。
- 建筑槽位状态说明位于 InstancePanel.vue，配方缺料和堵塞原因复用 src/logic/factory/diagnostics.ts。
