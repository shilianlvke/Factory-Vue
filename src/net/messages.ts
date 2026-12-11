/**
 * 联机相关的提示文案
 *
 * 语言包里的 `online.*` 段负责具体翻译，这里只做「错误码 / 状态 → i18n key」的映射。
 */
export type Translator = (key: string, params?: Record<string, string | number>) => string

/** 服务端认证 / 连接错误码 → 可读文案 */
export const describeNetError = (raw: string | undefined | null, t: Translator, serverUrl = ''): string => {
  if (!raw) return ''
  switch (raw) {
    case 'auth:wrong_password':
      return t('online.error.wrongPassword')
    case 'auth:invalid_credentials':
      return t('online.error.invalidCredentials')
    case 'auth:too_many_attempts':
      return t('online.error.tooManyAttempts')
    case 'auth:name_taken':
      return t('online.error.nameTaken')
    case 'auth:email_taken':
      return t('online.error.emailTaken')
    case 'auth:email_invalid':
      return t('online.error.emailInvalid')
    case 'auth:email_required':
      return t('online.error.emailRequired')
    case 'auth:email_verification_required':
      return t('online.error.emailVerificationRequired')
    case 'auth:email_ticket_invalid':
      return t('online.error.emailTicketInvalid')
    case 'auth:email_ticket_expired':
      return t('online.error.emailTicketExpired')
    case 'auth:email_verification_unavailable':
      return t('online.error.emailVerificationUnavailable')
    case 'auth:password_required':
      return t('online.error.passwordRequired')
    case 'auth:device_required':
      return t('online.error.deviceRequired')
    case 'auth:device_bound':
      return t('online.error.deviceBound')
    case 'auth:device_verification_failed':
      return t('online.error.deviceVerificationFailed')
    case 'auth:registration_closed':
      return t('online.error.registrationClosed')
    case 'auth:server_full':
      return t('online.error.serverFull')
    case 'auth:account_disabled':
      return t('online.error.accountDisabled')
    case 'auth:account_locked':
      return t('online.error.accountLocked')
    case 'auth:token_expired':
      return t('online.error.tokenExpired')
    case 'session:replaced':
      return t('online.error.replaced')
    case 'session:device_replaced':
      return t('online.error.deviceReplaced')
    case 'session:device_unbound':
      return t('online.error.deviceUnbound')
    case 'session:account_closed':
      return t('online.error.accountClosed')
    case 'session:account_disabled':
      return t('online.error.accountDisabled')
    case 'session:password_reset':
      return t('online.error.passwordReset')
    case 'session:save_reset':
      return t('online.error.saveReset')
    case 'session:save_deleted':
      return t('online.error.saveDeleted')
    case 'session:save_restored':
      return t('online.error.saveRestored')
    case 'session:save_migrated':
      return t('online.error.saveMigrated')
    case 'session:account_merged':
      return t('online.error.accountMerged')
    case 'connection_failed': {
      let isLocal = false
      try {
        const { hostname } = new URL(serverUrl)
        isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
      } catch {
        // 地址无法解析时使用通用连接提示。
      }
      return t(isLocal ? 'online.error.localConnectionFailed' : 'online.error.connectionFailed')
    }
    case 'invalid_url':
      return t('online.error.invalidUrl')
    default:
      return raw
  }
}

/** 联机状态 → 可读文案 */
export const describeNetStatus = (status: string, t: Translator): string => t(`online.status.${status}`)

/** 账号管理操作错误码 → 可读文案 */
export const describeAccountError = (raw: string | undefined | null, t: Translator): string => {
  if (!raw) return ''
  const key = `online.account.error.${raw}`
  const translated = t(key)
  return translated === key ? raw : translated
}
