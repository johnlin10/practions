import { beforeEach, describe, expect, it } from 'vitest'
import {
  isChristmasGreetingDate,
  isChristmasGreetingSeason,
  isChristmasSnowActive,
  isDecember,
  isSnowSeason,
  syncSnowPreviewFromUrl,
} from '@/utils/snow'

describe('snow season utils', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
  })

  it('僅在 12 月 1 日至 31 日判定為 12 月', () => {
    expect(isDecember(new Date(2026, 10, 30, 23, 59))).toBe(false)
    expect(isDecember(new Date(2026, 11, 1, 0, 0))).toBe(true)
    expect(isDecember(new Date(2026, 11, 25, 12, 0))).toBe(true)
    expect(isDecember(new Date(2026, 11, 31, 23, 59))).toBe(true)
    expect(isDecember(new Date(2027, 0, 1, 0, 0))).toBe(false)
  })

  it('支援以 ?snow=1 預覽並寫入 sessionStorage，?snow=0 清除', () => {
    const june = new Date(2026, 5, 15)
    expect(isSnowSeason(june)).toBe(false)

    expect(syncSnowPreviewFromUrl('?snow=1')).toBe(true)
    expect(isSnowSeason(june)).toBe(true)

    expect(syncSnowPreviewFromUrl('?snow=0')).toBe(false)
    expect(isSnowSeason(june)).toBe(false)
  })

  it('尊重設定開關與系統減少動態效果偏好，且 12/27 起讓位給跨年', () => {
    const dec = new Date(2026, 11, 18)
    const dec27 = new Date(2026, 11, 27)
    const july = new Date(2026, 6, 1)

    expect(isChristmasSnowActive(true, false, dec)).toBe(true)
    expect(isChristmasSnowActive(false, false, dec)).toBe(false)
    expect(isChristmasSnowActive(true, true, dec)).toBe(false)
    expect(isChristmasSnowActive(true, false, dec27)).toBe(false)
    expect(isChristmasSnowActive(true, false, july)).toBe(false)
  })

  it('Merry Christmas 僅在 12/24–12/26 顯示，?snow=1 預覽仍可觸發', () => {
    expect(isChristmasGreetingDate(new Date(2026, 11, 23, 23, 59))).toBe(false)
    expect(isChristmasGreetingDate(new Date(2026, 11, 24, 0, 0))).toBe(true)
    expect(isChristmasGreetingDate(new Date(2026, 11, 25, 12, 0))).toBe(true)
    expect(isChristmasGreetingDate(new Date(2026, 11, 26, 23, 59))).toBe(true)
    expect(isChristmasGreetingDate(new Date(2026, 11, 27, 0, 0))).toBe(false)

    const dec18 = new Date(2026, 11, 18)
    expect(isChristmasGreetingSeason(dec18)).toBe(false)
    expect(syncSnowPreviewFromUrl('?snow=1')).toBe(true)
    expect(isChristmasGreetingSeason(dec18)).toBe(true)
  })
})
