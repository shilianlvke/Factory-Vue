# 图标投放说明

工厂图标支持混合格式：**png / svg / webp / jpg / jpeg / avif / gif**。同一 id 有多个格式时，按上面的顺序取第一个。

> **素材说明**：本目录图标为 Factory Vue TS 项目定制素材，不含 **Factorio** 官方美术、图标或标识文件。生成与整理时已避免复刻任何现有游戏图标、商标与受保护元素；相关名称仅用于描述玩法参考。
>
> 当前 120 个 PNG 已统一为 **256×256、1:1、透明背景**，并已清除生成工具写入的 `AIGC` 元数据。如对素材有异议，请通过仓库 Issue 联系维护者处理。

建议：

- 位图统一为 **256×256**，1:1 画布，透明背景，不要带文字、边框或背景板；
- 新增图标请沿用现有风格：等距 3D、手绘厚涂、工业科幻、钢灰/黄铜/琥珀/青蓝点缀；
- 文件名必须严格使用下表文件名（首字母大写、下划线分词）。

## 1. 应用图标（放在 `public/` 根目录）

当前仓库使用 `Logo.svg`。如需更稳定的浏览器与系统安装器识别，建议补充以下 PNG：

| 文件名 | 尺寸 | 用途 |
|---|---|---|
| `Logo.png` | 512×512 | 侧边栏、首页 Logo |
| `Logo_192.png` | 192×192 | favicon、apple-touch-icon、PWA 小图标 |
| `Logo_512.png` | 512×512 | PWA 安装图标 |
| `Logo.svg` | 任意 | 可选；UI 和 favicon 会在 PNG 缺失时回退到它 |

## 2. 工厂图标（放在 `public/icons/factory/`）

- 位图尺寸：**256×256**
- 文件名必须与下表 id **完全一致**（区分大小写），扩展名可用 png/svg/webp/jpg/jpeg/avif/gif
- 缺失的文件会回退到 `Placeholder.png`；Placeholder 也支持上述混合格式
- 仍兼容旧的 camelCase 文件名（如 `ironOre.png`），但新文件统一使用上表命名
- 同一个 id 不要同时放多种格式，避免不确定的优先级

### 材料（63）

| 文件名 | 中文名 | | 文件名 | 中文名 |
|---|---|---|---|---|
| `Iron_ore.png` | 铁矿石 | | `Copper_ore.png` | 铜矿石 |
| `Coal.png` | 煤 | | `Stone.png` | 石矿 |
| `Crude_oil.png` | 原油 | | `Water.png` | 水 |
| `Iron_plate.png` | 铁板 | | `Copper_plate.png` | 铜板 |
| `Steel.png` | 钢材 | | `Stone_brick.png` | 石砖 |
| `Solid_fuel.png` | 固体燃料 | | `Iron_gear.png` | 铁齿轮 |
| `Copper_cable.png` | 铜线 | | `Circuit.png` | 电路板 |
| `Pipe.png` | 管道 | | `Iron_stick.png` | 铁棍 |
| `Petroleum_gas.png` | 石油气 | | `Heavy_oil.png` | 重油 |
| `Light_oil.png` | 轻油 | | `Plastic.png` | 塑料 |
| `Sulfur.png` | 硫磺 | | `Sulfuric_acid.png` | 硫酸 |
| `Advanced_circuit.png` | 高级电路 | | `Processing_unit.png` | 处理单元 |
| `Engine_unit.png` | 引擎单元 | | `Electric_engine.png` | 电引擎单元 |
| `Battery.png` | 电池 | | `Explosives.png` | 爆炸物 |
| `Lubricant.png` | 润滑油 | | `Speed_module.png` | 速度模块 |
| `Productivity_module.png` | 产能模块 | | `Efficiency_module.png` | 效率模块 |
| `Low_density_structure.png` | 低密度结构 | | `Rocket_fuel.png` | 火箭燃料 |
| `Rocket_control_unit.png` | 火箭控制单元 | | `Rocket_part.png` | 火箭部件 |
| `Solar_panel.png` | 太阳能板 | | `Accumulator.png` | 蓄电器 |
| `Nuclear_fuel_cell.png` | 核燃料棒 | | `Depleted_nuclear_fuel_cell.png` | 乏核燃料棒 |
| `Uranium_ore.png` | 铀矿石 | | `Uranium238.png` | 铀-238 |
| `Uranium235.png` | 铀-235 | | `Automation_pack.png` | 自动化包 |
| `Logistic_pack.png` | 物流包 | | `Chemical_pack.png` | 化工包 |
| `Military_pack.png` | 军事包 | | `Production_pack.png` | 生产包 |
| `Utility_pack.png` | 效能包 | | `Magazine.png` | 机枪弹匣 |
| `Piercing_magazine.png` | 穿甲弹匣 | | `Artillery_shell.png` | 炮弹 |
| `Wall_segment.png` | 城墙段 | | `Hull_frame.png` | 舰体框架 |
| `Thruster_assembly.png` | 推进器组件 | | `Weapon_assembly.png` | 武器组件 |
| `Shield_assembly.png` | 护盾组件 | | `Rust_alloy.png` | 锈蚀合金 |
| `Neural_cord.png` | 神经索 | | `Damaged_blueprint.png` | 破损蓝图 |
| `Cycle_shard.png` | 循环残片 | | `Rust_core.png` | 锈群核心 |
| `Rust_wreck.png` | 锈群残骸 | | | |

### 建筑（23）

| 文件名 | 中文名 | | 文件名 | 中文名 |
|---|---|---|---|---|
| `Mine.png` | 矿井 | | `Water_pump.png` | 抽水站 |
| `Oil_well.png` | 油井 | | `Stone_furnace.png` | 石炉 |
| `Electric_furnace.png` | 电炉 | | `Assembler.png` | 装配机 |
| `Chemical_plant.png` | 化工厂 | | `Oil_refinery.png` | 炼油厂 |
| `Centrifuge.png` | 离心机 | | `Salvager.png` | 拆解机 |
| `Boiler.png` | 火力发电厂 | | `Solar_array.png` | 太阳能阵列 |
| `Accumulator_bank.png` | 蓄电阵列 | | `Nuclear_reactor.png` | 核反应堆 |
| `Lab.png` | 实验室 | | `Turret.png` | 炮塔 |
| `Wall.png` | 城墙 | | `Radar.png` | 雷达 |
| `Warehouse.png` | 仓库 | | `Logistics_tower.png` | 物流塔 |
| `Rocket_silo.png` | 火箭发射井 | | `Vent_valve.png` | 排空阀 |
| `Fluid_tank.png` | 流体储罐 | | | |

### 电力机械（2）

| 文件名 | 中文名 |
|---|---|
| `Steam_engine.png` | 蒸汽机 |
| `Steam_turbine.png` | 汽轮机 |

### 配方 / 工艺（3）

| 文件名 | 中文名 |
|---|---|
| `Uranium_processing.png` | 铀处理 |
| `Kovarex_enrichment_process.png` | 铀增殖处理 |
| `Nuclear_fuel_reprocessing.png` | 乏燃料后处理 |

### 装备（5）

| 文件名 | 中文名 |
|---|---|
| `Portable_solar_panel.png` | 太阳能板（个人） |
| `Personal_battery.png` | 电池（个人） |
| `Exoskeleton.png` | 外骨骼 |
| `Personal_robot.png` | 个人机器人 |
| `Portable_fission_reactor.png` | 便携核反应堆 |

### 工程服等级（3）

| 文件名 | 中文名 |
|---|---|
| `Basic_suit.png` | 基础工程服 |
| `Reinforced_suit.png` | 强化工程服 |
| `Modular_suit.png` | 模块化工程服 |

### 载荷（5）

| 文件名 | 中文名 |
|---|---|
| `Seed_pod.png` | 种子舱 |
| `Data_core.png` | 数据核心 |
| `Industrial_seed.png` | 工业种子 |
| `Cargo_pod.png` | 物资舱 |
| `Star_chart.png` | 星图阵列 |

### 占位（1）

| 文件名 | 中文名 |
|---|---|
| `Placeholder.png` | 未知物品占位图标 |

### 预置（15）

以下文件已投放并登记在 `src/content/packs/core/assets.json`，但尚未在 `items.json` 中定义对应内容，暂不参与内容校验。接入内容后请同步更新上表分组与本说明。

| 分组 | 文件 |
|---|---|
| 科技包（6） | `Agricultural_pack.png`、`Cryogenic_pack.png`、`Electromagnetic_pack.png`、`Metallurgic_pack.png`、`Promethium_pack.png`、`Space_pack.png` |
| 模块等级（9） | `Quality_module.png`、`Quality_module_lv2.png`、`Quality_module_lv3.png`、`Speed_module_lv2.png`、`Speed_module_lv3.png`、`Efficiency_module_lv2.png`、`Efficiency_module_lv3.png`、`Productivity_module_lv2.png`、`Productivity_module_lv3.png` |

### 命名与回退

- 所有 id 均已有对应图标，不再借用其他游戏的原素材文件名；
- 缺失或加载失败时，`FactoryIcon` 会按 `ICON_EXTENSIONS` 顺序回退到 `Placeholder`；
- 文件名转换规则见 `src/config/factory/icons.ts` 的 `iconFileName()`。

## 3. 校验

把所有文件放到对应目录后执行：

```bash
CHECK_ICON_FILES=1 pnpm run smoke:factory
```

会检查 63 个材料图标、23 个建筑图标与 2 个电力机械图标是否齐全。
