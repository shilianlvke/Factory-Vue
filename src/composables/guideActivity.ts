import { ref } from 'vue'

/**
 * 聚焦引导（蒙层高亮）是否正在展示。
 *
 * 弱提示等“页面级提示”据此静默，避免两套引导同时弹出。
 * 单独拆一个模块，避免 useHints 与 useGuide 互相 import 形成环。
 */
export const guideActive = ref(false)

/**
 * 每次「开始/继续引导」时自增。
 *
 * 移动端从抽屉里点入口后，覆盖层据此先收起抽屉，避免引导被抽屉挡住。
 */
export const guideRequest = ref(0)
