/**
 * 目前能不能連到雲端。
 *
 * iPhone 開啟飛航模式後，navigator.onLine 仍可能是 true，也不會觸發 offline 事件，
 * 所以要實際連線一次才知道。連不上時每隔幾秒再試，恢復後自動通知。
 * 只在登入後使用：訪客的裝置不連線到任何外部伺服器。
 */

// 自訂題庫存在 Firestore，直接確認連不連得到它；不同網域，Service Worker 不會拿快取回應
const PROBE_URL = 'https://firestore.googleapis.com/'
const PROBE_TIMEOUT_MS = 4000
export const PROBE_INTERVAL_MS = 5000

let reachable = true
let checking: Promise<boolean> | null = null
let retry: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

export const isOnline = (): boolean => navigator.onLine && reachable

/** 連線狀態改變時通知。 */
export function onConnectionChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

async function probe(): Promise<boolean> {
  if (!navigator.onLine) return false
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    // 只在意有沒有回應，不讀內容
    await fetch(PROBE_URL, {
      mode: 'no-cors',
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    })
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/** 實際連線一次，回傳是否連得上。同時呼叫只會連一次。 */
export function checkConnection(): Promise<boolean> {
  checking ??= probe()
    .then((ok) => {
      clearTimeout(retry)
      if (!ok)
        retry = setTimeout(() => void checkConnection(), PROBE_INTERVAL_MS)
      if (ok !== reachable) {
        reachable = ok
        listeners.forEach((listener) => listener())
      }
      return ok
    })
    .finally(() => {
      checking = null
    })
  return checking
}
