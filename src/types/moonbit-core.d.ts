/**
 * MoonBit 确定性内核的 JS 后端导出声明。
 * 生成物：moonbit/_build/js/release/build/core.js（由 pnpm run moon:build 生成）
 */
declare module '@moonbit/core' {
  export function core_version(): string
  export function disturbance_value(demand_mw: number, lifetime_produced: number, building_level_sum: number): number
  export function disturbance_level(demand_mw: number, lifetime_produced: number, building_level_sum: number): number
  export function max_wave(demand_mw: number, lifetime_produced: number, building_level_sum: number): number
  export function is_elite(n: number): boolean
  export function is_flood(n: number): boolean
  export function hp_multiplier(n: number): number
  export function wreck_multiplier(n: number): number
  export function wave_hp(n: number, dist_level: number, cycle: number): number
  export function reward_factor(clear_count: number, daily_bonus: boolean): number
  export function market_fee_rate(guild_rep: number): number
  export function market_fee_rate_double(guild_rep: number): number
  export function faction_buy_price(base_price: number): number
  export function faction_sell_price(base_price: number): number
  export function within_price_band(base_price: number, price: number): boolean
  export function campaign_eval_goals(context_json: string, goals_json: string): string
  export function campaign_complete_quests(context_json: string, quests_json: string): string
  export function campaign_goal_met(context_json: string, goal_json: string): boolean
  export function campaign_goal_current(context_json: string, goal_json: string): number
  export function match_market(input_json: string): string
  export function match_global_market(input_json: string): string
  export function step_battle(input_json: string): string
  export function tick_research(input_json: string): string
  export function tick_power(input_json: string): string
  export function tick_mining(input_json: string): string
  export function tick_recipe_speeds(input_json: string): string
}
