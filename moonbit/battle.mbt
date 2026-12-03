// 波次战斗推进，对应 src/logic/factory/waves.ts 的 stepBattle。
// 输入输出为 JSON；弹药库存与战斗状态由 TS 应用。

priv struct AmmoDef {
  id : String
  rate : Double
  dps : Double
  minLevel : Int
}

priv struct BattleBuilding {
  kind : String
  level : Double
  enabled : Bool
}

priv struct TurretLoadoutState {
  levels : Array[Double]
  damage_multiplier : Double
}

fn ammo_defs() -> Array[AmmoDef] {
  [
    { id: "magazine", rate: 3.0, dps: 30.0, minLevel: 1 },
    { id: "piercingMagazine", rate: 2.4, dps: 60.0, minLevel: 6 },
    { id: "artilleryShell", rate: 1.0, dps: 120.0, minLevel: 11 },
  ]
}

fn parse_battle_buildings(factory : Json) -> Array[BattleBuilding] {
  let result : Array[BattleBuilding] = []
  if factory is Object(obj) {
    match obj.get("buildings") {
      Some(Array(items)) =>
        for item in items {
          result.push({
            kind: string_at(item, "type"),
            level: number_at(item, "level"),
            enabled: bool_at(item, "enabled"),
          })
        }
      _ => ()
    }
  }
  result
}

fn battle_defense_line(buildings : Array[BattleBuilding], wall_fortify : Bool) -> Double {
  let mut seconds = 40.0
  for building in buildings {
    if building.kind == "wall" && building.enabled {
      seconds = seconds + building.level * 20.0
      if wall_fortify {
        seconds = seconds + building.level * 10.0
      }
    }
  }
  seconds
}

fn battle_turret_loadout(buildings : Array[BattleBuilding], stock : Array[Double]) -> TurretLoadoutState {
  let ammo = ammo_defs()
  let levels : Array[Double] = [0.0, 0.0, 0.0]
  let mut level_weight = 0.0
  let mut damage_weight = 0.0
  for building in buildings {
    if building.kind != "turret" || !building.enabled {
      continue
    }
    let level = building.level.to_int()
    let mut pick = -1
    let mut first_usable = -1
    let mut i = 0
    while i < ammo.length() {
      if level >= ammo[i].minLevel {
        if first_usable < 0 {
          first_usable = i
        }
        if stock[i] > 0.0 {
          pick = i
          break
        }
      }
      i = i + 1
    }
    if pick < 0 {
      pick = first_usable
    }
    if pick < 0 {
      continue
    }
    levels[pick] = levels[pick] + building.level
    level_weight = level_weight + building.level
    damage_weight = damage_weight + building.level * (1.0 + (building.level - 1.0).max(0.0) * 0.05)
  }
  {
    levels: levels,
    damage_multiplier: if level_weight > 0.0 { damage_weight / level_weight } else { 1.0 },
  }
}

#export_name("step_battle")
pub fn step_battle(input_json : String) -> String {
  let root = @json.parse(input_json) catch {
    _ => return ""
  }
  let battle = if root is Object(obj) {
    match obj.get("battle") {
      Some(value) => value
      None => Json::null()
    }
  } else {
    Json::null()
  }
  let factory = if root is Object(obj) {
    match obj.get("factory") {
      Some(value) => value
      None => Json::null()
    }
  } else {
    Json::null()
  }
  let dt = number_at(root, "dt")
  let ammo = ammo_defs()
  let buildings = parse_battle_buildings(factory)
  let stock : Array[Double] = []
  for def in ammo {
    stock.push(nested_number(factory, "stock", def.id))
  }
  let ammo_used : Array[Double] = []
  for def in ammo {
    ammo_used.push(nested_number(battle, "ammoUsed", def.id))
  }

  let mut hp = number_at(battle, "hp")
  let mut progress = number_at(battle, "progress")
  let mut silent_seconds = number_at(battle, "silentSeconds")
  let overload = bool_at(battle, "overload")
  let mut finished = bool_at(battle, "finished")
  let mut won = bool_at(battle, "won")

  if !finished {
    let loadout = battle_turret_loadout(buildings, stock)
    let line = battle_defense_line(buildings, array_has_string(factory, "techs", "wallFortify"))
    let tech_boost =
      1.0 +
      0.25 * (if array_has_string(factory, "techs", "turretUpgrade") { 1.0 } else { 0.0 }) +
      0.1 * nested_number(factory, "infiniteResearch", "weapon")
    let mut dps = 0.0
    let mut fired = false

    let mut i = 0
    while i < ammo.length() {
      let level = loadout.levels[i]
      if level <= 0.0 {
        i = i + 1
        continue
      }
      let need = level * ammo[i].rate * dt
      let have = stock[i]
      if have <= 0.0 {
        i = i + 1
        continue
      }
      let used = need.min(have)
      stock[i] = have - used
      ammo_used[i] = ammo_used[i] + used
      let actual_level = used / (ammo[i].rate * dt)
      let boost = if overload { 1.5 } else { 1.0 }
      dps = dps + actual_level * ammo[i].dps * boost * tech_boost * loadout.damage_multiplier
      fired = true
      i = i + 1
    }

    if overload {
      let mut j = 0
      while j < ammo_used.length() {
        ammo_used[j] = ammo_used[j] * 2.0
        j = j + 1
      }
    }

    silent_seconds = if fired { 0.0 } else { silent_seconds + dt }
    hp = hp - dps * dt
    progress = progress + dt / line

    if hp <= 0.0 {
      hp = 0.0
      finished = true
      won = true
    } else if progress >= 1.0 || silent_seconds >= 10.0 {
      finished = true
      won = false
    }
  }

  let result : Json = {
    "battle": {
      "hp": hp,
      "progress": progress,
      "overload": overload,
      "silentSeconds": silent_seconds,
      "finished": finished,
      "won": won,
      "ammoUsed": {
        "magazine": ammo_used[0],
        "piercingMagazine": ammo_used[1],
        "artilleryShell": ammo_used[2],
      },
    },
    "stock": {
      "magazine": stock[0],
      "piercingMagazine": stock[1],
      "artilleryShell": stock[2],
    },
  }
  result.stringify()
}
