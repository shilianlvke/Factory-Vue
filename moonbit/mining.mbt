// 引擎 tick 的采掘阶段，对应 src/logic/factory/engine.ts 的采掘循环与 miningRate。
// 建筑配置、材料流体标记与库存上限由 TS 传入。

priv struct MiningSlotState {
  slot_index : Int
  mut recipe_id : String
  mut progress : Double
  mut status : String
}

priv struct MiningBuildingState {
  index : Int
  kind : String
  enabled : Bool
  level : Double
  coal_mode : Bool
  yield_per_slot : Double
  coal_per_slot : Double
  power_per_slot : Double
  can_electrify : Bool
  coal_speed_factor : Double
  slots : Array[MiningSlotState]
}

priv struct MiningMat {
  id : String
  mut amount : Double
}

fn parse_mining_mats(root : Json, key : String) -> Array[MiningMat] {
  let result : Array[MiningMat] = []
  if root is Object(obj) {
    match obj.get(key) {
      Some(Object(entries)) =>
        for id, value in entries {
          if value is Number(amount, ..) {
            result.push({ id: id, amount: amount })
          }
        }
      _ => ()
    }
  }
  result
}

fn mat_value(items : Array[MiningMat], id : String) -> Double {
  for item in items {
    if item.id == id {
      return item.amount
    }
  }
  0.0
}

fn set_mat_value(items : Array[MiningMat], id : String, amount : Double) -> Unit {
  for item in items {
    if item.id == id {
      item.amount = amount
      return
    }
  }
  items.push({ id: id, amount: amount })
}

fn add_mat_value(items : Array[MiningMat], id : String, amount : Double) -> Unit {
  set_mat_value(items, id, mat_value(items, id) + amount)
}

fn parse_mining_buildings(root : Json) -> Array[MiningBuildingState] {
  let result : Array[MiningBuildingState] = []
  if root is Object(obj) {
    match obj.get("buildings") {
      Some(Array(items)) =>
        for item in items {
          let slots : Array[MiningSlotState] = []
          if item is Object(building) {
            match building.get("slots") {
              Some(Array(slot_items)) =>
                for slot in slot_items {
                  slots.push({
                    slot_index: number_at(slot, "slotIndex").to_int(),
                    recipe_id: string_at(slot, "recipeId"),
                    progress: number_at(slot, "progress"),
                    status: string_at(slot, "status"),
                  })
                }
              _ => ()
            }
          }
          result.push({
            index: number_at(item, "index").to_int(),
            kind: string_at(item, "type"),
            enabled: bool_at(item, "enabled"),
            level: number_at(item, "level"),
            coal_mode: bool_at(item, "coalMode"),
            yield_per_slot: number_at(item, "yieldPerSlot"),
            coal_per_slot: number_at(item, "coalPerSlot"),
            power_per_slot: number_at(item, "powerPerSlot"),
            can_electrify: bool_at(item, "canElectrify"),
            coal_speed_factor: number_at(item, "coalSpeedFactor"),
            slots: slots,
          })
        }
      _ => ()
    }
  }
  result
}

fn mining_ore_allowed(
  kind : String,
  ore : String,
  techs : Array[String],
  mineable : Array[String],
  fluid_materials : Array[String]
) -> Bool {
  if kind == "waterPump" {
    return ore == "water"
  }
  if kind == "oilWell" {
    return ore == "crudeOil"
  }
  if kind == "ventValve" {
    return fluid_materials.contains(ore)
  }
  if kind != "mine" {
    return false
  }
  if !mineable.contains(ore) {
    return false
  }
  if ore == "uraniumOre" && !techs.contains("nuclear") {
    return false
  }
  true
}

fn mining_rate(
  building : MiningBuildingState,
  ore : String,
  techs : Array[String],
  infinite_mining : Double,
  equipment_speed_bonus : Double,
  ore_reserve : Array[MiningMat],
  ore_reserve_max : Array[MiningMat],
  oil_decay_floor : Double
) -> Double {
  let mut rate = building.yield_per_slot * (1.0 + (building.level - 1.0).max(0.0) * 0.2)
  if building.can_electrify {
    if building.coal_mode {
      rate = rate * building.coal_speed_factor
    } else {
      rate = rate * (1.0 + 0.1 * (if techs.contains("miningEfficiency") { 1.0 } else { 0.0 }))
    }
  }
  rate = rate * (1.0 + 0.02 * infinite_mining)
  rate = rate * (1.0 + equipment_speed_bonus)
  if building.kind == "oilWell" {
    let max = mat_value(ore_reserve_max, "crudeOil")
    let left = mat_value(ore_reserve, "crudeOil")
    let ratio = if max > 0.0 { left / max } else { 1.0 }
    rate = rate * oil_decay_floor.max(ratio)
  } else if ore != "" {
    let max = mat_value(ore_reserve_max, ore)
    let left = mat_value(ore_reserve, ore)
    let ratio = if max > 0.0 { left / max } else { 1.0 }
    rate = rate * (if ratio > 0.4 { 1.0 } else if ratio > 0.2 { 0.5 } else { 0.2 })
  }
  rate
}

fn mining_push_stock(
  stock : Array[MiningMat],
  fluids : Array[MiningMat],
  material : String,
  fluid_materials : Array[String],
  amount : Double,
  solid_cap : Double,
  fluid_cap : Double
) -> Bool {
  if fluid_materials.contains(material) {
    let current = mat_value(fluids, material)
    if current + amount > fluid_cap {
      return false
    }
    set_mat_value(fluids, material, current + amount)
    true
  } else {
    let current = mat_value(stock, material)
    if current + amount > solid_cap {
      return false
    }
    set_mat_value(stock, material, current + amount)
    true
  }
}

#export_name("tick_mining")
pub fn tick_mining(input_json : String) -> String {
  let root = @json.parse(input_json) catch {
    _ => return ""
  }
  let dt = number_at(root, "dt")
  let ratio = number_at(root, "ratio")
  let techs = string_array(root, "techs")
  let mineable = string_array(root, "mineable")
  let fluid_materials = string_array(root, "fluidMaterials")
  let material_ids = string_array(root, "materialIds")
  let infinite_mining = number_at(root, "infiniteMining")
  let equipment_speed_bonus = number_at(root, "equipmentSpeedBonus")
  let oil_decay_floor = nested_number(root, "config", "oilDecayFloor")
  let solid_cap = number_at(root, "solidCap")
  let fluid_cap = number_at(root, "fluidCap")
  let stock = parse_mining_mats(root, "stock")
  let fluids = parse_mining_mats(root, "fluids")
  let ore_reserve = parse_mining_mats(root, "oreReserve")
  let ore_reserve_max = parse_mining_mats(root, "oreReserveMax")
  let mut oil_extracted = number_at(root, "oilExtracted")
  let buildings = parse_mining_buildings(root)
  let produced : Array[MiningMat] = []
  let consumed : Array[MiningMat] = []

  for building in buildings {
    if !building.enabled || building.yield_per_slot <= 0.0 {
      continue
    }
    for slot in building.slots {
      if slot.recipe_id == "" {
        continue
      }
      let ore = slot.recipe_id
      if !material_ids.contains(ore) {
        continue
      }
      if !mining_ore_allowed(building.kind, ore, techs, mineable, fluid_materials) {
        slot.recipe_id = ""
        slot.progress = 0.0
        slot.status = "idle"
        continue
      }
      if building.coal_mode {
        let need = building.coal_per_slot * dt
        if mat_value(stock, "coal") < need {
          slot.status = "starved"
          continue
        }
        set_mat_value(stock, "coal", mat_value(stock, "coal") - need)
        add_mat_value(consumed, "coal", need)
      } else if building.power_per_slot > 0.0 && ratio <= 0.0 {
        slot.status = "undervolt"
        continue
      }
      let speed = mining_rate(
        building,
        ore,
        techs,
        infinite_mining,
        equipment_speed_bonus,
        ore_reserve,
        ore_reserve_max,
        oil_decay_floor,
      )
      let multiplier = if building.coal_mode || building.power_per_slot <= 0.0 { 1.0 } else { ratio }
      slot.progress = slot.progress + speed * multiplier * dt
      while slot.progress >= 1.0 {
        let infinite_water = building.kind == "waterPump" && ore == "water"
        if !infinite_water && mat_value(ore_reserve, ore) < 1.0 {
          break
        }
        if !mining_push_stock(stock, fluids, ore, fluid_materials, 1.0, solid_cap, fluid_cap) {
          slot.status = "blocked"
          break
        }
        if !infinite_water {
          set_mat_value(ore_reserve, ore, mat_value(ore_reserve, ore) - 1.0)
        }
        if building.kind == "oilWell" {
          oil_extracted = oil_extracted + 1.0
        }
        add_mat_value(produced, ore, 1.0)
        slot.progress = slot.progress - 1.0
        slot.status = "running"
      }
    }
  }

  let buildings_out : Array[Json] = []
  for building in buildings {
    let slots : Array[Json] = []
    for slot in building.slots {
      slots.push({
        "slotIndex": slot.slot_index,
        "recipeId": slot.recipe_id,
        "progress": slot.progress,
        "status": slot.status,
      })
    }
    buildings_out.push({ "index": building.index, "slots": slots })
  }
  let produced_out : Array[Json] = []
  for item in produced {
    produced_out.push({ "material": item.id, "amount": item.amount })
  }
  let consumed_out : Array[Json] = []
  for item in consumed {
    consumed_out.push({ "material": item.id, "amount": item.amount })
  }
  let stock_out : Array[Json] = []
  for item in stock {
    stock_out.push({ "material": item.id, "amount": item.amount })
  }
  let fluids_out : Array[Json] = []
  for item in fluids {
    fluids_out.push({ "material": item.id, "amount": item.amount })
  }
  let reserve_out : Array[Json] = []
  for item in ore_reserve {
    reserve_out.push({ "material": item.id, "amount": item.amount })
  }
  let result : Json = {
    "buildings": buildings_out,
    "stock": stock_out,
    "fluids": fluids_out,
    "oreReserve": reserve_out,
    "oilExtracted": oil_extracted,
    "produced": produced_out,
    "consumed": consumed_out,
  }
  result.stringify()
}
