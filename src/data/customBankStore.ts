/**
 * 自訂題庫的本機儲存（IndexedDB，單一資料來源）
 *
 * 一個題庫存成一筆（資訊與題目一起），開啟 App 時全部讀進記憶體，轉成 SubjectConfig 後
 * 交給 subjects.ts，頁面用 findSubject 就能同時查到官方與自訂題庫。
 *
 * - 加入清單、封存、目前使用的題庫在 enrollmentStore，不在這裡。
 * - 讀取完成前狀態為 loading：這段期間查不到題庫不代表不存在。
 * - 每次修改都要帶上開始編輯時的版本，已經被別的分頁改過就拒絕寫入，不會默默覆蓋。
 * - 讀到格式不符的題庫只略過不顯示，資料原樣留著。
 * - 登入後由 customBankSync 接上雲端：已同步的題庫先寫雲端、成功才寫本機，兩邊不會分岔；
 *   還沒同步的題庫照樣先存本機，之後再上傳。
 * - 加入的別人的題庫（joined）存在同一個地方但另外列出：不能編輯，也不跟自己的題庫一起同步，
 *   由 sharedBanks 管理。存成 { id, joined }，v4.5 以前的版本會當成格式不符而略過，不會誤傳到帳號。
 */
import { checkConnection } from '@/utils/connection'
import { useSyncExternalStore } from 'react'
import type { Question } from '@/types/questions'
import type { SubjectConfig } from '@/types/quiz-flows'
import {
  customBankSchema,
  isPlayable,
  joinedBankSchema,
  newCustomBankId,
  type CustomBank,
  type CustomBankKind,
  type JoinedBank,
} from '@/schemas/custom-bank'
import { convertToSubjectConfig, setCustomSubjects } from '@/data/subjects'

const DB_NAME = 'practions_custom_banks'
const STORE_NAME = 'banks'
const CHANNEL_NAME = 'practions-custom-banks'
// IndexedDB 偶爾會一直沒有回應（iOS Safari），超過就先讓其他功能可以使用
const LOAD_TIMEOUT_MS = 3000

export type CustomBankStatus = 'loading' | 'ready' | 'error'

/** 送出的內容。新題目的 id 留空字串，儲存時才編題號。 */
export interface CustomBankDraft {
  name: string
  description: string
  questions: Question[]
}

/** 開始編輯後，題庫已經被別的分頁修改或刪除。 */
export class CustomBankConflictError extends Error {
  constructor() {
    super('這個題庫已在其他地方修改，請重新開啟後再編輯。')
    this.name = 'CustomBankConflictError'
  }
}

/** 離線時不能修改已同步的題庫。 */
export class CustomBankOfflineError extends Error {
  constructor() {
    super('目前離線，內容尚未儲存。請連上網路後再試一次。')
    this.name = 'CustomBankOfflineError'
  }
}

/** 雲端的寫入，由 cloudBanks.ts 提供。 */
export interface BankCloud {
  uid: string
  /** 寫入整個題庫。base 是雲端目前應該有的版本（沒有時為 null），不同就拋出 CustomBankConflictError。 */
  save: (bank: CustomBank, base: number | null) => Promise<void>
  remove: (id: string) => Promise<void>
}

let cloud: BankCloud | null = null

/** 登入後接上雲端，登出時傳入 null。 */
export function setBankCloud(next: BankCloud | null): void {
  cloud = next
}

/** 本機內容是否與帳號裡的相同。 */
export const isBankSynced = (
  bank: CustomBank,
  uid: string | undefined,
): boolean =>
  uid !== undefined &&
  bank.sync?.uid === uid &&
  bank.sync.version === bank.version

let banks: ReadonlyMap<string, CustomBank> = new Map()
let joined: ReadonlyMap<string, JoinedBank> = new Map()
// 打開分享連結、還沒加入的題庫：只在記憶體，離開頁面就清掉
let preview: JoinedBank | null = null
let status: CustomBankStatus =
  typeof indexedDB === 'undefined' ? 'error' : 'loading'
// 題庫內容每變動一次加 1：錯題與掌握度用來判斷要不要重算
let revision = 0
const listeners = new Set<() => void>()

/* ------------------------------ IndexedDB ------------------------------ */

let dbPromise: Promise<IDBDatabase> | null = null

function openDB(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME, { keyPath: 'id' })
    }
    request.onsuccess = () => {
      const db = request.result
      // 系統收回連線（iOS 切到背景）或其他分頁要升級時，下次使用再重新開啟
      db.onclose = () => (dbPromise = null)
      db.onversionchange = () => {
        db.close()
        dbPromise = null
      }
      resolve(db)
    }
    request.onerror = () =>
      reject(request.error ?? new Error('無法開啟題庫資料'))
  }).catch((error) => {
    dbPromise = null
    throw error
  })
  return dbPromise
}

/**
 * 執行一次交易，整筆寫入確認完成後才算成功。
 * run 收到 store 與 done，把結果交給 done；run 或其中的 callback 拋出錯誤時整筆取消。
 */
async function transact<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, done: (value: T) => void) => void,
): Promise<T> {
  let db = await openDB()
  let tx: IDBTransaction
  try {
    tx = db.transaction(STORE_NAME, mode)
  } catch {
    // 連線已被系統關閉但沒有通知：重新開啟一次
    dbPromise = null
    db = await openDB()
    tx = db.transaction(STORE_NAME, mode)
  }
  return new Promise<T>((resolve, reject) => {
    let result: T
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(tx.error ?? new Error('題庫資料寫入失敗'))
    run(tx.objectStore(STORE_NAME), (value) => {
      result = value
    })
  })
}

/* ------------------------------ 狀態 ------------------------------ */

const WORD_QUIZ = { count: 20, seconds: 30 }
const SECONDS_PER_QUESTION = 60

/** 轉成頁面使用的題庫格式。 */
export function toSubjectConfig(bank: CustomBank): SubjectConfig {
  const vocabulary = bank.kind === 'vocabulary'
  const total = bank.questions.length
  // 預設題數：題目最多 50 題、單字最多 20 題；10 題以上取到 5 的倍數，同測驗頁可以選的題數
  const max = vocabulary ? WORD_QUIZ.count : 50
  const count =
    total < 10 ? Math.max(1, total) : Math.min(max, Math.floor(total / 5) * 5)
  const seconds = vocabulary ? WORD_QUIZ.seconds : SECONDS_PER_QUESTION
  return convertToSubjectConfig({
    id: bank.id,
    name: bank.name,
    quizType: vocabulary ? 'vocabulary' : undefined,
    // 題目不夠作答時不開放
    quizOpen: isPlayable(bank),
    questionCount: count,
    timeLimit: Math.ceil((count * seconds) / 60 / 5) * 5,
    secondsPerQuestion: seconds,
    details: bank.description ? [bank.description] : undefined,
    questions: bank.questions,
  })
}

function emit(): void {
  listeners.forEach((listener) => listener())
}

function setBanks(
  next: ReadonlyMap<string, CustomBank>,
  nextJoined: ReadonlyMap<string, JoinedBank> = joined,
): void {
  // 沒有自訂題庫的使用者維持原狀，不觸發重算
  if (banks.size + joined.size + next.size + nextJoined.size > 0) {
    banks = next
    // 自己的題庫優先：在別台裝置打開過自己分享的連結時，兩邊會有同一個 ID
    joined = new Map([...nextJoined].filter(([id]) => !next.has(id)))
    updateSubjects()
  }
}

/** 把題庫交給 subjects.ts，頁面用 findSubject 查詢。 */
function updateSubjects(): void {
  revision++
  const all = [
    ...(preview ? [preview.bank] : []),
    ...[...joined.values()].map(({ bank }) => bank),
    ...banks.values(),
  ]
  setCustomSubjects(
    Object.fromEntries(all.map((bank) => [bank.id, toSubjectConfig(bank)])),
  )
}

/** 存在 IndexedDB 的一筆：自己的題庫直接存，加入的包在 joined 裡。 */
type Stored = CustomBank | { id: string; joined: JoinedBank }

function parseStored(raw: unknown): Stored | null {
  const shared = (raw as { joined?: unknown }).joined
  if (shared) {
    const result = joinedBankSchema.safeParse(shared)
    if (result.success) return { id: result.data.bank.id, joined: result.data }
    console.warn('[customBankStore] 略過格式不符的題庫：', result.error.issues)
    return null
  }
  const result = customBankSchema.safeParse(raw)
  if (result.success) return result.data
  console.warn('[customBankStore] 略過格式不符的題庫：', result.error.issues)
  return null
}

async function load(): Promise<void> {
  try {
    const items = await transact<unknown[]>('readonly', (store, done) => {
      const request = store.getAll()
      request.onsuccess = () => done(request.result)
    })
    const own: CustomBank[] = []
    const shared: JoinedBank[] = []
    for (const item of items.map(parseStored)) {
      if (!item) continue
      if ('joined' in item) shared.push(item.joined)
      else own.push(item)
    }
    own.sort((a, b) => a.createdAt - b.createdAt)
    setBanks(
      new Map(own.map((bank) => [bank.id, bank])),
      new Map(shared.map((item) => [item.bank.id, item])),
    )
    status = 'ready'
  } catch (error) {
    console.error('[customBankStore] 讀取自訂題庫失敗：', error)
    // 已經讀到過的內容繼續用
    if (status === 'loading') status = 'error'
  }
  emit()
}

// 其他分頁改過題庫時重新讀取
let channel: BroadcastChannel | null = null

if (typeof indexedDB !== 'undefined') {
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(CHANNEL_NAME)
    channel.onmessage = () => void load()
  }
  setTimeout(() => {
    if (status !== 'loading') return
    status = 'error'
    emit()
  }, LOAD_TIMEOUT_MS)
  void load()
}

/* ------------------------------ 讀取 ------------------------------ */

export function subscribeCustomBanks(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const getCustomBankStatus = (): CustomBankStatus => status
export const getCustomBankRevision = (): number => revision
export const getCustomBank = (id: string): CustomBank | undefined =>
  banks.get(id)

export const useCustomBankStatus = (): CustomBankStatus =>
  useSyncExternalStore(subscribeCustomBanks, getCustomBankStatus)

export const getCustomBanks = (): ReadonlyMap<string, CustomBank> => banks

export const getJoinedBank = (id: string): JoinedBank | undefined =>
  joined.get(id)
export const getJoinedBanks = (): ReadonlyMap<string, JoinedBank> => joined

/** 這台裝置上加入的別人分享的題庫（含已封存的）。 */
export const useJoinedBanks = (): ReadonlyMap<string, JoinedBank> =>
  useSyncExternalStore(subscribeCustomBanks, getJoinedBanks)

export const getPreview = (): JoinedBank | null => preview

export const usePreview = (): JoinedBank | null =>
  useSyncExternalStore(subscribeCustomBanks, getPreview)

/** 打開分享連結時先看內容，還沒加入。離開頁面時傳入 null。 */
export function setPreview(next: JoinedBank | null): void {
  if (preview === next) return
  preview = next
  updateSubjects()
  emit()
}

/** 自己建立的自訂題庫（含沒有加入清單的），依建立時間排序。 */
export const useCustomBanks = (): ReadonlyMap<string, CustomBank> =>
  useSyncExternalStore(subscribeCustomBanks, getCustomBanks)

/* ------------------------------ 寫入 ------------------------------ */

/** 替新題目（id 為空）編題號，已有題號的不變。 */
function numberQuestions(
  questions: readonly Question[],
  next: number,
): { questions: Question[]; next: number } {
  const numbered = questions.map((question) =>
    question.id ? question : { ...question, id: String(next++) },
  )
  return { questions: numbered, next }
}

/** 寫入成功後更新畫面，並通知其他分頁。 */
async function publish(
  next: ReadonlyMap<string, CustomBank>,
  nextJoined: ReadonlyMap<string, JoinedBank> = joined,
): Promise<void> {
  channel?.postMessage(null)
  // 開啟時沒有讀到的話，記憶體裡的題庫不完整，重新讀取全部
  if (status !== 'ready') return load()
  setBanks(next, nextJoined)
  emit()
}

/** 建立題庫，內容不符規則時拋出 ZodError。加入清單由呼叫端用 enrollSubject 處理。 */
export async function createCustomBank(
  kind: CustomBankKind,
  draft: CustomBankDraft,
): Promise<CustomBank> {
  const { questions, next } = numberQuestions(draft.questions, 1)
  const now = Date.now()
  const bank = customBankSchema.parse({
    ...draft,
    id: newCustomBankId(),
    kind,
    version: 1,
    nextQuestionNumber: next,
    createdAt: now,
    updatedAt: now,
    questions,
  })
  // 請瀏覽器不要在空間不足時自動清除；被拒絕也照樣儲存
  void navigator.storage?.persist?.().catch(() => false)
  await transact<void>('readwrite', (store) => {
    // add：ID 重複時失敗，不會蓋掉原本的題庫
    store.add(bank)
  })
  await publish(new Map(banks).set(bank.id, bank))
  return bank
}

/** 套用修改，版本加 1。內容不符規則時拋出 ZodError。 */
function applyDraft(current: CustomBank, draft: CustomBankDraft): CustomBank {
  const { questions, next } = numberQuestions(
    draft.questions,
    current.nextQuestionNumber,
  )
  return customBankSchema.parse({
    ...current,
    ...draft,
    version: current.version + 1,
    nextQuestionNumber: next,
    updatedAt: Date.now(),
    questions,
  })
}

/**
 * 讀取一個題庫，再依內容決定寫入什麼，整個過程在同一次交易裡。
 * change 回傳新的內容、null（刪除）或 undefined（不變動）；拋出錯誤時整筆取消。
 * 回傳寫入後的題庫；沒有變動時為 undefined。
 */
async function modify(
  id: string,
  change: (stored: CustomBank | undefined) => CustomBank | null | undefined,
): Promise<CustomBank | null | undefined> {
  let failure: unknown
  const result = await transact<CustomBank | null | undefined>(
    'readwrite',
    (store, done) => {
      const request = store.get(id)
      request.onsuccess = () => {
        try {
          const next = change(request.result as CustomBank | undefined)
          if (next) store.put(next)
          else if (next === null) store.delete(id)
          done(next)
        } catch (error) {
          failure = error
          store.transaction.abort()
        }
      }
    },
  ).catch((error) => {
    throw failure ?? error
  })
  if (result !== undefined) {
    const next = new Map(banks)
    if (result) next.set(id, result)
    else next.delete(id)
    await publish(next)
  }
  return result
}

/**
 * 儲存修改。baseVersion 是開始編輯時的版本，跟目前存的不同就拋出 CustomBankConflictError。
 * 讀取、比對與寫入在同一次交易裡，兩個分頁同時儲存也只有一個會成功。
 */
export async function updateCustomBank(
  id: string,
  baseVersion: number,
  draft: CustomBankDraft,
): Promise<CustomBank> {
  const target = cloud
  const current = banks.get(id)
  if (target && current && isBankSynced(current, target.uid)) {
    if (current.version !== baseVersion) throw new CustomBankConflictError()
    const next = applyDraft(current, draft)
    const updated = {
      ...next,
      sync: { uid: target.uid, version: next.version },
    }
    if (!(await checkConnection())) throw new CustomBankOfflineError()
    await target.save(updated, baseVersion)
    // 已經存進帳號：本機寫入失敗也算儲存成功，下次同步會再下載。
    // 等待期間已經登出，或雲端通知先寫入了更新的版本時，不再寫入
    if (cloud === target)
      await modify(id, (stored) =>
        stored && stored.version > updated.version ? undefined : updated,
      ).catch((error) =>
        console.error('[customBankStore] 寫入本機失敗：', error),
      )
    return updated
  }
  const bank = await modify(id, (stored) => {
    if (stored?.version !== baseVersion) throw new CustomBankConflictError()
    return applyDraft(stored, draft)
  })
  return bank as CustomBank
}

/** 刪除題庫與題目，無法復原。測驗與練習紀錄不受影響。清單由 enrollmentStore 處理。 */
export async function deleteCustomBank(id: string): Promise<void> {
  if (cloud && banks.get(id)?.sync?.uid === cloud.uid) {
    const target = cloud
    if (!(await checkConnection())) throw new CustomBankOfflineError()
    await target.remove(id)
  }
  await modify(id, () => null)
}

/* ------------------------------ 同步（customBankSync 使用） ------------------------------ */

/** 用雲端的內容取代本機。本機版本不是 expected（剛被修改或刪除）時不動，回傳 false。 */
export async function replaceFromCloud(
  bank: CustomBank,
  uid: string,
  expected: number | undefined,
): Promise<boolean> {
  const result = await modify(bank.id, (stored) =>
    stored?.version === expected
      ? { ...bank, sync: { uid, version: bank.version } }
      : undefined,
  )
  return result !== undefined
}

/** 上傳完成：saved 是寫進雲端的內容，pushed 是上傳前的本機版本。上傳期間又有修改時，仍算有未同步的修改。 */
export async function markSynced(
  saved: CustomBank,
  uid: string,
  pushed: number,
): Promise<void> {
  const sync = { uid, version: saved.version }
  await modify(
    saved.id,
    (stored) =>
      stored && {
        ...stored,
        version:
          stored.version === pushed
            ? saved.version
            : Math.max(stored.version, saved.version + 1),
        nextQuestionNumber: Math.max(
          stored.nextQuestionNumber,
          saved.nextQuestionNumber,
        ),
        sync,
      },
  )
}

/** 只從這台裝置移除。版本不是 expected 時不動，回傳 false。 */
export async function forgetCustomBank(
  id: string,
  expected: number,
): Promise<boolean> {
  const result = await modify(id, (stored) =>
    stored?.version === expected ? null : undefined,
  )
  return result !== undefined
}

/* ------------------------------ 加入的題庫（sharedBanks 使用） ------------------------------ */

/** 儲存加入的題庫。已經是自己的題庫時不動。 */
export async function saveJoinedBank(item: JoinedBank): Promise<void> {
  const { id } = item.bank
  const saved = await transact<boolean>('readwrite', (store, done) => {
    const request = store.get(id)
    request.onsuccess = () => {
      const stored = request.result as Stored | undefined
      if (stored && !('joined' in stored)) return done(false)
      store.put({ id, joined: item })
      done(true)
    }
  })
  if (saved) await publish(banks, new Map(joined).set(id, item))
}

/** 從這台裝置移除加入的題庫。 */
export async function forgetJoinedBank(id: string): Promise<void> {
  if (!joined.has(id)) return
  await transact<void>('readwrite', (store) => {
    store.delete(id)
  })
  const next = new Map(joined)
  next.delete(id)
  await publish(banks, next)
}

/** 登出或刪除帳號：清除這台裝置上的所有自訂題庫。 */
export async function clearCustomBanks(): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  await transact<void>('readwrite', (store) => {
    store.clear()
  })
  await publish(new Map(), new Map())
}
