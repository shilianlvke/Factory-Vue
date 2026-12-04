/**
 * 游戏会话门禁
 *
 * 登录页只是「进入游戏」的入口：在用户真正点下继续单机 / 连接成功 / 进入游戏之前，
 * 不创建世界、不启动 tick、不结算离线收益，也不自动联机。
 *
 * 这里只保存一个进程内状态（不落盘），刷新页面会重新回到登录页。
 */
import { ref } from 'vue'

export type GameSessionMode = 'single' | 'online'

/** 本次运行是否已经真正进入游戏 */
export const gameSessionActive = ref(false)
/** 进入方式：单机 / 联机（用于日志与排障） */
export const gameSessionMode = ref<GameSessionMode | null>(null)

/** 标记进入游戏；重复调用无副作用 */
export const enterGameSession = (mode: GameSessionMode): void => {
  if (gameSessionActive.value) return
  gameSessionMode.value = mode
  gameSessionActive.value = true
}

/** 退出登录：关闭本次游戏会话，回到登录页门禁状态 */
export const leaveGameSession = (): void => {
  gameSessionMode.value = null
  gameSessionActive.value = false
}
