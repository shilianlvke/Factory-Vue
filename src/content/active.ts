/**
 * 当前活动内容索引。
 *
 * 阶段一的内容包在启动时一次性装配；运行期不热替换。服务端每个进程持有一份，
 * 单机每次载入会话时持有一份。所有兼容视图和引擎都通过这里读取同一快照。
 */
import { content, type ContentIndex } from './runtime'

export type { ContentIndex }

let active: ContentIndex = content
const listeners = new Set<(next: ContentIndex, previous: ContentIndex) => void>()

export function getActiveContent(): ContentIndex {
  return active
}

export function setActiveContent(next: ContentIndex): void {
  const previous = active
  active = next
  for (const listener of listeners) listener(next, previous)
}

export function onActiveContentChange(listener: (next: ContentIndex, previous: ContentIndex) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export interface ContentMeta {
  hashAlgorithm: 'sha256'
  hash: string
  packs: Array<{ id: string; version: string }>
}

export function contentMetaOf(index: ContentIndex = active): ContentMeta {
  return {
    hashAlgorithm: 'sha256',
    hash: index.hash,
    packs: index.packs.map(pack => ({ id: pack.id, version: pack.version }))
  }
}
