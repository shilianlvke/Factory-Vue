/** 本机资料：昵称、简介、头像、本机 ID；只保存在当前设备，不参与联机同步。 */

import { defineStore } from 'pinia'
import { useGameStore } from './gameStore'
import { useNetStore } from './netStore'

export const PROFILE_STORAGE_KEY = 'factory-vue.profile.v1'
export const PROFILE_NICKNAME_MAX = 24
export const PROFILE_BIO_MAX = 80

export interface LocalProfile {
  /** 本机随机身份，形如 usr_xxx；不来自设备指纹，也不上传 */
  userId: string
  /** 用户自定义昵称；customized=false 时回退到单机指挥官名 */
  nickname: string
  bio: string
  avatarUrl: string
  createdAt: number
  customized: boolean
}

function randomUserId(): string {
  const cryptoObj = globalThis.crypto
  if (cryptoObj?.randomUUID) return `usr_${cryptoObj.randomUUID().replace(/-/g, '').slice(0, 24)}`
  let out = ''
  for (let index = 0; index < 24; index += 1) out += Math.floor(Math.random() * 16).toString(16)
  return `usr_${out}`
}

function emptyProfile(): LocalProfile {
  return {
    userId: randomUserId(),
    nickname: '',
    bio: '',
    avatarUrl: '',
    createdAt: Date.now(),
    customized: false
  }
}

function cloneProfile(profile: LocalProfile): LocalProfile {
  return { ...profile }
}

function normalizeProfile(raw: unknown): LocalProfile {
  const source = raw && typeof raw === 'object' ? raw as Partial<LocalProfile> : {}
  const avatarUrl = typeof source.avatarUrl === 'string' && source.avatarUrl.startsWith('data:image/')
    ? source.avatarUrl
    : ''
  return {
    userId: typeof source.userId === 'string' && /^usr_[a-z0-9]+$/i.test(source.userId)
      ? source.userId
      : randomUserId(),
    nickname: typeof source.nickname === 'string' ? source.nickname.slice(0, PROFILE_NICKNAME_MAX) : '',
    bio: typeof source.bio === 'string' ? source.bio.slice(0, PROFILE_BIO_MAX) : '',
    avatarUrl,
    createdAt: typeof source.createdAt === 'number' && source.createdAt > 0 ? source.createdAt : Date.now(),
    customized: source.customized === true
  }
}

function readStoredProfile(): LocalProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY)
    if (!raw) return null
    return normalizeProfile(JSON.parse(raw))
  } catch {
    return null
  }
}

function writeStoredProfile(profile: LocalProfile): void {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile))
  } catch (error) {
    console.warn('[profile] failed to persist local profile', error)
  }
}

export const useProfileStore = defineStore('profile', {
  state: () => ({
    ready: false,
    saved: emptyProfile(),
    draft: emptyProfile(),
    error: ''
  }),
  getters: {
    displayName(state): string {
      const net = useNetStore()
      if (net.enabled && net.name.trim()) return net.name.trim()
      if (state.saved.customized && state.saved.nickname.trim()) return state.saved.nickname.trim()
      const game = useGameStore()
      return game.player.name || state.saved.nickname || '指挥官'
    },
    initial(): string {
      const name = this.displayName.trim()
      return Array.from(name)[0]?.toUpperCase() || 'A'
    },
    shortId(state): string {
      return state.saved.userId.replace(/^usr_/, '').slice(0, 12)
    },
    avatarUrl(state): string {
      return state.saved.avatarUrl
    },
    dirty(state): boolean {
      const net = useNetStore()
      const game = useGameStore()
      const savedNickname = state.saved.customized && state.saved.nickname.trim()
        ? state.saved.nickname.trim()
        : (game.player.name || '指挥官').trim()
      const nicknameDirty = !net.enabled && state.draft.nickname.trim() !== savedNickname
      return nicknameDirty
        || state.draft.bio !== state.saved.bio
        || state.draft.avatarUrl !== state.saved.avatarUrl
    }
  },
  actions: {
    init(): void {
      if (this.ready) return
      const stored = readStoredProfile()
      this.saved = stored ?? emptyProfile()
      this.draft = cloneProfile(this.saved)
      this.ready = true
      if (!stored) writeStoredProfile(this.saved)
    },
    beginEdit(): void {
      this.init()
      this.draft = cloneProfile(this.saved)
      if (!useNetStore().enabled && !this.draft.customized) {
        this.draft.nickname = (useGameStore().player.name || '指挥官').trim()
      }
      this.error = ''
    },
    discard(): void {
      this.draft = cloneProfile(this.saved)
      if (!useNetStore().enabled && !this.draft.customized) {
        this.draft.nickname = (useGameStore().player.name || '指挥官').trim()
      }
      this.error = ''
    },
    resetDraft(): void {
      this.discard()
    },
    setDraftField<K extends 'nickname' | 'bio'>(key: K, value: string): void {
      this.draft[key] = value
      this.error = ''
    },
    setAvatar(url: string): void {
      this.draft.avatarUrl = url
      this.error = ''
    },
    removeAvatar(): void {
      this.draft.avatarUrl = ''
      this.error = ''
    },
    save(): boolean {
      this.error = ''
      const net = useNetStore()
      const game = useGameStore()
      const nickname = this.draft.nickname.trim()
      const bio = this.draft.bio.trim()

      if (!net.enabled) {
        if (!nickname) {
          this.error = '昵称不能为空'
          return false
        }
        if (Array.from(nickname).length > PROFILE_NICKNAME_MAX) {
          this.error = `昵称最多 ${PROFILE_NICKNAME_MAX} 个字符`
          return false
        }
      }
      if (Array.from(bio).length > PROFILE_BIO_MAX) {
        this.error = `简介最多 ${PROFILE_BIO_MAX} 个字符`
        return false
      }

      const next: LocalProfile = {
        ...cloneProfile(this.saved),
        bio,
        avatarUrl: this.draft.avatarUrl
      }
      if (!net.enabled) {
        next.nickname = nickname
        next.customized = true
        game.player.name = nickname
      } else {
        next.nickname = this.saved.nickname
        next.customized = this.saved.customized
      }

      this.saved = next
      this.draft = cloneProfile(next)
      writeStoredProfile(next)
      return true
    }
  }
})
