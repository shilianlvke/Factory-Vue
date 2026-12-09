# 新手聚焦引导（Spotlight Onboarding）方案

> **状态：已实现**：当前引导逻辑位于 `src/composables/useGuide.ts` 与 `src/components/guide/GuideOverlay.vue`；本文保留交互口径、文案与触发规则。

> 状态：已确认交互口径，可直接进入实现
> 范围：`/overview` 与 `/base?tab=factory` 两个页面，纯前端 UI 层，不改游戏逻辑与存档结构
> 依赖：无新增第三方依赖（用现有 Vue 3 + Tailwind v4 + reka-ui 实现）

---

## 1. 背景与目标

### 1.1 现状盘点

| 已有能力 | 位置 | 作用 | 与本方案的关系 |
| --- | --- | --- | --- |
| 弱提示 `HintToast` | `composables/useHints.ts`、`components/notifications/HintToast.vue` | 进入页面时右上角弹一张可关闭的说明卡 | 互补；引导期间需静默，结束后标记已读避免重复 |
| 主线任务「当前目标」 | `OverviewView.vue` + `src/content/progression/quests/*.json` | 用 132 条任务持续告诉玩家“下一步做什么” | 承接引导结束后的行为引导，不重复造轮子 |
| `data-tutorial` 锚点 | `App.vue:34/153/234`、`FactoryPageHeader.vue:5`、`OverviewView.vue:6`、`SettingsView.vue:4` | 已为零散引导预留的 DOM 标记 | 沿用同一约定，补齐缺失锚点 |
| 旧教程类型与文案 | `types/game.ts:658-686`、`locales/zh-CN.ts:1796+` | 上一版太空题材游戏的教程残留，当前无任何引用 | **不复用、不扩展**，避免与旧数据结构纠缠 |

结论：项目已有“锚点约定 + 弱提示 + 任务系统”，缺的是**一次性的、聚焦到具体控件的界面认知引导**。

### 1.2 三层引导的分工

| 层级 | 形式 | 回答的问题 | 频次 |
| --- | --- | --- | --- |
| 新手聚焦引导（本方案） | 蒙层 + 高亮 + 气泡，高亮区可直接操作 | “这个界面长什么样、东西都在哪” | 每个账号一次，可重播 |
| 主线任务 | 「当前目标」卡片 | “我现在该做什么” | 持续 |
| 弱提示 HintToast | 右上角提示卡 | “这个页面是干什么的” | 每页一次 |

### 1.3 设计目标（可验收）

1. 账号在当前浏览器没有引导记录时，进入 `/overview` 后 **1 秒内**自动开始，全程 **7 屏、60–90 秒**。
2. **高亮区域允许真实点击**：玩家可以打开建筑库、切页签、展开浮窗；但**引导只在点击「下一步」时推进**，点击高亮区不会自动进入下一步，也**不存在必须操作才能继续的步骤**。
3. **不暂停游戏、不下发任何游戏指令**；点击高亮控件产生的行为就是游戏原本的行为。
4. 任意一步可「跳过」，全程可「上一步」；关闭浏览器后可从断点继续。
5. 完成或跳过后不再自动弹出；侧栏与设置页均可随时重播。
6. 桌面端与移动端（<768px）都能走通，目标不存在时优雅降级而不是卡死。

### 1.4 非目标

- 不做分步强制操作（建矿→炼铁→研究）的教学——这部分交给主线任务。
- 不做多语言（项目当前只维护 `zh-CN`）。
- 不引入 driver.js / intro.js 等库（样式、无障碍、z-index 都要与现有 UI 深度对齐，自研约 300 行更可控）。

---

## 2. 引导地图（一屏一览）

| # | 路由 | 高亮锚点 | 气泡位置 | 可交互 | 主题 |
| --- | --- | --- | --- | --- | --- |
| 1 | 当前页（`/overview`） | 无（居中卡片） | center | 否 | 欢迎与全局说明 |
| 2 | `/overview` | `[data-tutorial="overview-quest"]` | bottom | 是 | 当前目标 / 主线任务 |
| 3 | `/overview` | 桌面 `[data-tutorial="navigation"]`；移动 `[data-tutorial="mobile-menu"]` | right / bottom | 是 | 四个常驻入口 |
| 4 | `/base?tab=factory` | `[data-tutorial="base-tabs"]` | bottom | 是 | 基地六个功能区 |
| 5 | `/base?tab=factory` | `[data-tutorial="factory-canvas"]` | dock（底部居中） | 是 | 36×36 生产区与建筑库 |
| 6 | `/base?tab=factory` | `[data-tutorial="floating-tools"]` | left | 是 | 右下角常驻工具 |
| 7 | `/base?tab=factory` | 无（居中卡片） | center | 否 | 收尾，交给第一个任务 |

> “第 3 步”在桌面端若侧栏处于收起状态，先调 `useSidebar().setOpen(true)` 展开再高亮；移动端不自动展开抽屉，只高亮左上角菜单按钮。

---

## 3. 触发时机

### 3.1 自动触发（满足全部条件）

```text
privacyAgreed === true
且 当前账号在本地没有引导记录（completed / skipped 均视为已看过）
且 当前路由 === '/overview'
且 没有打开中的 dialog / alertdialog / 右下角浮窗
且 document.visibilityState === 'visible'
```

- 不再用“有没有建筑 / 有没有领任务”做门槛：只要是本浏览器没标记过的账号，就完整看一次，老存档升级后同样触发，玩家可随时跳过。
- 进入 `/overview` 后延迟 **800ms** 启动（等布局、字体、图标稳定，避开首帧游戏循环）。
- 若玩家从首页直接跳到 `/base`：**不劫持路由**，改为左下角显示一枚「开始新手引导」胶囊按钮，点击后从第 1 步开始（引擎会自动导航到 `/overview`）。

### 3.2 账号与本地标记

- 存储按账号分键：`factorio-guide-v1:<accountId>`，`accountId = gameStore.player.id || 'local'`。
- 同一浏览器换账号：读取新账号自己的记录；没有记录就按 §3.1 触发（符合“没标记过的账号就要看”）。
- 清空浏览器站点数据 / 换浏览器：记录消失，下次进入重新触发。
- 引导进行中切换账号（联机 `Welcome` 替换 `player.id`）：静默结束当前引导，按新账号记录重新判定，不写旧账号的终态。

### 3.3 中断恢复触发

- 记录为 `running` 且刷新/重进游戏：
  - 当前路由与断点步骤匹配 → 1.2s 后自动恢复；
  - 路由不匹配 → 显示「继续新手引导（第 N 步）」胶囊，点击恢复。

### 3.4 挂起与不触发

- 引导中打开的任意 `role="dialog"` / `role="alertdialog"`、或右下角浮窗（`useFloatingPanel().activeId !== null`）→ 引导**挂起**（隐藏气泡与遮罩），关闭后 300ms 恢复当前步并重测位置。
- 首页 `/`（模式选择页）永不触发。
- `prefers-reduced-motion: reduce` 不影响触发，只关闭位移/缩放动效。
- 同一浏览器多标签页：以最后一次写入为准，不做跨标签同步（低优先级，见 §9）。

---

## 4. 逐步脚本（文案可直接用）

> 文案统一用「」包裹界面上的真实按钮/页签名；步骤标题用于卡片抬头，正文控制在 2–3 行。

### 第 1 步 · 欢迎（居中，无高亮）

- 标题：**欢迎，工程师**
- 正文：这是一座会自己运转的工厂。先花 60 秒认一遍主界面：任务在哪看、产线在哪建、科技在哪点。
- 主按钮：`开始导览`
- 次按钮：`跳过`

### 第 2 步 · 当前目标（`/overview`，高亮「当前目标」卡片，底部）

- 标题：**任务指挥台**
- 正文：主线任务会自动推进，这里永远显示下一步做什么。完成主目标和子目标后，记得点「领取奖励」——奖励是前期最稳的材料来源。
- 操作提示（弱化小字）：可以直接点开看看；看完点「下一步」继续。
- 按钮：`上一步` / `下一步` / `跳过引导`
- 降级：若卡片不存在（任务全部完成），自动跳到第 3 步。

### 第 3 步 · 导航（`/overview`，桌面高亮侧栏导航，右侧；移动端高亮左上角菜单，底部）

- 桌面标题：**四个常驻入口**
- 桌面正文：总览看全局，基地搞生产，星系去扩张，设置调偏好。侧栏可以收起成图标，内容区会跟着变宽。
- 移动标题：**菜单在左上角**
- 移动正文：点这个按钮展开菜单，四个入口、星球信息和周目信息都在里面。

### 第 4 步 · 基地页签（导航到 `/base?tab=factory`，高亮六段式页签，底部）

- 标题：**基地的六个功能区**
- 正文：生产、科技、前线、前哨、市场、发射。前期只盯前两个：生产把产线跑起来，科技解锁新建筑。切换页签不会中断正在进行的生产。

### 第 5 步 · 生产区（高亮 36×36 画布，`dock` 底部居中）

- 标题：**36×36 生产区**
- 正文：双击任意空格打开建筑库，选中的建筑会直接落地；也可以先框选多个空格，再点上方「新建」批量建造。左键拖动平移、滚轮缩放、双击已有建筑改配方。
- 补充行（弱化小字）：第一座建议建「矿井」，旁边配「石炉」，就能开始炼铁。
- 说明：此步气泡不遮挡画布中心区域，避免高亮区被卡片吃掉；玩家可以直接双击建造，建筑库弹窗会触发引导挂起。

### 第 6 步 · 右下角工具（高亮右下角悬浮按钮组，左侧）

- 标题：**右下角的常驻工具**
- 正文：生产统计看产能和电力曲线；进度里装着任务、成就和排行；配方图鉴查合成路线；工程服装备管插件。快捷键可以在设置里改。

### 第 7 步 · 收尾（居中，无高亮）

- 标题：**可以开工了**
- 正文：第一个任务是「荒原第一步」：建 1 座矿井，并持有 50 铁矿石。之后每完成一个目标，都会有新任务接上——跟着「当前目标」走，就不会卡住。
- 主按钮：`去建第一座矿井`（关闭引导并停留在 `/base?tab=factory`）
- 次按钮：`完成`（关闭引导，停留当前页）

---

## 5. 用户操作流程

```text
首次进入 /overview（该账号无记录）
   └─ 800ms 后自动弹出欢迎卡
        ├─ 跳过 ──────────────► 记录 skipped，关闭，该账号不再自动弹
        └─ 开始导览
             ├─ 第 2 步 … 第 6 步：上一步 / 下一步 / 跳过 / ×（仅「下一步」推进）
             │     ├─ 可直接点击高亮区，但不会自动进入下一步（打开弹窗/浮窗时自动挂起）
             │     └─ 第 4 步自动 router.push('/base?tab=factory')
             └─ 第 7 步
                  ├─ 去建第一座矿井 ─► completed + 跳生产页
                  └─ 完成 ───────────► completed

刷新/重进（status=running）
   ├─ 路由匹配 → 自动恢复
   └─ 路由不匹配 → 「继续新手引导」胶囊

侧栏「新手引导」/ 设置页「重新观看」
   └─ 从第 1 步开始（running 时则继续当前步）
```

### 5.1 交互模型（本轮确认：允许操作）

- **点击穿透**：遮罩由“视觉层 + 命中层”组成——视觉层是带圆角洞的 SVG 蒙层（`pointer-events: none`），命中层是洞口四周的四块透明矩形（`pointer-events: auto`）。洞口本身不渲染任何元素，点击会落到真实控件上。
- 高亮步骤全部 `interactive: true`；居中步骤（欢迎/收尾）整屏拦截，不可操作底层。
- **推进只认「下一步」**：点击高亮区只执行游戏原本行为，不会自动进入下一步；也不会设置“必须点中才能继续”的关卡，两条路径互不影响。
- 点击高亮控件导致界面变化时：
  - 打开 `dialog / alertdialog / 右下角浮窗` → 引导挂起，关闭后 300ms 恢复；
  - 路由 pathname 变化 → 若新路由仍能解析当前步目标则继续，否则挂起并显示「继续引导（第 N 步）」胶囊，点击后导航回步骤路由；
  - 仅 query 变化（如切基地页签）→ 目标仍存在就原地继续，步骤 5 推进前会由 `prepare()` 切回 `tab=factory`。
- 点击遮罩（非洞口）不关闭、不前进，防误触。
- 键盘：`Esc` 跳过；`Enter` 触发主按钮；高亮步骤不锁焦点（允许 Tab 到真实控件），居中步骤焦点限制在卡片内。
- 进度显示：`第 2 步 / 共 7 步` + 一枚细进度条，不使用圆点（移动端更省空间）。

---

## 6. 跳过 / 下一步 / 完成逻辑

| 动作 | 触发方式 | 状态变更 | 副作用 |
| --- | --- | --- | --- |
| 下一步 | 主按钮 / `Enter` | `currentStepId` 指向下一步，`completedStepIds` 追加当前步 | 需要换页时先 `router.push`，等目标出现再渲染 |
| 上一步 | 次按钮 | 回退一步（跨路由时同样自动导航） | 不做完成度回退，`completedStepIds` 只增不减 |
| 跳过引导 | 底部文字按钮 / `Esc` / 右上角 `×` | `status='skipped'`，记 `finishedAt` | toast：「已跳过新手引导，可在侧栏或设置中重新观看」 |
| 完成 | 最后一步主/次按钮 | `status='completed'`，记 `finishedAt` | toast 同上；同时把 `overview_intro`、`base_intro` 标记为已读 |
| 挂起 | 检测到 dialog / 浮窗 / 路由离开 | 不改状态，仅隐藏 UI | 关闭/返回后恢复同一一步 |
| 账号切换 | `player.id` 变化 | 结束当前引导，不写旧账号终态 | 按新账号记录重新判定 |

边界规则：

- **步骤推进的唯一入口是「下一步」（或 `Enter`）**；点击高亮区、打开弹窗、切换页签都不会推进步骤，只会按 §5.1 触发挂起或原地继续。
- 第 1 步没有「上一步」；第 7 步没有「下一步」，主按钮换成业务按钮。
- 「跳过」不弹二次确认（一次确认会显著提高放弃率），但保留可重播入口兜底。
- 任一步目标在 1.5s 内找不到 → 该步降级为居中卡片（保留文案，不阻断流程），并上报一条 `console.warn` 便于排查锚点。

---

## 7. 再次查看方式

三处入口，前两处为 P0：

1. **侧栏底部（P0）**
   `App.vue` 的 `SidebarFooter` 中，在「夜间模式切换」`SidebarMenuItem` **上方**新增一项：
   - 图标：`CircleHelp`
   - 文案：`新手引导`（正在运行时显示 `继续引导`）
   - 点击：`running` → 继续当前步；否则从第 1 步重播
   - 侧栏收起为图标时通过 `tooltip` 保留可发现性

2. **设置页（P0）**
   `SettingsView.vue` 现有「帮助提示设置」卡片（第 273–301 行）内新增一行：
   - 标题：`新手引导`
   - 描述：`重新播放聚焦式新手引导，约 1 分钟`
   - 按钮：`重新观看` → `resetGuide()` + `startGuide({ force: true })`
   同时把卡片标题从「启用提示」改为「帮助与引导」，避免两个“提示”概念混淆。

3. **生产区空状态（P1，建议）**
   `FactoryView.vue` 第 192–199 行的空画布提示下方加一行文字链：
   `第一次来？看一遍新手引导` → 直接启动（从第 1 步开始）。

---

## 8. 状态保存

### 8.1 存储位置与结构

按账号存 localStorage，键名 **不要以 `APP_ID` 开头**，否则会被 `saveStorage` 当作存档键接管进 IndexedDB（见 `useHints.ts:61-62` 的注释）。

```ts
// localStorage key: `factorio-guide-v1:${accountId}`
interface GuideRecord {
  version: 1
  accountId: string            // 冗余一份，便于排查串号
  status: 'running' | 'completed' | 'skipped'
  stepId: string | null        // 断点步骤 id
  completedStepIds: string[]
  startedAt: number
  updatedAt: number
  finishedAt?: number
}
```

设计说明：

- **按账号隔离**：同一浏览器多个联机账号各自独立；本地单机账号固定为 `player1`。
- **清缓存即重看**：记录只在 localStorage，清空站点数据后自然消失，下次进入重新触发。
- **不写入 `Player.tutorialProgress`**：该字段是旧教程遗留（`types/game.ts:607-608`），且联机 `Welcome` 会把本地字段 carry over 到新账号，容易串号；新方案不改 `Player` 结构，零存档迁移成本。
- 若后续需要“换设备继续”，再把 `GuideRecord` 镜像进存档即可，读取时以 localStorage 为准。

### 8.2 写入时机

| 时机 | 写入 |
| --- | --- |
| 开始引导 | `status='running'`、`stepId=第一步`、`startedAt` |
| 每次切步 | 更新 `stepId`，追加 `completedStepIds`，更新 `updatedAt` |
| 跳过 / 完成 | 写终态与 `finishedAt` |
| 设置页 / 侧栏重播 | 覆盖为 `running`（版本号保留） |

写入频率 ≤ 7 次/次引导，直接 localStorage 同步写，无性能压力。

### 8.3 版本策略

- `version` 只用于“断点恢复”的兼容判断；`completed` / `skipped` 一旦写入，**任何版本都不再自动弹出**，避免大改版后打扰老玩家。
- 若未来步骤结构大改，只提升 `version` 并在读取 `running` 记录时丢弃断点，从第 1 步重来。

---

## 9. 边界情况处理

| 场景 | 表现 | 处理 |
| --- | --- | --- |
| 目标元素不存在（v-if 未渲染、功能未解锁） | 高亮框为空 | 轮询 1.5s；仍无 → 居中卡片降级，流程继续 |
| 目标被滚动容器裁切 / 在视口外 | 高亮错位 | 先 `scrollIntoView({block:'center'})`，等 250ms 再测量；每次测量前重新取 rect |
| 侧栏处于收起态（桌面） | 导航项只剩图标 | `useSidebar().setOpen(true)` 展开后再高亮；动画结束（200ms）后测量 |
| 移动端（<768px） | 侧栏是抽屉，默认关闭 | 第 3 步改高亮 `mobile-menu`，不自动开抽屉 |
| 点击高亮区打开建筑库 / 统计 / 进度 | 蒙层压住弹窗 | 检测 dialog / `useFloatingPanel().activeId` → 挂起；关闭后 300ms 恢复 |
| 点击高亮区跳走（导航、去科技） | 当前步目标消失 | 挂起 + 「继续引导」胶囊；点击后导航回步骤路由并从原步继续 |
| 切基地页签（仅 query 变化） | 页签仍在，画布可能不在 | 第 4 步原地继续；第 5 步 `prepare()` 切回 `tab=factory` |
| 引导中按浏览器后退 / 手动改 hash | 路由与步骤不匹配 | 挂起并显示继续胶囊（不再直接判为 skipped） |
| 刷新 / 关页 | 断点丢失风险 | 每步落盘；恢复规则见 §3.3 |
| 换账号 / 联机 Welcome 替换 player.id | 记录串号 | 结束当前引导，按新账号键重新判定 |
| 清空浏览器站点数据 | 记录消失 | 下次进入重新触发（预期行为） |
| 游戏内「清除数据」 | 只清 `APP_ID` 前缀 | 引导键不在其中；若希望“清档=重看”，在该操作里额外调用 `removeGuideRecord()` |
| 移动端 100svh 与地址栏 | 卡片被顶出视口 | 卡片 `max-height: calc(100svh - 24px)`，内部可滚动；`padding-bottom: env(safe-area-inset-bottom)` |
| iOS 滚动穿透 | 背景跟随滚动 | 蒙层容器 `touch-action: none` + `overscroll-behavior: contain`，不锁 body（避免 fixed 跳位） |
| 浏览器缩放 150% / 高 DPI | 高亮偏移 | 全程用 `getBoundingClientRect()` 的 CSS 像素，不写死 px 偏移 |
| 降低动态效果偏好 | 位移动画眩晕 | `@media (prefers-reduced-motion: reduce)` 仅保留 120ms 淡入 |
| 多标签页同时游戏 | 状态互相覆盖 | 低优先级；写入前比较 `updatedAt`，较旧的不覆盖较新 |

---

## 10. 技术落地方案

### 10.1 新增文件

```text
src/config/guide.ts                    # 步骤定义（唯一事实来源）
src/composables/useGuide.ts            # 单例状态机 + 持久化 + 路由编排
src/components/guide/GuideOverlay.vue  # 蒙层、高亮洞、命中层、气泡、键盘
src/types/guide.ts                     # GuideStep / GuideRecord 类型（也可并入 config）
```

### 10.2 步骤定义（建议 schema）

```ts
export interface GuideStep {
  id: string
  /** 需要停留的路由（按 pathname 匹配，query 由 prepare 负责） */
  route?: string
  /** 目标选择器；缺省表示居中卡片 */
  target?: string
  /** 移动端替代目标 */
  mobileTarget?: string
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'dock' | 'center'
  /** 高亮内边距，默认 8 */
  padding?: number
  /** 高亮圆角，默认 12 */
  radius?: number
  /** 是否允许点击高亮区，默认 true；居中卡片为 false */
  interactive?: boolean
  titleKey: string
  contentKey: string
  /** 进入该步前的准备（展开侧栏、切页签） */
  prepare?: () => void | Promise<void>
  /** 返回 false 时跳过该步 */
  skipIf?: () => boolean
}
```

步骤数组 `GUIDE_STEPS` 与 §2 表格一一对应，文案只放 i18n key，不写死中文。

### 10.3 蒙层与点击穿透实现

三层结构：

1. **视觉蒙层（z-95，`pointer-events: none`）**
   全屏 `<svg>` + `<mask>`：白色底、黑色圆角矩形挖洞，填充 `rgba(0,0,0,.62)`。负责“压暗 + 圆角洞口”，不接收事件。
2. **命中层（z-95，透明）**
   洞口四周四块 `position: fixed` 的透明 `div`（上/下/左/右），只有它们拦截点击；洞口区域没有任何元素，点击直接落到游戏控件上。
3. **高亮描边 + 气泡（z-96 / z-97）**
   描边 `pointer-events: none`（`2px` 主色 + 外发光，`transition: all .2s`）；气泡宽度 `min(340px, calc(100vw - 24px))`，是唯一可交互的卡片。

居中步骤（无目标）：视觉蒙层改为整屏不挖洞，命中层改为单块全屏 div，拦截所有操作。

层级关系（与现有代码对齐）：内容 < 浮窗 `z-50` < 工厂 tooltip `z-80` < 右键菜单 `z-90` < **引导 95/96/97** < HintToast `z-100` < Sonner。

气泡定位：优先 `placement` 指定方向 → 空间不足自动翻转 → 仍不足则夹紧到视口内（边距 12px）；`dock` 固定在底部居中（`bottom: 24px`）。

### 10.4 锚点与入口补齐清单

| 文件 | 位置 | 改动 |
| --- | --- | --- |
| `src/App.vue` | 第 238 行右下角固定容器 | 新增 `data-tutorial="floating-tools"` |
| `src/App.vue` | `SidebarFooter` 内、夜间模式按钮上方 | 新增「新手引导 / 继续引导」菜单项（`CircleHelp`） |
| `src/views/OverviewView.vue` | 第 59 行「当前目标」`<Card>` | 新增 `data-tutorial="overview-quest"` |
| `src/views/BaseView.vue` | 第 4 行六段式 `tablist` 容器 | 新增 `data-tutorial="base-tabs"` |
| `src/views/FactoryView.vue` | 第 109 行画布容器 | 新增 `data-tutorial="factory-canvas"` |
| `src/views/FactoryView.vue` | 第 34 行工具栏（备用） | 新增 `data-tutorial="factory-toolbar"` |
| `src/views/FactoryView.vue` | 第 192–199 行空画布提示 | 追加「第一次来？看一遍新手引导」文字链（P1） |
| `src/views/SettingsView.vue` | 第 273–301 行帮助卡片 | 新增「新手引导 / 重新观看」一行 |
| `src/composables/useHints.ts` | `checkForHint` 开头 | 引导进行中直接 return |
| `src/locales/zh-CN.ts` | 新增 `guide` 命名空间 | 见 §10.6 |

已有可直接使用：`navigation`（App.vue:153）、`mobile-menu`（App.vue:234 / FactoryPageHeader.vue:5 / OverviewView.vue:6 / SettingsView.vue:4）、`planet-selector`（App.vue:34，本期不用，留给进阶导览）。

### 10.5 与现有系统的协作

- **弱提示互斥**：`useGuide` 暴露 `isGuideRunning`；`useHints.checkForHint` 首行判断后直接返回。引导完成/跳过时，把 `overview_intro`、`base_intro` 写入 `dismissedHints`（它们与引导内容重复），`galaxy_intro`、`settings_intro` 保留。
- **路由**：`useGuide` 用 `router.push` 驱动跨页步骤，等待 `router.isReady()` + `nextTick` + 双 `requestAnimationFrame` 后再测量目标。
- **浮窗**：监听 `useFloatingPanel().activeId`，非空即挂起。
- **游戏循环**：引导不暂停 `App.vue` 的 tick，不写任何 store 业务字段，纯展示层。
- **联机**：不发送任何命令；`player.id` 变化时结束当前引导并按新账号重判。
- **KeepAlive**：`BaseView` 的页签组件被缓存，返回时目标仍在；`onActivated` 时重测一次 rect 即可。

### 10.6 文案 key（`locales/zh-CN.ts`）

```ts
guide: {
  progress: '第 {current} 步 / 共 {total} 步',
  next: '下一步',
  prev: '上一步',
  skip: '跳过引导',
  complete: '完成',
  start: '开始导览',
  resume: '继续新手引导',
  sidebarEntry: '新手引导',
  sidebarResume: '继续引导',
  welcome: { title: '欢迎，工程师', content: '…' },
  quest: { title: '任务指挥台', content: '…', tip: '可以直接点开看看；看完点「下一步」继续。' },
  nav: { title: '四个常驻入口', content: '…', mobileTitle: '菜单在左上角', mobileContent: '…' },
  baseTabs: { title: '基地的六个功能区', content: '…' },
  canvas: { title: '36×36 生产区', content: '…', tip: '第一座建议建「矿井」…' },
  tools: { title: '右下角的常驻工具', content: '…' },
  finish: { title: '可以开工了', content: '…', primary: '去建第一座矿井' },
  toast: { skipped: '已跳过新手引导，可在侧栏或设置中重新观看', completed: '新手引导已完成' },
  settings: { title: '新手引导', desc: '重新播放聚焦式新手引导，约 1 分钟', replay: '重新观看' }
}
```

> 不复用 `tutorial.*` 旧命名空间；`hints.*` 保持原样。

### 10.7 开发调试

```ts
// useGuide.ts，仅开发环境
if (import.meta.env.DEV) {
  ;(window as any).__guide = { start: () => startGuide({ force: true }), reset: resetGuide, state }
}
```

控制台 `__guide.start()` 可随时重播，`__guide.reset()` 清空当前账号记录。

---

## 11. 验收与测试

### 11.1 功能清单（逐项手动验收）

1. 无痕窗口 → 同意隐私 → 进入 `/overview` → 800ms 后出现欢迎卡。
2. 依次点「下一步」：第 4 步自动跳到 `/base?tab=factory`，页签高亮正确。
3. 第 2 步直接点击「领取奖励」/「去科技」：按钮真实生效，页面跳转后引导挂起并出现继续胶囊。
4. 第 5 步双击空格打开建筑库：弹窗出现，引导挂起；关闭弹窗 300ms 后回到同一步。
5. 第 6 步点击「进度」：浮窗打开，引导挂起；关闭后恢复。
6. 第 3 步在宽度 <768px 时改高亮左上角菜单按钮，文案切换为移动版。
7. 中途 `Esc` → 关闭并记 `skipped`；刷新 → 不再弹出。
8. 第 4 步刷新 → 1.2s 后从第 4 步恢复。
9. 走完第 7 步 → 不再自动弹出；`overview_intro` / `base_intro` 不再出现。
10. 侧栏「新手引导」（夜间模式上方）与设置页「重新观看」均可从第 1 步重播，游戏进度不受影响。
11. 桌面端侧栏收起时启动 → 第 3 步自动展开侧栏并正确高亮。
12. 同一浏览器切换联机账号：未见过的账号触发，已完成的账号不触发。
13. 清空站点数据 → 重新进入再次触发。

### 11.2 兼容与可访问性

- Chrome / Edge / Safari（桌面 + iOS）/ Android Chrome 各走一遍主流程。
- 浏览器缩放 80% / 100% / 150%，高亮不偏移。
- 键盘：`Enter` 前进、`Esc` 跳过；高亮步骤 Tab 可到真实控件，居中步骤焦点限制在卡片内。
- 读屏可播报“第 N 步，共 7 步”；居中步骤 `aria-modal="true"`，高亮步骤 `aria-modal="false"`。
- 开启「减少动态效果」后无位移/缩放动画。

### 11.3 命令

```bash
pnpm run typecheck     # 类型检查（新增类型、步骤定义）
pnpm run check:i18n    # 校验 i18n key 完整
pnpm run build         # 构建
pnpm run smoke         # 现有冒烟，确认未破坏主流程
```

> 本轮为方案设计，以上命令在实现阶段执行；当前仅完成代码走查与锚点核对。

---

## 12. 实施分期

| 阶段 | 内容 | 预估 |
| --- | --- | --- |
| P0 | `useGuide` 状态机 + `GuideOverlay` + 7 步主线 + 5 个锚点 + 点击穿透 + 侧栏/设置重播 | 1.5–2 天 |
| P1 | 移动端适配打磨、断点恢复胶囊、弱提示互斥、空画布入口 | 0.5–1 天 |
| P2 | 进阶导览：科技树（首次进入 `/base?tab=tech`）、市场、星系（各 2–3 步，独立 `data-tutorial` 锚点） | 按需 |

---

## 13. 已确认的产品决策

1. **高亮区允许操作，但仅「下一步」推进**：采用点击穿透方案；点击高亮区只执行游戏原本行为，弹窗/浮窗打开时自动挂起，步骤不会自动前进。
2. **按账号本地标记**：`factorio-guide-v1:<accountId>`；只要该账号在本浏览器没有记录就触发，清空站点数据会重看，可跳过，侧栏与设置均提供重播入口。
3. **重播入口位置**：侧栏底部、日间模式切换按钮上方；设置页保留同一入口。
