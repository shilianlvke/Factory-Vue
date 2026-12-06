import { inject, type App, type InjectionKey } from 'vue'
import { getActiveContent, type ContentIndex } from './active'

export const CONTENT_KEY: InjectionKey<ContentIndex> = Symbol('factory-content')

export function provideContent(app: App, index: ContentIndex = getActiveContent()): void {
  app.provide(CONTENT_KEY, index)
}

/** UI 读取当前内容快照；没有 provider 时回退到活动内容。 */
export function useContent(): ContentIndex {
  return inject(CONTENT_KEY, getActiveContent())
}
