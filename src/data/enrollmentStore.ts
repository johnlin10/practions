/**
 * 題庫訂閱與當前工作區狀態（單一資料來源）
 *
 * 本機優先（localStorage），登入後同步至 Firestore users/{uid}.enrollment（JSON 字串）。
 * - onboardingCompleted：是否已完成過首次引導（區分「新手」與「老用戶全部封存」）
 * - enrolled：目前清單中的題庫 ID（依加入順序，允許為空陣列）
 * - activeSubjectId：當前工作區顯示的題庫 ID；enrolled 為空時為 null
 * - archivedAt：已封存題庫的封存時間戳（ms），供個人中心封存區塊與時間基點分析使用
 *
 * 自訂題庫另外存一份（custom），不能放進上面的 enrollment：v4.0.0～v4.3.1 會濾掉不認得的 ID，
 * 再把清單寫回雲端，等於替使用者移除題庫。雲端存在 users/{uid}.customBanks。兩份在 merge() 合併成 state，頁面只看得到合併後的結果。
 */
import { useSyncExternalStore } from 'react'
import { z } from 'zod'
import type { HistoryRecord } from '@/types'
import type { SubjectConfig } from '@/types/quiz-flows'
import { STORAGE_KEYS } from '@/types'
import { readRaw, readValidated, remove, write } from '@/utils/storage'
import { findSubject, subjects } from '@/data/subjects'
import {
  deleteCustomBank,
  getCustomBankStatus,
  getJoinedBank,
  subscribeCustomBanks,
} from '@/data/customBankStore'
import { isCustomBankId } from '@/schemas/custom-bank'
import { useAuth } from '@/data/authStore'
import { useHistoryReady, useHistoryStore } from '@/data/historyStore'

export interface EnrollmentState {
  onboardingCompleted: boolean
  enrolled: string[]
  activeSubjectId: string | null
  archivedAt: Record<string, number>
  updatedAt: number
}

const STORAGE_KEY = 'enrollment-v1'

const DEFAULT_ENROLLMENT: EnrollmentState = {
  onboardingCompleted: false,
  enrolled: [],
  activeSubjectId: null,
  archivedAt: {},
  updatedAt: 0,
}

const enrollmentSchema = z.object({
  onboardingCompleted: z.boolean().default(false),
  enrolled: z.array(z.string()).default([]),
  activeSubjectId: z.string().nullable().default(null),
  archivedAt: z.record(z.string(), z.number()).default({}),
  updatedAt: z.number().default(0),
})

/** 過濾掉已不存在的題庫 ID 並確保 activeSubjectId 有效。 */
function normalize(raw: EnrollmentState): EnrollmentState {
  const seen = new Set<string>()
  const enrolled: string[] = []
  for (const id of raw.enrolled) {
    const canonical = findSubject(id)?.id
    if (canonical && subjects[canonical] && !seen.has(canonical)) {
      seen.add(canonical)
      enrolled.push(canonical)
    }
  }
  const activeSubjectId =
    raw.activeSubjectId && seen.has(raw.activeSubjectId)
      ? raw.activeSubjectId
      : (enrolled[0] ?? null)

  const archivedAt: Record<string, number> = {}
  for (const [id, ts] of Object.entries(raw.archivedAt)) {
    const canonical = findSubject(id)?.id
    if (
      canonical &&
      subjects[canonical] &&
      !seen.has(canonical) &&
      Number.isFinite(ts)
    ) {
      archivedAt[canonical] = ts
    }
  }

  return {
    onboardingCompleted: raw.onboardingCompleted || enrolled.length > 0,
    enrolled,
    activeSubjectId,
    archivedAt,
    updatedAt: raw.updatedAt,
  }
}

let official: EnrollmentState = normalize(
  readValidated(STORAGE_KEY, enrollmentSchema, DEFAULT_ENROLLMENT),
)

/* ------------------------------ 自訂題庫 ------------------------------ */

const CUSTOM_STORAGE_KEY = 'custom-banks-v1'

interface CustomEnrollment {
  enrolled: string[]
  // 目前使用的是自訂題庫時才有值，優先於 enrollment 的 activeSubjectId
  activeId: string | null
  archivedAt: Record<string, number>
  updatedAt: number
}

const DEFAULT_CUSTOM: CustomEnrollment = {
  enrolled: [],
  activeId: null,
  archivedAt: {},
  updatedAt: 0,
}

const customSchema = z.object({
  enrolled: z.array(z.string()).default([]),
  activeId: z.string().nullable().default(null),
  archivedAt: z.record(z.string(), z.number()).default({}),
  updatedAt: z.number().default(0),
})

const readCustom = (): CustomEnrollment =>
  readValidated(CUSTOM_STORAGE_KEY, customSchema, DEFAULT_CUSTOM)

let custom: CustomEnrollment = readCustom()

/**
 * 合併官方與自訂題庫，頁面看到的清單。
 * 自訂題庫還在載入時先照樣列出；載入後找不到的只是不顯示，存檔裡的 ID 留著，
 * 避免一次讀取失敗就把題庫移出清單。
 */
function merge(): EnrollmentState {
  const exists = (id: string): boolean =>
    getCustomBankStatus() === 'loading' || Boolean(findSubject(id))
  const enrolled = custom.enrolled.filter(exists)
  const archived = Object.entries(custom.archivedAt).filter(([id]) =>
    exists(id),
  )
  if (enrolled.length === 0 && archived.length === 0) return official
  const activeId =
    custom.activeId && enrolled.includes(custom.activeId)
      ? custom.activeId
      : null
  return {
    ...official,
    enrolled: [...official.enrolled, ...enrolled],
    activeSubjectId:
      activeId ?? official.activeSubjectId ?? enrolled[0] ?? null,
    archivedAt: { ...official.archivedAt, ...Object.fromEntries(archived) },
  }
}

// 頁面看到的清單；只由 refresh() 更新，修改一律改 official 或 custom
let state: EnrollmentState = merge()
const listeners = new Set<() => void>()

// 登入時由 cloud.ts 接上，異動時寫回雲端
let upload: ((json: string) => void) | null = null
let uploadCustom: ((json: string) => void) | null = null
// 登入中的雲端 profile 快照是否已收到（未登入時視為已就緒）
let cloudReady = !readRaw(STORAGE_KEYS.SIGNED_IN)
// 登入後雲端尚未有 enrollment 欄位：等雲端歷史紀錄到達後再決定遷移或上傳本機設定，避免訪客空設定蓋過老帳號
let pendingCloudInit = false
// Onboarding Step 5 按下 Google 登入前暫存的剛勾選題庫（跨整頁導向也存 sessionStorage）
const PENDING_KEY = 'enrollment-pending-onboarding'

function emit(): void {
  listeners.forEach((listener) => listener())
}

/** 重新合併清單並通知畫面。 */
function refresh(): void {
  state = merge()
  emit()
}

function commit(next: EnrollmentState, syncCloud = true): void {
  official = normalize(next)
  write(STORAGE_KEY, official)
  if (syncCloud && upload) {
    upload(JSON.stringify(official))
  }
  refresh()
}

function commitCustom(next: Partial<CustomEnrollment>): void {
  custom = { ...custom, ...next, updatedAt: Date.now() }
  write(CUSTOM_STORAGE_KEY, custom)
  uploadCustom?.(JSON.stringify(custom))
  refresh()
}

/** 移除一個 ID 的封存時間。 */
function withoutArchived(
  archivedAt: Record<string, number>,
  id: string,
): Record<string, number> {
  const next = { ...archivedAt }
  delete next[id]
  return next
}

subscribeCustomBanks(refresh)

// 其他分頁改了自訂題庫清單：重新讀取，之後的修改才不會用舊清單蓋掉
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== CUSTOM_STORAGE_KEY) return
    custom = readCustom()
    refresh()
  })
}

/** 清單裡的所有自訂題庫（含已封存、這台裝置上還沒有內容的）。 */
export const getListedCustomIds = (): string[] => [
  ...custom.enrolled,
  ...Object.keys(custom.archivedAt),
]

/** 登入後是否已收到帳號裡的自訂題庫清單。 */
export const isCustomListReady = (): boolean => uploadCustom !== null

export function getEnrollment(): EnrollmentState {
  return state
}

export function subscribeEnrollment(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useEnrollment(): EnrollmentState {
  return useSyncExternalStore(subscribeEnrollment, getEnrollment)
}

export function useActiveSubject(): SubjectConfig | undefined {
  const { activeSubjectId } = useEnrollment()
  return activeSubjectId ? findSubject(activeSubjectId) : undefined
}

function getCloudReady(): boolean {
  return cloudReady
}

/**
 * 題庫狀態是否已就緒：等待 auth 檢查、雲端 profile 與雲端歷史紀錄都到達，
 * 避免老用戶剛打開 App 時中間導覽列閃現「開始練習」。
 */
export function useEnrollmentDataReady(): boolean {
  const auth = useAuth()
  const historyReady = useHistoryReady()
  const profileReady = useSyncExternalStore(subscribeEnrollment, getCloudReady)
  if (auth.status === 'checking') return false
  if (auth.status === 'signed-in') return historyReady && profileReady
  return historyReady
}

/** 還有舊紀錄沒轉成題庫清單（App 的協調還沒跑）：這時頁面不能判斷成新使用者導去新手引導。 */
export function isReconcilePending(history: readonly HistoryRecord[]): boolean {
  if (pendingCloudInit) return true
  if (official.onboardingCompleted || official.enrolled.length > 0) return false
  return enrolledFromHistory(history).length > 0
}

/** 頁面用的就緒狀態：資料到齊，且舊紀錄已轉成題庫清單。 */
export function useEnrollmentReady(): boolean {
  const ready = useEnrollmentDataReady()
  const history = useHistoryStore()
  useEnrollment()
  return ready && !isReconcilePending(history)
}

/** 標記正在等待雲端 profile 到達（cloud.ts 登入時呼叫）。 */
export function attachEnrollmentCloud(): void {
  cloudReady = false
  // 新手引導選好題庫後登入（整頁導向回來會重新載入）：先套用到本機，不用等雲端個人檔案到了才進練習頁；
  // 暫存的選擇留著，雲端到達時 receiveEnrollment 再跟帳號原有的清單合併
  const pending = readPendingOnboardingSelection()
  if (pending.length > 0) completeOnboarding(pending)
  emit()
}

/** 離線或未登入時解除雲端等待。 */
export function detachEnrollmentCloud(): void {
  upload = null
  uploadCustom = null
  cloudReady = true
  pendingCloudInit = false
  emit()
}

/**
 * 暫存 Onboarding Step 1 選好的題庫（在 Step 5 點 Google 登入前呼叫，
 * 登入成功後與雲端清單合併，並以剛選的第一科為當前題庫）。
 */
export function setPendingOnboardingSelection(ids: string[]): void {
  try {
    if (ids.length === 0) sessionStorage.removeItem(PENDING_KEY)
    else sessionStorage.setItem(PENDING_KEY, JSON.stringify(ids))
  } catch {
    // ignore storage errors
  }
}

function consumePendingOnboardingSelection(): string[] {
  const ids = readPendingOnboardingSelection()
  setPendingOnboardingSelection([])
  return ids
}

function readPendingOnboardingSelection(): string[] {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : []
  } catch {
    return []
  }
}

/** 完成 Onboarding（或老用戶全部封存後重選題庫）。 */
export function completeOnboarding(selectedIds: string[]): void {
  const valid = selectedIds
    .map((id) => findSubject(id)?.id)
    .filter((id): id is string => Boolean(id && subjects[id]))
  const unique = [...new Set(valid)]
  const archivedAt = { ...official.archivedAt }
  for (const id of unique) delete archivedAt[id]
  // 只選官方題庫，已加入的自訂題庫保留；剛選的第一個成為目前的題庫
  if (unique.length > 0 && custom.activeId) commitCustom({ activeId: null })
  commit({
    onboardingCompleted: true,
    enrolled: unique,
    activeSubjectId: unique[0] ?? null,
    archivedAt,
    updatedAt: Date.now(),
  })
}

/** 加入或解除封存單一題庫。 */
export function enrollSubject(
  subjectId: string,
  options?: { activate?: boolean },
): void {
  if (isCustomBankId(subjectId)) {
    if (!findSubject(subjectId)) return
    // 新手引導算完成：之後封存或刪除這個題庫，也不會被當成新使用者
    if (!official.onboardingCompleted)
      commit({ ...official, onboardingCompleted: true, updatedAt: Date.now() })
    commitCustom({
      enrolled: [...new Set([...custom.enrolled, subjectId])],
      activeId:
        options?.activate || !state.activeSubjectId
          ? subjectId
          : custom.activeId,
      archivedAt: withoutArchived(custom.archivedAt, subjectId),
    })
    return
  }
  const canonical = findSubject(subjectId)?.id
  if (!canonical || !subjects[canonical]) return
  if (options?.activate && custom.activeId) commitCustom({ activeId: null })
  const already = official.enrolled.includes(canonical)
  const enrolled = already
    ? official.enrolled
    : [...official.enrolled, canonical]
  const archivedAt = { ...official.archivedAt }
  delete archivedAt[canonical]
  const activeSubjectId =
    options?.activate || !official.activeSubjectId
      ? canonical
      : official.activeSubjectId
  commit({
    onboardingCompleted: true,
    enrolled,
    activeSubjectId,
    archivedAt,
    updatedAt: Date.now(),
  })
}

/** 封存題庫：從我的題庫清單移出，但保留所有歷史紀錄與個人中心統計。 */
export function archiveSubject(subjectId: string): void {
  if (isCustomBankId(subjectId)) {
    if (!custom.enrolled.includes(subjectId)) return
    commitCustom({
      enrolled: custom.enrolled.filter((id) => id !== subjectId),
      activeId: custom.activeId === subjectId ? null : custom.activeId,
      archivedAt: { ...custom.archivedAt, [subjectId]: Date.now() },
    })
    return
  }
  const canonical = findSubject(subjectId)?.id ?? subjectId
  if (!official.enrolled.includes(canonical)) return
  const enrolled = official.enrolled.filter((id) => id !== canonical)
  const activeSubjectId =
    official.activeSubjectId === canonical
      ? (enrolled[0] ?? null)
      : official.activeSubjectId
  commit({
    onboardingCompleted: true,
    enrolled,
    activeSubjectId,
    archivedAt: { ...official.archivedAt, [canonical]: Date.now() },
    updatedAt: Date.now(),
  })
}

/**
 * 完全移出題庫（不封存、不留 archivedAt 痕跡）：
 * 用於沒有任何紀錄的題庫，讓使用者可以直接移出清單並退回「開始練習」狀態。
 */
export function removeSubject(subjectId: string): void {
  if (isCustomBankId(subjectId)) {
    commitCustom({
      enrolled: custom.enrolled.filter((id) => id !== subjectId),
      activeId: custom.activeId === subjectId ? null : custom.activeId,
      archivedAt: withoutArchived(custom.archivedAt, subjectId),
    })
    return
  }
  const canonical = findSubject(subjectId)?.id ?? subjectId
  const inEnrolled = official.enrolled.includes(canonical)
  const inArchived = canonical in official.archivedAt
  if (!inEnrolled && !inArchived) return
  const enrolled = official.enrolled.filter((id) => id !== canonical)
  const activeSubjectId =
    official.activeSubjectId === canonical
      ? (enrolled[0] ?? null)
      : official.activeSubjectId
  const archivedAt = { ...official.archivedAt }
  delete archivedAt[canonical]
  commit({
    onboardingCompleted: official.onboardingCompleted,
    enrolled,
    activeSubjectId,
    archivedAt,
    updatedAt: Date.now(),
  })
}

/** 刪除自訂題庫：先刪除題目，成功後才移出清單；失敗時拋出錯誤，題庫維持原狀。 */
export async function deleteCustomSubject(subjectId: string): Promise<void> {
  await deleteCustomBank(subjectId)
  removeSubject(subjectId)
}

/** 清除單一題庫的封存紀錄（永久刪除該題庫所有作答紀錄時呼叫）。 */
export function clearArchivedSubject(subjectId: string): void {
  if (isCustomBankId(subjectId)) {
    // 加入的題庫靠這份清單知道有沒有加入，清除紀錄不能連題庫一起移除
    if (subjectId in custom.archivedAt && !getJoinedBank(subjectId))
      commitCustom({
        archivedAt: withoutArchived(custom.archivedAt, subjectId),
      })
    return
  }
  const canonical = findSubject(subjectId)?.id ?? subjectId
  if (!(canonical in official.archivedAt)) return
  const archivedAt = { ...official.archivedAt }
  delete archivedAt[canonical]
  commit({
    ...official,
    archivedAt,
    updatedAt: Date.now(),
  })
}

/** 清除所有已封存標記（清除全部作答紀錄時呼叫）。 */
export function clearAllArchivedSubjects(): void {
  if (Object.keys(custom.archivedAt).length > 0)
    commitCustom({
      archivedAt: Object.fromEntries(
        Object.entries(custom.archivedAt).filter(([id]) => getJoinedBank(id)),
      ),
    })
  if (Object.keys(official.archivedAt).length === 0) return
  commit({
    ...official,
    archivedAt: {},
    updatedAt: Date.now(),
  })
}

/** 切換當前題庫（若尚未在清單中則自動加入）。 */
export function setActiveSubject(subjectId: string): void {
  const canonical = findSubject(subjectId)?.id
  if (!canonical) return
  if (state.activeSubjectId === canonical && state.enrolled.includes(canonical))
    return
  enrollSubject(canonical, { activate: true })
}

/** 從歷史紀錄推斷已加入清單（最近作答的在前）。 */
function enrolledFromHistory(history: readonly HistoryRecord[]): string[] {
  const sorted = [...history].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  )
  const seen = new Set<string>()
  const enrolled: string[] = []
  for (const record of sorted) {
    const canonical = findSubject(record.subject?.id ?? '')?.id
    if (canonical && subjects[canonical] && !seen.has(canonical)) {
      seen.add(canonical)
      enrolled.push(canonical)
    }
  }
  return enrolled
}

/**
 * 依歷史紀錄自動遷移既有老用戶（或匯入備份檔後的新用戶）：
 * 只在尚未完成 Onboarding 且清單為空、但已有作答紀錄時執行。
 */
export function migrateFromHistory(history: readonly HistoryRecord[]): boolean {
  if (official.onboardingCompleted || official.enrolled.length > 0) return false
  if (history.length === 0) return false

  const enrolled = enrolledFromHistory(history)
  if (enrolled.length === 0) return false

  commit({
    onboardingCompleted: true,
    enrolled,
    activeSubjectId: enrolled[0],
    archivedAt: {},
    updatedAt: Date.now(),
  })
  return true
}

/**
 * 資料全部就緒後（auth + profile + historyReady）執行一次協調：
 * - 若是剛登入且雲端尚無 enrollment 欄位的老帳號：以雲端歷史紀錄為主建立清單（絕不讓本機訪客的空清單覆蓋老帳號！）
 * - 若是剛登入的全新帳號（雲端無 enrollment 且無紀錄）：才將本機清單補上傳
 * - 若為訪客模式：比照既有規則依本機歷史紀錄自動遷移
 */
export function reconcileEnrollmentWithHistory(
  history: readonly HistoryRecord[],
): boolean {
  if (pendingCloudInit) {
    pendingCloudInit = false
    const fromHistory = enrolledFromHistory(history)
    if (fromHistory.length > 0) {
      commit(
        {
          onboardingCompleted: true,
          enrolled: fromHistory,
          activeSubjectId: fromHistory[0],
          archivedAt: {},
          updatedAt: Date.now(),
        },
        true,
      )
      return true
    }
    if (
      upload &&
      (official.onboardingCompleted || official.enrolled.length > 0)
    ) {
      upload(JSON.stringify(official))
    }
    emit()
    return false
  }
  return migrateFromHistory(history)
}

/** 解析雲端 JSON 字串；無資料或損毀時回傳 null。 */
export function parseEnrollment(raw: unknown): EnrollmentState | null {
  if (typeof raw !== 'string') return null
  try {
    const parsed = enrollmentSchema.safeParse(JSON.parse(raw))
    return parsed.success ? normalize(parsed.data) : null
  } catch {
    return null
  }
}

/**
 * 登入後收到雲端的 enrollment 設定：
 * - 若有 Onboarding Step 5 剛勾選的題庫，與雲端取聯集並以剛選的第一科為當前題庫
 * - 否則若雲端有資料則以雲端為準
 * - 若雲端沒有資料、本機已完成設定，則將本機設定上傳至雲端
 */
export function receiveEnrollment(
  raw: unknown,
  save: (json: string) => void,
): void {
  const first = upload === null
  upload = save
  cloudReady = true

  const cloud = parseEnrollment(raw)
  const pending = first ? consumePendingOnboardingSelection() : []

  if (pending.length > 0) {
    const base = cloud ?? official
    const validPending = pending
      .map((id) => findSubject(id)?.id)
      .filter((id): id is string => Boolean(id && subjects[id]))
    const mergedEnrolled = [...new Set([...validPending, ...base.enrolled])]
    const archivedAt = { ...base.archivedAt }
    for (const id of validPending) delete archivedAt[id]
    if (validPending.length > 0 && custom.activeId)
      commitCustom({ activeId: null })
    const next = normalize({
      onboardingCompleted: true,
      enrolled: mergedEnrolled,
      activeSubjectId: validPending[0] ?? base.activeSubjectId,
      archivedAt,
      updatedAt: Date.now(),
    })
    commit(next, true)
    return
  }

  if (cloud) {
    pendingCloudInit = false
    official = cloud
    write(STORAGE_KEY, official)
    refresh()
    return
  }

  // 雲端尚無 enrollment 欄位：先標記待協調，等雲端歷史紀錄（historyReady）到達後再決定
  // 若帳號已有雲端作答紀錄，會以雲端紀錄遷移，不會被本機訪客的測試清單覆蓋
  if (first) {
    pendingCloudInit = true
  }
  emit()
}

/**
 * 登入後收到雲端的自訂題庫清單：以雲端為準；第一次收到時，雲端沒提到的題庫
 * （登入前建立，或上次沒有上傳成功）併進去再寫回雲端。
 */
export function receiveCustomEnrollment(
  raw: unknown,
  save: (json: string) => void,
): void {
  const first = uploadCustom === null
  uploadCustom = save
  let remote: CustomEnrollment | null = null
  if (typeof raw === 'string') {
    try {
      remote = customSchema.safeParse(JSON.parse(raw)).data ?? null
    } catch {
      // 格式損毀：當成沒有資料
    }
  }
  if (!remote) {
    if (
      first &&
      (custom.enrolled.length || Object.keys(custom.archivedAt).length)
    )
      save(JSON.stringify(custom))
    return
  }
  const known = new Set([...remote.enrolled, ...Object.keys(remote.archivedAt)])
  const added = first ? custom.enrolled.filter((id) => !known.has(id)) : []
  const archived = first
    ? Object.entries(custom.archivedAt).filter(([id]) => !known.has(id))
    : []
  if (added.length > 0 || archived.length > 0) {
    custom = remote
    commitCustom({
      enrolled: [...remote.enrolled, ...added],
      archivedAt: { ...remote.archivedAt, ...Object.fromEntries(archived) },
    })
    return
  }
  custom = remote
  write(CUSTOM_STORAGE_KEY, custom)
  refresh()
}

/** 登出或刪除帳號：清除本機題庫清單，避免共用裝置殘留前一位使用者的設定。 */
export function clearEnrollment(): void {
  upload = null
  uploadCustom = null
  cloudReady = true
  pendingCloudInit = false
  official = { ...DEFAULT_ENROLLMENT }
  custom = { ...DEFAULT_CUSTOM }
  remove(STORAGE_KEY)
  remove(CUSTOM_STORAGE_KEY)
  setPendingOnboardingSelection([])
  refresh()
}
