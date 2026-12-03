test "disturbance and max wave" {
  assert_eq(@core.disturbance_level(0.0, 0.0, 0), 1)
  assert_eq(@core.disturbance_value(0.0, 100.0, 40), 12.0)
  assert_eq(@core.disturbance_level(0.0, 100.0, 40), 2)
  assert_eq(@core.max_wave(0.0, 100.0, 40), 10)
}

test "wave scaling" {
  assert_eq(@core.wave_hp(1, 1, 1), 3240)
  assert_eq(@core.wave_hp(2, 1, 1), 9164)
  assert_eq(@core.wave_hp(5, 1, 1), 108673)
  assert_eq(@core.wave_hp(10, 1, 1), 307373)
  assert_eq(@core.wave_hp(20, 1, 1), 869383)
  assert_eq(@core.wave_hp(40, 1, 1), 2458987)
  assert_eq(@core.wave_hp(20, 8, 5), 2112279)
}

test "elite flood multipliers" {
  assert_eq(@core.is_elite(5), true)
  assert_eq(@core.is_elite(4), false)
  assert_eq(@core.is_flood(20), true)
  assert_eq(@core.is_flood(10), false)
  assert_eq(@core.hp_multiplier(9), 1.0)
  assert_eq(@core.hp_multiplier(5), 3.0)
  assert_eq(@core.hp_multiplier(20), 3.0)
  assert_eq(@core.wreck_multiplier(9), 1.0)
  assert_eq(@core.wreck_multiplier(5), 3.0)
  assert_eq(@core.wreck_multiplier(20), 5.0)
}

test "reward factor" {
  assert_eq(@core.reward_factor(0, false), 1.0)
  assert_eq(@core.reward_factor(1, false), 0.5)
  assert_eq(@core.reward_factor(2, false), 0.25)
  assert_eq(@core.reward_factor(3, false), 0.1)
  assert_eq(@core.reward_factor(0, true), 1.5)
}

test "defense line" {
  let types : Array[String] = ["wall", "turret", "wall"]
  let levels : Array[Int] = [4, 2, 3]
  let enabled : Array[Bool] = [true, true, false]
  assert_eq(@core.defense_line(types, levels, enabled, false), 120)
  assert_eq(@core.defense_line(types, levels, enabled, true), 160)
}
