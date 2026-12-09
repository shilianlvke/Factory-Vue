# StarPage 登录系统原型（Three.js）

> 状态：**可审核原型**，尚未接入 `src/` 业务代码。分支 `StartPageDev`。

这是一个单文件 HTML 原型，用来验证「初始登录页 → 完整登录系统 → 指挥中心 → 宇宙选择 → 业务预览」这条链路的视觉与交互，不涉及真实账号、网络请求与游戏逻辑。

## 目录

```
prototype/startpage/
├── index.html          # 单文件原型：全部 HTML / CSS / JS、Three.js 引擎与五个场景
├── assets/planets/     # 17 张星球图 + 2 张恒星图（复制自 src/assets/planets/）
└── README.md
```

## 如何预览

直接双击 `index.html` 用浏览器打开即可（`file://` 也可用）。

- 需要联网：Three.js 与字体走 jsDelivr CDN（`three@0.180.0`、Orbitron、JetBrains Mono）。
- 建议窗口宽度 ≥ 1280px，原型按桌面端 16:9 设计。
- 若想用本地服务器：在 `prototype/startpage/` 下执行 `npx serve .` 后访问提示的地址。

## 场景流

| # | 场景 | 说明 |
|---|---|---|
| 01 | 品牌首屏 | 品牌、Logo、`开始探索`、悬浮备案页脚（占位） |
| 02 | 登录 / 注册 | 四步注册（身份校验 → 个人档案与头像 → 母星定位 → 确认写入）/ 登录 |
| 03 | 指挥中心（预热） | 单人游戏、联机游戏、单机存档管理、系统设置、退出登录 + 指挥官档案 |
| 04 | 选择宇宙 | 把服务器定义为「宇宙」，`ORIGIN` 内置服务器宇宙可用，另两个为锁定 / 维护态 |
| 05 | 业务预览 | 母星、资源、产线、科技、舰队、航行日志的占位版业务页 |

- 切换统一由相机在一条 Catmull-Rom 路径上插值完成（位置 / 朝向 / FOV 同步），背景星空随视角连续过渡。
- 单人游戏、联机接入都会播放一次空间穿梭（跃迁门 + 拉丝 + 闪光）再进入业务预览。
- 随机星空事件：彗星、陨石突脸、黑洞光线收缩、飞船跃迁、恒星耀斑，按设置频率自动触发，也可手动触发。

## 调试参数

| 参数 | 作用 |
|---|---|
| `?scene=brand\|auth\|hub\|universe\|preview` | 直接跳到指定场景（`auth` 会落在「母星定位」步骤） |
| `?event=comet\|meteor\|blackhole\|ship\|flare` | 进场约 1.4s 后强制触发一次星空事件 |
| `?static=1` | 关闭过渡与入场动画，用于截图 / 评审 |

控制台可用 `window.startpagePrototype = { go, state, engine, spawnRandomEvent, playWarp, applyPlanetLook }` 手动驱动。

## 视觉与实现要点

- 单一 3D 世界：英雄星球、空间站、跃迁门、远景预览行星与小行星带，五个相机锚点在同一世界里移动，因此背景天然连续。
- 星球不是贴图，而是用 GLSL（fbm 噪声 + 条带 + 极冠 + 受光）程序化生成；选中某张星球素材时把该素材的主色灌进 shader，同时替换 2D 缩略图，做到「参考素材但不贴图」。
- 后处理链：RenderPass → UnrealBloomPass → OutputPass → 自定义 ShaderPass（暗角、颗粒、色差、黑洞径向收缩、闪光）。
- UI 全部手写，未使用任何组件库；面板斜切角、扫描线、角标、范围指示器都是 CSS 绘制。

## 待办与占位

- 备案信息为**占位**：`蜀ICP备2026000000号-1`、`川公网安备 51010000000000号`，正式上线必须替换为真实信息。
- 账号体系、头像上传、星球数据目前只落在 `localStorage` 与前端常量里，接入后端时需替换 `finishAuth()`、`fillCommander()`、`renderUniverses()` 的数据来源。
- 星球图直接引用 `assets/planets/*.webp`；合并进 `src/` 后应改回 `src/assets/planets/`（或 Vite 的 `new URL(..., import.meta.url)` 方式）。
- 窄屏（< 1024px）尚未做完整适配，原型以桌面端为准。