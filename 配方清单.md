# 配方清单

> 共 67 条；数据源：`src/content/packs/core/recipes.json`（运行时经 `ContentIndex` 编译）

## 冶炼（4）

| ID | 名称 | 输入 | 产出 | 时间 | 功率 | 制作站 | 解锁 |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| `ironPlate` | 铁板 | 铁矿石×1 | 铁板×1 | 3.2s | 90kW | 石炉 / 电炉 | 默认 |
| `copperPlate` | 铜板 | 铜矿石×1 | 铜板×1 | 3.2s | 90kW | 石炉 / 电炉 | 默认 |
| `steel` | 钢材 | 铁板×5 | 钢材×1 | 16s | 180kW | 石炉 / 电炉 | 钢材冶炼（`steelSmelting`） |
| `stoneBrick` | 石砖 | 石矿×2 | 石砖×1 | 3.2s | 90kW | 石炉 / 电炉 | 默认 |

## 制造（23）

| ID | 名称 | 输入 | 产出 | 时间 | 功率 | 制作站 | 解锁 |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| `ironGear` | 铁齿轮 | 铁板×2 | 铁齿轮×1 | 0.5s | 75kW | 装配机 | 默认 |
| `copperCable` | 铜线 | 铜板×1 | 铜线×2 | 0.5s | 75kW | 装配机 | 默认 |
| `circuit` | 电路板 | 铁板×1 + 铜线×3 | 电路板×1 | 0.5s | 75kW | 装配机 | 装配技术（`assembly`） |
| `pipe` | 管道 | 铁板×1 | 管道×1 | 0.5s | 75kW | 装配机 | 机械传动（`mechanics`） |
| `ironStick` | 铁棍 | 铁板×1 | 铁棍×2 | 0.5s | 75kW | 装配机 | 机械传动（`mechanics`） |
| `advancedCircuit` | 高级电路 | 电路板×2 + 塑料×2 + 铜线×4 | 高级电路×2 | 6s | 150kW | 装配机 | 高级电路（`advancedCircuit`） |
| `processingUnit` | 处理单元 | 电路板×12 + 高级电路×2 + 硫酸×3 | 处理单元×1 | 10s | 210kW | 装配机 | 处理单元（`processingUnit`） |
| `engineUnit` | 引擎单元 | 钢材×1 + 铁齿轮×1 + 管道×2 | 引擎单元×1 | 10s | 150kW | 装配机 | 引擎工程（`engineEngineering`） |
| `electricEngine` | 电引擎单元 | 引擎单元×1 + 高级电路×2 + 润滑油×15 | 电引擎单元×1 | 10s | 150kW | 装配机 | 电引擎（`electricEngine`） |
| `lowDensityStructure` | 低密度结构 | 铜板×20 + 钢材×5 + 塑料×2 | 低密度结构×1 | 15s | 210kW | 装配机 | 精密制造（`precision`） |
| `solarPanel` | 太阳能板 | 铜板×5 + 电路板×3 | 太阳能板×1 | 10s | 150kW | 装配机 | 太阳能利用（`solarPower`） |
| `accumulator` | 蓄电器 | 电池×5 + 铁板×2 | 蓄电器×1 | 10s | 150kW | 装配机 | 电池（`batteryTech`） |
| `rocketFuel` | 火箭燃料 | 固体燃料×10 + 轻油×10 | 火箭燃料×1 | 15s | 210kW | 装配机 | 火箭（`rocketTech`） |
| `rocketControlUnit` | 火箭控制单元 | 处理单元×1 + 速度模块×1 | 火箭控制单元×1 | 30s | 210kW | 装配机 | 火箭（`rocketTech`） |
| `rocketPart` | 火箭部件 | 低密度结构×10 + 火箭燃料×10 + 火箭控制单元×10 | 火箭部件×1 | 3s | 420kW | 装配机 | 火箭（`rocketTech`） |
| `nuclearFuelCell` | 铀燃料棒 | 铀-235×1 + 铀-238×19 + 铁板×10 | 核燃料棒×10 | 10s | 210kW | 装配机 | 核能（`nuclear`） |
| `speedModule` | 速度模块 | 电路板×2 + 高级电路×1 | 速度模块×1 | 15s | 210kW | 装配机 | 模块（`modules`） |
| `efficiencyModule` | 效率模块 | 电路板×2 + 高级电路×1 | 效率模块×1 | 15s | 210kW | 装配机 | 模块（`modules`） |
| `productivityModule` | 产能模块 | 电路板×2 + 高级电路×1 + 处理单元×1 | 产能模块×1 | 20s | 210kW | 装配机 | 产能模块（`productivityModule`） |
| `hullFrame` | 舰体框架 | 钢材×50 + 铜板×20 | 舰体框架×1 | 60s | 420kW | 装配机 | 引擎工程（`engineEngineering`） |
| `thrusterAssembly` | 推进器组件 | 引擎单元×2 + 管道×20 + 钢材×10 | 推进器组件×1 | 45s | 420kW | 装配机 | 引擎工程（`engineEngineering`） |
| `weaponAssembly` | 武器组件 | 处理单元×5 + 钢材×30 | 武器组件×1 | 45s | 420kW | 装配机 | 舰船武器（`shipWeapons`） |
| `shieldAssembly` | 护盾组件 | 高级电路×20 + 电池×10 | 护盾组件×1 | 40s | 420kW | 装配机 | 舰船武器（`shipWeapons`） |

## 化工（5）

| ID | 名称 | 输入 | 产出 | 时间 | 功率 | 制作站 | 解锁 |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| `plastic` | 塑料 | 石油气×10 | 塑料×4 | 1s | 90kW | 化工厂 | 塑料（`plasticTech`） |
| `sulfur` | 硫磺 | 水×30 + 石油气×30 | 硫磺×4 | 1s | 90kW | 化工厂 | 硫磺（`sulfurTech`） |
| `sulfuricAcid` | 硫酸 | 铁板×1 + 硫磺×1 + 水×50 | 硫酸×50 | 1s | 210kW | 化工厂 | 硫磺（`sulfurTech`） |
| `battery` | 电池 | 硫磺×1 + 铁板×1 + 铜板×1 + 硫酸×10 | 电池×1 | 4s | 210kW | 化工厂 | 电池（`batteryTech`） |
| `explosives` | 爆炸物 | 硫磺×1 + 煤×1 + 水×1 | 爆炸物×2 | 4s | 210kW | 化工厂 | 爆炸物（`explosionTech`） |

## 炼油（9）

| ID | 名称 | 输入 | 产出 | 时间 | 功率 | 制作站 | 解锁 |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| `basicRefining` | 基础炼油 | 原油×100 | 石油气×60 | 5s | 180kW | 炼油厂 | 炼油工艺（`refining`） |
| `advancedRefining` | 高级炼油 | 原油×100 + 水×50 | 重油×25 + 轻油×45 + 石油气×55（副产物） | 5s | 240kW | 炼油厂 | 高级化工（`advancedRefining`） |
| `heavyCracking` | 重油裂解 | 重油×40 + 水×30 | 轻油×30（副产物） | 2s | 210kW | 炼油厂 | 高级化工（`advancedRefining`） |
| `lightCracking` | 轻油裂解 | 轻油×30 + 水×30 | 石油气×20（副产物） | 2s | 210kW | 炼油厂 | 高级化工（`advancedRefining`） |
| `solidFuel` | 固体燃料（轻油） | 轻油×10 | 固体燃料×1 | 1s | 150kW | 炼油厂 | 高级化工（`advancedRefining`） |
| `solidFuelHeavy` | 固体燃料（重油） | 重油×20 | 固体燃料×1 | 1s | 150kW | 炼油厂 | 高级化工（`advancedRefining`） |
| `solidFuelGas` | 固体燃料（石油气） | 石油气×20 | 固体燃料×1 | 1s | 150kW | 炼油厂 | 高级化工（`advancedRefining`） |
| `coalLiquefaction` | 煤液化 | 煤×10 + 重油×25 + 水×50 | 重油×90 + 轻油×20 + 石油气×10（副产物） | 5s | 240kW | 炼油厂 | 高级化工（`advancedRefining`） |
| `lubricant` | 润滑油 | 重油×10 | 润滑油×10 | 1s | 150kW | 炼油厂 | 高级化工（`advancedRefining`） |

## 离心（3）

| ID | 名称 | 输入 | 产出 | 时间 | 功率 | 制作站 | 解锁 |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| `uraniumEnrich` | 铀处理 | 铀矿石×1000 | 铀-238×993 + 铀-235×7 | 120s | 350kW | 离心机 | 核能（`nuclear`） |
| `kovarexEnrich` | 铀增殖处理 | 铀-235×40 + 铀-238×5 | 铀-235×41 + 铀-238×2 | 60s | 350kW | 离心机 | 铀增殖（`kovarex`） |
| `nuclearFuelReprocessing` | 乏燃料后处理 | 乏核燃料棒×5 | 铀-238×3 | 60s | 350kW | 离心机 | 乏燃料后处理（`nuclearReprocessing`） |

## 科技包（6）

| ID | 名称 | 输入 | 产出 | 时间 | 功率 | 制作站 | 解锁 |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| `automationPack` | 自动化包 | 铜板×1 + 铁齿轮×1 | 自动化包×1 | 5s | 75kW | 装配机 | 默认 |
| `logisticPack` | 物流包 | 铁板×1 + 铁齿轮×1 | 物流包×1 | 6s | 75kW | 装配机 | 基础物流（`logistics`） |
| `militaryPack` | 军事包 | 铜板×1 + 石砖×1 | 军事包×1 | 6s | 75kW | 装配机 | 基础军事（`basicMilitary`） |
| `chemicalPack` | 化工包 | 电路板×2 + 引擎单元×1 | 化工包×1 | 24s | 150kW | 装配机 | 引擎工程（`engineEngineering`） |
| `productionPack` | 生产包 | 电引擎单元×1 + 处理单元×1 + 钢材×2 | 生产包×1 | 24s | 210kW | 装配机 | 电引擎（`electricEngine`） |
| `utilityPack` | 效能包 | 处理单元×1 + 速度模块×1 | 效能包×1 | 21s | 210kW | 装配机 | 模块（`modules`） |

## 军事（4）

| ID | 名称 | 输入 | 产出 | 时间 | 功率 | 制作站 | 解锁 |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| `magazine` | 机枪弹匣 | 铁板×1 | 机枪弹匣×10 | 1s | 75kW | 装配机 | 基础军事（`basicMilitary`） |
| `piercingMagazine` | 穿甲弹匣 | 钢材×1 + 铜板×5 + 机枪弹匣×1 | 穿甲弹匣×1 | 6s | 150kW | 装配机 | 弹道学（`ballistics`） |
| `artilleryShell` | 炮弹 | 钢材×2 + 塑料×2 + 爆炸物×1 | 炮弹×1 | 8s | 150kW | 装配机 | 炮弹（`artillery`） |
| `wallSegment` | 城墙段 | 石砖×5 | 城墙段×1 | 0.5s | 75kW | 装配机 | 装甲（`armour`） |

## 拆解（1）

| ID | 名称 | 输入 | 产出 | 时间 | 功率 | 制作站 | 解锁 |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| `salvageWreck` | 残骸拆解 | 锈群残骸×10 | 随机产出：铁矿石 40% / 铜矿石 30% / 煤 20% / 石矿 10% | 5s | 120kW | 拆解机 | 基础军事（`basicMilitary`） |

## 载荷（5）

| ID | 名称 | 输入 | 产出 | 时间 | 功率 | 制作站 | 解锁 |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| `seedPod` | 种子舱 | 钢材×100 | 种子舱×1 | 30s | 210kW | 装配机 | 发射井（`silo`） |
| `dataCore` | 数据核心 | 处理单元×50 | 数据核心×1 | 20s | 210kW | 装配机 | 发射井（`silo`） |
| `industrialSeed` | 工业种子 | 低密度结构×50 | 工业种子×1 | 20s | 210kW | 装配机 | 发射井（`silo`） |
| `cargoPod` | 物资舱 | 钢材×500 | 物资舱×1 | 30s | 210kW | 装配机 | 发射井（`silo`） |
| `starChart` | 星图阵列 | 处理单元×200 + 太阳能板×50 | 星图阵列×1 | 60s | 420kW | 装配机 | 发射井（`silo`） |

## 装备（7）

| ID | 名称 | 输入 | 产出 | 时间 | 功率 | 制作站 | 解锁 |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| `personalSolar` | 太阳能板（个人） | 太阳能板×5 | 太阳能板（个人）×1 | 5s | 150kW | 装配机 | 装配技术（`assembly`） |
| `personalBattery` | 电池（个人） | 电池×5 | 电池（个人）×1 | 5s | 150kW | 装配机 | 电池（`batteryTech`） |
| `exoskeleton` | 外骨骼 | 钢材×100 + 电引擎单元×5 | 外骨骼×1 | 20s | 210kW | 装配机 | 电引擎（`electricEngine`） |
| `personalRobot` | 个人机器人 | 处理单元×20 + 电路板×50 | 个人机器人×1 | 30s | 210kW | 装配机 | 机器人物流（`robotLogistics`） |
| `portableReactor` | 便携核反应堆 | 核燃料棒×5 + 处理单元×50 | 便携核反应堆×1 | 40s | 420kW | 装配机 | 核能（`nuclear`） |
| `reinforcedSuit` | 强化工程服 | 钢材×50 + 高级电路×20 | 强化工程服×1 | 20s | 210kW | 装配机 | 高级电路（`advancedCircuit`） |
| `modularSuit` | 模块化工程服 | 低密度结构×20 + 处理单元×20 | 模块化工程服×1 | 30s | 420kW | 装配机 | 精密制造（`precision`） |
