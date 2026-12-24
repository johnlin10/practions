/**
 * 聖誕下雪彩蛋的期間判斷與動態偏好
 *
 * 聖誕期間為每年 12/1–12/26（12/27 起切換為跨年裝飾，互不重疊）；
 * 另支援網址參數 ?snow=1 作為平時預覽（寫入 sessionStorage，切頁不失效，?snow=0 清除）。
 */
import { useSyncExternalStore } from 'react'
import {
  getActiveHoliday,
  isChristmasDate,
  isChristmasGreetingDate,
  syncHolidayPreviewFromUrl,
} from './holiday'

export { isChristmasDate, isChristmasGreetingDate }

/** 指定日期是否為 12 月（JS 月份 0 起算，11 為 12 月）。 */
export function isDecember(date: Date = new Date()): boolean {
  return date.getMonth() === 11
}

/** 同步網址參數 ?snow=1 / ?snow=0 至 sessionStorage，方便非聖誕期間預覽測試。 */
export function syncSnowPreviewFromUrl(
  search: string = typeof window !== 'undefined' ? window.location.search : '',
): boolean {
  return syncHolidayPreviewFromUrl(search).snow
}

/** 目前是否處於聖誕裝飾期間（12/1–12/26 或啟用 ?snow=1 預覽，且未被其他節日預覽覆寫）。 */
export function isSnowSeason(date: Date = new Date()): boolean {
  return getActiveHoliday(date) === 'christmas'
}

/** 目前是否顯示「Merry Christmas」祝福文字（12/24–12/26 或啟用 ?snow=1 預覽）。 */
export function isChristmasGreetingSeason(date: Date = new Date()): boolean {
  if (getActiveHoliday(date) !== 'christmas') return false
  return isChristmasGreetingDate(date) || syncHolidayPreviewFromUrl().snow
}

/** 判斷聖誕下雪效果是否應該啟用。 */
export function isChristmasSnowActive(
  settingEnabled: boolean,
  reducedMotion: boolean,
  date: Date = new Date(),
): boolean {
  if (reducedMotion || !settingEnabled) return false
  return isSnowSeason(date)
}

const reducedMotionQuery =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null

function getReducedMotionSnapshot(): boolean {
  return reducedMotionQuery?.matches ?? false
}

function subscribeReducedMotion(onChange: () => void): () => void {
  if (!reducedMotionQuery) return () => {}
  reducedMotionQuery.addEventListener('change', onChange)
  return () => reducedMotionQuery.removeEventListener('change', onChange)
}

/** React hook：系統是否開啟「減少動態效果」。 */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false,
  )
}
