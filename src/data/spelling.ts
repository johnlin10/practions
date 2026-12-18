/**
 * 報考 Spelling 選考：每個 PVQC 題庫要不要把「測驗一：寫」算進掌握度與分析
 *
 * 同學手動切過就照手動的；沒切過時，這個題庫練過「寫」就算進去。
 * 只存手動切過的題庫（題庫 ID → 開／關），存在這台裝置，登入時同步到雲端
 * （users/{uid} 的 spelling 欄位，JSON 字串）。
 */
import { useSyncExternalStore } from 'react'
import { z } from 'zod'
import { readValidated, remove, write } from '@/utils/storage'

export type SpellingPrefs = Readonly<Record<string, boolean>>

const STORAGE_KEY = 'spellingPrefs'
const prefsSchema = z.record(z.string(), z.boolean())

let prefs: SpellingPrefs = readValidated(STORAGE_KEY, prefsSchema, {})
const listeners = new Set<() => void>()
// 登入時由 cloud.ts 接上，手動切換時寫回雲端
let upload: ((json: string) => void) | null = null

function set(next: SpellingPrefs): void {
  prefs = next
  write(STORAGE_KEY, prefs)
  listeners.forEach((listener) => listener())
}

export function getSpellingPrefs(): SpellingPrefs {
  return prefs
}

export function subscribeSpelling(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useSpellingPrefs(): SpellingPrefs {
  return useSyncExternalStore(subscribeSpelling, getSpellingPrefs)
}

/** 是否把「寫」算進這個題庫：手動設定優先，沒設定時看有沒有練過。 */
export const countsSpelling = (
  subjectId: string,
  practicedWrite: boolean,
  current: SpellingPrefs = prefs,
): boolean => current[subjectId] ?? practicedWrite

/** 手動切換。 */
export function setSpelling(subjectId: string, on: boolean): void {
  set({ ...prefs, [subjectId]: on })
  upload?.(JSON.stringify(prefs))
}

/** 清除單一題庫的 Spelling 偏好（永久刪除該題庫紀錄時一併呼叫）。 */
export function clearSubjectSpelling(subjectId: string): void {
  if (!(subjectId in prefs)) return
  const next = { ...prefs }
  delete next[subjectId]
  set(next)
  upload?.(JSON.stringify(next))
}

/** 把雲端的 JSON 解析成設定；壞掉或沒有時當成空的。 */
export function parseSpelling(raw: unknown): SpellingPrefs {
  if (typeof raw !== 'string') return {}
  try {
    const result = prefsSchema.safeParse(JSON.parse(raw))
    return result.success ? result.data : {}
  } catch {
    return {}
  }
}

/**
 * 登入後收到雲端的設定：同一個題庫以雲端為準，雲端沒有的（登入前在這台裝置切過的）補上傳。
 */
export function receiveSpelling(
  raw: unknown,
  save: (json: string) => void,
): void {
  // 只在登入後第一次收到時補上傳：寫入被拒絕（例如規則還沒部署）時快照會退回，不能一直重送
  const first = upload === null
  upload = save
  const cloud = parseSpelling(raw)
  const merged = { ...prefs, ...cloud }
  set(merged)
  if (first && Object.keys(merged).some((id) => !(id in cloud)))
    save(JSON.stringify(merged))
}

/** 登出、刪除帳號：不再寫回雲端，也不把這個帳號的設定留給下一位。 */
export function clearSpelling(): void {
  upload = null
  prefs = {}
  remove(STORAGE_KEY)
  listeners.forEach((listener) => listener())
}
