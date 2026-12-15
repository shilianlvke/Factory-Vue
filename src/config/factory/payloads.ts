import type { PayloadId } from '@/types/factory'
import { getActiveContent } from '@/content/active'
import { liveRecord } from '@/content/liveViews'

/** 载荷中文名，由当前内容包提供 */
export const PAYLOAD_NAME = liveRecord(() => getActiveContent().payloadName) as Record<PayloadId, string>

/** 载荷图标 id */
export const PAYLOAD_ICON = liveRecord(() => getActiveContent().payloadIcon) as Record<PayloadId, string>
