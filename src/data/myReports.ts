/**
 * 「我的回報」：即時讀取自己送出的回報，以及管理員回覆後的未讀提示。
 * 個人中心在主程式裡，雲端模組維持動態載入，訪客不下載 Firebase。
 */
import { useEffect, useState } from 'react'
import { readRaw, write } from '@/utils/storage'
import { useAuth } from './authStore'
import type { Report } from './feedback'

interface MyReportsState {
  uid?: string
  reports: Report[] | null
  error: boolean
}

/** 目前登入者的回報；還沒讀到時是 null。 */
export function useMyReports(): { reports: Report[] | null; error: boolean } {
  const auth = useAuth()
  const uid = auth.status === 'signed-in' ? auth.uid : undefined
  const [state, setState] = useState<MyReportsState>({
    reports: null,
    error: false,
  })

  useEffect(() => {
    if (!uid) return
    let unsubscribe: (() => void) | undefined
    let cancelled = false
    void import('./cloud').then((cloud) => {
      if (cancelled) return
      unsubscribe = cloud.watchMyReports(
        uid,
        (reports) => setState({ uid, reports, error: false }),
        (error) => {
          console.error('[feedback] 讀取我的回報失敗：', error)
          setState({ uid, reports: null, error: true })
        },
      )
    })
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [uid])

  // 換帳號時不顯示上一個帳號的回報
  return state.uid === uid && uid
    ? { reports: state.reports, error: state.error }
    : { reports: null, error: false }
}

const seenKey = (uid: string) => `feedbackSeenAt:${uid}`

/** 上次打開「我的回報」的時間（毫秒），沒打開過是 0。 */
export function readSeenAt(uid: string): number {
  return Number(readRaw(seenKey(uid))) || 0
}

/** 記下現在打開了「我的回報」。 */
export function markSeen(uid: string): void {
  write(seenKey(uid), Date.now())
}

/** 管理員改過階段或回覆，而且是上次看過之後才改的。 */
export function hasNewUpdate(report: Report, seenAt: number): boolean {
  const updated = report.updatedAt.getTime()
  // 建立時兩個時間相同；伺服器時間還沒回來時兩者都是現在時間，差距很小
  return updated - report.createdAt.getTime() > 1000 && updated > seenAt
}
