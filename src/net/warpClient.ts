/** 曲速航行客户端：规划只读，执行由服务端重算并预留燃料。 */
import type { WarpExecuteResultMessage, WarpMissionView, WarpPlanResultMessage, WarpPlanView } from '@/core/protocol'

export interface WarpTransport {
  requestWarpPlan(universeId: string, region: number, system: string): Promise<WarpPlanResultMessage | null>
  requestWarpExecute(universeId: string, region: number, system: string): Promise<WarpExecuteResultMessage | null>
}

export interface WarpProvider {
  plan(universeId: string, region: number, system: string): Promise<WarpPlanView>
  execute(universeId: string, region: number, system: string): Promise<{ plan: WarpPlanView; mission: WarpMissionView }>
}

export class WarpRequestError extends Error {
  readonly code: string
  readonly plan?: WarpPlanView

  constructor(code: string, plan?: WarpPlanView) {
    super(code)
    this.name = 'WarpRequestError'
    this.code = code
    this.plan = plan
  }
}

export const createWarpClient = (transport: WarpTransport): WarpProvider => ({
  async plan(universeId, region, system) {
    const result = await transport.requestWarpPlan(universeId, region, system)
    if (!result) throw new WarpRequestError('WARP_UNAVAILABLE')
    if (!result.ok || !result.plan) throw new WarpRequestError(result.error || 'WARP_UNAVAILABLE', result.plan)
    return result.plan
  },
  async execute(universeId, region, system) {
    const result = await transport.requestWarpExecute(universeId, region, system)
    if (!result) throw new WarpRequestError('WARP_UNAVAILABLE')
    if (!result.ok || !result.plan || !result.mission) {
      throw new WarpRequestError(result.error || 'WARP_UNAVAILABLE', result.plan)
    }
    return { plan: result.plan, mission: result.mission }
  }
})

/** 单机星图没有服务端航行结算；明确拒绝，不用本地假数据冒充。 */
export const createLocalWarpProvider = (): WarpProvider => ({
  async plan() {
    throw new WarpRequestError('ONLINE_REQUIRED')
  },
  async execute() {
    throw new WarpRequestError('ONLINE_REQUIRED')
  }
})
