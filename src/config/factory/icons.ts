/**
 * 工厂图标解析：资源清单优先，其次按内容 id 推导文件名。
 *
 * 内容包可以在 item/building 的 icon 字段里写资源 id、包内相对路径或绝对 URL。
 * `ContentIndex.iconCandidates()` 会先查包内资产表，再回退 core 的 public 图标目录。
 * 缺失时统一回退 placeholder。
 */
import { getActiveContent } from '@/content/active'
import { liveArray } from '@/content/compat'

/** 混合图片格式的尝试顺序；同一 id 有多个格式时排在前面的优先 */
export const ICON_EXTENSIONS = ['png', 'svg', 'webp', 'jpg', 'jpeg', 'avif', 'gif'] as const

/**
 * 把内部 camelCase id 转成投放文件名：
 * ironOre -> Iron_ore，water -> Water，rocketSilo -> Rocket_silo
 */
export function iconFileName(id: string): string {
  return id
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .split('_')
    .map((part, index) =>
      index === 0 ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : part.toLowerCase()
    )
    .join('_')
}

/** 取得一组候选地址：内容包资产优先，最后回退 Placeholder 的各个格式 */
export function iconCandidates(id: string): string[] {
  return getActiveContent().iconCandidates(id)
}

/** 兼容旧代码：需要按当前内容包枚举图标文件时使用 */
export const ICON_FILES = liveArray(() => getActiveContent().assets.files)
