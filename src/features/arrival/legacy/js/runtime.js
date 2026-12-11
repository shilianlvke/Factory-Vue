/* ============================================================
   runtime · host bridge
   入口原型与 Vue / Pinia / 真实游戏之间的唯一连接点。
   ============================================================ */

let bridge = null

export function setRuntime(next) {
  bridge = next && typeof next === 'object' ? next : null
}

export function runtime() {
  return bridge
}

export function hasRuntime() {
  return Boolean(bridge)
}
