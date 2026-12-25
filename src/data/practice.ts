/**
 * 隨手練：從整個題庫出題，優先出還沒掌握的（測驗是全隨機），不計時，答一題就看到對錯。
 * 作答一樣算進掌握度與錯題。單字題庫的六種作答方式混在一起出。
 */
import type { HistoryRecord } from '@/types'
import type { QuizFlowConfig, SubjectConfig } from '@/types/quiz-flows'
import { QUIZ_MODES } from '@/types/quiz-modes'
import { findSubject, getCustomSubjects, subjects } from '@/data/subjects'
import {
  masteryPercent,
  modesOf,
  type SubjectMastery,
} from '@/data/mastery'
import {
  REMOVE_AFTER,
  answeredInOrder,
  dayOf,
  type WrongItem,
} from '@/data/wrongQuestions'
import { isSubjectLocked } from '@/pages/Bank/utils/bankHelpers'

/** 可以隨手練的題庫：測驗頁的題庫、所有單字題庫與題目足夠的自訂題庫，考試鎖定中的不列出。 */
export const practiceSubjects = (): SubjectConfig[] => [
  ...Object.values(subjects).filter(
    (subject) =>
      (subject.quizOpen || subject.baseQuestionType === 'vocabulary') &&
      !isSubjectLocked(subject),
  ),
  ...getCustomSubjects().filter((subject) => subject.quizOpen),
]

/**
 * 預設的題庫：最後一次作答（測驗、錯題複習、隨手練）與手動選擇（savedAt 毫秒）中比較新的那一個；
 * 已經不能練的題庫略過，都沒有則為 undefined。
 */
export function defaultPracticeSubject(
  saved: string,
  savedAt: number,
  history: readonly HistoryRecord[],
): SubjectConfig | undefined {
  const available = practiceSubjects()
  const pick = (id?: string) =>
    available.find((subject) => subject.id === (id && findSubject(id)?.id))
  const chosen = pick(saved)
  const latest = [...history].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  )
  for (const record of latest) {
    if (chosen && new Date(record.date).getTime() <= savedAt) return chosen
    const subject = pick(record.subject?.id)
    if (subject) return subject
  }
  return chosen
}

/**
 * 隨手練的流程：count 題平均分給各作答方式（單字題庫是六種，打散成一條流程），
 * 抽題時優先出還沒掌握的（QuizContext）。includeSpelling 為 false 時不出看中拼英。
 */
export function buildPracticeFlow(
  subject: SubjectConfig,
  count: number,
  includeSpelling = true,
): QuizFlowConfig {
  const modes = modesOf(subject).filter(
    (mode) => includeSpelling || mode !== 'pvqc_write',
  )
  const stages = modes.map((mode, i) => {
    const { name, description } = QUIZ_MODES[mode]
    return {
      stageId: modes.length > 1 ? `practice-${mode}` : 'main',
      mode,
      // 除不盡時，前面的作答方式多一題
      questionCount:
        Math.floor(count / modes.length) + (i < count % modes.length ? 1 : 0),
      timeLimit: 0,
      label:
        mode === 'standard'
          ? undefined
          : `${name.replace('PVQC ', '')}（${description}）`,
    }
  })
  return {
    id: `${subject.id}_practice`,
    name: subject.name,
    type: stages.length > 1 ? 'multi_stage' : 'single_stage',
    stages,
    totalTimeLimit: 0,
    flowMode: 'practice',
    instantFeedback: true,
    mixStages: stages.length > 1,
  }
}

export type PracticeRecommendation = 'practice' | 'review' | null

export interface PracticeRecommendationInput {
  subject: SubjectConfig
  history: readonly HistoryRecord[]
  dueItems: readonly WrongItem[]
  reviewLimit: number
  mastery?: SubjectMastery
  now?: Date
}

/**
 * 雙向狀態評分：綜合評估當前題庫「錯題複習迫切度」與「隨手練探索價值」，回傳建議模式（或 null 表示不特別推薦）。
 *
 * - 錯題複習迫切度：待複習分層加權（快掌握 1.3 / 錯題 1.0 / 3·7·14 天回顧題 0.5）÷ reviewLimit、
 *   近期非複習作答正確率（低於 65% 時拉高複習權重）、以及今日已複習題數的平滑衰減。
 * - 隨手練價值：題庫未接觸比例與未掌握比例（採比例計算，標準與上千項 PVQC 題庫皆適用），
 *   搭配今日隨手練紀錄調整。
 * - 邊界：無待複習且已 100% 掌握時回傳 null；無待複習且未滿 100% 時回傳 'practice'。
 */
export function recommendPracticeMode({
  subject,
  history,
  dueItems,
  reviewLimit,
  mastery,
  now = new Date(),
}: PracticeRecommendationInput): PracticeRecommendation {
  const totalItems =
    mastery?.total || subject.questions.length * modesOf(subject).length
  const masteredCount = mastery?.mastered ?? 0
  const isAllMastered =
    totalItems > 0 &&
    masteryPercent({ mastered: masteredCount, total: totalItems, modes: [] }) ===
      100

  if (dueItems.length === 0) {
    return isAllMastered ? null : 'practice'
  }

  const today = dayOf(now)
  const effectiveLimit = Math.max(reviewLimit, 1)

  // 1. 錯題複習迫切度：待複習分層加權
  let weightedDue = 0
  let hasNonRecheck = false
  for (const item of dueItems) {
    if (item.streak.count >= REMOVE_AFTER) {
      weightedDue += 0.5
    } else if (item.streak.count > 0) {
      weightedDue += 1.3
      hasNonRecheck = true
    } else {
      weightedDue += 1.0
      hasNonRecheck = true
    }
  }

  const backlogRatio = weightedDue / effectiveLimit
  let baseUrgency = Math.min(2.6, 0.75 + Math.log2(1 + backlogRatio) * 0.72)
  // 全部只是長期回顧題且題量很小時，降低迫切度，避免題庫大多沒看過卻硬綁在少數回顧題
  if (!hasNonRecheck && weightedDue < effectiveLimit * 0.5) {
    baseUrgency *= 0.85
  }

  // 統計今日已複習題數、今日隨手練次數、最近一次練習模式與近期非複習正確率
  let todayReviewedCount = 0
  let todayPracticeSessions = 0
  let latestTodayTime = -1
  let latestTodayMode: 'practice' | 'review' | undefined
  const recentNonReview: { time: number; correct: number; total: number }[] = []

  for (const record of history) {
    if (findSubject(record.subject?.id)?.id !== subject.id) continue
    const date = new Date(record.date)
    const time = date.getTime()
    const totalQ = record.results?.totalQuestions ?? 0
    const correctQ = record.results?.totalCorrect ?? 0

    if (dayOf(date) === today) {
      if (record.flowMode === 'review') {
        todayReviewedCount += totalQ
        if (time > latestTodayTime) {
          latestTodayTime = time
          latestTodayMode = 'review'
        }
      } else if (record.flowMode === 'practice') {
        todayPracticeSessions += 1
        if (time > latestTodayTime) {
          latestTodayTime = time
          latestTodayMode = 'practice'
        }
      }
    }

    if (record.flowMode !== 'review' && totalQ >= 5) {
      recentNonReview.push({ time, correct: correctQ, total: totalQ })
    }
  }

  // 近期測驗／隨手練正確率低於 65% 時提高複習迫切度，避免繼續開新題讓錯題雪球越滾越大
  let accuracyBoost = 0
  if (recentNonReview.length > 0) {
    recentNonReview.sort((a, b) => b.time - a.time)
    const latest = recentNonReview.slice(0, 2)
    const sumCorrect = latest.reduce((s, r) => s + r.correct, 0)
    const sumTotal = latest.reduce((s, r) => s + r.total, 0)
    const recentAcc = sumTotal > 0 ? (sumCorrect / sumTotal) * 100 : 100
    if (recentAcc < 65) {
      accuracyBoost = Math.min(0.35, ((65 - recentAcc) / 100) * 0.9)
    }
  }

  // 今日已複習題數平滑衰減（依 reviewLimit 縮放，錯題積壓多時會自然鼓勵先多練幾輪）
  const todayReviewRounds = todayReviewedCount / effectiveLimit
  const todayDecay = Math.exp(-0.42 * todayReviewRounds)
  const reviewUrgency = (baseUrgency + accuracyBoost) * todayDecay

  // 2. 隨手練價值：題庫尚未接觸與尚未掌握的空間
  const seenKeys = new Set<string>()
  for (const event of answeredInOrder(history)) {
    if (event.subject.id !== subject.id) continue
    seenKeys.add(`${event.mode}/${event.questionId}`)
  }
  const seenRatio = totalItems > 0 ? Math.min(1, seenKeys.size / totalItems) : 0
  const unseenRatio = 1 - seenRatio
  const unmasteredRatio =
    totalItems > 0 ? Math.max(0, 1 - masteredCount / totalItems) : 1

  let practiceValue = 0.25 + unseenRatio * 0.65 + unmasteredRatio * 0.25
  if (todayPracticeSessions === 0) {
    practiceValue += 0.1
  } else {
    practiceValue *= Math.max(0.55, 1 - 0.25 * todayPracticeSessions)
  }
  if (latestTodayMode === 'practice') {
    practiceValue *= 0.8
  }

  return reviewUrgency >= practiceValue ? 'review' : 'practice'
}
