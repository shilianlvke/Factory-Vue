/**
 * 旧 TS 配置兼容层（**不是内容包**）。
 *
 * balance / campaign / achievements / ships / payloads 等仍是代码内常量，
 * 尚未迁移到 `src/content/packs/core`。这里显式命名为 legacy，避免把
 * 「TS 常量」误当成「可热更新的内容包」。
 *
 * 迁移方向：新代码优先使用 `useContent()` 或显式传入的 `ContentIndex`；
 * 待这些配置迁入内容包后，本文件应被删除。
 */
export * from './factory'
export * from './factory/payloads'
export * from './factory/ships'
export * from './factory/zoneColors'
