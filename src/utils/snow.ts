/**
 * 聖誕下雪彩蛋的期間判斷與動態偏好
 *
 * 預設僅在每年 12 月（12/1–12/31）啟用，並在期間內於設定頁提供開關；
 * 另支援網址參數 ?snow=1 作為平時預覽（寫入 sessionStorage，切頁不失效，?snow=0 清除）。
 */
import { useSyncExternalStore } from 'react'

const PREVIEW_STORAGE_KEY = 'practions_snow_preview'

/** 指定日期是否為 12 月（JS 月份 0 起算，11 為 12 月）。 */
export function isDecember(date: Date = new Date()): boolean {
  return date.getMonth() === 11
}

/** 指定日期是否為聖誕祝福期間（12/24–12/26）。 */
export function isChristmasGreetingDate(date: Date = new Date()): boolean {
  const day = date.getDate()
  return date.getMonth() === 11 && day >= 24 && day <= 26
}

/** 同步網址參數 ?snow=1 / ?snow=0 至 sessionStorage，方便非 12 月預覽測試。 */
export function syncSnowPreviewFromUrl(
  search: string = typeof window !== 'undefined' ? window.location.search : '',
): boolean {
  try {
    const params = new URLSearchParams(search)
    const param = params.get('snow')
    if (param === '1' || param === 'true') {
      window.sessionStorage.setItem(PREVIEW_STORAGE_KEY, '1')
      return true
    }
    if (param === '0' || param === 'false') {
      window.sessionStorage.removeItem(PREVIEW_STORAGE_KEY)
      return false
    }
    return window.sessionStorage.getItem(PREVIEW_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

/** 目前是否處於聖誕下雪期間（12 月或啟用預覽參數）。 */
export function isSnowSeason(date: Date = new Date()): boolean {
  return isDecember(date) || syncSnowPreviewFromUrl()
}

/** 目前是否顯示「Merry Christmas」祝福文字（12/24–12/26 或啟用預覽參數）。 */
export function isChristmasGreetingSeason(date: Date = new Date()): boolean {
  return isChristmasGreetingDate(date) || syncSnowPreviewFromUrl()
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
