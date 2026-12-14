# 星球素材

本目录包含项目原创生成的行星/卫星视觉，以及 5 个恒星视觉。所有文件均为 512×512 WebP，用于星系页与登录页的星球视觉。

## 许可与来源

- **行星与卫星（31 个）**：全部为项目原创生成，使用与仓库一致的 CC BY-NC 4.0；不含第三方星球像素、商标或水印。
- **恒星**：`star-azure`、`star-gold` 来自 `space/starmap icons` 的 MIT 素材；`star-red`、`star-white`、`star-green` 为项目原创生成。
- 原 17 个 MIT 行星/卫星素材和后续采用的 3 个 MIT 素材已于 2026-12-14 全部替换为原创生成；视觉 ID 保持不变，`verdant-home` 的旧文件 `homeworld-verdant.webp` 已统一为同名 `verdant-home.webp`，已有 `visualId` 无需迁移。

## 行星视觉（25 个，全部原创）

`amber-dunes`、`ember-rift`、`moss-marsh`、`verdant-crystal`、`abyss-ore`、`harvest-field`、`violet-basin`、`glacier-deep`、`verdant-home`、`ash-quarry`、`aurora-core`、`rust-canyon`、`storm-gas`、`void-tide`、`pale-freeze`、`ringed-relic`、`tellus-verdant`、`frozeta-crater`、`frozeta-ocean`、`barren-planet`、`ringed-warm`、`tidal-locked`、`high-gravity`、`low-gravity`、`ancient-world`

## 卫星专用视觉（6 个，全部原创）

`silver-moon`（岩石）、`metal-moon`（金属）、`volcanic-moon`（火山）、`toxic-moon`（毒气）、`carbon-moon`（碳质）、`ancient-moon`（遗迹）

冰质与冰下海洋卫星分别复用行星视觉 `frozeta-crater`、`frozeta-ocean`，两者同时作为冰封行星变体。

## 恒星视觉

| 仓库文件 | 用途 | 来源 | 许可 |
| --- | --- | --- | --- |
| `star-gold.webp` | 黄色恒星 | `proliferation (MIT) - graphics - space - star-starmap.png` | MIT |
| `star-azure.webp` | 蓝色恒星 | `planet_prismaris (MIT) - graphics - icons - space - prismaris-star-starmap.png` | MIT |
| `star-red.webp` | 红矮星 | 项目原创生成 | CC BY-NC 4.0 |
| `star-white.webp` | 白矮星 | 项目原创生成 | CC BY-NC 4.0 |
| `star-green.webp` | 绿星 | 项目原创生成 | CC BY-NC 4.0 |

恒星 MIT 素材来源模组：[`proliferation`](https://mods.factorio.com/mod/proliferation)、[`planet_prismaris`](https://mods.factorio.com/mod/planet_prismaris)；版权归各模组作者。

## 重复与解码检查

2026-12-14 对全目录做了 16×16 灰度降采样两两比对，并逐张试解码：

- 无解码失败。
- 无平均差小于 8 的重复对；当前最小一对为 `abyss-ore` 与 `ancient-moon`（10.08），前者是深海行星、后者是紫色遗迹卫星，结构不同。
- `pale-freeze` 原与 `frozeta-ocean` 是同一张白色冰球，现已重绘为灰青色开裂冰盖冻土行星；`ancient-world` 首版与 `ancient-moon` 同为发光回路球体，现已重绘为沙尘拱环废墟。

## 排除项

- `_Factorio Space-Age (Wube) - icons - starmap-solar-system-edge.png` 不适合作为行星或卫星视觉，已剔除。
- Wube 官方 `_factorio` 与 `_Factorio Space-Age` 素材不纳入本项目。
- `lignumis-assets`、`planetaris-arig`、`planetaris-hyarion` 等 GPLv3 素材不纳入本项目，避免与项目现有 CC BY-NC 4.0 分发方式混用。
