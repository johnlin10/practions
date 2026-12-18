/**
 * 4.0 新功能導覽：是否看過（本機優先，登入後同步到 Firestore users/{uid}.tourV4）
 * 換裝置登入同一個帳號不再出現；設定頁可以要求重看。
 */
import { useSyncExternalStore } from 'react'
import { readRaw, write } from '@/utils/storage'

const SEEN_KEY = 'tour-v4-seen'

let seen = readRaw(SEEN_KEY) !== null
let replay = false
let upload: (() => void) | null = null
// 一次登入只補寫一次：規則還沒部署時寫入會被退回，退回又觸發快照，不能一直重寫
let uploaded = false
const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function markSeen(): void {
  seen = true
  write(SEEN_KEY, true)
}

/** React hook：還沒看過導覽，或在設定頁要求重看。 */
export function useTourPending(): boolean {
  return useSyncExternalStore(subscribe, () => !seen || replay)
}

/** 雲端個人檔案到達（cloud.ts）：帳號看過就記到本機；這台看過、帳號還沒記，補寫回帳號。 */
export function receiveTourSeen(cloudSeen: unknown, save: () => void): void {
  upload = save
  if (cloudSeen === true) {
    if (seen) return
    markSeen()
    emit()
  } else if (seen && !uploaded) {
    uploaded = true
    save()
  }
}

/** 登出或離線：不再寫回雲端。 */
export function detachTourCloud(): void {
  upload = null
  uploaded = false
}

/** 看完或略過導覽。 */
export function finishTour(): void {
  replay = false
  markSeen()
  if (upload && !uploaded) {
    uploaded = true
    upload()
  }
  emit()
}

/** 設定頁「重新觀看」：下次進到測驗、練習或題庫頁時再出現一次。 */
export function replayTour(): void {
  replay = true
  emit()
}
