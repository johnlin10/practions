/**
 * 自訂題庫的分享（不含 Firebase，雲端的讀寫在 cloudShared.ts，需要時才載入）
 *
 * - 作者：開始分享、發布更新、停止分享；shares 是自己分享的題庫目前的狀態。
 * - 加入的人：打開連結預覽、加入、移除，以及開啟 App 時檢查有沒有更新。
 *   加入的題庫列在 enrollmentStore 的自訂題庫清單，換裝置登入後依清單下載。
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { CustomBank, JoinedBank } from '@/schemas/custom-bank'
import type { Question } from '@/types/questions'
import {
  checkConnection,
  isOnline,
  onConnectionChange,
} from '@/utils/connection'
import { showAlert } from '@/utils/dialog'
import { getAuthState, subscribeAuth, useAuth } from './authStore'
import {
  CustomBankOfflineError,
  forgetJoinedBank,
  getCustomBank,
  getCustomBankStatus,
  getJoinedBank,
  getJoinedBanks,
  saveJoinedBank,
  setPreview,
  subscribeCustomBanks,
} from './customBankStore'
import { getCloudBanks } from './customBankSync'
import {
  enrollSubject,
  getListedCustomIds,
  isCustomListReady,
  removeSubject,
  subscribeEnrollment,
} from './enrollmentStore'

const loadCloud = () => import('./cloud')

/** stopped：不能再加入；removed：由管理員移除。readable 時內容仍可讀取。 */
export type SharedInfo =
  | {
      status: 'active' | 'stopped'
      readable: true
      version: number
      author: string
      ownerUid: string | null
    }
  | { status: 'stopped'; readable?: undefined; deleted?: boolean }
  | { status: 'removed' }

/* ------------------------------ 作者 ------------------------------ */

export interface Share {
  status: 'public' | 'unlisted' | 'frozen' | 'removed'
  // 發布時作者的版本，跟目前的版本不同表示有修改還沒發布
  sourceVersion?: number
}

let shares: ReadonlyMap<string, Share> = new Map()
const listeners = new Set<() => void>()

/** 由 cloud.ts 更新，登出時傳入空的。 */
export function receiveShares(next: ReadonlyMap<string, Share>): void {
  shares = next
  listeners.forEach((listener) => listener())
}

export const isSharing = (share: Share | undefined): boolean =>
  share?.status === 'unlisted' || share?.status === 'public'

/** 自己分享過的題庫與目前狀態。 */
export const useShares = (): ReadonlyMap<string, Share> =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => shares,
  )

export const shareUrl = (id: string): string => `${location.origin}/bank/${id}`

/** 開始分享或發布更新。失敗時拋出帶訊息的錯誤。 */
export async function publishBank(bank: CustomBank): Promise<void> {
  await (await loadCloud()).publishBank(bank.id, bank.version)
}

export async function stopSharing(id: string): Promise<void> {
  await (await loadCloud()).publishBank(id, null)
}

export interface ShareDiff {
  added: number
  changed: number
  deleted: number
  // 名稱或說明有修改
  info: boolean
}

/** 目前的內容與已發布的版本差在哪裡。 */
export function diffBank(
  current: CustomBank,
  published: CustomBank,
): ShareDiff {
  const before = new Map(
    published.questions.map((q) => [q.id, JSON.stringify(q)]),
  )
  let added = 0
  let changed = 0
  for (const question of current.questions) {
    const old = before.get(question.id)
    if (old === undefined) added++
    else if (old !== JSON.stringify(question satisfies Question)) changed++
    before.delete(question.id)
  }
  return {
    added,
    changed,
    deleted: before.size,
    info:
      current.name !== published.name ||
      current.description !== published.description,
  }
}

export async function loadShareDiff(bank: CustomBank): Promise<ShareDiff> {
  const { bank: published } = await (await loadCloud()).loadShared(bank.id)
  return diffBank(bank, published)
}

/* ------------------------------ 檢查更新 ------------------------------ */

/** 更新一個加入的題庫。回傳被管理員移除的題庫名稱。 */
async function syncJoined(id: string, uid?: string): Promise<string | void> {
  const cloud = await loadCloud()
  const local = getJoinedBank(id)
  const info = await cloud.fetchShared(id)

  if (info.status === 'removed') {
    // 清單裡還在，但不是加入的（例如自己的題庫）就不動
    if (!local) return
    if (uid) await cloud.leaveShared(id).catch(() => {})
    await forgetJoinedBank(id)
    removeSubject(id)
    return local.bank.name
  }

  if (!info.readable) {
    // 只剩這台裝置上的版本
    if (local && (!local.stopped || (info.deleted && local.author)))
      await saveJoinedBank({
        ...local,
        stopped: true,
        ...(info.deleted && { author: '', ownerUid: null }),
      })
    return
  }

  const { version, author, ownerUid, status } = info
  const stopped = status === 'stopped'
  let joinedUid = local?.uid
  if (uid && joinedUid !== uid) {
    // 未登入時加入的：登入後記到帳號。停止分享後還讀得到，表示已經記過
    if (!stopped) await cloud.joinShared(id)
    joinedUid = uid
  }
  if (local?.bank.version !== version) {
    const loaded = await cloud.loadShared(id)
    // 讀取期間使用者已移除題庫
    if (getListedCustomIds().includes(id))
      await saveJoinedBank({ ...loaded, uid: joinedUid })
  } else if (
    local.author !== author ||
    local.ownerUid !== ownerUid ||
    local.stopped !== stopped ||
    local.uid !== joinedUid
  )
    await saveJoinedBank({
      ...local,
      author,
      ownerUid,
      stopped,
      uid: joinedUid,
    })
}

// 清單沒變時，隔多久再檢查一次更新
const CHECK_INTERVAL_MS = 10 * 60 * 1000
let lastKey = ''
let lastAt = 0
let running: Promise<void> | null = null

async function pass(): Promise<void> {
  const { status, uid } = getAuthState()
  // 作答中不更換或移除題庫
  if (/^\/(quiz|practice\/words)/.test(location.pathname)) return
  if (getCustomBankStatus() !== 'ready' || status === 'checking' || !isOnline())
    return
  const mine = getCloudBanks()
  // 登入後要先知道帳號裡有哪些，才分得出清單裡哪些是加入的
  if (uid && (!mine || !isCustomListReady())) return
  const listed = getListedCustomIds()
  const ids = (
    uid
      ? [...new Set([...listed, ...getJoinedBanks().keys()])]
      : [...getJoinedBanks().keys()]
  ).filter((id) => !getCustomBank(id) && !mine?.has(id))
  if (ids.length === 0) return
  const key = [uid, ...ids].join()
  if (key === lastKey && Date.now() - lastAt < CHECK_INTERVAL_MS) return
  lastKey = key
  lastAt = Date.now()

  const removed: string[] = []
  for (const id of ids) {
    if (getAuthState().uid !== uid) return
    try {
      // 已經在其他裝置移除
      if (uid && !getListedCustomIds().includes(id)) await forgetJoinedBank(id)
      else {
        const name = await syncJoined(id, uid)
        if (name) removed.push(name)
      }
    } catch (error) {
      console.warn('[sharedBanks] 更新分享的題庫失敗：', error)
      // 下次有變動或回到 App 時再試
      lastKey = ''
    }
  }
  if (removed.length > 0)
    void showAlert(
      `「${removed.join('」、「')}」已由 Practions 移除，無法繼續使用。測驗與練習紀錄仍會保留。`,
      { title: '分享的題庫已移除' },
    )
}

/** 檢查加入的題庫有沒有更新；清單沒變時每 10 分鐘最多一次。 */
export function syncJoinedBanks(): Promise<void> {
  running ??= pass().finally(() => {
    running = null
  })
  return running
}

const trigger = (): void => void syncJoinedBanks()

subscribeCustomBanks(trigger)
subscribeEnrollment(trigger)
subscribeAuth(trigger)
if (typeof window !== 'undefined') {
  onConnectionChange(trigger)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') trigger()
  })
}

/* ------------------------------ 加入與移除 ------------------------------ */

/** 加入預覽中的題庫，成為目前的題庫。失敗時拋出帶訊息的錯誤。 */
export async function joinBank(item: JoinedBank): Promise<void> {
  const { id } = item.bank
  const { uid } = getAuthState()
  if (uid && !item.stopped)
    try {
      await (await loadCloud()).joinShared(id)
    } catch (error) {
      console.error('[sharedBanks] 加入題庫失敗：', error)
      throw Object.assign(
        new Error(
          (error as { code?: string }).code === 'permission-denied'
            ? '作者已停止分享這個題庫。'
            : '目前無法連線，請稍後再試一次。',
        ),
        { cause: error },
      )
    }
  // 登入會讓預覽重新讀取，先放回去，清單才認得這個題庫
  setPreview(item)
  // 先列入清單：檢查更新時，不在清單裡的會被當成已經移除
  enrollSubject(id, { activate: true })
  try {
    await saveJoinedBank({ ...item, uid })
    setPreview(null)
  } catch (error) {
    removeSubject(id)
    console.error('[sharedBanks] 儲存題庫失敗：', error)
    throw Object.assign(
      new Error('這台裝置無法儲存題庫，請確認儲存空間後再試一次。'),
      { cause: error },
    )
  }
}

/** 移除加入的題庫。登入時需要連線。 */
export async function leaveBank(id: string): Promise<void> {
  if (getAuthState().uid) {
    if (!(await checkConnection())) throw new CustomBankOfflineError()
    await (await loadCloud()).leaveShared(id)
  }
  removeSubject(id)
  await forgetJoinedBank(id)
}

/** 只存在這台裝置、登出後拿不回來的題庫：未登入時加入，之後作者停止分享。 */
export const getUnsavedJoined = (uid: string | undefined): JoinedBank[] =>
  [...getJoinedBanks().values()].filter((item) => item.uid !== uid)

/** 打開分享連結時的狀態；ready 後可以用 findSubject 查到題庫。 */
export type PreviewStatus = 'loading' | 'ready' | 'gone' | 'error'

/** 打開連結：這台裝置沒有這個題庫時從雲端讀取，離開頁面就清掉。id 為空表示不需要。 */
export function useSharedPreview(id: string): PreviewStatus {
  const auth = useAuth()
  // 帳號服務載入失敗時一直是 checking，並帶有錯誤訊息
  const waiting = auth.status === 'checking' && !auth.error
  const [status, setStatus] = useState<PreviewStatus>('loading')

  useEffect(() => {
    if (!id || waiting) return
    let cancelled = false
    setStatus('loading')
    loadCloud()
      .then(async (cloud) => {
        const info = await cloud.fetchShared(id)
        if (cancelled) return
        if (info.status === 'removed' || !info.readable)
          return setStatus('gone')
        const item = await cloud.loadShared(id)
        if (cancelled) return
        setPreview(item)
        setStatus('ready')
      })
      .catch((error) => {
        console.warn('[sharedBanks] 讀取分享的題庫失敗：', error)
        if (!cancelled) setStatus('error')
      })
    return () => {
      cancelled = true
      setPreview(null)
    }
  }, [id, waiting])

  return status
}
