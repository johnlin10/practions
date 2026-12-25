import { describe, expect, it } from 'vitest'
import { FIREWORK_INTENSITIES, FIREWORK_SIZES } from '@/types/settings'
import { INTENSITY_PROFILES, SIZE_PROFILES } from '../fireworkEngine'

const average = ([a, b]: [number, number]): number => (a + b) / 2

describe('煙火檔位', () => {
  it('大小：每往上一檔，直徑至少大 1.35 倍', () => {
    const scales = FIREWORK_SIZES.map((size) => SIZE_PROFILES[size].scale)
    for (let i = 1; i < scales.length; i++) {
      expect(scales[i] / scales[i - 1]).toBeGreaterThanOrEqual(1.35)
    }
  })

  it('數量：每往上一檔，點擊發數更多、自動施放間隔更短', () => {
    const profiles = FIREWORK_INTENSITIES.map((v) => INTENSITY_PROFILES[v])
    for (let i = 1; i < profiles.length; i++) {
      const [prev, next] = [profiles[i - 1], profiles[i]]
      expect(average(next.clickCount)).toBeGreaterThan(average(prev.clickCount))
      expect(average(next.autoIntervalMs)).toBeLessThan(
        average(prev.autoIntervalMs),
      )
    }
  })
})
