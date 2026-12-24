/**
 * 節日裝飾期間判斷、預覽參數與跨年倒數工具
 *
 * 節日切分（彼此完全不重疊）：
 * - 聖誕節：12/1 – 12/26（其中 12/24 – 12/26 顯示 Merry Christmas 祝福）
 * - 跨年／新年：12/27 – 1/3
 *   - 12/27 – 12/31：年底預告（2026 → 2027），12/31 另顯示跨年倒數
 *   - 1/1 – 1/3：新年祝福（Happy New Year 2027）
 *   - 1/1 00:00:00 – 00:14:59：午夜 15 分鐘自動煙火秀
 *   - 1/1 其餘時段：當日首次開啟首頁自動施放一次慶祝煙火
 *
 * 支援網址預覽參數（寫入 sessionStorage，切頁不失效）：
 * - ?snow=1 / ?snow=0（聖誕預覽）
 * - ?newyear=1 | eve | countdown | midnight | day | 0（跨年各階段預覽）
 * - ?fireworks=1 / ?fireworks=0（等同 ?newyear=midnight / 清除）
 * - ?holiday=none（預覽非節日狀態，方便檢查設定頁）
 */

export type HolidayId = 'christmas' | 'newyear' | null

export type NewYearPhase = 'eve' | 'countdown' | 'midnight' | 'day'

export interface NewYearState {
  /** 目前所處的跨年階段 */
  phase: NewYearPhase
  /** 即將迎接或正在慶祝的新年年份（例如 2026/12/27 → 2027；2027/1/1 → 2027） */
  targetYear: number
  /** 是否為預覽參數模擬 */
  isPreview: boolean
}

const SNOW_PREVIEW_KEY = 'practions_snow_preview'
const NEWYEAR_PREVIEW_KEY = 'practions_newyear_preview'
const HOLIDAY_NONE_PREVIEW_KEY = 'practions_holiday_none_preview'
const NEWYEAR_BURST_PREFIX = 'practions_newyear_burst_'

const VALID_NEWYEAR_MODES = new Set<NewYearPhase>([
  'eve',
  'countdown',
  'midnight',
  'day',
])

/** 聖誕裝飾期間（12/1 – 12/26）。 */
export function isChristmasDate(date: Date = new Date()): boolean {
  const day = date.getDate()
  return date.getMonth() === 11 && day >= 1 && day <= 26
}

/** 聖誕祝福文字期間（12/24 – 12/26）。 */
export function isChristmasGreetingDate(date: Date = new Date()): boolean {
  const day = date.getDate()
  return date.getMonth() === 11 && day >= 24 && day <= 26
}

/** 跨年／新年裝飾期間（12/27 – 1/3）。 */
export function isNewYearDate(date: Date = new Date()): boolean {
  const month = date.getMonth()
  const day = date.getDate()
  return (month === 11 && day >= 27) || (month === 0 && day <= 3)
}

/** 12/31 跨年倒數日。 */
export function isNewYearEveDate(date: Date = new Date()): boolean {
  return date.getMonth() === 11 && date.getDate() === 31
}

/** 1/1 00:00:00 – 00:14:59 午夜 15 分鐘煙火時段。 */
export function isNewYearMidnightDate(date: Date = new Date()): boolean {
  return (
    date.getMonth() === 0 &&
    date.getDate() === 1 &&
    date.getHours() === 0 &&
    date.getMinutes() < 15
  )
}

/** 1/1 元旦當日（含午夜與白天）。 */
export function isNewYearDayDate(date: Date = new Date()): boolean {
  return date.getMonth() === 0 && date.getDate() === 1
}

/**
 * 同步網址上的節日預覽參數至 sessionStorage。
 * 各節日預覽互斥：設定其中一個會清除另一個，方便直接在任意日期切換預覽。
 */
export function syncHolidayPreviewFromUrl(
  search: string = typeof window !== 'undefined' ? window.location.search : '',
): {
  snow: boolean
  newYear: NewYearPhase | null
  forceNone: boolean
} {
  try {
    const params = new URLSearchParams(search)

    const holidayParam = params.get('holiday')
    if (holidayParam === 'none') {
      window.sessionStorage.removeItem(SNOW_PREVIEW_KEY)
      window.sessionStorage.removeItem(NEWYEAR_PREVIEW_KEY)
      window.sessionStorage.setItem(HOLIDAY_NONE_PREVIEW_KEY, '1')
    } else if (holidayParam === '0' || holidayParam === 'reset') {
      window.sessionStorage.removeItem(SNOW_PREVIEW_KEY)
      window.sessionStorage.removeItem(NEWYEAR_PREVIEW_KEY)
      window.sessionStorage.removeItem(HOLIDAY_NONE_PREVIEW_KEY)
    }

    const snowParam = params.get('snow')
    if (snowParam === '1' || snowParam === 'true') {
      window.sessionStorage.setItem(SNOW_PREVIEW_KEY, '1')
      window.sessionStorage.removeItem(NEWYEAR_PREVIEW_KEY)
      window.sessionStorage.removeItem(HOLIDAY_NONE_PREVIEW_KEY)
    } else if (snowParam === '0' || snowParam === 'false') {
      window.sessionStorage.removeItem(SNOW_PREVIEW_KEY)
    }

    const fireworksParam = params.get('fireworks')
    if (fireworksParam === '1' || fireworksParam === 'true') {
      window.sessionStorage.setItem(NEWYEAR_PREVIEW_KEY, 'midnight')
      window.sessionStorage.removeItem(SNOW_PREVIEW_KEY)
      window.sessionStorage.removeItem(HOLIDAY_NONE_PREVIEW_KEY)
    } else if (fireworksParam === '0' || fireworksParam === 'false') {
      window.sessionStorage.removeItem(NEWYEAR_PREVIEW_KEY)
    }

    const newYearParam = params.get('newyear')
    if (newYearParam === '0' || newYearParam === 'false') {
      window.sessionStorage.removeItem(NEWYEAR_PREVIEW_KEY)
    } else if (newYearParam === '1' || newYearParam === 'true') {
      window.sessionStorage.setItem(NEWYEAR_PREVIEW_KEY, 'eve')
      window.sessionStorage.removeItem(SNOW_PREVIEW_KEY)
      window.sessionStorage.removeItem(HOLIDAY_NONE_PREVIEW_KEY)
    } else if (
      newYearParam &&
      VALID_NEWYEAR_MODES.has(newYearParam as NewYearPhase)
    ) {
      window.sessionStorage.setItem(NEWYEAR_PREVIEW_KEY, newYearParam)
      window.sessionStorage.removeItem(SNOW_PREVIEW_KEY)
      window.sessionStorage.removeItem(HOLIDAY_NONE_PREVIEW_KEY)
    }

    const snow = window.sessionStorage.getItem(SNOW_PREVIEW_KEY) === '1'
    const storedNewYear = window.sessionStorage.getItem(NEWYEAR_PREVIEW_KEY)
    const newYear =
      storedNewYear && VALID_NEWYEAR_MODES.has(storedNewYear as NewYearPhase)
        ? (storedNewYear as NewYearPhase)
        : null
    const forceNone =
      window.sessionStorage.getItem(HOLIDAY_NONE_PREVIEW_KEY) === '1'

    return { snow, newYear, forceNone }
  } catch {
    return { snow: false, newYear: null, forceNone: false }
  }
}

/** 取得目前生效的節日（預覽參數優先於系統日期）。 */
export function getActiveHoliday(date: Date = new Date()): HolidayId {
  const preview = syncHolidayPreviewFromUrl()
  if (preview.forceNone) return null
  if (preview.newYear) return 'newyear'
  if (preview.snow) return 'christmas'

  if (isChristmasDate(date)) return 'christmas'
  if (isNewYearDate(date)) return 'newyear'
  return null
}

/** 取得跨年詳細狀態；非跨年期間回傳 null。 */
export function getNewYearState(date: Date = new Date()): NewYearState | null {
  const preview = syncHolidayPreviewFromUrl()
  if (preview.forceNone || preview.snow) return null

  const naturalTargetYear =
    date.getMonth() === 11 ? date.getFullYear() + 1 : date.getFullYear()

  if (preview.newYear) {
    return {
      phase: preview.newYear,
      targetYear:
        preview.newYear === 'midnight' || preview.newYear === 'day'
          ? date.getMonth() === 11
            ? date.getFullYear() + 1
            : date.getFullYear()
          : naturalTargetYear,
      isPreview: true,
    }
  }

  if (!isNewYearDate(date)) return null

  if (date.getMonth() === 11) {
    return {
      phase: isNewYearEveDate(date) ? 'countdown' : 'eve',
      targetYear: date.getFullYear() + 1,
      isPreview: false,
    }
  }

  return {
    phase: isNewYearMidnightDate(date) ? 'midnight' : 'day',
    targetYear: date.getFullYear(),
    isPreview: false,
  }
}

/** 計算距離下一個 1/1 00:00:00 的剩餘秒數（最小為 0）。 */
export function getSecondsUntilNewYear(date: Date = new Date()): number {
  const target = new Date(date.getFullYear() + 1, 0, 1, 0, 0, 0, 0)
  return Math.max(0, Math.ceil((target.getTime() - date.getTime()) / 1000))
}

/** 將剩餘秒數格式化為 HH:MM:SS。 */
export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(clamped / 3600)
  const minutes = Math.floor((clamped % 3600) / 60)
  const seconds = clamped % 60
  return [hours, minutes, seconds]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}

/** 檢查今年 1/1 首次開啟首頁的煙火彩蛋是否已經施放過。 */
export function hasSeenNewYearDayBurst(year: number): boolean {
  try {
    return window.localStorage.getItem(`${NEWYEAR_BURST_PREFIX}${year}`) === '1'
  } catch {
    return false
  }
}

/** 標記今年 1/1 首次開啟首頁的煙火彩蛋已施放。 */
export function markNewYearDayBurstSeen(year: number): void {
  try {
    window.localStorage.setItem(`${NEWYEAR_BURST_PREFIX}${year}`, '1')
  } catch {
    // 略過無痕或受限環境
  }
}

/**
 * 等待 PWA 啟動畫面（.splash）淡出並移除後再執行回呼，避免進場煙火被啟動畫面遮住。
 * 若當前沒有 .splash（一般瀏覽器或已淡出），直接於 extraDelayMs 後執行。
 * 回傳清理函式供 useEffect teardown 呼叫。
 */
export function afterSplashRemoved(
  callback: () => void,
  extraDelayMs = 300,
): () => void {
  let cancelled = false
  let delayTimer: number | null = null
  let observer: MutationObserver | null = null

  const schedule = (): void => {
    if (cancelled) return
    delayTimer = window.setTimeout(() => {
      if (!cancelled) callback()
    }, extraDelayMs)
  }

  if (typeof document === 'undefined' || !document.querySelector('.splash')) {
    schedule()
  } else {
    observer = new MutationObserver(() => {
      if (!document.querySelector('.splash')) {
        observer?.disconnect()
        observer = null
        schedule()
      }
    })
    observer.observe(document.body, { childList: true })
  }

  return () => {
    cancelled = true
    observer?.disconnect()
    if (delayTimer !== null) window.clearTimeout(delayTimer)
  }
}
