import type { RecipeDef } from '@/types/factory'
import { getActiveContent } from '@/content/active'
import { liveArray, liveRecord } from '@/content/liveViews'

/**
 * 配方表由当前内容包编译而来。
 * time 单位秒，energy 单位 kW（0 表示燃煤驱动）。
 */
export const RECIPES = liveArray(() => getActiveContent().recipeList) as RecipeDef[]

export const RECIPE_MAP = liveRecord(() => getActiveContent().recipeMap) as Record<string, RecipeDef>

/** 默认解锁的配方：没有科技前置的配方，避免再维护一份重复清单 */
export const DEFAULT_RECIPES = liveArray(() =>
  getActiveContent()
    .recipeList.filter(recipe => !recipe.unlockedBy)
    .map(recipe => recipe.id)
)

/** 按建筑类别筛选可跑的配方 */
export function recipesFor(categories: string[]): RecipeDef[] {
  return getActiveContent().recipeList.filter(r => categories.includes(r.category))
}
