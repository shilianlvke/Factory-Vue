/**
 * 游戏主配置：工厂、战役、成就、舰船与载荷的当前权威常量。
 *
 * 这些数据目前由 TypeScript 常量提供；内容包只负责可热更新内容。
 * 新代码优先使用 `useContent()` 或显式传入的 `ContentIndex`，但本文件
 * 仍是尚未内容包化的系统配置入口，不是兼容层。
 */
export * from './factory'
export * from './factory/payloads'
export * from './factory/ships'
export * from './factory/zoneColors'
