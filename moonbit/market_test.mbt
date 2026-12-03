fn approx_market(a : Double, b : Double) -> Bool {
  (a - b).abs() < 1.0e-9
}

test "market fee rate" {
  assert_true(approx_market(@core.market_fee_rate(0), 0.03))
  assert_true(approx_market(@core.market_fee_rate(500), 0.02))
  assert_true(approx_market(@core.market_fee_rate(1000), 0.010000000000000002))
  assert_true(approx_market(@core.market_fee_rate(-10), 0.03))
  assert_true(approx_market(@core.market_fee_rate(2000), 0.010000000000000002))
  assert_true(approx_market(@core.market_fee_rate_double(500.5), 0.03 - 0.5005 * 0.02))
}

test "faction prices" {
  assert_true(approx_market(@core.faction_buy_price(1.0), 0.95))
  assert_true(approx_market(@core.faction_sell_price(1.0), 1.05))
  assert_eq(@core.faction_buy_price(29.5), 28.03)
  assert_eq(@core.faction_sell_price(29.5), 30.98)
}

test "price band" {
  assert_eq(@core.within_price_band(1.0, 0.5), true)
  assert_eq(@core.within_price_band(1.0, 0.49), false)
  assert_eq(@core.within_price_band(1.0, 1.5), true)
  assert_eq(@core.within_price_band(1.0, 1.51), false)
  assert_eq(@core.within_price_band(0.0, 1.0), false)
  assert_eq(@core.within_price_band(1.0, 0.0), false)
}
