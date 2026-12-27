/**
 * 自訂題庫與帳號的同步（不含 Firebase，雲端的讀寫由 cloudBanks.ts 提供）
 *
 * 每次雲端或本機有變動就比對一次：
 * - 只有本機有：上傳。曾經同步過、雲端已經沒有的，表示在其他裝置刪除，跟著刪除。
 * - 只有雲端有，或只有雲端比較新：下載。
 * - 只有本機改過（登入狀態中斷時修改）：上傳。
 * - 兩邊都改過：列為衝突，由使用者選擇保留哪一份，不自行覆蓋。
 */
import { useEffect, useSyncExternalStore } from 'react'
import type { CustomBank } from '@/schemas/custom-bank'
import {
  PROBE_INTERVAL_MS,
  checkConnection,
  isOnline,
  onConnectionChange,
} from '@/utils/connection'
import { showAlert } from '@/utils/dialog'
import { useAuth } from './authStore'
import {
  CustomBankConflictError,
  CustomBankOfflineError,
  forgetCustomBank,
  getCustomBank,
  getCustomBanks,
  getCustomBankStatus,
  isBankSynced,
  markSynced,
  replaceFromCloud,
  setBankCloud,
  subscribeCustomBanks,
  type BankCloud,
} from './customBankStore'
import { removeSubject } from './enrollmentStore'

/** 雲端題庫的資訊（不含題目）。 */
export interface CloudBank {
  id: string
  version: number
  nextQuestionNumber: number
  count: number
  updatedAt: number
}

export interface BankRemote extends BankCloud {
  /** 從伺服器讀取整個題庫；不存在時為 null。 */
  load: (id: string) => Promise<CustomBank | null>
}

interface SyncState {
  // 兩邊都改過，等使用者選擇；值是雲端的那一份
  conflicts: ReadonlyMap<string, CloudBank>
  // 上次同步失敗的題庫
  failed: ReadonlySet<string>
  // 讀不到帳號裡的題庫清單，這次開啟期間都不會同步
  unavailable: boolean
}

const EMPTY: SyncState = {
  conflicts: new Map(),
  failed: new Set(),
  unavailable: false,
}

let remote: BankRemote | null = null
// 伺服器上的題庫；還沒收到時為 null
let cloudBanks: ReadonlyMap<string, CloudBank> | null = null
let state = EMPTY
const listeners = new Set<() => void>()
// 這次登入後還沒完成第一次同步
let firstPass = true

function setState(next: SyncState): void {
  state = next
  listeners.forEach((listener) => listener())
}

const content = ({ name, description, questions }: CustomBank): string =>
  JSON.stringify([name, description, questions])

/** 上傳本機的內容，base 是雲端目前的版本（沒有時為 null）。 */
async function push(
  target: BankRemote,
  bank: CustomBank,
  base: Pick<CloudBank, 'version' | 'nextQuestionNumber'> | null,
): Promise<void> {
  const saved = {
    ...bank,
    version: base ? base.version + 1 : bank.version,
    nextQuestionNumber: Math.max(
      bank.nextQuestionNumber,
      base?.nextQuestionNumber ?? 1,
    ),
  }
  await target.save(saved, base?.version ?? null)
  if (remote === target) await markSynced(saved, target.uid, bank.version)
}

/** 處理一個題庫。回傳雲端那一份表示有衝突。 */
async function syncBank(
  target: BankRemote,
  local: CustomBank | undefined,
  cloud: CloudBank | undefined,
): Promise<CloudBank | undefined> {
  const { uid } = target
  if (!local) {
    const bank = cloud && (await target.load(cloud.id))
    if (bank && remote === target) await replaceFromCloud(bank, uid, undefined)
    return
  }

  const { id, version, sync } = local
  if (sync && sync.uid !== uid) {
    // 其他帳號留下的題庫：已經存在那個帳號裡就從這台裝置移除，還沒同步的留著，都不上傳到這個帳號
    if (isBankSynced(local, sync.uid) && (await forgetCustomBank(id, version)))
      removeSubject(id)
    return
  }

  if (!cloud) {
    if (!sync) return void (await push(target, local, null))
    // 雲端的清單可能比剛完成的上傳舊，刪除本機內容前先跟伺服器確認
    if ((await target.load(id)) || remote !== target) return
    // 在其他裝置刪除了，但這裡有還沒同步的修改：保留並重新上傳
    if (version !== sync.version) return void (await push(target, local, null))
    if (await forgetCustomBank(id, version)) removeSubject(id)
    return
  }

  if (sync && cloud.version <= sync.version) {
    if (cloud.version === sync.version && version !== sync.version)
      await push(target, local, cloud)
    return
  }
  // 雲端比較新，或同一個題庫還沒對應過
  const known = state.conflicts.get(id)
  if (known?.version === cloud.version) return cloud
  const bank = await target.load(id)
  if (!bank || remote !== target) return
  if (version === sync?.version || content(bank) === content(local)) {
    await replaceFromCloud(bank, uid, version)
    return
  }
  return cloud
}

async function pass(): Promise<void> {
  const target = remote
  const clouds = cloudBanks
  // 離線時不嘗試，連上後由 onConnectionChange 再觸發
  if (!isOnline() || !target || !clouds || getCustomBankStatus() !== 'ready')
    return
  const locals = getCustomBanks()
  const conflicts = new Map<string, CloudBank>()
  const failed = new Set<string>()
  let added = 0
  for (const id of new Set([...clouds.keys(), ...locals.keys()])) {
    // 用當下的內容，不用迴圈開始時的
    const local = getCustomBank(id)
    if (!local && !clouds.has(id)) continue
    try {
      const conflict = await syncBank(target, local, clouds.get(id))
      if (conflict) conflicts.set(id, conflict)
      else if (local && !local.sync && getCustomBank(id)?.sync) added++
    } catch (error) {
      failed.add(id)
      // 上傳時雲端剛好有新版本：等通知到了再比對一次
      if (!(error instanceof CustomBankConflictError))
        console.warn('[customBankSync] 同步題庫失敗：', error)
    }
    if (remote !== target) return
  }
  setState({ conflicts, failed, unavailable: false })
  if (firstPass && added > 0)
    void showAlert(
      `這台裝置上的 ${added} 個自訂題庫已加入帳號，之後會自動同步。`,
      { title: '題庫已加入帳號' },
    )
  firstPass = false
}

let running: Promise<void> | null = null
let again = false

/** 同步一次；進行中又有變動時，結束後再做一次。 */
export function syncBanks(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    do {
      again = false
      await pass()
    } while (again)
  })().finally(() => {
    running = null
  })
  return running
}

const trigger = (): void => {
  if (remote) void syncBanks()
}

subscribeCustomBanks(trigger)
if (typeof window !== 'undefined') {
  onConnectionChange(() => {
    if (isOnline()) trigger()
  })
  // 上次失敗的，回到 App 時再試一次
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.failed.size > 0)
      trigger()
  })
}

/* ------------------------------ 登入與登出 ------------------------------ */

export function attachBankCloud(next: BankRemote): void {
  remote = next
  cloudBanks = null
  firstPass = true
  setBankCloud(next)
  setState(EMPTY)
}

export function detachBankCloud(): void {
  remote = null
  cloudBanks = null
  setBankCloud(null)
  setState(EMPTY)
}

/** 收到伺服器上的題庫清單（不含快取，否則會誤以為題庫已刪除）。 */
export function receiveCloudBanks(banks: CloudBank[]): void {
  cloudBanks = new Map(banks.map((bank) => [bank.id, bank]))
  trigger()
}

/** 帳號裡自己建立的題庫；還沒收到時為 null。 */
export const getCloudBanks = (): ReadonlyMap<string, CloudBank> | null =>
  cloudBanks

/** 讀不到雲端：題庫仍在這台裝置，可以照常使用。 */
export function failCloudBanks(error: Error): void {
  console.warn('[customBankSync] 讀取雲端題庫失敗：', error)
  setState({ ...EMPTY, unavailable: true })
}

const FLUSH_TIMEOUT_MS = 5000

/** 登出前：先試著同步，回傳仍沒有存進帳號的題庫。 */
export async function flushBankSync(
  uid: string | undefined,
): Promise<CustomBank[]> {
  await Promise.race([
    syncBanks(),
    new Promise((resolve) => setTimeout(resolve, FLUSH_TIMEOUT_MS)),
  ])
  return [...getCustomBanks().values()].filter(
    (bank) => !isBankSynced(bank, uid),
  )
}

/** 衝突時保留其中一份，另一份的修改會消失。失敗時拋出錯誤，兩份都不變。 */
export async function resolveConflict(
  id: string,
  keep: 'local' | 'cloud',
): Promise<void> {
  const target = remote
  const cloud = state.conflicts.get(id)
  const local = getCustomBank(id)
  if (!target || !cloud || !local) return
  if (!(await checkConnection())) throw new CustomBankOfflineError()
  if (keep === 'local') {
    await push(target, local, cloud)
  } else {
    const bank = await target.load(id)
    if (!bank) throw new Error('雲端的題庫已刪除')
    if (!(await replaceFromCloud(bank, target.uid, local.version)))
      throw new CustomBankConflictError()
  }
  const conflicts = new Map(state.conflicts)
  conflicts.delete(id)
  setState({ ...state, conflicts })
}

/* ------------------------------ 畫面 ------------------------------ */

/**
 * local：未登入，或屬於其他帳號；offline：已同步但目前離線，不能修改；
 * waiting：還沒同步且離線；failed：同步失敗，內容仍在這台裝置。
 */
export type BankSyncStatus =
  | 'local'
  | 'synced'
  | 'syncing'
  | 'offline'
  | 'waiting'
  | 'failed'
  | 'conflict'

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
const getState = (): SyncState => state

/** 編輯題庫的頁面使用：目前的同步狀態，並在頁面開著時定期確認連線。 */
export function useBankSync(bank: CustomBank | undefined): {
  status: BankSyncStatus
  // 衝突時雲端的那一份
  cloud?: CloudBank
} {
  const auth = useAuth()
  const { conflicts, failed, unavailable } = useSyncExternalStore(
    subscribe,
    getState,
  )
  // 編輯途中斷線要能馬上知道，不等到儲存才發現
  const signedIn = auth.status === 'signed-in'
  useEffect(() => {
    if (!signedIn) return
    const check = (): void => {
      if (document.visibilityState === 'visible') void checkConnection()
    }
    check()
    const timer = setInterval(check, PROBE_INTERVAL_MS)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [signedIn])

  if (!bank || auth.status === 'guest') return { status: 'local' }
  if (auth.uid && bank.sync && bank.sync.uid !== auth.uid)
    return { status: 'local' }
  const cloud = conflicts.get(bank.id)
  if (cloud) return { status: 'conflict', cloud }
  const synced = bank.sync?.version === bank.version
  // 帳號服務載入失敗（離線開啟）時一直是 checking，並帶有錯誤訊息
  const offline =
    auth.sync === 'offline' || (auth.status === 'checking' && auth.error)
  if (offline) return { status: synced ? 'offline' : 'waiting' }
  if (synced) return { status: auth.uid ? 'synced' : 'syncing' }
  return { status: unavailable || failed.has(bank.id) ? 'failed' : 'syncing' }
}
