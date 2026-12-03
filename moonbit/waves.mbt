// 波次、扰动与防线公式，对应 src/logic/factory/waves.ts 与 src/config/factory/balance.ts。
// 迁移期只包含纯公式；stepBattle / baseDrops 等带随机数或状态写入的逻辑后续阶段再迁。

const WAVE_BASE_HP : Double = 3000.0
const WAVE_EXPONENT : Double = 1.5
const WAVE_DISTURBANCE_FACTOR : Double = 0.08
const WAVE_ELITE_EVERY : Int = 5
const WAVE_FLOOD_EVERY : Int = 20
const WAVE_ELITE_HP : Double = 3.0
const WAVE_ELITE_WRECK : Double = 3.0
const WAVE_FLOOD_HP : Double = 3.0
const WAVE_FLOOD_WRECK : Double = 5.0
const DEFENSE_BASE_SECONDS : Int = 40
const WALL_SECONDS_PER_LEVEL : Int = 20
const DISTURBANCE_ENERGY_WEIGHT : Double = 0.6
const DISTURBANCE_PRODUCTION_WEIGHT : Double = 0.1
const DISTURBANCE_LEVEL_WEIGHT : Double = 0.05
const DISTURBANCE_THRESHOLD : Double = 8.0
const DISTURBANCE_MAX_LEVEL : Int = 8

///|
#export_name("disturbance_value")
pub fn disturbance_value(
  demand_mw : Double,
  lifetime_produced : Double,
  building_level_sum : Int
) -> Double {
  demand_mw * DISTURBANCE_ENERGY_WEIGHT +
  lifetime_produced * DISTURBANCE_PRODUCTION_WEIGHT +
  building_level_sum.to_double() * DISTURBANCE_LEVEL_WEIGHT
}

///|
#export_name("disturbance_level")
pub fn disturbance_level(
  demand_mw : Double,
  lifetime_produced : Double,
  building_level_sum : Int
) -> Int {
  let value = disturbance_value(demand_mw, lifetime_produced, building_level_sum)
  let raw = @math.floor(value / DISTURBANCE_THRESHOLD).to_int() + 1
  if raw < 1 {
    1
  } else if raw > DISTURBANCE_MAX_LEVEL {
    DISTURBANCE_MAX_LEVEL
  } else {
    raw
  }
}

///|
#export_name("max_wave")
pub fn max_wave(
  demand_mw : Double,
  lifetime_produced : Double,
  building_level_sum : Int
) -> Int {
  disturbance_level(demand_mw, lifetime_produced, building_level_sum) * 5
}

///|
#export_name("is_elite")
pub fn is_elite(n : Int) -> Bool {
  n % WAVE_ELITE_EVERY == 0
}

///|
#export_name("is_flood")
pub fn is_flood(n : Int) -> Bool {
  n % WAVE_FLOOD_EVERY == 0
}

///|
#export_name("hp_multiplier")
pub fn hp_multiplier(n : Int) -> Double {
  if is_flood(n) {
    WAVE_FLOOD_HP
  } else if is_elite(n) {
    WAVE_ELITE_HP
  } else {
    1.0
  }
}

///|
#export_name("wreck_multiplier")
pub fn wreck_multiplier(n : Int) -> Double {
  if is_flood(n) {
    WAVE_FLOOD_WRECK
  } else if is_elite(n) {
    WAVE_ELITE_WRECK
  } else {
    1.0
  }
}

///|
#export_name("wave_hp")
pub fn wave_hp(n : Int, dist_level : Int, cycle : Int) -> Int {
  let cycle_factor = 1.0 + 0.15 * (cycle - 1).to_double()
  let base = WAVE_BASE_HP *
    @math.pow(n.to_double(), WAVE_EXPONENT) *
    (1.0 + WAVE_DISTURBANCE_FACTOR * dist_level.to_double()) *
    cycle_factor
  (base * hp_multiplier(n)).round().to_int()
}

///|
#export_name("reward_factor")
pub fn reward_factor(clear_count : Int, daily_bonus : Bool) -> Double {
  let base = if clear_count == 0 {
    1.0
  } else if clear_count == 1 {
    0.5
  } else if clear_count == 2 {
    0.25
  } else {
    0.1
  }
  if daily_bonus {
    base + 0.5
  } else {
    base
  }
}

///|
pub fn defense_line(
  building_types : Array[String],
  building_levels : Array[Int],
  building_enabled : Array[Bool],
  has_wall_fortify : Bool
) -> Int {
  let mut seconds = DEFENSE_BASE_SECONDS
  let count = building_types.length()
  for i in 0..<count {
    if building_types[i] == "wall" && building_enabled[i] {
      seconds = seconds + building_levels[i] * WALL_SECONDS_PER_LEVEL
      if has_wall_fortify {
        seconds = seconds + building_levels[i] * 10
      }
    }
  }
  seconds
}
