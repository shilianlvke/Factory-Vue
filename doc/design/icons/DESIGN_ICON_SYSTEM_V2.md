# Factory-Vue 工厂图标 v2 设计规范

105 个原创图标，2.5D 等距、手绘厚涂工业科幻、粗深轮廓 `#15181C`、透明背景。
参考工业科幻的厚重感与高辨识度，但不复刻任何现有游戏的造型、配色或素材。

> **目录现状（2026-12-08）**：`public/icons/factory/` 共 120 枚 PNG。本文给出完整造型规范的是其中 105 枚；另有 15 枚预置素材已投放但尚未接入内容，见文末「预置图标」。

![105 图标总览](DESIGN_ICON_SYSTEM_V2_OVERVIEW.png)

## 共同规则

- **液体**：统一“顶部尖、底部圆”的水滴形玻璃储液罐；只改变液体颜色、气泡、油渍、腐蚀痕。
- **气体**：原子核 + 三条椭圆轨道 + 电子点；不画瓶子，气体云只做低对比背景。
- **板材**：三块叠放矩形；只改变材料色、表面纹理与边缘倒角。
- **模块**：方形芯片 + 四边引脚；只改变核心色与中央符号。
- **科技包**：短粗玻璃瓶 + 金属盖 + 瓶身凸印；只改变液体色与符号。
- **形近图标**：至少同时拉开主色、轮廓、局部符号中的两项。

## 形近图标对照

| 易混组 | 共同点 | 区分规则 |
|---|---|---|
| **铁板 / 铜板 / 钢材** | 三块叠放矩形板 | 铁板冷灰蓝 #8FA6BF；铜板暖橙 #D97B3F；钢材亮银蓝 #C9D6E3，明度最高。 |
| **电池 / 蓄电器 / 蓄电阵列** | 绿色 + 黄色电能 | 电池：双黄铜电极 + 闪电；蓄电器：单体柜 + 闪电；蓄电阵列：三柜并列。 |
| **自动化包 / 军事包** | 短粗玻璃瓶 | 自动化包橙色 #CC6A29 + 齿轮；军事包深酒红 #741C2D + 子弹，明度差至少一档。 |
| **石油气 / 液体** | 发光内容物 | 石油气是原子核 + 三轨道 + 电子，无瓶壁；液体是尖顶水滴玻璃罐。 |
| **原油 / 重油 / 轻油** | 水滴玻璃罐 | 原油近黑 #2E2A28；重油深棕 #543930；轻油金黄 #D9A441，按明度与饱和度递进。 |
| **核燃料棒 / 乏核燃料棒** | 细长棒 + 吊环 | 新鲜：透明玻璃管 + 亮绿芯块；乏燃料：灰绿不透明包壳 + 辐射标 + 暗淡。 |
| **铀-235 / 铀-238 / 铀矿石** | 绿色放射性 | 235 亮绿发光立方；238 钢灰立方 + 少量绿点；铀矿石是不规则矿石 + 绿晶簇。 |
| **机枪弹匣 / 穿甲弹匣 / 炮弹** | 黄铜 + 弹头 | 机枪弹匣黄铜弧形；穿甲弹匣红色方形 + 钢灰尖头；炮弹单发大口径 + 红弹头。 |
| **城墙 / 城墙段 / 炮塔** | 钢灰防御工事 | 城墙长墙 + 城门 + 灯；城墙段低矮直线 + 三垛口 + 射击孔；炮塔红色 + 长炮管。 |
| **雷达 / 星图阵列** | 圆形信息设备 | 雷达是大锅盖抛物面 + 支架；星图是全息球 + 星点连线 + 方形底座。 |
| **太阳能板 / 太阳能阵列 / 便携太阳能板** | 深蓝光伏板 | 单板斜放；三板阵列；便携板带折叠支架和提手。 |
| **石矿 / 石砖 / 塑料** | 浅色块状 | 石矿不规则暖灰岩堆；石砖三块叠放 + 凿痕；塑料乳白板 + 蓝灰倒角 + 颗粒。 |
| **电路板 / 高级电路 / 处理单元** | PCB + 芯片 | 绿板单芯片；红板三芯片；蓝板紫色处理器 + 密集走线。 |

## 原料 / 矿物（5）

> 材料本色 + 冷灰金属脉；不规则矿石堆，靠颜色和断口区分。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Iron_ore.png" width="40" height="40"> | **铁矿石** | `Iron_ore.png` | `#B8734A` | `#8FA6BF` | 三块不规则矿石堆，最大一块有 5 个锋利切面，铁锈橙表面嵌冷灰色金属亮点 | 与铜矿相比偏冷锈红、金属点更密；与煤矿相比明度更高 |
| <img src="../../../public/icons/factory/Copper_ore.png" width="40" height="40"> | **铜矿石** | `Copper_ore.png` | `#D97B3F` | `#F2B36B` | 三块圆钝矿石堆，最大一块有绿色铜锈斑和亮铜色断面 | 主色更暖更亮，有绿色铜锈点；轮廓比铁矿圆钝 |
| <img src="../../../public/icons/factory/Coal.png" width="40" height="40"> | **煤** | `Coal.png` | `#3A3F47` | `#8FA6BF` | 三块漆黑发亮的煤块，边缘有蓝灰高光，最大一块有贝壳状断口 | 整体近黑，靠蓝灰边缘光识别；没有金属矿脉 |
| <img src="../../../public/icons/factory/Stone.png" width="40" height="40"> | **石矿** | `Stone.png` | `#A8A29A` | `#D6CFC2` | 三块暖灰色岩石，最大一块有平整的劈裂面和浅色粉尘 | 低饱和暖灰，无金属亮点；比石砖更粗糙不规则 |
| <img src="../../../public/icons/factory/Uranium_ore.png" width="40" height="40"> | **铀矿石** | `Uranium_ore.png` | `#7ED957` | `#3A3F47` | 深灰矿石裂开，内部露出荧光绿色铀晶体簇 | 唯一带荧光绿晶体的矿石；与铀-235 的规则立方体区分 |

## 金属 / 板材（4）

> 三块叠放矩形板，冷钢蓝灰底 + 亮边倒角；铜板用暖橙。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Iron_plate.png" width="40" height="40"> | **铁板** | `Iron_plate.png` | `#8FA6BF` | `#DCE6F2` | 三块叠放的矩形铁板，冷灰蓝板面，边缘倒角，左上角有三颗铆钉 | 冷灰蓝 + 三铆钉；与钢板相比更暗、更粗 |
| <img src="../../../public/icons/factory/Copper_plate.png" width="40" height="40"> | **铜板** | `Copper_plate.png` | `#D97B3F` | `#F2B36B` | 三块叠放的矩形铜板，暖橙板面，边缘亮铜高光，表面有同心轧制纹 | 暖橙 + 同心轧制纹；与铁板/钢板一眼区分 |
| <img src="../../../public/icons/factory/Steel.png" width="40" height="40"> | **钢材** | `Steel.png` | `#C9D6E3` | `#6E8CA8` | 三块叠放的矩形钢板，亮银蓝板面，镜面倒角，表面有细密拉丝 | 最亮最冷的银蓝，拉丝高光；比铁板更薄更精致 |
| <img src="../../../public/icons/factory/Stone_brick.png" width="40" height="40"> | **石砖** | `Stone_brick.png` | `#B8A99A` | `#7A6A5A` | 三块叠放的矩形石砖，暖灰砖面，边缘有凿痕，砖面有一道凹槽 | 暖灰 + 凿痕 + 砖缝；与石矿的粗糙块状区分 |

## 液体（6）

> 统一尖顶水滴玻璃罐；只改变液体颜色与瓶口痕迹。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Crude_oil.png" width="40" height="40"> | **原油** | `Crude_oil.png` | `#2E2A28` | `#C78A4A` | 统一尖锐水滴形玻璃储液罐，内部黑褐色原油，液面有琥珀色反光，顶部金属瓶口 | 液体统一水滴轮廓；原油是唯一黑褐色液体，和重油/轻油区分 |
| <img src="../../../public/icons/factory/Water.png" width="40" height="40"> | **水** | `Water.png` | `#3BA7C9` | `#A8E6F2` | 统一尖锐水滴形玻璃储液罐，内部清澈水蓝液体，气泡，钢灰瓶口 | 液体统一水滴轮廓；水是明亮青蓝、透明感最强 |
| <img src="../../../public/icons/factory/Heavy_oil.png" width="40" height="40"> | **重油** | `Heavy_oil.png` | `#543930` | `#C78A4A` | 统一尖锐水滴形玻璃储液罐，内部深棕厚重液体，液面缓慢，瓶口有深色油渍 | 液体统一水滴轮廓；深棕、流动性弱，比原油浅、比轻油暗 |
| <img src="../../../public/icons/factory/Light_oil.png" width="40" height="40"> | **轻油** | `Light_oil.png` | `#D9A441` | `#F2D18B` | 统一尖锐水滴形玻璃储液罐，内部金黄透明液体，气泡上升，钢灰瓶口 | 液体统一水滴轮廓；金黄透亮，与润滑油的琥珀色区分 |
| <img src="../../../public/icons/factory/Lubricant.png" width="40" height="40"> | **润滑油** | `Lubricant.png` | `#E0B34C` | `#8FA6BF` | 统一尖锐水滴形玻璃储液罐，内部琥珀色黏稠液体，液面有拉丝，瓶口有油滴 | 液体统一水滴轮廓；琥珀色 + 黏稠拉丝感，比重油亮、比轻油稠 |
| <img src="../../../public/icons/factory/Sulfuric_acid.png" width="40" height="40"> | **硫酸** | `Sulfuric_acid.png` | `#7ED957` | `#3BA7C9` | 统一尖锐水滴形玻璃储液罐，内部荧光绿色酸液，液面冒细小气泡，瓶口有腐蚀痕 | 液体统一水滴轮廓；荧光绿 + 气泡/腐蚀痕，是唯一绿色液体 |

## 气体（1）

> 原子核 + 三条椭圆轨道 + 电子点；紫色气体云只做背景。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Petroleum_gas.png" width="40" height="40"> | **石油气** | `Petroleum_gas.png` | `#A77BE0` | `#46B3C9` | 中心发光原子核 + 三条椭圆轨道 + 三个电子点，外围紫色气体云，底部钢灰小底座 | 气体统一原子结构；紫色气体云 + 青蓝轨道，和液体水滴轮廓明确分开 |

## 零件（25）

> 材料色主体 + 一个功能局部；电池、炸药、塑料等靠轮廓区分。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Solid_fuel.png" width="40" height="40"> | **固体燃料** | `Solid_fuel.png` | `#4A4F57` | `#E08A3C` | 一块深灰圆柱形固体燃料块，顶部有橙色燃烧纹，侧面有三道压痕 | 深灰圆柱 + 橙色燃烧纹；与煤块相比更规则、有压痕 |
| <img src="../../../public/icons/factory/Iron_gear.png" width="40" height="40"> | **铁齿轮** | `Iron_gear.png` | `#8FA6BF` | `#3A4652` | 一个厚实铁齿轮，8 个方齿，中心六角孔，冷灰蓝金属 | 标准齿轮轮廓 + 六角孔；与模块的方形芯片区分 |
| <img src="../../../public/icons/factory/Copper_cable.png" width="40" height="40"> | **铜线** | `Copper_cable.png` | `#D97B3F` | `#F2B36B` | 一卷铜线，外层橙色绝缘皮，露出亮铜线芯，线卷呈 8 字形 | 8 字线卷 + 亮铜线芯；与管道的直管区分 |
| <img src="../../../public/icons/factory/Pipe.png" width="40" height="40"> | **管道** | `Pipe.png` | `#8FA6BF` | `#4A5560` | 一段 L 形工业管道，钢灰法兰盘，管口有深色密封圈 | L 形管 + 法兰；与铜线的柔性线卷区分 |
| <img src="../../../public/icons/factory/Iron_stick.png" width="40" height="40"> | **铁棍** | `Iron_stick.png` | `#8FA6BF` | `#DCE6F2` | 三根细长铁棍捆成一束，冷灰蓝，端头有倒角 | 细长束状；与管道的粗管/法兰区分 |
| <img src="../../../public/icons/factory/Plastic.png" width="40" height="40"> | **塑料** | `Plastic.png` | `#E8E2D8` | `#8FA6BF` | 一块厚实乳白色不透明塑料板，边缘蓝灰倒角，表面有模具合模线，旁边三颗塑料颗粒 | 乳白块 + 蓝灰倒角 + 颗粒；与石砖的暖灰凿痕区分 |
| <img src="../../../public/icons/factory/Sulfur.png" width="40" height="40"> | **硫磺** | `Sulfur.png` | `#E3C14B` | `#A88A2F` | 一堆亮黄色硫磺晶体，菱形结晶，表面有粉末 | 亮黄菱形晶体；与铀矿的绿色晶体区分 |
| <img src="../../../public/icons/factory/Battery.png" width="40" height="40"> | **电池** | `Battery.png` | `#4FAE72` | `#E3C14B` | 一个立式方形电池组，绿色外壳，顶部两个黄铜圆柱电极，正面有电量窗和闪电标记 | 绿色方壳 + 双黄铜电极 + 闪电；与蓄电器的柜体区分 |
| <img src="../../../public/icons/factory/Explosives.png" width="40" height="40"> | **爆炸物** | `Explosives.png` | `#D95C4A` | `#3A3F47` | 三根红色炸药棒捆在一起，黑色绑带，端头有黄色雷管 | 红色炸药束 + 黄色雷管；与弹药的金属弹壳区分 |
| <img src="../../../public/icons/factory/Low_density_structure.png" width="40" height="40"> | **低密度结构** | `Low_density_structure.png` | `#8FA6BF` | `#C9D6E3` | 一个镂空金属晶格框架，三根主梁交叉，内部有三角形空洞 | 镂空三角晶格；与钢板/铁棍的实心区分 |
| <img src="../../../public/icons/factory/Rocket_fuel.png" width="40" height="40"> | **火箭燃料** | `Rocket_fuel.png` | `#D95C4A` | `#E3C14B` | 一个红色金属燃料罐，顶部黄色阀门，侧面有火焰警示条 | 红色罐 + 黄色阀门；与固体燃料的裸块区分 |
| <img src="../../../public/icons/factory/Rocket_control_unit.png" width="40" height="40"> | **火箭控制单元** | `Rocket_control_unit.png` | `#4C8FD9` | `#A77BE0` | 一个蓝色控制单元盒，正面有紫色电路窗，顶部两根天线 | 蓝盒 + 紫电路窗 + 天线；与处理单元的 PCB 区分 |
| <img src="../../../public/icons/factory/Rocket_part.png" width="40" height="40"> | **火箭部件** | `Rocket_part.png` | `#8FA6BF` | `#46B3C9` | 一个火箭发动机喷管，钢灰金属外壳，内部青蓝色发光 | 钟形喷管 + 青蓝内焰；与推进器组件的多喷口区分 |
| <img src="../../../public/icons/factory/Solar_panel.png" width="40" height="40"> | **太阳能板** | `Solar_panel.png` | `#2F5D8C` | `#46B3C9` | 一块深蓝色太阳能板，3×3 电池片，钢灰边框，青蓝反光 | 单块平板 + 3×3 网格；与太阳能阵列的多板结构区分 |
| <img src="../../../public/icons/factory/Accumulator.png" width="40" height="40"> | **蓄电器** | `Accumulator.png` | `#4FAE72` | `#E3C14B` | 一个绿色方形蓄电器，正面有黄色闪电符号，顶部两个接线柱 | 绿色方箱 + 黄色闪电；与电池的便携双电极区分 |
| <img src="../../../public/icons/factory/Engine_unit.png" width="40" height="40"> | **引擎单元** | `Engine_unit.png` | `#8FA6BF` | `#D95C4A` | 一个 V 形引擎缸体，钢灰外壳，红色活塞和火花塞，侧面有散热片 | V 形缸体 + 红色活塞；与电引擎的蓝色线圈区分 |
| <img src="../../../public/icons/factory/Electric_engine.png" width="40" height="40"> | **电引擎单元** | `Electric_engine.png` | `#4C8FD9` | `#E3C14B` | 一个圆柱形电引擎，蓝色外壳，黄色铜线圈，顶部有电极 | 蓝色外壳 + 黄色线圈；与燃油引擎的 V 形缸体区分 |
| <img src="../../../public/icons/factory/Nuclear_fuel_cell.png" width="40" height="40"> | **核燃料棒** | `Nuclear_fuel_cell.png` | `#7ED957` | `#8FA6BF` | 一根核燃料棒，透明强化玻璃外管，内部紧密排列亮绿色发光燃料芯块，钢灰端帽，顶部有吊环 | 透明玻璃管 + 亮绿芯块；与乏燃料棒的暗淡灰绿区分 |
| <img src="../../../public/icons/factory/Depleted_nuclear_fuel_cell.png" width="40" height="40"> | **乏核燃料棒** | `Depleted_nuclear_fuel_cell.png` | `#6B7A6B` | `#3A3F47` | 一根细长乏燃料棒，灰绿包壳，内部暗淡无光，平顶端帽，侧面有辐射标 | 同形但低饱和灰绿、无发光，带辐射标；与新鲜燃料棒的亮绿芯块区分 |
| <img src="../../../public/icons/factory/Uranium238.png" width="40" height="40"> | **铀-238** | `Uranium238.png` | `#8FA6BF` | `#7ED957` | 一个沉重的钢灰色金属立方体，角落有微弱绿色辐射点 | 规则立方体 + 钢灰；与铀-235 的亮绿立方体区分 |
| <img src="../../../public/icons/factory/Uranium235.png" width="40" height="40"> | **铀-235** | `Uranium235.png` | `#7ED957` | `#DCE6F2` | 一个亮绿色发光立方体，内部有裂纹状能量纹，钢灰边框 | 亮绿发光 + 裂纹；与铀-238 的暗灰区分 |
| <img src="../../../public/icons/factory/Hull_frame.png" width="40" height="40"> | **舰体框架** | `Hull_frame.png` | `#8FA6BF` | `#46B3C9` | 一个半圆柱形舰体骨架，钢灰肋骨，青蓝色连接节点 | 肋骨骨架 + 青蓝节点；与低密度结构的三角晶格区分 |
| <img src="../../../public/icons/factory/Thruster_assembly.png" width="40" height="40"> | **推进器组件** | `Thruster_assembly.png` | `#4C8FD9` | `#E3C14B` | 三个蓝色推进器喷口排成一排，黄色火焰，钢灰管道 | 三喷口 + 黄色火焰；与火箭部件的单喷管区分 |
| <img src="../../../public/icons/factory/Weapon_assembly.png" width="40" height="40"> | **武器组件** | `Weapon_assembly.png` | `#8FA6BF` | `#D95C4A` | 一个舰载武器模块，钢灰炮管，红色能量核心，侧面有散热片 | 炮管 + 红色核心；与炮塔的双管区分 |
| <img src="../../../public/icons/factory/Shield_assembly.png" width="40" height="40"> | **护盾组件** | `Shield_assembly.png` | `#46B3C9` | `#A8E6F2` | 一个六边形护盾发射器，青蓝能量场，钢灰外壳，中心有发光核心 | 六边形能量场；与电池/蓄电器的方形区分 |

## 电路（3）

> PCB 板 + 芯片 + 走线；绿 / 红 / 蓝三种板色。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Circuit.png" width="40" height="40"> | **电路板** | `Circuit.png` | `#4FAE72` | `#D9A441` | 一块绿色 PCB，中央方形芯片，铜色走线，四角安装孔 | 绿色板 + 单芯片 + 铜走线；与高级电路的红色板区分 |
| <img src="../../../public/icons/factory/Advanced_circuit.png" width="40" height="40"> | **高级电路** | `Advanced_circuit.png` | `#D95C4A` | `#E3C14B` | 一块红色 PCB，中央大芯片 + 两个小芯片，金色引脚密集 | 红色板 + 三芯片 + 金色引脚；比普通电路更复杂 |
| <img src="../../../public/icons/factory/Processing_unit.png" width="40" height="40"> | **处理单元** | `Processing_unit.png` | `#4C8FD9` | `#A77BE0` | 一块蓝色 PCB，中央紫色处理器，四周金色针脚，青蓝走线 | 蓝色板 + 紫色处理器 + 针脚阵列；与高级电路的红板区分 |

## 模块（3）

> 方形芯片 + 四边引脚；核心色与符号区分速度 / 产能 / 效率。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Speed_module.png" width="40" height="40"> | **速度模块** | `Speed_module.png` | `#4C8FD9` | `#A8E6F2` | 方形芯片模块，蓝色核心，四边金属引脚，核心上有向右的双箭头 | 蓝色 + 双右箭头；与产能/效率模块的符号区分 |
| <img src="../../../public/icons/factory/Productivity_module.png" width="40" height="40"> | **产能模块** | `Productivity_module.png` | `#D95C4A` | `#E3C14B` | 方形芯片模块，红色核心，四边金属引脚，核心上有向上的加号 | 红色 + 加号；与速度模块的箭头区分 |
| <img src="../../../public/icons/factory/Efficiency_module.png" width="40" height="40"> | **效率模块** | `Efficiency_module.png` | `#4FAE72` | `#A8E6F2` | 方形芯片模块，绿色核心，四边金属引脚，核心上有叶片符号 | 绿色 + 叶片；与速度/产能模块区分 |

## 科技包（6）

> 统一短粗玻璃瓶 + 金属盖 + 瓶身凸印；只变液体色与符号。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Automation_pack.png" width="40" height="40"> | **自动化包** | `Automation_pack.png` | `#CC6A29` | `#E3C14B` | 统一科技包瓶形：短粗玻璃瓶，橙色液体，金属瓶盖，瓶身有齿轮凸印 | 橙色 + 齿轮；与军事包的深酒红、物流包的绿色区分 |
| <img src="../../../public/icons/factory/Logistic_pack.png" width="40" height="40"> | **物流包** | `Logistic_pack.png` | `#4FAE72` | `#A8E6F2` | 统一科技包瓶形：短粗玻璃瓶，绿色液体，金属瓶盖，瓶身有向右箭头凸印 | 绿色 + 箭头；与自动化包的齿轮区分 |
| <img src="../../../public/icons/factory/Chemical_pack.png" width="40" height="40"> | **化工包** | `Chemical_pack.png` | `#4C8FD9` | `#7ED957` | 统一科技包瓶形：短粗玻璃瓶，蓝色液体，金属瓶盖，瓶身有烧瓶凸印 | 蓝色 + 烧瓶；与物流包的箭头区分 |
| <img src="../../../public/icons/factory/Military_pack.png" width="40" height="40"> | **军事包** | `Military_pack.png` | `#741C2D` | `#C78A4A` | 统一科技包瓶形：短粗玻璃瓶，深酒红液体，金属瓶盖，瓶身有子弹凸印 | 深酒红 + 子弹；与自动化包的橙色、生产包的紫色区分 |
| <img src="../../../public/icons/factory/Production_pack.png" width="40" height="40"> | **生产包** | `Production_pack.png` | `#A77BE0` | `#E3C14B` | 统一科技包瓶形：短粗玻璃瓶，紫色液体，金属瓶盖，瓶身有加号凸印 | 紫色 + 加号；与化工包的蓝色区分 |
| <img src="../../../public/icons/factory/Utility_pack.png" width="40" height="40"> | **效能包** | `Utility_pack.png` | `#E3C14B` | `#4C8FD9` | 统一科技包瓶形：短粗玻璃瓶，黄色液体，金属瓶盖，瓶身有闪电凸印 | 黄色 + 闪电；与生产包的紫色区分 |

## 弹药（3）

> 黄铜弹壳 + 红 / 钢灰弹头；块状弹匣与单发炮弹分开。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Magazine.png" width="40" height="40"> | **机枪弹匣** | `Magazine.png` | `#C78A4A` | `#3A3F47` | 一个弧形金属弹匣，黄铜色外壳，侧面有 3 发子弹观察窗 | 弧形弹匣 + 黄铜；与穿甲弹匣的红色弹头区分 |
| <img src="../../../public/icons/factory/Piercing_magazine.png" width="40" height="40"> | **穿甲弹匣** | `Piercing_magazine.png` | `#D95C4A` | `#8FA6BF` | 一个红色长方形弹匣，顶部露出四发钢灰色尖头穿甲弹，黄铜弹壳，侧面有加强筋 | 红色方形匣 + 钢灰尖头；与机枪弹匣的黄铜弧形轮廓区分 |
| <img src="../../../public/icons/factory/Artillery_shell.png" width="40" height="40"> | **炮弹** | `Artillery_shell.png` | `#C78A4A` | `#D95C4A` | 一枚大口径炮弹，黄铜弹壳，红色弹头，底部有底火 | 单发大口径 + 红色弹头；与弹匣的块状轮廓区分 |

## 防御（3）

> 钢灰墙体 / 红色炮塔；炮管、垛口、射击孔是识别点。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Wall_segment.png" width="40" height="40"> | **城墙段** | `Wall_segment.png` | `#8FA6BF` | `#4A5560` | 一段低矮直线钢制城墙段，顶部三个垛口，厚实墙体，表面铆钉，中央有窄小垂直射击孔，无门无炮 | 低矮直线墙 + 三垛口 + 射击孔；与城墙的长墙和城门区分 |
| <img src="../../../public/icons/factory/Turret.png" width="40" height="40"> | **炮塔** | `Turret.png` | `#D95C4A` | `#8FA6BF` | 一座旋转炮塔，红色装甲，双管炮口朝右上，钢灰底座 | 双管炮口 + 旋转底座；与雷达的锅盖区分 |
| <img src="../../../public/icons/factory/Wall.png" width="40" height="40"> | **城墙** | `Wall.png` | `#8FA6BF` | `#4A5560` | 一段厚重城墙，钢灰墙体，顶部垛口，表面有铆钉 | 垛口 + 墙体；与城墙段的模块化区分 |

## 建筑（21）

> 一个主体体块 + 一个功能局部；琥珀 / 橙 / 蓝 / 青 / 红区分职能。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Mine.png" width="40" height="40"> | **矿井** | `Mine.png` | `#D9A441` | `#3A3F47` | 一座矿井钻机，琥珀色机身，钢灰钻头向下，顶部有滑轮支架 | 垂直钻头 + 滑轮；与油井的磕头机区分 |
| <img src="../../../public/icons/factory/Water_pump.png" width="40" height="40"> | **抽水站** | `Water_pump.png` | `#3BA7C9` | `#8FA6BF` | 一座抽水站，青蓝色泵体，钢灰管道，侧面有水滴标志 | 泵体 + 水滴标志；与流体储罐的圆柱区分 |
| <img src="../../../public/icons/factory/Oil_well.png" width="40" height="40"> | **油井** | `Oil_well.png` | `#4A3B32` | `#C78A4A` | 一座磕头式抽油机，深棕机身，琥珀色配重，钢灰支架 | 磕头臂轮廓；与矿井的垂直钻头区分 |
| <img src="../../../public/icons/factory/Stone_furnace.png" width="40" height="40"> | **石炉** | `Stone_furnace.png` | `#B8A99A` | `#E08A3C` | 一座石砌炉子，暖灰石块，炉口橙色火光，顶部短烟囱 | 石砌 + 橙色炉口；与电炉的金属外壳区分 |
| <img src="../../../public/icons/factory/Electric_furnace.png" width="40" height="40"> | **电炉** | `Electric_furnace.png` | `#8FA6BF` | `#E08A3C` | 一座金属电炉，钢灰外壳，正面橙色加热窗，侧面有电弧线圈 | 金属外壳 + 电弧线圈；与石炉的石块区分 |
| <img src="../../../public/icons/factory/Assembler.png" width="40" height="40"> | **装配机** | `Assembler.png` | `#4C8FD9` | `#E3C14B` | 一座装配机，蓝色机身，黄色机械臂，正面有圆形装配台 | 机械臂 + 圆形装配台；与化工厂的管道区分 |
| <img src="../../../public/icons/factory/Chemical_plant.png" width="40" height="40"> | **化工厂** | `Chemical_plant.png` | `#4FAE72` | `#3BA7C9` | 一座化工厂，绿色反应罐，青蓝管道，顶部有排气口 | 反应罐 + 管道网络；与炼油厂的高塔区分 |
| <img src="../../../public/icons/factory/Oil_refinery.png" width="40" height="40"> | **炼油厂** | `Oil_refinery.png` | `#D96B3B` | `#4A3B32` | 一座炼油厂，橙红色高塔，深棕管道，顶部有火焰 | 高塔 + 火焰；与化工厂的绿色反应罐区分 |
| <img src="../../../public/icons/factory/Centrifuge.png" width="40" height="40"> | **离心机** | `Centrifuge.png` | `#A77BE0` | `#7ED957` | 一座离心机，紫色圆柱外壳，内部绿色旋转环，顶部有管道 | 紫色圆柱 + 绿色旋转环；与核反应堆的穹顶区分 |
| <img src="../../../public/icons/factory/Salvager.png" width="40" height="40"> | **拆解机** | `Salvager.png` | `#8FA6BF` | `#D95C4A` | 一座拆解机，钢灰机身，红色切割轮，正面有进料口 | 切割轮 + 进料口；与装配机的机械臂区分 |
| <img src="../../../public/icons/factory/Boiler.png" width="40" height="40"> | **火力发电厂** | `Boiler.png` | `#E3C14B` | `#D95C4A` | 一座火力发电厂，黄色锅炉罐，红色火焰窗，顶部烟囱 | 锅炉罐 + 火焰窗；与蒸汽机的活塞区分 |
| <img src="../../../public/icons/factory/Solar_array.png" width="40" height="40"> | **太阳能阵列** | `Solar_array.png` | `#2F5D8C` | `#46B3C9` | 三块深蓝色太阳能板排成阵列，钢灰支架，青蓝反光 | 多板阵列；与单块太阳能板区分 |
| <img src="../../../public/icons/factory/Accumulator_bank.png" width="40" height="40"> | **蓄电阵列** | `Accumulator_bank.png` | `#4FAE72` | `#E3C14B` | 三个绿色电池柜并排，黄色母线连接，正面有闪电标志 | 多柜阵列 + 母线；与单体蓄电器区分 |
| <img src="../../../public/icons/factory/Nuclear_reactor.png" width="40" height="40"> | **核反应堆** | `Nuclear_reactor.png` | `#7ED957` | `#8FA6BF` | 一座核反应堆，钢灰穹顶，中心绿色发光核心，四周冷却管 | 穹顶 + 绿色核心；与离心机的圆柱区分 |
| <img src="../../../public/icons/factory/Lab.png" width="40" height="40"> | **实验室** | `Lab.png` | `#A77BE0` | `#46B3C9` | 一座实验室，紫色屋顶，青蓝玻璃窗，正面有烧瓶标志 | 烧瓶标志 + 玻璃窗；与化工厂的管道区分 |
| <img src="../../../public/icons/factory/Radar.png" width="40" height="40"> | **雷达** | `Radar.png` | `#46B3C9` | `#8FA6BF` | 一座雷达站，巨大的抛物面锅盖朝右上，青蓝内表面，钢灰支架，深色圆形底座 | 锅盖占 60% 以上；与炮塔/太阳能阵列区分 |
| <img src="../../../public/icons/factory/Warehouse.png" width="40" height="40"> | **仓库** | `Warehouse.png` | `#C78A4A` | `#8FA6BF` | 一座大型仓库，琥珀色外墙，钢灰卷帘门，屋顶有通风口 | 卷帘门 + 大屋顶；与装配机的机械臂区分 |
| <img src="../../../public/icons/factory/Logistics_tower.png" width="40" height="40"> | **物流塔** | `Logistics_tower.png` | `#46B3A2` | `#A8E6F2` | 一座物流塔，青绿色塔身，顶部有无人机停机坪，四周有机械臂 | 高塔 + 停机坪；与仓库的矮胖区分 |
| <img src="../../../public/icons/factory/Rocket_silo.png" width="40" height="40"> | **火箭发射井** | `Rocket_silo.png` | `#2F5D8C` | `#D95C4A` | 一座火箭发射井，深蓝圆形井口，红色火箭鼻锥露出，钢灰导轨 | 圆形井口 + 火箭鼻锥；与仓库的方形区分 |
| <img src="../../../public/icons/factory/Vent_valve.png" width="40" height="40"> | **排空阀** | `Vent_valve.png` | `#8FA6BF` | `#E3C14B` | 一个大型排空阀，钢灰阀体，黄色手轮，侧面有管道接口 | 手轮 + 阀体；与管道的直管区分 |
| <img src="../../../public/icons/factory/Fluid_tank.png" width="40" height="40"> | **流体储罐** | `Fluid_tank.png` | `#8FA6BF` | `#3BA7C9` | 一个圆柱形流体储罐，钢灰外壳，青蓝液位窗，顶部有管道 | 圆柱罐 + 液位窗；与抽水站的水泵区分 |

## 电力（2）

> 黄色能量部件 + 钢灰外壳；飞轮、涡轮、锅炉形态分开。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Steam_engine.png" width="40" height="40"> | **蒸汽机** | `Steam_engine.png` | `#E3C14B` | `#8FA6BF` | 一台蒸汽机，黄色飞轮，钢灰活塞，顶部有蒸汽管 | 飞轮 + 活塞；与汽轮机的叶片区分 |
| <img src="../../../public/icons/factory/Steam_turbine.png" width="40" height="40"> | **汽轮机** | `Steam_turbine.png` | `#4C8FD9` | `#E3C14B` | 一台汽轮机，蓝色外壳，黄色涡轮叶片，侧面有蒸汽入口 | 涡轮叶片；与蒸汽机的飞轮区分 |

## 工艺（3）

> 绿色循环箭头 / 紫色增殖箭头 + 核心设备；只画工艺符号，不画厂房。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Uranium_processing.png" width="40" height="40"> | **铀处理** | `Uranium_processing.png` | `#7ED957` | `#8FA6BF` | 一块铀矿石 + 一个钢灰离心机，绿色箭头循环 | 矿石 + 离心机 + 单箭头；与铀增殖的原子符号区分 |
| <img src="../../../public/icons/factory/Kovarex_enrichment_process.png" width="40" height="40"> | **铀增殖处理** | `Kovarex_enrichment_process.png` | `#7ED957` | `#A77BE0` | 中心绿色原子核 + 紫色循环箭头，外围钢灰轨道 | 原子 + 循环箭头；与铀处理的矿石+机器区分 |
| <img src="../../../public/icons/factory/Nuclear_fuel_reprocessing.png" width="40" height="40"> | **乏燃料后处理** | `Nuclear_fuel_reprocessing.png` | `#6B7A6B` | `#7ED957` | 一根暗淡乏燃料棒 + 绿色回收箭头，钢灰托盘 | 乏燃料棒 + 回收箭头；与核燃料棒的亮绿区分 |

## 装备（8）

> 深蓝装甲 + 青 / 橙 / 紫发光点；胸像、机械腿、机器人轮廓分开。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Portable_solar_panel.png" width="40" height="40"> | **太阳能板（个人）** | `Portable_solar_panel.png` | `#2F5D8C` | `#46B3C9` | 一块小型可折叠太阳能板，深蓝电池片，钢灰折叠支架 | 小型折叠板；与建筑太阳能板的尺寸/支架区分 |
| <img src="../../../public/icons/factory/Personal_battery.png" width="40" height="40"> | **电池（个人）** | `Personal_battery.png` | `#4FAE72` | `#E3C14B` | 一个便携电池包，绿色外壳，黄色电量灯，侧面有挂扣 | 便携包 + 挂扣；与方形电池的工业感区分 |
| <img src="../../../public/icons/factory/Exoskeleton.png" width="40" height="40"> | **外骨骼** | `Exoskeleton.png` | `#8FA6BF` | `#E08A3C` | 一条机械外骨骼腿，钢灰框架，橙色关节电机，脚部有抓地爪 | 单腿外骨骼 + 橙色关节；与工程服的全身区分 |
| <img src="../../../public/icons/factory/Personal_robot.png" width="40" height="40"> | **个人机器人** | `Personal_robot.png` | `#46B3C9` | `#DCE6F2` | 一个小型悬浮机器人，青蓝球形身体，白色机械臂，底部有悬浮环 | 球形 + 悬浮环；与物流塔的固定塔身区分 |
| <img src="../../../public/icons/factory/Portable_fission_reactor.png" width="40" height="40"> | **便携核反应堆** | `Portable_fission_reactor.png` | `#7ED957` | `#8FA6BF` | 一个小型核反应堆背包，钢灰外壳，绿色发光核心，顶部有散热片 | 背包式 + 绿色核心；与核反应堆建筑的穹顶区分 |
| <img src="../../../public/icons/factory/Basic_suit.png" width="40" height="40"> | **基础工程服** | `Basic_suit.png` | `#2F5D8C` | `#8FA6BF` | 半身工程服胸像，深蓝装甲，钢灰肩甲，简单护目镜 | 无额外模块，轮廓最简洁；与强化/模块化区分 |
| <img src="../../../public/icons/factory/Reinforced_suit.png" width="40" height="40"> | **强化工程服** | `Reinforced_suit.png` | `#2F5D8C` | `#E08A3C` | 半身工程服胸像，深蓝装甲，橙色重型肩甲，胸口有加固板 | 橙色重肩甲 + 加固板；比基础服更宽 |
| <img src="../../../public/icons/factory/Modular_suit.png" width="40" height="40"> | **模块化工程服** | `Modular_suit.png` | `#2F5D8C` | `#A77BE0` | 半身工程服胸像，深蓝装甲，紫色模块插槽，肩部有小型机械臂 | 紫色模块槽 + 肩部机械臂；与强化服的橙色肩甲区分 |

## 载荷（5）

> 深蓝 / 绿色舱体 + 青蓝舷窗；种子、数据、物资、星图各有一个核心符号。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Seed_pod.png" width="40" height="40"> | **种子舱** | `Seed_pod.png` | `#4FAE72` | `#46B3C9` | 一个胶囊形种子舱，绿色外壳，青蓝舷窗，内部有幼苗剪影 | 幼苗剪影 + 胶囊舱；与物资舱的方形区分 |
| <img src="../../../public/icons/factory/Data_core.png" width="40" height="40"> | **数据核心** | `Data_core.png` | `#4C8FD9` | `#A77BE0` | 一个发光数据立方体，蓝色外壳，紫色数据纹路，悬浮在钢灰底座上 | 立方体 + 数据纹路；与处理单元的 PCB 区分 |
| <img src="../../../public/icons/factory/Industrial_seed.png" width="40" height="40"> | **工业种子** | `Industrial_seed.png` | `#C78A4A` | `#7ED957` | 一颗机械种子，琥珀色金属外壳，绿色发光芽芯，表面有齿轮纹 | 种子形 + 齿轮纹；与种子舱的胶囊区分 |
| <img src="../../../public/icons/factory/Cargo_pod.png" width="40" height="40"> | **物资舱** | `Cargo_pod.png` | `#8FA6BF` | `#D9A441` | 一个方形物资舱，钢灰外壳，琥珀色警示条，侧面有把手 | 方形舱 + 警示条；与种子舱的胶囊区分 |
| <img src="../../../public/icons/factory/Star_chart.png" width="40" height="40"> | **星图阵列** | `Star_chart.png` | `#2F5D8C` | `#E3C14B` | 一个全息星图投影器，深蓝底座，黄色星点连线，青蓝光幕 | 星点连线 + 全息光幕；与数据核心的立方体区分 |

## 锈群（6）

> 锈橙装甲 + 毒绿发光；合金、核心、残骸、神经索、蓝图、残片形态分开。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Rust_alloy.png" width="40" height="40"> | **锈蚀合金** | `Rust_alloy.png` | `#B85C38` | `#7ED957` | 一块锈蚀金属锭，橙锈外壳，裂缝中透出绿色微光 | 锈橙 + 绿色裂缝；与铁板/钢板的整洁区分 |
| <img src="../../../public/icons/factory/Neural_cord.png" width="40" height="40"> | **神经索** | `Neural_cord.png` | `#A77BE0` | `#46B3C9` | 一根有机神经索，紫色外皮，青蓝节点，末端分叉 | 有机曲线 + 发光节点；与铜线的机械线卷区分 |
| <img src="../../../public/icons/factory/Damaged_blueprint.png" width="40" height="40"> | **破损蓝图** | `Damaged_blueprint.png` | `#2F5D8C` | `#8FA6BF` | 一张破损蓝图，深蓝纸面，白色网格线，边缘撕裂，无文字 | 纸张撕裂 + 网格；与数据核心的立体区分 |
| <img src="../../../public/icons/factory/Cycle_shard.png" width="40" height="40"> | **循环残片** | `Cycle_shard.png` | `#B04A8A` | `#A77BE0` | 一块洋红色水晶碎片，内部有循环箭头状裂纹，边缘发光 | 洋红晶体 + 循环裂纹；与铀矿的绿色晶体区分 |
| <img src="../../../public/icons/factory/Rust_core.png" width="40" height="40"> | **锈群核心** | `Rust_core.png` | `#B85C38` | `#7ED957` | 一个锈蚀球体核心，橙色装甲板，中心绿色发光眼 | 球体 + 绿色核心眼；与核反应堆的穹顶区分 |
| <img src="../../../public/icons/factory/Rust_wreck.png" width="40" height="40"> | **锈群残骸** | `Rust_wreck.png` | `#8A5A3A` | `#3A3F47` | 一堆破损的机械残骸，锈橙装甲，断裂管道，绿色微光 | 不规则残骸堆；与完整建筑的轮廓区分 |

## 占位（1）

> 灰色金属立方 + 菱形空洞；不表达具体物品。

| 图标 | 名称 | 文件 | 主色 | 辅色 | 核心造型 | 区分要点 |
|---|---|---|---|---|---|---|
| <img src="../../../public/icons/factory/Placeholder.png" width="40" height="40"> | **未知物品占位图标** | `Placeholder.png` | `#8FA6BF` | `#4A5560` | 一个灰色金属立方体，正面有菱形空洞，内部微弱蓝光 | 中性灰 + 菱形空洞；不与其他物品混淆 |

## 落地

- 图标目录：`public/icons/factory/`，120 个 256×256 RGBA PNG，透明背景，主体约 86%（其中 105 枚见上文规范，15 枚为预置素材）。
- v2 已切换为正式图标目录，旧版 v1 已从项目中移除；切换前的外部备份仍在 `D:\PyPRG\_backup\Factory-Vue-icons-2026-12-03\`。
- 文件名与旧版一致，切换不需要改组件代码。
- 全部为本次生成的原创新图，不含 Factorio 素材、商标或水印；导出文件已清除生成器元数据。

## 预置图标（15）

以下 15 枚已投放并登记在 `src/content/packs/core/assets.json`，但**尚未在 `items.json` 中定义对应内容**，因此不在上文分类规范内。接入内容时请补齐本文的造型条目，或按现有风格扩展。

| 分组 | 文件 |
| --- | --- |
| 科技包（新增 6） | `Agricultural_pack.png`、`Cryogenic_pack.png`、`Electromagnetic_pack.png`、`Metallurgic_pack.png`、`Promethium_pack.png`、`Space_pack.png` |
| 模块等级（新增 9） | `Quality_module.png`、`Quality_module_lv2.png`、`Quality_module_lv3.png`、`Speed_module_lv2.png`、`Speed_module_lv3.png`、`Efficiency_module_lv2.png`、`Efficiency_module_lv3.png`、`Productivity_module_lv2.png`、`Productivity_module_lv3.png` |