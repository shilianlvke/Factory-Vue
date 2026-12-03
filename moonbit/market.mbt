// 市场费用与价格区间公式，对应 src/config/factory/market.ts。
// 基础价由配置表在 TS 侧推导，这里只接收已推导出的基础价。

const MARKET_REP_MAX : Double = 1000.0
const MARKET_FEE_BASE : Double = 0.03
const MARKET_FEE_MIN : Double = 0.01
const MARKET_PRICE_DEVIATION : Double = 0.5

fn round2(value : Double) -> Double {
  (value * 100.0).round() / 100.0
}

///|
#export_name("market_fee_rate_double")
pub fn market_fee_rate_double(guild_rep : Double) -> Double {
  let rep = guild_rep.max(0.0).min(MARKET_REP_MAX)
  MARKET_FEE_BASE - rep / MARKET_REP_MAX * (MARKET_FEE_BASE - MARKET_FEE_MIN)
}

///|
#export_name("market_fee_rate")
pub fn market_fee_rate(guild_rep : Int) -> Double {
  market_fee_rate_double(guild_rep.to_double())
}

///|
#export_name("faction_buy_price")
pub fn faction_buy_price(base_price : Double) -> Double {
  round2(base_price * 0.95)
}

///|
#export_name("faction_sell_price")
pub fn faction_sell_price(base_price : Double) -> Double {
  round2(base_price * 1.05)
}

///|
#export_name("within_price_band")
pub fn within_price_band(base_price : Double, price : Double) -> Bool {
  if base_price <= 0.0 || price <= 0.0 {
    false
  } else {
    price >= base_price * (1.0 - MARKET_PRICE_DEVIATION) &&
    price <= base_price * (1.0 + MARKET_PRICE_DEVIATION)
  }
}
