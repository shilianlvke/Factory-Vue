const CONTEXT = "{\"buildingCounts\":{\"mine\":2},\"buildingLevels\":{\"mine\":5},\"buildingTotal\":9,\"materials\":{\"ironOre\":60,\"heavyOil\":2000},\"payloads\":{\"seedPod\":1},\"ships\":{\"殖民船\":1},\"techs\":[\"power\",\"automation\"],\"clearCounts\":{\"1\":2},\"outposts\":1,\"routeCapacity\":120,\"cycle\":2,\"launchCount\":3,\"powerMachines\":{\"steamEngine\":4},\"productionMaterialRates\":{\"ironPlate\":0.7},\"productionRates\":{\"ironPlate\":0.5}}"

const GOALS = "[{\"type\":\"building\",\"target\":\"mine\",\"amount\":2},{\"type\":\"buildingLevel\",\"target\":\"mine\",\"amount\":5},{\"type\":\"buildingTotal\",\"amount\":9},{\"type\":\"material\",\"target\":\"ironOre\",\"amount\":50},{\"type\":\"material\",\"target\":\"heavyOil\",\"amount\":2000},{\"type\":\"payload\",\"target\":\"seedPod\",\"amount\":1},{\"type\":\"ship\",\"target\":\"殖民船\",\"amount\":1},{\"type\":\"research\",\"target\":\"power\",\"amount\":1},{\"type\":\"wave\",\"target\":\"1\",\"amount\":2},{\"type\":\"outpost\",\"amount\":1},{\"type\":\"routeCapacity\",\"amount\":120},{\"type\":\"cycle\",\"amount\":2},{\"type\":\"launch\",\"amount\":3},{\"type\":\"powerMachine\",\"target\":\"steamEngine\",\"amount\":4},{\"type\":\"produce\",\"target\":\"ironPlate\",\"amount\":0.7},{\"type\":\"produce\",\"target\":\"copperPlate\",\"amount\":1}]"

test "campaign goal evaluation" {
  let result = @core.campaign_eval_goals(CONTEXT, GOALS)
  assert_eq(
    result,
    "1,2,2\n1,5,5\n1,9,9\n1,60,50\n1,2000,2000\n1,1,1\n1,1,1\n1,1,1\n1,2,2\n1,1,1\n1,120,120\n1,2,2\n1,3,3\n1,4,4\n1,0.7,0.7\n0,0,1\n"
  )
}

test "campaign quest completion" {
  let quests = "[{\"id\":\"1-1\",\"main\":{\"type\":\"building\",\"target\":\"mine\",\"amount\":2},\"sub\":[{\"type\":\"material\",\"target\":\"ironOre\",\"amount\":50}]},{\"id\":\"1-2\",\"main\":{\"type\":\"produce\",\"target\":\"copperPlate\",\"amount\":1},\"sub\":[]}]"
  assert_eq(@core.campaign_complete_quests(CONTEXT, quests), "1-1,1\n1-2,0\n")
}

test "campaign single goal helpers" {
  let goal = "{\"type\":\"research\",\"target\":\"power\",\"amount\":1}"
  assert_eq(@core.campaign_goal_met(CONTEXT, goal), true)
  assert_eq(@core.campaign_goal_current(CONTEXT, goal), 1.0)
}
