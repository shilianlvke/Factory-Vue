fn research_array_len(json : Json, key : String) -> Int {
  if json is Object(obj) {
    match obj.get(key) {
      Some(Array(items)) => items.length()
      _ => 0
    }
  } else {
    0
  }
}

test "research tick progress" {
  let input = "{\"dt\":1,\"ratio\":1,\"techs\":[\"power\"],\"stock\":{\"automationPack\":10},\"researchProgress\":{\"automation\":0},\"labs\":[{\"index\":0,\"level\":2,\"speedModules\":1,\"slots\":[{\"slotIndex\":0,\"techId\":\"automation\"}]}],\"techCosts\":{\"automation\":5},\"techLayers\":{\"automation\":1},\"packsByLayer\":{\"1\":[\"automationPack\"]}}"
  let result = @json.parse(@core.tick_research(input)) catch {
    _ => fail("research output parse failed")
  }
  assert_eq(research_array_len(result, "labs"), 1)
  assert_eq(research_array_len(result, "techs"), 1)
  assert_eq(research_array_len(result, "researched"), 0)
  assert_eq(research_array_len(result, "progress"), 1)
  assert_eq(research_array_len(result, "consumed"), 1)
}

test "research tick completion" {
  let input = "{\"dt\":1,\"ratio\":1,\"techs\":[\"power\"],\"stock\":{\"automationPack\":10},\"researchProgress\":{\"automation\":0},\"labs\":[{\"index\":0,\"level\":1,\"speedModules\":0,\"slots\":[{\"slotIndex\":0,\"techId\":\"automation\"}]}],\"techCosts\":{\"automation\":1},\"techLayers\":{\"automation\":1},\"packsByLayer\":{\"1\":[\"automationPack\"]}}"
  let result = @json.parse(@core.tick_research(input)) catch {
    _ => fail("research completion output parse failed")
  }
  assert_eq(research_array_len(result, "techs"), 2)
  assert_eq(research_array_len(result, "researched"), 1)
  assert_eq(research_array_len(result, "progress"), 1)
  assert_eq(research_array_len(result, "consumed"), 1)
}
