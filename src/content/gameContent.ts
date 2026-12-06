/**
 * 阶段一兼容门面：把旧配置导出暴露给尚未迁移的 UI/逻辑。
 *
 * 新代码应优先使用 `useContent()` 或显式传入的 `ContentIndex`；
 * 这个文件只用于承接 `@/config/factory` 的历史 import，方便分批迁移。
 */
export * from '@/config/factory'
export * from '@/config/factory/payloads'
export * from '@/config/factory/ships'
export * from '@/config/factory/zoneColors'
