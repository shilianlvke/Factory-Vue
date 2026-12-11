# ARRIVAL PROTOCOL · 抵达协议

`FACTORIO VUE TS` 登录系统的独立重构原型。没有复用 `prototype/startpage`、`prototype/flipside-login`、`prototype/starforge-login` 的代码，而是新建一个“单一真实 3D 世界 + 五个相机锚点”的可审核版本。

产物是根目录的 **`index.html`**：单文件、自包含、可离线双击打开。

---

## 1. 打开方式

- 直接双击 `index.html`，`file://` 协议即可运行，不需要 dev server。
- 推荐 Chrome / Edge 110+ 或 Safari 16+，需要 WebGL2。
- Three.js r180、Archivo / JetBrains Mono 字体、Logo、CSS 与 JS 全部内联，无外部网络请求；当前构建约 1.6 MB。
- 首次打开会写入演示档案，但不会自动登录。演示账号：
  - 呼号：`ARCLIGHT`
  - 通行密钥：`arrival`
  - 也可以直接点登录页底部的“使用演示档案 · 弧光”。
- 需要清空账号、会话与存档时，访问 `index.html?reset=1`，或在“设置 → 清空本地档案”。

---

## 2. 场景流

1. **第一印象页 `brand`**
   - 只保留品牌、Logo、主标语、`开始探索` 与悬浮页脚备案信息。
   - 行星、环带、卫星、星门全部是 Three.js 实时对象；相机有鼠标视差与缓慢漂浮。
2. **认证 `auth`**
   - 新用户：4 步注册。
     1. 身份凭证：呼号、邮箱、通行密钥、本地条款。
     2. 指挥官档案：头像（6 枚程序化徽记或本地图片上传）、显示名、个人简介、阵营。
     3. 母星系：3 个星系、每个 3 个子星系、4 条初始轨道、8 种初始星球类型，以及“随机生成”。
     4. 核对与建立：护照卡、档案摘要、三项写入清单。
   - 已有账号：登录、保持会话、演示档案快速入口、忘记密钥提示、错误校验。
   - 头像上传会在本地裁切并压缩为 192×192 JPEG，不上传服务器。
3. **指挥甲板 `hub`**
   - 指挥官档案、军衔进度、本地统计、母星摘要。
   - 单人游戏、联机游戏、单机存档管理、设置、退出登录。
   - 宽屏右侧事件流；窄屏自动隐藏，避免压住操作区。
4. **联机宇宙 `universe`**
   - 服务器被定义为“宇宙”：起源 `ORIGIN-01`（内置可用）、星环 `NEXUS-02`（锁定）、回声 `ECHO-03`（维护）。
   - 展示地址、协议、在线人数、延迟、周期；选中后“跃迁至该宇宙”。
5. **业务预览 `preview`**
   - 单人跃迁或联机选择后，播放一次空间穿梭（充能 → 光隧道 → 白闪）再进入。
   - 页面是业务信息架构预览：顶栏、左侧导航、KPI、生产线、电力曲线、任务队列、母星卡与原型说明；不实现真实生产/物流系统。
   - 可返回指挥甲板。

场景切换由相机沿锚点之间的贝塞尔曲线移动完成，朝向使用 slerp，FOV 有轻微呼吸；星空、星云、尘埃与随机事件在同一个世界中连续存在，因此背景会随视角自然过渡，而不是淡入淡出两张图。

---

## 3. 视觉与技术要点

- **统一世界**：一个场景、五个相机锚点（`brand / auth / hub / universe / preview`），所有可见物体常驻世界，通过 `world.setScene()` 控制显隐，避免跨场景穿帮。
- **后处理**：HDR HalfFloat 渲染目标、四级亮度阈值 + 5-tap 双向高斯 Bloom、ACES 色调映射、曝光、色差、暗角、胶片颗粒、anamorphic 横纹；跃迁时叠加极坐标星线与白闪。
- **程序化星球**：无贴图，GLSL value-noise fbm + 域扭曲生成大陆、海陆、冰盖、海岸浅水、海洋高光、夜面城市灯、大气边缘散射、独立云层与环带。8 种类型对应不同 shader 模式（类地、气态带纹、冰封裂纹、熔火裂缝、晶体棱面、遗迹网格等）。
- **随机星空事件**：彗星、流星雨、恒星耀斑、未知信号、漂流残骸、星蚀、迁徙舰群、深空极光，共 8 类。按 `frequent / standard / rare / off` 调度，首次事件约 16 秒；事件同时生成 toast 叙事。
- **声音**：WebAudio 程序化环境低鸣与 click / hover / open / success / error / warp，不依赖音频文件。
- **数据**：`localStorage` 键 `fv.arrival.v1`，包含账号、会话、按账号隔离的存档、设置与统计。密码使用 SubtleCrypto SHA-256 + salt；`file://` 下若 SubtleCrypto 不可用则回退 FNV。**这只是原型级本地校验，不是生产认证方案。**

---

## 4. 调试参数

可以在 URL 上追加参数，便于逐场审核：

| 参数 | 说明 |
| --- | --- |
| `?scene=brand\|auth\|hub\|universe\|preview` | 直接落到指定场景 |
| `?step=0..3` | 注册步骤 |
| `?mode=login` | 直接打开登录页 |
| `?event=comet\|meteor\|flare\|signal\|derelict\|eclipse\|swarm\|aurora` | 2.2 秒后强制触发一次星空事件 |
| `?static=1` | 关闭相机漂浮与入场运镜，适合截图 |
| `?quality=ultra\|high\|balanced\|saver` | 覆盖画质档 |
| `?reset=1` | 清空 `fv.arrival.v1` 后重新加载 |

示例：

```text
index.html?scene=auth&step=2&static=1
index.html?scene=universe&event=swarm&static=1
index.html?scene=preview&quality=balanced
```

---

## 5. 目录与构建

```text
prototype/arrival-protocol/
├─ index.html                 # 构建产物，唯一交付物
├─ build.mjs                  # esbuild 打包 / CSS 串联 / 字体与 Logo 内联
├─ assets/fonts/              # Archivo、JetBrains Mono 可变字体
└─ src/
   ├─ index.html              # 页面骨架
   ├─ styles/                 # base / components / scenes
   └─ js/
      ├─ main.js
      ├─ data.js              # 世界观、星球、星系、轨道、阵营、宇宙、事件文案
      ├─ state.js             # localStorage、账号、会话、存档、设置
      ├─ audio.js
      ├─ engine/              # world / director / background / planets / props / post / events
      └─ ui/                  # brand / auth / hub / universe / preview / overlays / components
```

重新构建（需要仓库内已安装依赖）：

```powershell
cd D:\PyPRG\Factory-Vue\prototype\arrival-protocol
node build.mjs
```

`build.mjs` 会从仓库的 pnpm 虚拟目录加载 esbuild（`../../node_modules/.pnpm/node_modules/esbuild/lib/main.js`），并把 `public/Logo.svg` 注入为 data URI。只复制 `index.html` 也可以独立运行，但单独复制源码目录无法重新构建。

---

## 6. 原型边界

- `preview` 是业务信息架构预览，KPI、产线、电力、任务数据为静态演示，不接入真实游戏逻辑。
- 联机只实现“宇宙选择 → 跃迁 → 预览”的前端流程；`wss://` 地址是占位，不建立真实连接。
- 只有 `ORIGIN-01` 标记为可用；`NEXUS-02` 需要邀请函，`ECHO-03` 处于维护中，均不可跃迁。
- 单机存档与账号都保存在当前浏览器；换浏览器、清站点数据或使用隐私模式会丢失。
- 面向桌面优先设计：1600×900、1920×1080、1366×768、1280×800、1280×720、1024×768 已做布局回归；≤860px 进入单列滚动布局，未按手机触控专门优化。
- 1280×720 的档案页会隐藏自动档案编号与阵营短描述，保留显示名称、简介、阵营名称与加成，确保四步注册的所有必填决策完整落在面板内；1280×800 及以上仍显示完整字段。
- 认证面板在窄屏采用面板内滚动，页脚固定在面板底部，不会覆盖表单内容。
- **备案信息是占位符**：`蜀ICP备2026000000号-1`、`川公网安备 51010000000000号`，公开部署前必须替换为真实备案号。
- 版本号 `BUILD 0.9.4` 为原型标识，不代表生产版本。

---

## 7. 建议验收路径

1. 打开 `index.html`，点击“开始探索”，走完 4 步注册；在步骤 3 点“随机生成”，确认星系、轨道、星球与右侧详情同步变化。
2. 在步骤 4 点击“建立档案”，确认进入指挥甲板并出现“ARRIVAL CONFIRMED”提示。
3. 点击“单人游戏”，观察跃迁 HUD、光隧道与白闪，确认进入预览页；点击“返回指挥甲板”。
4. 点击“联机游戏”，确认三个宇宙的可用/锁定/维护状态；选择 `ORIGIN-01` 并跃迁到预览页，标题应显示“宇宙名 · 共享星区”。
5. 回到指挥甲板，打开“单机存档管理”与“设置”，确认 3 份演示存档、画质/事件/动效/音效开关可用。
6. 退出登录，回到登录页，用 `ARCLIGHT / arrival` 或“使用演示档案”重新进入。
