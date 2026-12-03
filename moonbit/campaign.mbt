// 战役目标判定，对应 src/logic/factory/campaign.ts 的 isGoalMet / goalProgress / isQuestComplete。
// 输入使用扁平化 JSON 快照，避免跨 FFI 传对象图；任务表仍由 TS 侧提供。

fn number_at(root : Json, key : String) -> Double {
  if root is Object(obj) {
    match obj.get(key) {
      Some(Number(value, ..)) => value
      _ => 0.0
    }
  } else {
    0.0
  }
}

fn string_at(root : Json, key : String) -> String {
  if root is Object(obj) {
    match obj.get(key) {
      Some(String(value)) => value
      _ => ""
    }
  } else {
    ""
  }
}

fn nested_number(root : Json, object_key : String, key : String) -> Double {
  match nested_number_opt(root, object_key, key) {
    Some(value) => value
    None => 0.0
  }
}

fn nested_number_opt(root : Json, object_key : String, key : String) -> Double? {
  if root is Object(obj) {
    match obj.get(object_key) {
      Some(Object(nested)) =>
        match nested.get(key) {
          Some(Number(value, ..)) => Some(value)
          _ => None
        }
      _ => None
    }
  } else {
    None
  }
}

fn array_has_string(root : Json, key : String, target : String) -> Bool {
  if root is Object(obj) {
    match obj.get(key) {
      Some(Array(items)) => {
        let mut found = false
        for item in items {
          if item is String(text) && text == target {
            found = true
          }
        }
        found
      }
      _ => false
    }
  } else {
    false
  }
}

fn goal_current(context : Json, goal : Json) -> Double {
  let kind = string_at(goal, "type")
  let target = string_at(goal, "target")
  if kind == "produce" {
    match nested_number_opt(context, "productionMaterialRates", target) {
      Some(value) => value
      None =>
        match nested_number_opt(context, "productionRates", target) {
          Some(value) => value
          None => 0.0
        }
    }
  } else if kind == "building" {
    nested_number(context, "buildingCounts", target)
  } else if kind == "buildingLevel" {
    nested_number(context, "buildingLevels", target)
  } else if kind == "buildingTotal" {
    number_at(context, "buildingTotal")
  } else if kind == "material" {
    nested_number(context, "materials", target)
  } else if kind == "payload" {
    nested_number(context, "payloads", target)
  } else if kind == "ship" {
    nested_number(context, "ships", target)
  } else if kind == "research" {
    if array_has_string(context, "techs", target) {
      1.0
    } else {
      0.0
    }
  } else if kind == "wave" {
    nested_number(context, "clearCounts", target)
  } else if kind == "outpost" {
    number_at(context, "outposts")
  } else if kind == "routeCapacity" {
    number_at(context, "routeCapacity")
  } else if kind == "cycle" {
    number_at(context, "cycle")
  } else if kind == "launch" {
    number_at(context, "launchCount")
  } else if kind == "powerMachine" {
    nested_number(context, "powerMachines", target)
  } else {
    0.0
  }
}

fn goal_complete(context : Json, goal : Json) -> Bool {
  goal_current(context, goal) >= number_at(goal, "amount")
}

#export_name("campaign_eval_goals")
pub fn campaign_eval_goals(context_json : String, goals_json : String) -> String {
  let context = @json.parse(context_json) catch {
    _ => return ""
  }
  let goals = @json.parse(goals_json) catch {
    _ => return ""
  }
  if goals is Array(items) {
    let mut output = ""
    for goal in items {
      let current = goal_current(context, goal)
      let amount = number_at(goal, "amount")
      let met = if current >= amount { 1 } else { 0 }
      output = output + met.to_string() + "," + current.to_string() + "," + amount.to_string() + "\n"
    }
    output
  } else {
    ""
  }
}

#export_name("campaign_complete_quests")
pub fn campaign_complete_quests(context_json : String, quests_json : String) -> String {
  let context = @json.parse(context_json) catch {
    _ => return ""
  }
  let quests = @json.parse(quests_json) catch {
    _ => return ""
  }
  if quests is Array(items) {
    let mut output = ""
    for quest in items {
      let id = string_at(quest, "id")
      let mut complete = true
      if quest is Object(obj) {
        match obj.get("main") {
          Some(main) => if !goal_complete(context, main) { complete = false }
          None => complete = false
        }
        match obj.get("sub") {
          Some(Array(subs)) =>
            for sub in subs {
              if !goal_complete(context, sub) { complete = false }
            }
          _ => ()
        }
      } else {
        complete = false
      }
      output = output + id + "," + (if complete { "1" } else { "0" }) + "\n"
    }
    output
  } else {
    ""
  }
}

#export_name("campaign_goal_met")
pub fn campaign_goal_met(context_json : String, goal_json : String) -> Bool {
  let context = @json.parse(context_json) catch {
    _ => return false
  }
  let goal = @json.parse(goal_json) catch {
    _ => return false
  }
  goal_complete(context, goal)
}

#export_name("campaign_goal_current")
pub fn campaign_goal_current(context_json : String, goal_json : String) -> Double {
  let context = @json.parse(context_json) catch {
    _ => return 0.0
  }
  let goal = @json.parse(goal_json) catch {
    _ => return 0.0
  }
  goal_current(context, goal)
}
