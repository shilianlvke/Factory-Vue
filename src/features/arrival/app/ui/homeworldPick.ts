/* ============================================================
   ui · 母星坐标三场景共用逻辑
   ============================================================ */

import { toHomeworldSelection } from '../homeworld'
import { normalizeHomeworld, updateAccount, homeworldInfo } from '../state'
import { homeworldCodeOf } from '@/logic/homeworld'
import { toast } from './components'

export const PICK_COPY: Record<string, { eyebrow: string; confirm: string }> = {
  solo: { eyebrow: 'SOLO BIRTH · 单机出生', confirm: '确认母星并开始' },
  universe: { eyebrow: 'UNIVERSE BIRTH · 联机出生', confirm: '校验并跃迁' }
}

export function pickMode(opts: any = {}) {
  return opts.mode === 'universe' ? 'universe' : 'solo'
}

export async function confirmHomeworld(ctx: any, opts: any, draft: any): Promise<string | null> {
  const mode = pickMode(opts)
  try {
    if (!ctx.account?.id) throw new Error('当前没有可写入的指挥档案，请返回重新登录。')
    const selection = toHomeworldSelection(draft)
    if (mode === 'universe' && opts.universe && ctx.bridge?.checkHomeworld) {
      const check = await ctx.bridge.checkHomeworld(opts.universe, selection)
      if (!check.ok) {
        const codes: Record<string, string> = {
          network: '无法连接该宇宙，暂不能校验轨道占用。',
          timeout: '轨道校验超时，请稍后重试。'
        }
        throw Object.assign(new Error(codes[check.error] || '轨道校验失败，请稍后重试。'), { code: check.error })
      }
      if (!check.valid) throw Object.assign(new Error('该坐标不在当前周目的星图内。'), { code: 'homeworld_invalid' })
      if (check.occupied) {
        throw Object.assign(new Error('该轨道已被其他指挥官占用，请换一个恒星系或轨道。'), {
          code: 'homeworld_occupied'
        })
      }
    }
    const homeworld = normalizeHomeworld(selection)
    if (!homeworld) throw Object.assign(new Error('母星坐标无效。'), { code: 'homeworld_invalid' })
    const updated = updateAccount(ctx.account.id, { homeworld })
    if (!updated) throw new Error('档案写入失败，请返回重试。')
    ctx.account = updated
    if (opts.onConfirm) {
      const result = await opts.onConfirm(updated)
      if (result === false) throw new Error('未能进入目的地，请重试。')
    } else {
      toast({
        title: '母星坐标已写入',
        kicker: 'HOMEWORLD SAVED',
        desc: `${homeworldInfo(homeworld).name} · ${homeworldCodeOf(homeworld)}`,
        tone: 'cool',
        icon: 'orbit'
      })
      ctx.go(opts.returnTo || (mode === 'universe' ? 'universe' : 'hub'), { force: true, fast: true })
    }
    return null
  } catch (err) {
    const message = String((err as any)?.message || err || '操作失败，请重试。')
    toast({
      title: '出生坐标未确认',
      kicker: 'COORDINATE REJECTED',
      desc: message,
      tone: 'red',
      icon: 'alert',
      duration: 6400
    })
    return message
  }
}
