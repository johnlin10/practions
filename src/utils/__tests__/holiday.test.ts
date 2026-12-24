import { beforeEach, describe, expect, it } from 'vitest'
import {
  formatCountdown,
  getActiveHoliday,
  getNewYearState,
  getSecondsUntilNewYear,
  hasSeenNewYearDayBurst,
  isChristmasDate,
  isNewYearDate,
  isNewYearMidnightDate,
  markNewYearDayBurstSeen,
  syncHolidayPreviewFromUrl,
} from '@/utils/holiday'

describe('holiday schedule & new year utils', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    window.localStorage.clear()
  })

  it('聖誕節（12/1–12/26）與跨年（12/27–1/3）完全隔開不重疊', () => {
    expect(getActiveHoliday(new Date(2026, 10, 30, 23, 59))).toBeNull()
    expect(getActiveHoliday(new Date(2026, 11, 1, 0, 0))).toBe('christmas')
    expect(getActiveHoliday(new Date(2026, 11, 26, 23, 59))).toBe('christmas')

    expect(isChristmasDate(new Date(2026, 11, 27, 0, 0))).toBe(false)
    expect(isNewYearDate(new Date(2026, 11, 27, 0, 0))).toBe(true)
    expect(getActiveHoliday(new Date(2026, 11, 27, 0, 0))).toBe('newyear')
    expect(getActiveHoliday(new Date(2026, 11, 31, 23, 59))).toBe('newyear')
    expect(getActiveHoliday(new Date(2027, 0, 1, 0, 0))).toBe('newyear')
    expect(getActiveHoliday(new Date(2027, 0, 3, 23, 59))).toBe('newyear')
    expect(getActiveHoliday(new Date(2027, 0, 4, 0, 0))).toBeNull()
  })

  it('跨年四個階段判定正確（eve / countdown / midnight / day）', () => {
    expect(getNewYearState(new Date(2026, 11, 26, 23, 59))).toBeNull()

    expect(getNewYearState(new Date(2026, 11, 27, 10, 0))).toEqual({
      phase: 'eve',
      targetYear: 2027,
      isPreview: false,
    })

    expect(getNewYearState(new Date(2026, 11, 31, 21, 0))).toEqual({
      phase: 'countdown',
      targetYear: 2027,
      isPreview: false,
    })

    expect(getNewYearState(new Date(2027, 0, 1, 0, 0, 0))).toEqual({
      phase: 'midnight',
      targetYear: 2027,
      isPreview: false,
    })
    expect(isNewYearMidnightDate(new Date(2027, 0, 1, 0, 14, 59))).toBe(true)
    expect(isNewYearMidnightDate(new Date(2027, 0, 1, 0, 15, 0))).toBe(false)

    expect(getNewYearState(new Date(2027, 0, 1, 0, 15, 0))).toEqual({
      phase: 'day',
      targetYear: 2027,
      isPreview: false,
    })
    expect(getNewYearState(new Date(2027, 0, 3, 18, 0))).toEqual({
      phase: 'day',
      targetYear: 2027,
      isPreview: false,
    })
  })

  it('網址預覽參數可互相覆寫並清除', () => {
    const dec24 = new Date(2026, 11, 24, 21, 0)
    expect(getActiveHoliday(dec24)).toBe('christmas')

    syncHolidayPreviewFromUrl('?newyear=countdown')
    expect(getActiveHoliday(dec24)).toBe('newyear')
    expect(getNewYearState(dec24)).toEqual({
      phase: 'countdown',
      targetYear: 2027,
      isPreview: true,
    })

    syncHolidayPreviewFromUrl('?fireworks=1')
    expect(getNewYearState(dec24)?.phase).toBe('midnight')

    syncHolidayPreviewFromUrl('?holiday=none')
    expect(getActiveHoliday(dec24)).toBeNull()
    expect(getNewYearState(dec24)).toBeNull()

    syncHolidayPreviewFromUrl('?holiday=reset')
    expect(getActiveHoliday(dec24)).toBe('christmas')
  })

  it('倒數秒數計算與 HH:MM:SS 格式化正確', () => {
    const dec31Late = new Date(2026, 11, 31, 23, 58, 55, 0)
    expect(getSecondsUntilNewYear(dec31Late)).toBe(65)
    expect(formatCountdown(65)).toBe('00:01:05')
    expect(formatCountdown(3661)).toBe('01:01:01')
    expect(formatCountdown(0)).toBe('00:00:00')
  })

  it('記錄元旦首次開啟煙火是否已施放', () => {
    expect(hasSeenNewYearDayBurst(2027)).toBe(false)
    markNewYearDayBurstSeen(2027)
    expect(hasSeenNewYearDayBurst(2027)).toBe(true)
    expect(hasSeenNewYearDayBurst(2028)).toBe(false)
  })
})
