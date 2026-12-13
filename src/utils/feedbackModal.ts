/**
 * 回報彈窗（全站共用一個，掛在 App）：任何地方呼叫 openFeedback 就會打開。
 * 從題目點進來時帶入題庫與題號。
 */
import { useSyncExternalStore } from 'react'
import type { FeedbackTarget } from '@/data/feedback'

export interface FeedbackRequest {
  open: boolean
  // 關閉動畫播放時仍保留，內容才不會先消失
  target?: FeedbackTarget
}

let request: FeedbackRequest = { open: false }
const listeners = new Set<() => void>()

function set(next: FeedbackRequest): void {
  request = next
  listeners.forEach((listener) => listener())
}

/** 打開回報彈窗。 */
export function openFeedback(target?: FeedbackTarget): void {
  set({ open: true, target })
}

/** 關閉回報彈窗。 */
export function closeFeedback(): void {
  set({ ...request, open: false })
}

/** React hook：回報彈窗目前的狀態。 */
export function useFeedbackRequest(): FeedbackRequest {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => request,
  )
}
