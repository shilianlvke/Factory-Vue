import { defineStore } from 'pinia'

export type FeedKind = 'info' | 'ok' | 'warn' | 'err'
export type FeedCategory = 'production' | 'tech' | 'combat' | 'market' | 'system'
export type FeedPriority = 'normal' | 'medium' | 'high'

export interface FeedTarget {
  path?: string
  query?: Record<string, string>
  settings?: string
}

export interface FeedEvent {
  id: string
  kind: FeedKind
  title: string
  desc: string
  ts: number
  unread: boolean
  category: FeedCategory
  priority: FeedPriority
  detail?: string
  target?: FeedTarget | null
}

let seq = 0

function eventId(ts: number): string {
  seq += 1
  return `evt_${ts.toString(36)}_${seq.toString(36)}`
}

export function feedTime(ts: number): string {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export const useFeedStore = defineStore('feed', {
  state: () => ({
    events: [] as FeedEvent[]
  }),
  getters: {
    unreadCount(state): number {
      return state.events.filter(event => event.unread).length
    }
  },
  actions: {
    addEvent(input: {
      kind: FeedKind
      title: string
      desc?: string
      category?: FeedCategory
      priority?: FeedPriority
      detail?: string
      target?: FeedTarget | null
      unread?: boolean
    }) {
      const ts = Date.now()
      const event: FeedEvent = {
        id: eventId(ts),
        kind: input.kind,
        title: input.title,
        desc: input.desc || '',
        ts,
        unread: input.unread !== false,
        category: input.category || 'system',
        priority: input.priority || (input.kind === 'err' ? 'high' : input.kind === 'warn' ? 'medium' : 'normal'),
        detail: input.detail || '',
        target: input.target || null
      }
      this.events.unshift(event)
      if (this.events.length > 30) this.events.pop()
      return event
    },
    markRead(id: string) {
      const event = this.events.find(item => item.id === id)
      if (event) event.unread = false
    },
    markUnread(id: string) {
      const event = this.events.find(item => item.id === id)
      if (event) event.unread = true
    },
    markAllRead() {
      this.events.forEach(event => {
        event.unread = false
      })
    },
    markAllUnread() {
      this.events.forEach(event => {
        event.unread = true
      })
    },
    clear() {
      this.events = []
    }
  }
})
