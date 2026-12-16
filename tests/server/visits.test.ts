import { describe, expect, it } from 'vitest'
import { VisitService } from '../../server/visits/service'

const position = { galaxy: 3, system: 7, position: 2 }
const site = { position }
const coordinate = {
  universeId: 'u1',
  region: '2e00',
  galaxy: '000000000003',
  system: '00000000000007',
  planet: 2,
  satellite: 0
}

describe('来访票据', () => {
  it('签发的票据可以解析出同一位置', () => {
    const visits = new VisitService()
    const grant = visits.grant('p1', site, 1000)
    expect(grant).not.toBeNull()
    expect(visits.resolve(grant!.token, 'p2', 1000)).toEqual(site)
  })

  it('携带权威地址的票据解析出坐标', () => {
    const visits = new VisitService()
    const grant = visits.grant('p1', { position, coordinate }, 1000)!
    expect(visits.resolve(grant.token, 'p2', 1000)).toEqual({ position, coordinate })
  })

  it('过期后不再解析', () => {
    const visits = new VisitService()
    const grant = visits.grant('p1', site, 1000)!
    expect(visits.resolve(grant.token, 'p2', grant.expiresAt)).toBeNull()
  })

  it('首次解析后绑定账号，换账号不可复用', () => {
    const visits = new VisitService()
    const grant = visits.grant('p1', site, 1000)!
    expect(visits.resolve(grant.token, 'p2', 1000)).toEqual(site)
    expect(visits.resolve(grant.token, 'p3', 1000)).toBeNull()
    expect(visits.resolve(grant.token, 'p2', 1000)).toEqual(site)
  })

  it('只允许授权人撤销自己的票据', () => {
    const visits = new VisitService()
    const grant = visits.grant('p1', site, 1000)!
    expect(visits.revoke(grant.token, 'p2')).toBe(false)
    expect(visits.revoke(grant.token, 'p1')).toBe(true)
    expect(visits.resolve(grant.token, 'p2', 1000)).toBeNull()
  })

  it('同一授权人每分钟最多签发 5 张', () => {
    const visits = new VisitService()
    for (let i = 0; i < 5; i += 1) {
      expect(visits.grant('p1', site, 1000 + i)).not.toBeNull()
    }
    expect(visits.grant('p1', site, 1010)).toBeNull()
  })

  it('账号删除时可撤销该账号全部票据', () => {
    const visits = new VisitService()
    const first = visits.grant('p1', site, 1000)!
    const second = visits.grant('p1', site, 1001)!
    visits.revokeAll('p1')
    expect(visits.resolve(first.token, 'p2', 1000)).toBeNull()
    expect(visits.resolve(second.token, 'p2', 1001)).toBeNull()
  })

  it('不暴露令牌原文', () => {
    const visits = new VisitService()
    const grant = visits.grant('p1', site, 1000)!
    expect(grant.token).toMatch(/^[A-Za-z0-9_-]{24}$/)
    expect(visits.resolve('not-a-token', 'p2', 1000)).toBeNull()
  })
})