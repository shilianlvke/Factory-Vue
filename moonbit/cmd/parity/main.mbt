// 三后端对拍用 CLI：输出稳定的、可被 Node 解析的逐行结果。
// JS/WASM 直接调用导出函数，Native 通过运行本程序得到同一批结果。

fn bit(value : Bool) -> Int {
  if value {
    1
  } else {
    0
  }
}

fn main {
  let mut n = 1
  while n <= 40 {
    let mut dist = 1
    while dist <= 8 {
      let mut cycle = 1
      while cycle <= 10 {
        let key = "w," + n.to_string() + "," + dist.to_string() + "," + cycle.to_string()
        println(key + "," + @core.wave_hp(n, dist, cycle).to_string())
        cycle = cycle + 1
      }
      dist = dist + 1
    }
    println("e," + n.to_string() + "," + bit(@core.is_elite(n)).to_string())
    println("f," + n.to_string() + "," + bit(@core.is_flood(n)).to_string())
    println("h," + n.to_string() + "," + @core.hp_multiplier(n).to_string())
    println("k," + n.to_string() + "," + @core.wreck_multiplier(n).to_string())
    n = n + 1
  }

  let mut clear = 0
  while clear <= 5 {
    println("r," + clear.to_string() + ",0," + @core.reward_factor(clear, false).to_string())
    println("r," + clear.to_string() + ",1," + @core.reward_factor(clear, true).to_string())
    clear = clear + 1
  }

  let mut rep = 0
  while rep <= 1000 {
    println("m," + rep.to_string() + "," + @core.market_fee_rate(rep).to_string())
    rep = rep + 10
  }

  let bases : Array[Double] = [0.01, 0.8, 1.0, 1.2, 4.0, 29.5, 285.0]
  let mut i = 0
  while i < bases.length() {
    let base = bases[i]
    println("b," + i.to_string() + "," + @core.faction_buy_price(base).to_string())
    println("s," + i.to_string() + "," + @core.faction_sell_price(base).to_string())
    let prices : Array[Double] = [base * 0.49, base * 0.5, base, base * 1.5, base * 1.51]
    let mut p = 0
    while p < prices.length() {
      let price = prices[p]
      let key = "p," + i.to_string() + "," + p.to_string()
      println(key + "," + bit(@core.within_price_band(base, price)).to_string())
      p = p + 1
    }
    i = i + 1
  }

  let lifetimes : Array[Double] = [0.0, 100.0, 500.0, 1000.0]
  let level_sums : Array[Int] = [0, 40, 100]
  let mut l = 0
  while l < lifetimes.length() {
    let mut s = 0
    while s < level_sums.length() {
      let key = "d," + l.to_string() + "," + s.to_string()
      let level_key = "v," + l.to_string() + "," + s.to_string()
      let wave_key = "x," + l.to_string() + "," + s.to_string()
      println(key + "," + @core.disturbance_value(0.0, lifetimes[l], level_sums[s]).to_string())
      println(level_key + "," + @core.disturbance_level(0.0, lifetimes[l], level_sums[s]).to_string())
      println(wave_key + "," + @core.max_wave(0.0, lifetimes[l], level_sums[s]).to_string())
      s = s + 1
    }
    l = l + 1
  }

  let campaign_context = "{\"buildingCounts\":{\"mine\":1},\"materials\":{\"ironOre\":60},\"techs\":[\"power\"],\"productionMaterialRates\":{\"ironPlate\":0.5}}"
  let campaign_goals : Array[String] = [
    "{\"type\":\"building\",\"target\":\"mine\",\"amount\":1}",
    "{\"type\":\"material\",\"target\":\"ironOre\",\"amount\":50}",
    "{\"type\":\"research\",\"target\":\"power\",\"amount\":1}",
    "{\"type\":\"produce\",\"target\":\"ironPlate\",\"amount\":0.5}",
    "{\"type\":\"produce\",\"target\":\"copperPlate\",\"amount\":1}",
  ]
  let mut gi = 0
  while gi < campaign_goals.length() {
    let goal = campaign_goals[gi]
    let met = if @core.campaign_goal_met(campaign_context, goal) { 1 } else { 0 }
    println("cm," + gi.to_string() + "," + met.to_string())
    println("cc," + gi.to_string() + "," + @core.campaign_goal_current(campaign_context, goal).to_string())
    gi = gi + 1
  }
}
