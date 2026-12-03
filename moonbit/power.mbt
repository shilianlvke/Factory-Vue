// 引擎 tick 的电力阶段，对应 src/logic/factory/engine.ts 的 powerSources + 调度 + 蓄电。
// 需求值由 TS 侧预计算传入；这里负责装机、燃料、调度、蓄电与电源槽状态。

priv struct PowerSlot {
  slot_index : Int
  power_machine : String
  mut status : String
}

priv struct PowerBuildingState {
  index : Int
  kind : String
  enabled : Bool
  level : Double
  fuel_type : String
  slots : Array[PowerSlot]
}

priv struct PowerSourceStats {
  mut installed : Double
  mut available : Double
  mut used : Double
}

priv struct SourceUse {
  mut water : Double
  mut coal : Double
  mut solid_fuel : Double
  mut petroleum_gas : Double
  mut nuclear_fuel : Double
  mut depleted : Double
}

fn power_config(root : Json, key : String) -> Double {
  nested_number(root, "config", key)
}

fn parse_power_buildings(root : Json) -> Array[PowerBuildingState] {
  let result : Array[PowerBuildingState] = []
  if root is Object(obj) {
    match obj.get("buildings") {
      Some(Array(items)) =>
        for item in items {
          let slots : Array[PowerSlot] = []
          if item is Object(building) {
            match building.get("slots") {
              Some(Array(slot_items)) =>
                for slot in slot_items {
                  slots.push({
                    slot_index: number_at(slot, "slotIndex").to_int(),
                    power_machine: string_at(slot, "powerMachine"),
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
            fuel_type: string_at(item, "fuelType"),
            slots: slots,
          })
        }
      _ => ()
    }
  }
  result
}

fn power_priority(root : Json) -> Array[String] {
  let allowed = ["solar", "nuclear", "thermal"]
  let result : Array[String] = []
  for key in string_array(root, "powerPriority") {
    if allowed.contains(key) && !result.contains(key) {
      result.push(key)
    }
  }
  for key in allowed {
    if !result.contains(key) {
      result.push(key)
    }
  }
  result
}

fn power_stats_for(key : String, solar : PowerSourceStats, thermal : PowerSourceStats, nuclear : PowerSourceStats) -> PowerSourceStats {
  if key == "solar" {
    solar
  } else if key == "nuclear" {
    nuclear
  } else {
    thermal
  }
}

#export_name("tick_power")
pub fn tick_power(input_json : String) -> String {
  let root = @json.parse(input_json) catch {
    _ => return ""
  }
  let now = number_at(root, "now")
  let dt = number_at(root, "dt")
  let demand = number_at(root, "demand")
  let satellite_power = number_at(root, "satellitePower").max(0.0)
  let mut stored_energy = number_at(root, "storedEnergy")
  let day_seconds = power_config(root, "daySeconds")
  let night_seconds = power_config(root, "nightSeconds")
  let solar_per_level = power_config(root, "solarPerLevel")
  let accumulator_capacity_per_level = power_config(root, "accumulatorCapacityPerLevel")
  let accumulator_output_per_level = power_config(root, "accumulatorOutputPerLevel")
  let steam_engine_power = power_config(root, "steamEnginePower")
  let steam_engine_water = power_config(root, "steamEngineWater")
  let steam_turbine_power = power_config(root, "steamTurbinePower")
  let steam_turbine_water = power_config(root, "steamTurbineWater")
  let boiler_coal = power_config(root, "boilerCoal")
  let boiler_solid = power_config(root, "boilerSolid")
  let boiler_gas = power_config(root, "boilerGas")
  let reactor_fuel = power_config(root, "reactorFuel")

  let solar : PowerSourceStats = { installed: 0.0, available: 0.0, used: 0.0 }
  let thermal : PowerSourceStats = { installed: 0.0, available: 0.0, used: 0.0 }
  let nuclear : PowerSourceStats = { installed: 0.0, available: 0.0, used: 0.0 }
  let mut water = nested_number(root, "fluids", "water")
  let mut petroleum_gas = nested_number(root, "fluids", "petroleumGas")
  let mut coal = nested_number(root, "stock", "coal")
  let mut solid_fuel = nested_number(root, "stock", "solidFuel")
  let mut nuclear_fuel = nested_number(root, "stock", "nuclearFuelCell")
  let mut depleted = nested_number(root, "stock", "depletedNuclearFuelCell")
  let thermal_use : SourceUse = {
    water: 0.0,
    coal: 0.0,
    solid_fuel: 0.0,
    petroleum_gas: 0.0,
    nuclear_fuel: 0.0,
    depleted: 0.0,
  }
  let nuclear_use : SourceUse = {
    water: 0.0,
    coal: 0.0,
    solid_fuel: 0.0,
    petroleum_gas: 0.0,
    nuclear_fuel: 0.0,
    depleted: 0.0,
  }
  let buildings = parse_power_buildings(root)

  solar.installed = solar.installed + satellite_power
  solar.available = solar.available + satellite_power

  for building in buildings {
    if !building.enabled {
      continue
    }
    if building.kind == "solarArray" {
      let installed = solar_per_level * building.level
      solar.installed = solar.installed + installed
      let phase = now % day_seconds
      if phase < day_seconds - night_seconds {
        solar.available = solar.available + installed
      }
      continue
    }
    let is_thermal = building.kind == "boiler"
    let is_nuclear = building.kind == "nuclearReactor"
    if !is_thermal && !is_nuclear {
      continue
    }
    let machine = if is_thermal { "steamEngine" } else { "steamTurbine" }
    let per_machine = if is_thermal { steam_engine_power } else { steam_turbine_power }
    let water_per_machine = if is_thermal { steam_engine_water } else { steam_turbine_water }
    for slot in building.slots {
      if slot.power_machine != machine {
        slot.status = "idle"
        continue
      }
      if is_thermal {
        thermal.installed = thermal.installed + per_machine
      } else {
        nuclear.installed = nuclear.installed + per_machine
      }
      let water_need = water_per_machine * dt
      if water < water_need {
        slot.status = "starved"
        continue
      }
      if is_thermal {
        let fuel = if building.fuel_type == "" { "coal" } else { building.fuel_type }
        let fuel_need = if fuel == "petroleumGas" {
          boiler_gas * dt
        } else if fuel == "solidFuel" {
          boiler_solid * dt
        } else {
          boiler_coal * dt
        }
        let has_fuel = if fuel == "petroleumGas" {
          petroleum_gas >= fuel_need
        } else if fuel == "solidFuel" {
          solid_fuel >= fuel_need
        } else {
          coal >= fuel_need
        }
        if !has_fuel {
          slot.status = "starved"
          continue
        }
        water = water - water_need
        thermal_use.water = thermal_use.water + water_need
        if fuel == "petroleumGas" {
          petroleum_gas = petroleum_gas - fuel_need
          thermal_use.petroleum_gas = thermal_use.petroleum_gas + fuel_need
        } else if fuel == "solidFuel" {
          solid_fuel = solid_fuel - fuel_need
          thermal_use.solid_fuel = thermal_use.solid_fuel + fuel_need
        } else {
          coal = coal - fuel_need
          thermal_use.coal = thermal_use.coal + fuel_need
        }
      } else {
        let fuel_need = reactor_fuel * dt
        if nuclear_fuel < fuel_need {
          slot.status = "starved"
          continue
        }
        water = water - water_need
        nuclear_fuel = nuclear_fuel - fuel_need
        depleted = depleted + fuel_need
        nuclear_use.water = nuclear_use.water + water_need
        nuclear_use.nuclear_fuel = nuclear_use.nuclear_fuel + fuel_need
        nuclear_use.depleted = nuclear_use.depleted + fuel_need
      }
      if is_thermal {
        thermal.available = thermal.available + per_machine
      } else {
        nuclear.available = nuclear.available + per_machine
      }
      slot.status = "running"
    }
  }

  let mut accumulator_capacity = 0.0
  let mut accumulator_output = 0.0
  for building in buildings {
    if building.enabled && building.kind == "accumulatorBank" {
      accumulator_capacity = accumulator_capacity + accumulator_capacity_per_level * building.level
      accumulator_output = accumulator_output + accumulator_output_per_level * building.level
    }
  }
  if accumulator_capacity > 0.0 {
    solar.installed = solar.installed + accumulator_output
  }
  let night = now % day_seconds >= day_seconds - night_seconds
  let storage_power = if accumulator_capacity > 0.0 && night {
    accumulator_output.min((stored_energy * 1000.0) / dt.max(0.001))
  } else {
    0.0
  }

  let priority = power_priority(root)
  let mut remaining = demand
  let mut storage_used = 0.0
  for key in priority {
    let available = power_stats_for(key, solar, thermal, nuclear).available
    let capacity = available + (if key == "solar" { storage_power } else { 0.0 })
    let used = remaining.min(capacity)
    if key == "solar" && storage_power > 0.0 {
      let panel_used = used.min(solar.available)
      storage_used = storage_used + storage_power.min(used - panel_used)
    }
    if key == "solar" {
      solar.used = used
    } else if key == "nuclear" {
      nuclear.used = used
    } else {
      thermal.used = used
    }
    remaining = remaining - used
  }

  let unmet = remaining
  // 按实际调度比例返还备用电站的燃料，并更新备用/断料状态
  for source in ["thermal", "nuclear"] {
    let stats = power_stats_for(source, solar, thermal, nuclear)
    let dispatched = if stats.available > 0.0 { (stats.used / stats.available).min(1.0) } else { 0.0 }
    let unused = (1.0 - dispatched).max(0.0)
    let source_use = if source == "thermal" { thermal_use } else { nuclear_use }
    if unused > 0.0 {
      water = water + source_use.water * unused
      if source == "thermal" {
        coal = coal + source_use.coal * unused
        solid_fuel = solid_fuel + source_use.solid_fuel * unused
        petroleum_gas = petroleum_gas + source_use.petroleum_gas * unused
      } else {
        nuclear_fuel = nuclear_fuel + source_use.nuclear_fuel * unused
        depleted = (depleted - source_use.depleted * unused).max(0.0)
      }
    }
    if dispatched >= 0.999 {
      continue
    }
    for building in buildings {
      let matches = (source == "thermal" && building.kind == "boiler") ||
        (source == "nuclear" && building.kind == "nuclearReactor")
      if !matches {
        continue
      }
      for slot in building.slots {
        if slot.power_machine == "" {
          continue
        }
        if stats.used <= 0.0 {
          slot.status = if unmet > 0.0 { "starved" } else { "standby" }
        } else if slot.status == "starved" && unmet <= 0.0 {
          slot.status = "standby"
        }
      }
    }
  }

  let consumed_water =
    thermal_use.water * (if thermal.available > 0.0 { (thermal.used / thermal.available).min(1.0) } else { 0.0 }) +
    nuclear_use.water * (if nuclear.available > 0.0 { (nuclear.used / nuclear.available).min(1.0) } else { 0.0 })
  let consumed_coal = thermal_use.coal * (if thermal.available > 0.0 { (thermal.used / thermal.available).min(1.0) } else { 0.0 })
  let consumed_solid = thermal_use.solid_fuel * (if thermal.available > 0.0 { (thermal.used / thermal.available).min(1.0) } else { 0.0 })
  let consumed_gas = thermal_use.petroleum_gas * (if thermal.available > 0.0 { (thermal.used / thermal.available).min(1.0) } else { 0.0 })
  let consumed_nuclear = nuclear_use.nuclear_fuel * (if nuclear.available > 0.0 { (nuclear.used / nuclear.available).min(1.0) } else { 0.0 })

  let panel_used = (solar.used - storage_used).max(0.0)
  let surplus = (solar.available - panel_used).max(0.0)
  stored_energy = (stored_energy + (surplus * dt) / 1000.0 - (storage_used * dt) / 1000.0)
    .max(0.0)
    .min(accumulator_capacity)
  let supplied = demand - remaining
  let ratio = if demand > 0.0 { (supplied / demand).min(1.0) } else { 1.0 }

  let slots_out : Array[Json] = []
  for building in buildings {
    if building.kind == "boiler" || building.kind == "nuclearReactor" {
      let slots : Array[Json] = []
      for slot in building.slots {
        if slot.power_machine != "" {
          slots.push({ "slotIndex": slot.slot_index, "status": slot.status })
        }
      }
      slots_out.push({ "index": building.index, "slots": slots })
    }
  }

  let stats_out : Json = {
    "thermal": { "installed": thermal.installed, "available": thermal.available, "used": thermal.used },
    "solar": { "installed": solar.installed, "available": solar.available, "used": solar.used },
    "nuclear": { "installed": nuclear.installed, "available": nuclear.available, "used": nuclear.used },
    "demand": demand,
    "supplied": supplied,
  }
  let consumed_out : Array[Json] = []
  if consumed_water > 0.0 {
    consumed_out.push({ "material": "water", "amount": consumed_water })
  }
  if consumed_coal > 0.0 {
    consumed_out.push({ "material": "coal", "amount": consumed_coal })
  }
  if consumed_solid > 0.0 {
    consumed_out.push({ "material": "solidFuel", "amount": consumed_solid })
  }
  if consumed_gas > 0.0 {
    consumed_out.push({ "material": "petroleumGas", "amount": consumed_gas })
  }
  if consumed_nuclear > 0.0 {
    consumed_out.push({ "material": "nuclearFuelCell", "amount": consumed_nuclear })
  }
  let result : Json = {
    "ratio": ratio,
    "storedEnergy": stored_energy,
    "fluids": { "water": water, "petroleumGas": petroleum_gas },
    "stock": {
      "coal": coal,
      "solidFuel": solid_fuel,
      "nuclearFuelCell": nuclear_fuel,
      "depletedNuclearFuelCell": depleted,
    },
    "powerStats": stats_out,
    "slots": slots_out,
    "consumed": consumed_out,
  }
  result.stringify()
}
