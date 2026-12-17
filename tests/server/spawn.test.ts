import { describe, expect, it } from 'vitest'
import { normalizeSpawn } from '../../server/state'

const spawn = {
  universeId: 'origin',
  coordinate: {
    universeId: 'origin',
    region: '240e',
    galaxy: 'aaaaaaaaaaaa',
    system: 'aaaaaa00d34f56',
    planet: 3,
    satellite: 0
  },
  templateId: 'temperate',
  templateVersion: 1,
  claimId: 'claim-1',
  claimedAt: 1
}

describe('spawn boundary', () => {
  it('接受当前坐标模型', () => {
    expect(normalizeSpawn(spawn)).toEqual(spawn)
  })

  it('拒绝卫星落位与非法坐标', () => {
    expect(normalizeSpawn({ ...spawn, coordinate: { ...spawn.coordinate, satellite: 1 } })).toBeUndefined()
    expect(normalizeSpawn({ ...spawn, coordinate: { ...spawn.coordinate, galaxy: '1' } })).toBeUndefined()
    expect(normalizeSpawn({ ...spawn, universeId: 'other' })).toBeUndefined()
  })
})
