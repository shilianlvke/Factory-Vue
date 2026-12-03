// 引擎 tick 的研究阶段，对应 src/logic/factory/engine.ts 中 tickFactory 的实验室结算。
// 只处理研究，不包含电力、采掘、配方生产与发射井。

priv struct ResearchProgressEntry {
  tech_id : String
  mut value : Double
}

priv struct ResearchPack {
  id : String
  mut amount : Double
}

priv struct ResearchSlotIn {
  slot_index : Int
  tech_id : String
}

priv struct ResearchLabIn {
  index : Int
  level : Double
  speed_modules : Double
  slots : Array[ResearchSlotIn]
}

fn research_has_string(items : Array[String], target : String) -> Bool {
  for item in items {
    if item == target {
      return true
    }
  }
  false
}

fn nested_string_array(root : Json, object_key : String, key : String) -> Array[String] {
  let result : Array[String] = []
  if root is Object(obj) {
    match obj.get(object_key) {
      Some(Object(nested)) =>
        match nested.get(key) {
          Some(Array(items)) =>
            for item in items {
              if item is String(text) {
                result.push(text)
              }
            }
          _ => ()
        }
      _ => ()
    }
  }
  result
}

fn parse_research_progress(root : Json) -> Array[ResearchProgressEntry] {
  let result : Array[ResearchProgressEntry] = []
  if root is Object(obj) {
    match obj.get("researchProgress") {
      Some(Object(entries)) =>
        for tech_id, value in entries {
          if value is Number(amount, ..) {
            result.push({ tech_id: tech_id, value: amount })
          }
        }
      _ => ()
    }
  }
  result
}

fn progress_value(entries : Array[ResearchProgressEntry], tech_id : String) -> Double {
  for entry in entries {
    if entry.tech_id == tech_id {
      return entry.value
    }
  }
  0.0
}

fn set_progress_value(entries : Array[ResearchProgressEntry], tech_id : String, value : Double) -> Unit {
  for entry in entries {
    if entry.tech_id == tech_id {
      entry.value = value
      return
    }
  }
  entries.push({ tech_id: tech_id, value: value })
}

fn parse_research_labs(root : Json) -> Array[ResearchLabIn] {
  let result : Array[ResearchLabIn] = []
  if root is Object(obj) {
    match obj.get("labs") {
      Some(Array(items)) =>
        for item in items {
          let slots : Array[ResearchSlotIn] = []
          if item is Object(lab_obj) {
            match lab_obj.get("slots") {
              Some(Array(slot_items)) =>
                for slot in slot_items {
                  slots.push({
                    slot_index: number_at(slot, "slotIndex").to_int(),
                    tech_id: string_at(slot, "techId"),
                  })
                }
              _ => ()
            }
          }
          result.push({
            index: number_at(item, "index").to_int(),
            level: number_at(item, "level"),
            speed_modules: number_at(item, "speedModules"),
            slots: slots,
          })
        }
      _ => ()
    }
  }
  result
}

fn parse_research_packs(root : Json) -> Array[ResearchPack] {
  let result : Array[ResearchPack] = []
  let ids = [
    "automationPack", "logisticPack", "chemicalPack", "militaryPack", "productionPack", "utilityPack",
  ]
  for id in ids {
    result.push({ id: id, amount: nested_number(root, "stock", id) })
  }
  result
}

fn pack_value(packs : Array[ResearchPack], id : String) -> Double {
  for pack in packs {
    if pack.id == id {
      return pack.amount
    }
  }
  0.0
}

fn set_pack_value(packs : Array[ResearchPack], id : String, value : Double) -> Unit {
  for pack in packs {
    if pack.id == id {
      pack.amount = value
      return
    }
  }
}

#export_name("tick_research")
pub fn tick_research(input_json : String) -> String {
  let root = @json.parse(input_json) catch {
    _ => return ""
  }
  let ratio = number_at(root, "ratio")
  let dt = number_at(root, "dt")
  let techs = string_array(root, "techs")
  let progress = parse_research_progress(root)
  let initial_packs = parse_research_packs(root)
  let packs = parse_research_packs(root)
  let labs = parse_research_labs(root)
  let researched : Array[String] = []
  let consumed : Array[Json] = []
  let labs_out : Array[Json] = []

  for lab in labs {
    let lab_speed = (1.0 + (lab.level - 1.0).max(0.0) * 0.15) *
      (1.0 + lab.speed_modules * 0.2)
    let research_power = if research_has_string(techs, "power") { ratio } else { 1.0 }
    let slots_out : Array[Json] = []
    for slot in lab.slots {
      let tech_id = slot.tech_id
      if tech_id == "" {
        slots_out.push({ "slotIndex": slot.slot_index, "techId": "", "status": "idle" })
        continue
      }
      let cost = match nested_number_opt(root, "techCosts", tech_id) {
        Some(value) => value
        None => {
          slots_out.push({ "slotIndex": slot.slot_index, "techId": "", "status": "idle" })
          continue
        }
      }
      if research_has_string(techs, tech_id) {
        slots_out.push({ "slotIndex": slot.slot_index, "techId": "", "status": "idle" })
        continue
      }
      if research_power <= 0.0 {
        slots_out.push({ "slotIndex": slot.slot_index, "techId": tech_id, "status": "undervolt" })
        continue
      }
      let layer = nested_number(root, "techLayers", tech_id).to_int()
      let layer_packs = nested_string_array(root, "packsByLayer", layer.to_string())
      let use_packs = if layer_packs.length() > 0 {
        layer_packs
      } else {
        nested_string_array(root, "packsByLayer", "1")
      }
      let mut available = 0.0
      let mut first = true
      for pack in use_packs {
        let amount = pack_value(packs, pack)
        available = if first { amount } else { available.min(amount) }
        first = false
      }
      if available <= 0.0 {
        slots_out.push({ "slotIndex": slot.slot_index, "techId": tech_id, "status": "starved" })
        continue
      }
      let units = dt * lab_speed * research_power
      let consumed_units = units.min(available)
      for pack in use_packs {
        set_pack_value(packs, pack, pack_value(packs, pack) - consumed_units)
      }
      let next = progress_value(progress, tech_id) + consumed_units
      if next >= cost {
        set_progress_value(progress, tech_id, 0.0)
        techs.push(tech_id)
        researched.push(tech_id)
        slots_out.push({ "slotIndex": slot.slot_index, "techId": "", "status": "idle" })
      } else {
        set_progress_value(progress, tech_id, next)
        slots_out.push({ "slotIndex": slot.slot_index, "techId": tech_id, "status": "running" })
      }
    }
    labs_out.push({ "index": lab.index, "slots": slots_out })
  }

  for i in 0..<packs.length() {
    let diff = initial_packs[i].amount - packs[i].amount
    if diff > 0.0 {
      consumed.push({ "material": packs[i].id, "amount": diff })
    }
  }
  let stock_out : Array[Json] = []
  for pack in packs {
    stock_out.push({ "material": pack.id, "amount": pack.amount })
  }
  let progress_out : Array[Json] = []
  for entry in progress {
    progress_out.push({ "techId": entry.tech_id, "progress": entry.value })
  }
  let techs_out : Array[Json] = []
  for tech in techs {
    techs_out.push(Json::string(tech))
  }
  let researched_out : Array[Json] = []
  for tech in researched {
    researched_out.push(Json::string(tech))
  }
  let result : Json = {
    "labs": labs_out,
    "stock": stock_out,
    "progress": progress_out,
    "techs": techs_out,
    "researched": researched_out,
    "consumed": consumed,
  }
  result.stringify()
}
