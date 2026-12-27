/**
 * 登入狀態（單一資料來源）
 *
 * Firebase 只在「這個瀏覽器登入過」或按下登入時才動態載入（cloud.ts），
 * 訪客不下載 Firebase，bundle 大小不變。
 */
import { useSyncExternalStore } from 'react'
import { STORAGE_KEYS } from '@/types'
import { readRaw, remove } from '@/utils/storage'
import { detachCloud } from './historyStore'
import { detachEnrollmentCloud } from './enrollmentStore'
import type { FeedbackInput } from './feedback'

// 登入只在新網址提供；舊網址（practions.web.app 等）引導使用者用備份檔轉移到 practions.app
// 本機用 old.localhost:3000 開啟即可模擬舊網址
const LOGIN_HOSTS = ['practions.app', 'beta.practions.app', 'localhost']
export const isLegacySite = !LOGIN_HOSTS.includes(location.hostname)

export interface AuthState {
  // checking：登入過的瀏覽器正在恢復登入狀態
  status: 'guest' | 'checking' | 'signed-in'
  uid?: string
  email?: string
  /** Google 帳號預設顯示名稱 */
  displayName?: string
  /** 使用者在 Practions 自訂的暱稱（存在 Firestore users/{uid}） */
  nickname?: string
  photoURL?: string
  // synced：已連上伺服器且沒有待上傳的紀錄；syncing：上傳中或連線中；offline：裝置離線
  sync?: 'synced' | 'syncing' | 'offline'
  error?: string
}

/** 暱稱字數上限（與 Firestore 規則上限 40 留有餘裕） */
export const NICKNAME_MAX_LENGTH = 20

/** 顯示用名稱：自訂暱稱 → Google 顯示名稱 → Email。 */
export function resolveAccountName(
  auth: Pick<AuthState, 'nickname' | 'displayName' | 'email'>,
): string {
  return auth.nickname?.trim() || auth.displayName?.trim() || auth.email || ''
}

let state: AuthState = {
  status:
    !isLegacySite && readRaw(STORAGE_KEYS.SIGNED_IN) ? 'checking' : 'guest',
}
const listeners = new Set<() => void>()

export function subscribeAuth(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getAuthState(): AuthState {
  return state
}

/** 由 cloud.ts 更新登入狀態。 */
export function setAuthState(next: AuthState): void {
  state = next
  listeners.forEach((listener) => listener())
}

/** 合併更新部分欄位。 */
export function patchAuthState(patch: Partial<AuthState>): void {
  setAuthState({ ...state, ...patch })
}

/** React hook：訂閱登入狀態。 */
export function useAuth(): AuthState {
  return useSyncExternalStore(subscribeAuth, getAuthState)
}

const loadCloud = () => import('./cloud')

/** 應用程式啟動時呼叫：登入過的瀏覽器載入 Firebase 並恢復登入狀態。 */
export function initAuth(): void {
  // 舊網址曾經登入過（例如 Beta 測試）：清掉登入旗標，否則紀錄頁會一直等雲端資料
  if (isLegacySite && readRaw(STORAGE_KEYS.SIGNED_IN)) {
    remove(STORAGE_KEYS.SIGNED_IN)
    detachCloud()
    detachEnrollmentCloud()
  }
  if (state.status !== 'checking') return
  loadCloud()
    .then((cloud) => cloud.start())
    .catch((error) => {
      // 離線且瀏覽器沒快取到 Firebase 程式碼時會失敗：先顯示本機紀錄，
      // 這段期間的新紀錄存本機，下次登入成功時自動同步
      console.error('[auth] 載入登入模組失敗：', error)
      detachCloud()
      detachEnrollmentCloud()
      patchAuthState({ error: '無法連線到帳號服務，紀錄暫存在這台裝置' })
    })
}

/** 使用 Google 登入。失敗時丟出帶訊息的 Error。 */
export async function signIn(): Promise<void> {
  // 離線時不要讓 Firebase 嘗試：它會記住失敗結果，連上網路後也一直失敗（見 cloud.ts 的 signInError）
  if (!navigator.onLine) throw new Error('目前沒有網路，請連上網路後再登入')
  const cloud = await loadCloud()
  await cloud.signIn()
}

/** 登出。有尚未上傳的紀錄時丟出帶訊息的 Error。 */
export async function signOut(): Promise<void> {
  const cloud = await loadCloud()
  await cloud.signOut()
}

/** 更新在 Practions 的暱稱（空字串表示清除暱稱，改回顯示 Google 名稱）。 */
export async function updateNickname(nickname: string): Promise<void> {
  const cloud = await loadCloud()
  await cloud.updateNickname(nickname)
}

/** 送出回報；離線時排隊到上線後送出（回傳 'queued'）。 */
export async function submitFeedback(
  input: FeedbackInput,
): Promise<'sent' | 'queued'> {
  const cloud = await loadCloud()
  return cloud.submitFeedback(input)
}

/** 刪除帳號與所有測驗紀錄。取消確認身分時回傳 false，失敗時丟出帶訊息的 Error。 */
export async function deleteAccount(): Promise<boolean> {
  const cloud = await loadCloud()
  return cloud.deleteAccount()
}
