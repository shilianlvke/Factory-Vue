// 配方生产阶段的槽位速度计算，对应 src/logic/factory/engine.ts 的 slotSpeed。
// 配方、建筑与模块配置由 TS 传入，一次批量返回所有槽位速度。

priv struct RecipeSpeedIn {
  building_type : String
  level : Double
  coal_mode : Bool
  coal_speed_factor : Double
  speed_modules : Double
  building_speed : Double
  recipe_id : String
  category : String
  outputs_fluid : Bool
}

fn parse_recipe_speed_inputs(root : Json) -> Array[RecipeSpeedIn] {
  let result : Array[RecipeSpeedIn] = []
  if root is Object(obj) {
    match obj.get("slots") {
      Some(Array(items)) =>
        for item in items {
          result.push({
            building_type: string_at(item, "type"),
            level: number_at(item, "level"),
            coal_mode: bool_at(item, "coalMode"),
            coal_speed_factor: number_at(item, "coalSpeedFactor"),
            speed_modules: number_at(item, "speedModules"),
            building_speed: number_at(item, "buildingSpeed"),
            recipe_id: string_at(item, "recipeId"),
            category: string_at(item, "category"),
            outputs_fluid: bool_at(item, "outputsFluid"),
          })
        }
      _ => ()
    }
  }
  result
}

fn recipe_bonus_value(root : Json, recipe_id : String) -> Double {
  nested_number(root, "recipeBonus", recipe_id)
}

#export_name("tick_recipe_speeds")
pub fn tick_recipe_speeds(input_json : String) -> String {
  let root = @json.parse(input_json) catch {
    _ => return ""
  }
  let techs = string_array(root, "techs")
  let infinite_smelting = number_at(root, "infiniteSmelting")
  let equipment_speed_bonus = number_at(root, "equipmentSpeedBonus")
  let fluid_throughput = number_at(root, "fluidThroughput")
  let slots = parse_recipe_speed_inputs(root)
  let speeds : Array[Json] = []
  for slot in slots {
    let mut speed = slot.building_speed * (1.0 + (slot.level - 1.0).max(0.0) * 0.2)
    if slot.coal_mode {
      speed = speed * slot.coal_speed_factor
    }
    speed = speed * (1.0 + slot.speed_modules * 0.2)
    if slot.category == "smelt" {
      speed = speed * (1.0 + 0.1 * (if techs.contains("smeltingOptimization") { 1.0 } else { 0.0 }) + 0.05 * infinite_smelting)
    }
    if slot.building_type == "assembler" {
      speed = speed * (1.0 + 0.1 * (if techs.contains("advancedAssembly") { 1.0 } else { 0.0 }))
    }
    speed = speed * (1.0 + recipe_bonus_value(root, slot.recipe_id))
    speed = speed * (1.0 + equipment_speed_bonus)
    if slot.outputs_fluid {
      speed = speed * fluid_throughput / 100.0
    }
    speeds.push(Json::number(speed))
  }
  let result : Json = { "speeds": speeds }
  result.stringify()
}
