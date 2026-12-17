/**
 * 題庫訂閱與當前工作區狀態（單一資料來源）
 *
 * 本機優先（localStorage），登入後同步至 Firestore users/{uid}.enrollment（JSON 字串）。
 * - onboardingCompleted：是否已完成過首次引導（區分「新手」與「老用戶全部封存」）
 * - enrolled：目前清單中的題庫 ID（依加入順序，允許為空陣列）
 * - activeSubjectId：當前工作區顯示的題庫 ID；enrolled 為空時為 null
 * - archivedAt：已封存題庫的封存時間戳（ms），供個人中心封存區塊與時間基點分析使用
 */
import { useSyncExternalStore } from 'react'
import { z } from 'zod'
import type { HistoryRecord } from '@/types'
import type { SubjectConfig } from '@/types/quiz-flows'
import { STORAGE_KEYS } from '@/types'
import { readRaw, readValidated, remove, write } from '@/utils/storage'
import { findSubject, subjects } from '@/data/subjects'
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

let state: EnrollmentState = normalize(
  readValidated(STORAGE_KEY, enrollmentSchema, DEFAULT_ENROLLMENT),
)
const listeners = new Set<() => void>()

// 登入時由 cloud.ts 接上，異動時寫回雲端
let upload: ((json: string) => void) | null = null
// 登入中的雲端 profile 快照是否已收到（未登入時視為已就緒）
let cloudReady = !readRaw(STORAGE_KEYS.SIGNED_IN)
// 登入後雲端尚未有 enrollment 欄位：等雲端歷史紀錄到達後再決定遷移或上傳本機設定，避免訪客空設定蓋過老帳號
let pendingCloudInit = false
// Onboarding Step 5 按下 Google 登入前暫存的剛勾選題庫（跨整頁導向也存 sessionStorage）
const PENDING_KEY = 'enrollment-pending-onboarding'

function emit(): void {
  listeners.forEach((listener) => listener())
}

function commit(next: EnrollmentState, syncCloud = true): void {
  state = normalize(next)
  write(STORAGE_KEY, state)
  if (syncCloud && upload) {
    upload(JSON.stringify(state))
  }
  emit()
}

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
  return activeSubjectId ? subjects[activeSubjectId] : undefined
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
  if (state.onboardingCompleted || state.enrolled.length > 0) return false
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
  const archivedAt = { ...state.archivedAt }
  for (const id of unique) delete archivedAt[id]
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
  const canonical = findSubject(subjectId)?.id
  if (!canonical || !subjects[canonical]) return
  const already = state.enrolled.includes(canonical)
  const enrolled = already ? state.enrolled : [...state.enrolled, canonical]
  const archivedAt = { ...state.archivedAt }
  delete archivedAt[canonical]
  const activeSubjectId =
    options?.activate || !state.activeSubjectId
      ? canonical
      : state.activeSubjectId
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
  const canonical = findSubject(subjectId)?.id ?? subjectId
  if (!state.enrolled.includes(canonical)) return
  const enrolled = state.enrolled.filter((id) => id !== canonical)
  const activeSubjectId =
    state.activeSubjectId === canonical
      ? (enrolled[0] ?? null)
      : state.activeSubjectId
  commit({
    onboardingCompleted: true,
    enrolled,
    activeSubjectId,
    archivedAt: { ...state.archivedAt, [canonical]: Date.now() },
    updatedAt: Date.now(),
  })
}

/**
 * 完全移出題庫（不封存、不留 archivedAt 痕跡）：
 * 用於沒有任何紀錄的題庫，讓使用者可以直接移出清單並退回「開始練習」狀態。
 */
export function removeSubject(subjectId: string): void {
  const canonical = findSubject(subjectId)?.id ?? subjectId
  const inEnrolled = state.enrolled.includes(canonical)
  const inArchived = canonical in state.archivedAt
  if (!inEnrolled && !inArchived) return
  const enrolled = state.enrolled.filter((id) => id !== canonical)
  const activeSubjectId =
    state.activeSubjectId === canonical
      ? (enrolled[0] ?? null)
      : state.activeSubjectId
  const archivedAt = { ...state.archivedAt }
  delete archivedAt[canonical]
  commit({
    onboardingCompleted: state.onboardingCompleted,
    enrolled,
    activeSubjectId,
    archivedAt,
    updatedAt: Date.now(),
  })
}

/** 清除單一題庫的封存紀錄（永久刪除該題庫所有作答紀錄時呼叫）。 */
export function clearArchivedSubject(subjectId: string): void {
  const canonical = findSubject(subjectId)?.id ?? subjectId
  if (!(canonical in state.archivedAt)) return
  const archivedAt = { ...state.archivedAt }
  delete archivedAt[canonical]
  commit({
    ...state,
    archivedAt,
    updatedAt: Date.now(),
  })
}

/** 清除所有已封存標記（清除全部作答紀錄時呼叫）。 */
export function clearAllArchivedSubjects(): void {
  if (Object.keys(state.archivedAt).length === 0) return
  commit({
    ...state,
    archivedAt: {},
    updatedAt: Date.now(),
  })
}

/** 切換當前題庫（若尚未在清單中則自動加入）。 */
export function setActiveSubject(subjectId: string): void {
  const canonical = findSubject(subjectId)?.id
  if (!canonical || !subjects[canonical]) return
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
  if (state.onboardingCompleted || state.enrolled.length > 0) return false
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
    if (upload && (state.onboardingCompleted || state.enrolled.length > 0)) {
      upload(JSON.stringify(state))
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
    const base = cloud ?? state
    const validPending = pending
      .map((id) => findSubject(id)?.id)
      .filter((id): id is string => Boolean(id && subjects[id]))
    const mergedEnrolled = [...new Set([...validPending, ...base.enrolled])]
    const archivedAt = { ...base.archivedAt }
    for (const id of validPending) delete archivedAt[id]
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
    state = cloud
    write(STORAGE_KEY, state)
    emit()
    return
  }

  // 雲端尚無 enrollment 欄位：先標記待協調，等雲端歷史紀錄（historyReady）到達後再決定
  // 若帳號已有雲端作答紀錄，會以雲端紀錄遷移，不會被本機訪客的測試清單覆蓋
  if (first) {
    pendingCloudInit = true
  }
  emit()
}

/** 登出或刪除帳號：清除本機題庫清單，避免共用裝置殘留前一位使用者的設定。 */
export function clearEnrollment(): void {
  upload = null
  cloudReady = true
  pendingCloudInit = false
  state = { ...DEFAULT_ENROLLMENT }
  remove(STORAGE_KEY)
  setPendingOnboardingSelection([])
  emit()
}
