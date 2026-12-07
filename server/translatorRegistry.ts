/**
 * 玩家语言与引擎上下文：语言包缓存、翻译函数与事件投递。
 */
import type { Locale } from '@/locales'
import { loadLocale } from '@/locales'
import type { EngineContext, EngineEvent, TranslateFn } from '@/core/types'
import { createEngineContext } from '@/core/types'
import { createTranslator } from '@/core/i18n'
import type { Player } from '@/types/game'

export class TranslatorRegistry {
  private readonly translators = new Map<Locale, TranslateFn>()
  private readonly emit: (playerId: string, event: EngineEvent) => void

  constructor(emit: (playerId: string, event: EngineEvent) => void) {
    this.emit = emit
  }

  /** 预加载某个语言包（登录时调用，保证结算文案是玩家自己的语言） */
  async ensure(locale: Locale): Promise<TranslateFn> {
    const cached = this.translators.get(locale)
    if (cached) return cached
    const messages = await loadLocale(locale)
    const translator = createTranslator(messages)
    this.translators.set(locale, translator)
    return translator
  }

  private translator(locale: Locale): TranslateFn {
    return this.translators.get(locale) ?? ((key: string) => key)
  }

  ctxFor(player: Player, locale: Locale): EngineContext {
    return createEngineContext({
      t: this.translator(locale),
      // NPC 行为可能针对不同玩家，事件按目标玩家投递
      emit: (event, playerId) => this.emit(playerId ?? player.id, event)
    })
  }
}
