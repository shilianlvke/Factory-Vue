/** 本机资料：昵称、简介、头像、本机 ID；未联机时仅保存在当前设备，联机后由账号资料覆盖。 */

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
  /** 最近一次关联的联机账号（仅本机记录，用于资料关联提示） */
  accountId?: string
  accountName?: string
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
  const source = raw && typeof raw === 'object' ? (raw as Partial<LocalProfile>) : {}
  const avatarUrl =
    typeof source.avatarUrl === 'string' && source.avatarUrl.startsWith('data:image/') ? source.avatarUrl : ''
  return {
    userId:
      typeof source.userId === 'string' && /^usr_[a-z0-9]+$/i.test(source.userId) ? source.userId : randomUserId(),
    nickname: typeof source.nickname === 'string' ? source.nickname.slice(0, PROFILE_NICKNAME_MAX) : '',
    bio: typeof source.bio === 'string' ? source.bio.slice(0, PROFILE_BIO_MAX) : '',
    avatarUrl,
    createdAt: typeof source.createdAt === 'number' && source.createdAt > 0 ? source.createdAt : Date.now(),
    customized: source.customized === true,
    accountId:
      typeof source.accountId === 'string' && /^p_[a-z0-9]+$/i.test(source.accountId) ? source.accountId : undefined,
    accountName: typeof source.accountName === 'string' ? source.accountName.slice(0, PROFILE_NICKNAME_MAX) : undefined
  }
}

/** 账号接口错误码 → 资料页可读文案 */
const accountErrorText = (code: string | undefined): string => {
  switch (code) {
    case 'wrong_password':
      return '密码错误'
    case 'password_required':
      return '请输入密码'
    case 'name_taken':
      return '该昵称已被其他账号使用'
    case 'name_invalid':
      return '昵称需要 1–24 个字符'
    case 'bio_too_long':
      return '简介最多 80 个字符'
    case 'avatar_too_large':
      return '头像文件过大，请换一张更小的图片'
    case 'avatar_invalid':
      return '头像格式无效，请重新选择图片'
    case 'not_connected':
      return '尚未连接服务器'
    case 'account_timeout':
      return '服务器响应超时，请重试'
    case undefined:
    case '':
      return '资料保存失败'
    default:
      return '资料保存失败（' + code + '）'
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
      if (net.enabled && (net.account?.name || net.name.trim())) {
        return (
          net.account?.profile?.displayName?.trim() ||
          net.account?.name ||
          net.name
        ).trim()
      }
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
      const net = useNetStore()
      if (net.enabled) return net.account?.profile.avatarUrl ?? state.saved.avatarUrl
      return state.saved.avatarUrl
    },
    dirty(state): boolean {
      const net = useNetStore()
      const game = useGameStore()
      if (net.enabled && net.account) {
        return (
          state.draft.nickname.trim() !== net.account.name ||
          state.draft.bio !== net.account.profile.bio ||
          state.draft.avatarUrl !== net.account.profile.avatarUrl
        )
      }
      const savedNickname =
        state.saved.customized && state.saved.nickname.trim()
          ? state.saved.nickname.trim()
          : (game.player.name || '指挥官').trim()
      const nicknameDirty = !net.enabled && state.draft.nickname.trim() !== savedNickname
      return nicknameDirty || state.draft.bio !== state.saved.bio || state.draft.avatarUrl !== state.saved.avatarUrl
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
      const net = useNetStore()
      if (net.enabled) {
        this.draft.nickname = (
          net.account?.profile?.displayName?.trim() ||
          net.account?.name ||
          net.name ||
          '指挥官'
        ).trim()
        this.draft.bio = net.account?.profile.bio ?? this.saved.bio
        this.draft.avatarUrl = net.account?.profile.avatarUrl ?? this.saved.avatarUrl
        this.draft.customized = true
      } else if (!this.draft.customized) {
        this.draft.nickname = (useGameStore().player.name || '指挥官').trim()
      }
      this.error = ''
    },
    discard(): void {
      this.draft = cloneProfile(this.saved)
      const net = useNetStore()
      if (net.enabled) {
        this.draft.nickname = (
          net.account?.profile?.displayName?.trim() ||
          net.account?.name ||
          net.name ||
          '指挥官'
        ).trim()
        this.draft.bio = net.account?.profile.bio ?? this.saved.bio
        this.draft.avatarUrl = net.account?.profile.avatarUrl ?? this.saved.avatarUrl
        this.draft.customized = true
      } else if (!this.draft.customized) {
        this.draft.nickname = (useGameStore().player.name || '指挥官').trim()
      }
      this.error = ''
    },
    /** 把当前联机账号资料同步到本地资料缓存（登录、改名、换头像后调用） */
    syncFromAccount(): void {
      this.init()
      const net = useNetStore()
      if (!net.enabled || !net.account) return
      const account = net.account
      const draftClean =
        this.draft.nickname === this.saved.nickname &&
        this.draft.bio === this.saved.bio &&
        this.draft.avatarUrl === this.saved.avatarUrl
      const next: LocalProfile = {
        ...cloneProfile(this.saved),
        nickname: account.profile?.displayName?.trim() || account.name,
        bio: account.profile.bio,
        avatarUrl: account.profile.avatarUrl,
        customized: true,
        accountId: account.id,
        accountName: account.name
      }
      this.saved = next
      if (draftClean) this.draft = cloneProfile(next)
      writeStoredProfile(next)
    },
    /** 记录「本机资料 ↔ 联机账号」关联；资料仍以服务端为准 */
    syncAccountLink(accountId: string, accountName: string): void {
      this.init()
      if (!accountId) return
      if (this.saved.accountId === accountId && this.saved.accountName === accountName) return
      this.saved = { ...this.saved, accountId, accountName }
      writeStoredProfile(this.saved)
    },
    /** 把抵达协议创建的本机档案写入本机资料缓存，让单机壳层也显示同一昵称与头像 */
    applyLocalAccount(profile: { nickname: string; bio: string; avatarUrl: string }): void {
      this.init()
      const next: LocalProfile = {
        ...cloneProfile(this.saved),
        nickname: profile.nickname,
        bio: profile.bio,
        avatarUrl: profile.avatarUrl.startsWith('data:image/') ? profile.avatarUrl : '',
        customized: true
      }
      this.saved = next
      this.draft = cloneProfile(next)
      writeStoredProfile(next)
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
    async save(): Promise<boolean> {
      this.error = ''
      const net = useNetStore()
      const game = useGameStore()
      const nickname = this.draft.nickname.trim()
      const bio = this.draft.bio.trim()

      if (!nickname) {
        this.error = '昵称不能为空'
        return false
      }
      if (Array.from(nickname).length > PROFILE_NICKNAME_MAX) {
        this.error = `昵称最多 ${PROFILE_NICKNAME_MAX} 个字符`
        return false
      }
      if (Array.from(bio).length > PROFILE_BIO_MAX) {
        this.error = `简介最多 ${PROFILE_BIO_MAX} 个字符`
        return false
      }

      // 联机模式：昵称 / 简介 / 头像以服务端账号为权威
      if (net.enabled) {
        const ok = await net.updateAccountProfile({
          displayName: nickname,
          bio,
          avatarUrl: this.draft.avatarUrl
        })
        if (!ok) {
          this.error = accountErrorText(net.accountError)
          return false
        }
        const next: LocalProfile = {
          ...cloneProfile(this.saved),
          nickname,
          bio,
          avatarUrl: this.draft.avatarUrl,
          customized: true,
          accountId: net.accountId || this.saved.accountId,
          accountName: net.account?.name || this.saved.accountName
        }
        this.saved = next
        this.draft = cloneProfile(next)
        writeStoredProfile(next)
        return true
      }

      const next: LocalProfile = {
        ...cloneProfile(this.saved),
        nickname,
        bio,
        avatarUrl: this.draft.avatarUrl,
        customized: true
      }
      game.player.name = nickname

      this.saved = next
      this.draft = cloneProfile(next)
      writeStoredProfile(next)
      return true
    }
  }
})
