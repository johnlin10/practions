/**
 * 掌握度：每個題庫已掌握的比例
 *
 * 一項 = 題目＋作答方式（PVQC 每個單字有六種作答方式，總數 = 字數 × 6；
 * 沒報考 Spelling 選考的題庫不算「測驗一：寫」，總數 = 字數 × 5，見 spelling.ts）。
 * 在 REMOVE_AFTER 個不同的日子答對才算掌握（同一天重複答對只算一次），
 * 之後再答錯就掉回來（同時回到錯題）。只算隨手練與錯題複習：測驗答對不累積，
 * 已掌握的題目在測驗答錯先不扣，再次確認時又答錯才掉回來（nextStreak）。
 * 自訂單字題庫以單字計算，只看單字練習的進度（wordPractice.ts）。
 * 總數以目前題庫為準；沒作答過的題庫不列出。
 */
import { useSyncExternalStore } from 'react'
import type { HistoryRecord } from '@/types'
import type { SubjectConfig } from '@/types/quiz-flows'
import { QUIZ_MODES, type QuizModeId } from '@/types/quiz-modes'
import { deriveFromHistory } from '@/data/historyStore'
import { findSubject } from '@/data/subjects'
import {
  getCustomBankRevision,
  subscribeCustomBanks,
} from '@/data/customBankStore'
import {
  countsSpelling,
  getSpellingPrefs,
  subscribeSpelling,
  type SpellingPrefs,
} from '@/data/spelling'
import {
  REMOVE_AFTER,
  answeredInOrder,
  isRecalled,
  nextStreak,
  type Streak,
} from '@/data/wrongQuestions'
import {
  collectWordStates,
  countStages,
  usesWordPractice,
  wordsOf,
} from '@/data/wordPractice'

// PVQC 的六種作答方式，依測驗一到六
const PVQC_MODES = (Object.keys(QUIZ_MODES) as QuizModeId[]).filter(
  (mode) => mode !== 'standard',
)

/** 題庫的作答方式：單字題庫是 PVQC 六種，其他只有標準。 */
export const modesOf = (subject: SubjectConfig): QuizModeId[] =>
  subject.baseQuestionType === 'vocabulary' ? PVQC_MODES : ['standard']

/** 算進掌握度的作答方式：沒報考 Spelling 選考的 PVQC 題庫不算「寫」。 */
export const countedModes = (
  subject: SubjectConfig,
  practicedWrite: boolean,
  prefs: SpellingPrefs = getSpellingPrefs(),
): QuizModeId[] =>
  modesOf(subject).filter(
    (mode) =>
      mode !== 'pvqc_write' ||
      countsSpelling(subject.id, practicedWrite, prefs),
  )

export interface ModeMastery {
  mode: QuizModeId
  mastered: number
  total: number
  // 這種作答方式做過至少一題
  practiced: boolean
}

export interface SubjectMastery {
  mastered: number
  total: number
  modes: ModeMastery[]
}

/**
 * 百分比，無條件捨去：全部掌握才會是 100。
 * 介於 0–1% 或 99–100% 時取到小數一位（0.4%、99.7%），避免一直停在 0% 或 99%；
 * 小數一位還是 0 就顯示 0%。
 */
export function masteryPercent({
  mastered,
  total,
}: SubjectMastery | ModeMastery): number {
  const percent = total ? (mastered / total) * 100 : 0
  if ((percent > 0 && percent < 1) || (percent > 99 && percent < 100))
    return Math.floor(percent * 10) / 10
  return Math.floor(percent)
}

/** 每題目前的答對次數（同一天只算一次），key 為 `科目/作答方式`，再依題號。 */
function collectStreaks(history: readonly HistoryRecord[]) {
  const streaks = new Map<string, Map<string, Streak>>()
  const subjects = new Map<string, SubjectConfig>()
  for (const {
    subject,
    questionId,
    mode,
    isCorrect,
    date,
    isTest,
  } of answeredInOrder(history)) {
    subjects.set(subject.id, subject)
    const key = `${subject.id}/${mode}`
    let questions = streaks.get(key)
    if (!questions) streaks.set(key, (questions = new Map()))
    const streak = nextStreak(
      questions.get(questionId),
      isCorrect,
      date,
      isTest,
    )
    if (streak) questions.set(questionId, streak)
  }
  return { streaks, subjects }
}

/** 已掌握的題號（測驗又答錯的不算），key 為 `科目/作答方式`。隨手練抽題時優先抽還沒掌握的題目。 */
export function masteredQuestions(
  history: readonly HistoryRecord[],
): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>()
  for (const [key, questions] of collectStreaks(history).streaks) {
    const ids = [...questions].filter(([, s]) => isRecalled(s))
    result.set(key, new Set(ids.map(([id]) => id)))
  }
  return result
}

/** 各題庫的掌握度，key 為科目 ID；沒作答過的題庫不在裡面。 */
export function collectMastery(
  history: readonly HistoryRecord[],
  prefs: SpellingPrefs = getSpellingPrefs(),
): Map<string, SubjectMastery> {
  const { streaks, subjects } = collectStreaks(history)
  const result = new Map<string, SubjectMastery>()
  // 自訂單字題庫只做過單字練習時，不在上面的逐題作答裡
  for (const record of history) {
    const subject = record.results?.words && findSubject(record.subject.id)
    if (subject) subjects.set(subject.id, subject)
  }
  for (const subject of subjects.values()) {
    if (usesWordPractice(subject)) {
      const words = wordsOf(subject)
      const states = collectWordStates(history, subject.id)
      const mastered = countStages(words, states)[4]
      const total = words.length
      result.set(subject.id, {
        mastered,
        total,
        modes: [
          {
            mode: 'standard',
            mastered,
            total,
            practiced: [...states.values()].some((state) => state.stage > 0),
          },
        ],
      })
      continue
    }
    const ids = subject.questions.map((q) => q.id)
    const practicedWrite = streaks.has(`${subject.id}/pvqc_write`)
    const modes = countedModes(subject, practicedWrite, prefs).map(
      (mode): ModeMastery => {
        const questions = streaks.get(`${subject.id}/${mode}`)
        return {
          mode,
          // 題庫已刪除的題目不算
          mastered: ids.filter(
            (id) => (questions?.get(id)?.count ?? 0) >= REMOVE_AFTER,
          ).length,
          total: ids.length,
          practiced: !!questions,
        }
      },
    )
    result.set(subject.id, {
      mastered: modes.reduce((sum, m) => sum + m.mastered, 0),
      total: modes.reduce((sum, m) => sum + m.total, 0),
      modes,
    })
  }
  return result
}

// 紀錄、報考 Spelling 的設定或自訂題庫變動後在空閒時重算，不擋換頁（deriveFromHistory）
const mastery = deriveFromHistory(
  (history) => collectMastery(history),
  () => `${JSON.stringify(getSpellingPrefs())}|${getCustomBankRevision()}`,
  subscribeCustomBanks,
)

// 設定變動時通知畫面重新讀取（讀取時發現過期就排到空閒時重算）
const subscribeMastery = (listener: () => void): (() => void) => {
  const offMastery = mastery.subscribe(listener)
  const offSpelling = subscribeSpelling(listener)
  return () => {
    offMastery()
    offSpelling()
  }
}

/** 目前的掌握度（紀錄或報考 Spelling 的設定變動時自動重新計算）。 */
export function useMastery(): Map<string, SubjectMastery> {
  return useSyncExternalStore(subscribeMastery, mastery.get)
}

export type MasteryTier = 'small' | 'milestone' | 'complete'

export interface MasteryGain {
  before: SubjectMastery
  after: SubjectMastery
  /** 本次新掌握的題數／項數（恆大於 0） */
  gained: number
  beforePercent: number
  afterPercent: number
  beforeRatio: number
  afterRatio: number
  isVocabulary: boolean
  /** 本次剛好達到 100% 完全掌握 */
  reachedComplete: boolean
  /** 慶祝層級：一般小幅提升 / 跨越整十大節點（10%..90%）/ 100% 完全掌握 */
  tier: MasteryTier
  /** 跨越整十大節點或 100% 時的里程碑數字（如 20、30、100） */
  milestonePercent?: number
}

/**
 * 計算這次隨手練／錯題複習讓該科掌握度增加了多少。
 * 只有掌握數上升且整數百分比至少前進 1%（如 10%→11%、0.9%→1%、99.9%→100%）時才回傳；
 * 沒變、下降、或僅增加題數／小數點但整數 % 數未跨過下一個整數時回傳 null。
 * 層級為互斥三選一：complete（100%）> milestone（跨越 10/20/…/90%）> small（一般 ≥1% 提升），不會重疊顯示。
 */
export function computeMasteryGain(
  beforeHistory: readonly HistoryRecord[],
  pendingRecord: HistoryRecord,
  prefs: SpellingPrefs = getSpellingPrefs(),
): MasteryGain | null {
  const subjectId = pendingRecord.subject.id
  const beforeMap = collectMastery(beforeHistory, prefs)
  const afterMap = collectMastery([...beforeHistory, pendingRecord], prefs)
  const after = afterMap.get(subjectId)
  if (!after || after.total <= 0) return null

  const before: SubjectMastery = beforeMap.get(subjectId) ?? {
    mastered: 0,
    total: after.total,
    modes: after.modes.map((m) => ({ ...m, mastered: 0, practiced: false })),
  }

  const gained = after.mastered - before.mastered
  const beforeRatio = before.total ? before.mastered / before.total : 0
  const afterRatio = after.total ? after.mastered / after.total : 0
  if (gained <= 0 || afterRatio <= beforeRatio) return null

  const beforePercent = masteryPercent(before)
  const afterPercent = masteryPercent(after)
  if (Math.floor(afterPercent) - Math.floor(beforePercent) < 1) return null
  const reachedComplete = afterPercent === 100 && beforePercent < 100
  const crossedTen =
    !reachedComplete &&
    Math.floor(afterPercent / 10) > Math.floor(beforePercent / 10)
  const tier: MasteryTier = reachedComplete
    ? 'complete'
    : crossedTen
      ? 'milestone'
      : 'small'
  const milestonePercent = reachedComplete
    ? 100
    : crossedTen
      ? Math.floor(afterPercent / 10) * 10
      : undefined

  return {
    before,
    after,
    gained,
    beforePercent,
    afterPercent,
    beforeRatio,
    afterRatio,
    isVocabulary: after.modes.length > 1,
    reachedComplete,
    tier,
    milestonePercent,
  }
}
