fn global_number_at(json : Json, key : String) -> Double {
  if json is Object(obj) {
    match obj.get(key) {
      Some(Number(value, ..)) => value
      _ => 0.0
    }
  } else {
    0.0
  }
}

fn global_array_len(json : Json, key : String) -> Int {
  if json is Object(obj) {
    match obj.get(key) {
      Some(Array(items)) => items.length()
      _ => 0
    }
  } else {
    0
  }
}

test "global market match basic" {
  let input = "{\"now\":1000,\"tradableMaterials\":[\"ironPlate\"],\"materialNames\":{\"ironPlate\":\"铁板\"},\"players\":[{\"id\":\"p1\",\"credit\":100,\"minersGuildRep\":100,\"stock\":{\"ironPlate\":10}},{\"id\":\"p2\",\"credit\":100,\"minersGuildRep\":100,\"stock\":{\"ironPlate\":0}}],\"orders\":[{\"id\":\"s1\",\"ownerId\":\"p1\",\"side\":\"sell\",\"material\":\"ironPlate\",\"price\":1.1,\"amount\":5,\"createdAt\":1,\"expiresAt\":2000,\"escrow\":false},{\"id\":\"b1\",\"ownerId\":\"p2\",\"side\":\"buy\",\"material\":\"ironPlate\",\"price\":1.2,\"amount\":5,\"createdAt\":2,\"expiresAt\":2000,\"escrow\":false}]}"
  let result = @json.parse(@core.match_global_market(input)) catch {
    _ => fail("global market output parse failed")
  }
  assert_eq(global_number_at(result, "fills"), 1.0)
  assert_eq(global_array_len(result, "orders"), 0)
  assert_eq(global_array_len(result, "logs"), 2)
  assert_eq(global_array_len(result, "notices"), 0)
  assert_eq(global_array_len(result, "players"), 2)
}

test "global market empty" {
  let input = "{\"now\":1000,\"tradableMaterials\":[],\"materialNames\":{},\"players\":[{\"id\":\"p1\",\"credit\":50,\"minersGuildRep\":10,\"stock\":{}}],\"orders\":[]}"
  let result = @json.parse(@core.match_global_market(input)) catch {
    _ => fail("global market empty output parse failed")
  }
  assert_eq(global_number_at(result, "fills"), 0.0)
  assert_eq(global_array_len(result, "players"), 1)
  assert_eq(global_array_len(result, "orders"), 0)
  assert_eq(global_array_len(result, "logs"), 0)
  assert_eq(global_array_len(result, "notices"), 0)
}
