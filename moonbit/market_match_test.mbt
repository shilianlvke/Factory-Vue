fn market_approx(a : Double, b : Double) -> Bool {
  (a - b).abs() < 1.0e-9
}

fn market_number_at(json : Json, key : String) -> Double {
  if json is Object(obj) {
    match obj.get(key) {
      Some(Number(value, ..)) => value
      _ => 0.0
    }
  } else {
    0.0
  }
}

fn market_array_len(json : Json, key : String) -> Int {
  if json is Object(obj) {
    match obj.get(key) {
      Some(Array(items)) => items.length()
      _ => 0
    }
  } else {
    0
  }
}

test "market match basic" {
  let input = "{\"credit\":100,\"minersGuildRep\":0,\"feeRate\":0.03,\"tradableMaterials\":[\"ironPlate\"],\"materialNames\":{\"ironPlate\":\"铁板\"},\"stock\":{\"ironPlate\":100},\"orders\":[{\"id\":\"b1\",\"side\":\"buy\",\"material\":\"ironPlate\",\"price\":1.2,\"amount\":10,\"createdAt\":1},{\"id\":\"s1\",\"side\":\"sell\",\"material\":\"ironPlate\",\"price\":1.1,\"amount\":4,\"createdAt\":2}]}"
  let result = @json.parse(@core.match_market(input)) catch {
    _ => fail("market output parse failed")
  }
  assert_true(market_approx(market_number_at(result, "credit"), 99.86))
  assert_true(market_approx(market_number_at(result, "rep"), 0.0004))
  assert_eq(market_array_len(result, "logs"), 1)
  assert_eq(market_array_len(result, "notices"), 1)
  assert_eq(market_array_len(result, "orders"), 2)
}

test "market match empty" {
  let input = "{\"credit\":50,\"minersGuildRep\":10,\"feeRate\":0.02,\"tradableMaterials\":[],\"materialNames\":{},\"stock\":{},\"orders\":[]}"
  let result = @json.parse(@core.match_market(input)) catch {
    _ => fail("market empty output parse failed")
  }
  assert_eq(market_number_at(result, "credit"), 50.0)
  assert_eq(market_number_at(result, "rep"), 10.0)
  assert_eq(market_array_len(result, "logs"), 0)
  assert_eq(market_array_len(result, "notices"), 0)
}
