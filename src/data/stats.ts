/**
 * 學習統計：從測驗與練習紀錄衍生計算全站個人概覽與統計頁所需資料
 *
 * 使用 historyStore 的 deriveFromHistory，在瀏覽器空閒時背景重算並快取，
 * 不阻塞頁面切換，也不增加任何雲端讀寫。
 */
import { useSyncExternalStore } from 'react'
import type { HistoryRecord } from '@/types'
import type { FlowMode } from '@/types/quiz-flows'
import { deriveFromHistory } from '@/data/historyStore'
import { dayOf, wordResultsOf } from '@/data/wrongQuestions'
import { findSubject } from '@/data/subjects'
import { isPracticeRecord } from '@/pages/History/meta'

// 單筆紀錄最高計入 2 小時，避免不計時的練習掛網過久導致累計時長失真
const MAX_SINGLE_DURATION_MS = 2 * 60 * 60 * 1000

// 熱力圖預設顯示近 26 週（約半年）
export const HEATMAP_WEEKS = 26

// 近期測驗走勢圖最多取最近 15 次正式測驗
const RECENT_QUIZ_LIMIT = 15

export type HeatmapLevel = 0 | 1 | 2 | 3 | 4

export interface DailyActivity {
  date: string
  answered: number
  sessions: number
}

export interface HeatmapCell {
  date: string
  answered: number
  sessions: number
  level: HeatmapLevel
  isToday: boolean
  isFuture: boolean
}

export interface HeatmapMonthLabel {
  weekIndex: number
  label: string
}

export interface HeatmapData {
  /** 每週一欄，每欄 7 天（週日 index 0 ～ 週六 index 6） */
  weeks: HeatmapCell[][]
  months: HeatmapMonthLabel[]
  totalAnsweredInRange: number
}

export interface RecentQuizPoint {
  id: string
  date: Date
  day: string
  subjectId: string
  subjectName: string
  score: number
  flowMode: FlowMode
}

export interface SubjectStat {
  subjectId: string
  subjectName: string
  totalAnswered: number
  sessionCount: number
  quizCount: number
  quizAnswered: number
  practiceCount: number
  practiceAnswered: number
  averageScore: number | null
  bestScore: number | null
  officialPassedCount: number
  officialAttemptCount: number
  lastPracticedAt: Date
}

export interface ModeStat {
  sessions: number
  answered: number
}

export interface LearningStats {
  totalSessions: number
  totalAnswered: number
  quizCount: number
  averageQuizScore: number | null
  bestQuizScore: number | null
  officialPassedCount: number
  officialAttemptCount: number
  /** 跨場最高連續答對題數（測驗與練習首輪作答皆計入，不含錯題「再練一次」） */
  bestAnswerStreak: number
  totalDurationMs: number
  activeDays: number
  currentStreak: number
  longestStreak: number
  practicedToday: boolean
  firstPracticeDate: Date | null
  dailyActivity: Map<string, DailyActivity>
  heatmap: HeatmapData
  recentQuizScores: RecentQuizPoint[]
  recentPracticeScores: RecentQuizPoint[]
  recentReviewScores: RecentQuizPoint[]
  subjectStats: SubjectStat[]
  modeBreakdown: {
    quiz: ModeStat
    practice: ModeStat
    review: ModeStat
  }
}

/** 推斷紀錄的流程模式（相容早期未存 flowMode 的紀錄）。 */
function normalizeFlowMode(record: HistoryRecord): FlowMode {
  if (record.flowMode) return record.flowMode
  return record.recordType === 'pvqc' ? 'pvqc_custom' : 'standard'
}

/** 計算單筆紀錄實際作答的題數（不含未作答與「再練一次」重複計次）。 */
function countAnswered(record: HistoryRecord): number {
  const { results } = record
  if (!results) return 0

  if (results.stageResults?.length) {
    let answered = 0
    for (const stage of results.stageResults) {
      if (stage.questionResults?.length) {
        for (const item of stage.questionResults) {
          if (!item.isUnanswered && item.userAnswer !== undefined) answered++
        }
      } else {
        answered += stage.totalCount || 0
      }
    }
    return answered
  }

  if (results.questionResults?.length) {
    let answered = 0
    for (const item of results.questionResults) {
      if (!item.isUnanswered && item.userAnswer !== undefined) answered++
    }
    return answered
  }

  return results.totalQuestions || 0
}

/**
 * 依題目順序回傳單筆紀錄首輪作答的對錯序列（未作答視為中斷，不含錯題「再練一次」）。
 * 僅在缺少逐題明細的早期紀錄中，全對時視為連對 totalQuestions 題，否則中斷。
 */
function primaryAnswerOutcomes(record: HistoryRecord): boolean[] {
  const { results } = record
  if (!results) return []

  if (results.stageResults?.length) {
    const outcomes: boolean[] = []
    for (const stage of results.stageResults) {
      if (stage.questionResults?.length) {
        for (const item of stage.questionResults) {
          const answered =
            !item.isUnanswered &&
            item.userAnswer !== undefined &&
            item.userAnswer !== null
          outcomes.push(answered && Boolean(item.isCorrect))
        }
      } else if (stage.totalCount > 0) {
        if (stage.correctCount >= stage.totalCount) {
          for (let i = 0; i < stage.totalCount; i++) outcomes.push(true)
        } else {
          outcomes.push(false)
        }
      }
    }
    return outcomes
  }

  const words = wordResultsOf(record)
  if (words.length) return words.map((word) => word.isCorrect)

  if (results.questionResults?.length) {
    return results.questionResults.map((item) => {
      const answered =
        !item.isUnanswered &&
        item.userAnswer !== undefined &&
        item.userAnswer !== null
      return answered && Boolean(item.isCorrect)
    })
  }

  if (results.totalQuestions > 0) {
    if (results.totalCorrect >= results.totalQuestions) {
      return Array.from({ length: results.totalQuestions }, () => true)
    }
    return [false]
  }

  return []
}

/** 取得正式測驗的百分比分數（0–100）；無法取得時回傳 null。 */
function extractQuizScore(record: HistoryRecord): number | null {
  const { results } = record
  if (results && results.totalQuestions > 0) {
    return (results.totalCorrect / results.totalQuestions) * 100
  }
  const rawRate = results?.overallCorrectRate ?? record.correctRate
  if (typeof rawRate === 'string') {
    const parsed = parseFloat(rawRate)
    if (Number.isFinite(parsed)) return Math.max(0, Math.min(100, parsed))
  }
  return null
}

/** 在 YYYY-MM-DD 上加減天數（以中午計算，避免日光節約時間邊界）。 */
function shiftDay(day: string, offsetDays: number): string {
  const d = new Date(`${day}T12:00:00`)
  d.setDate(d.getDate() + offsetDays)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${dd}`
}

/** 計算兩組 YYYY-MM-DD 相差天數（b - a）。 */
function diffDays(a: string, b: string): number {
  const da = Date.parse(`${a}T12:00:00Z`)
  const db = Date.parse(`${b}T12:00:00Z`)
  return Math.round((db - da) / (24 * 60 * 60 * 1000))
}

// 熱力圖動態色階基準下限：避免剛開始只做幾題就顯示最深色
const HEATMAP_MIN_PEAK = 100

/** 依當日作答題數與區間最高題數對應熱力圖色階（0–4）。 */
export function heatmapLevel(
  answered: number,
  peak: number = HEATMAP_MIN_PEAK,
): HeatmapLevel {
  if (answered <= 0) return 0
  const scale = Math.max(peak, HEATMAP_MIN_PEAK)
  const ratio = answered / scale
  if (ratio <= 0.15) return 1
  if (ratio <= 0.35) return 2
  if (ratio <= 0.65) return 3
  return 4
}

/** 建立 GitHub 風格的熱力圖資料（每欄一週，週日到週六）。 */
export function buildHeatmap(
  dailyActivity: ReadonlyMap<string, DailyActivity>,
  now: Date = new Date(),
  weekCount: number = HEATMAP_WEEKS,
): HeatmapData {
  const today = dayOf(now)
  const todayWeekday = new Date(`${today}T12:00:00`).getDay() // 0 = 週日
  // 本週日往前推 (weekCount - 1) 週作為起點
  const startDay = shiftDay(today, -todayWeekday - (weekCount - 1) * 7)

  const weeks: HeatmapCell[][] = []
  const months: HeatmapMonthLabel[] = []
  let prevMonth = -1
  let totalAnsweredInRange = 0
  let maxAnsweredInRange = 0

  for (let w = 0; w < weekCount; w++) {
    const column: HeatmapCell[] = []
    let monthForWeek: number | null = null

    for (let d = 0; d < 7; d++) {
      const date = shiftDay(startDay, w * 7 + d)
      const isFuture = date > today
      const activity = isFuture ? undefined : dailyActivity.get(date)
      const answered = activity?.answered ?? 0
      const sessions = activity?.sessions ?? 0
      if (!isFuture) {
        totalAnsweredInRange += answered
        if (answered > maxAnsweredInRange) maxAnsweredInRange = answered
      }

      // 月份標籤以該週第一個出現的新月份為主（1 號或首欄）
      const monthNum = Number(date.slice(5, 7))
      if (d === 0 && w === 0) {
        monthForWeek = monthNum
      } else if (date.endsWith('-01') && !isFuture) {
        monthForWeek = monthNum
      }

      column.push({
        date,
        answered,
        sessions,
        level: 0,
        isToday: date === today,
        isFuture,
      })
    }

    if (monthForWeek !== null && monthForWeek !== prevMonth) {
      // 若第 0 欄與第 1 欄連續出現不同月份（第 0 欄只剩幾天），避免標籤擠在一起
      if (
        months.length > 0 &&
        w - months[months.length - 1].weekIndex < 2
      ) {
        months.pop()
      }
      months.push({ weekIndex: w, label: `${monthForWeek}月` })
      prevMonth = monthForWeek
    }

    weeks.push(column)
  }

  // 依顯示範圍內的單日最高題數動態計算色階，拉開輕度與高強度練習日的層次
  const peak = Math.max(maxAnsweredInRange, HEATMAP_MIN_PEAK)
  for (const column of weeks) {
    for (const cell of column) {
      if (!cell.isFuture) {
        cell.level = heatmapLevel(cell.answered, peak)
      }
    }
  }

  return { weeks, months, totalAnsweredInRange }
}

/** 格式化累計練習時間（毫秒 → 中文易讀字串）。 */
export function formatStudyDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 分鐘'
  if (ms < 60_000) return '< 1 分鐘'
  const totalMinutes = Math.round(ms / 60_000)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) return `${minutes} 分鐘`
  if (minutes === 0) return `${hours} 小時`
  return `${hours} 小時 ${minutes} 分`
}

/** 格式化 YYYY-MM-DD 為簡短中文日期（例：2026/12/10）。 */
export function formatShortDay(day: string): string {
  return day.replace(/-/g, '/')
}

/** 從所有歷史紀錄計算學習統計。 */
export function collectLearningStats(
  history: readonly HistoryRecord[],
  now: Date = new Date(),
): LearningStats {
  const dailyActivity = new Map<string, DailyActivity>()
  const modeBreakdown = {
    quiz: { sessions: 0, answered: 0 },
    practice: { sessions: 0, answered: 0 },
    review: { sessions: 0, answered: 0 },
  }

  interface SubjectAccumulator {
    subjectId: string
    subjectName: string
    totalAnswered: number
    sessionCount: number
    quizCount: number
    quizAnswered: number
    practiceCount: number
    practiceAnswered: number
    scoreSum: number
    bestScore: number | null
    officialPassedCount: number
    officialAttemptCount: number
    lastPracticedAt: Date
  }

  const subjectMap = new Map<string, SubjectAccumulator>()
  const quizPoints: RecentQuizPoint[] = []
  const practicePoints: RecentQuizPoint[] = []
  const reviewPoints: RecentQuizPoint[] = []

  let totalSessions = 0
  let totalAnswered = 0
  let quizScoreSum = 0
  let quizCount = 0
  let bestQuizScore: number | null = null
  let officialPassedCount = 0
  let officialAttemptCount = 0
  let currentAnswerRun = 0
  let bestAnswerStreak = 0
  let totalDurationMs = 0
  let firstPracticeDate: Date | null = null

  // 依時間由舊到新走訪，確保跨場連續答對與走勢順序一致
  const chronological: Array<{ record: HistoryRecord; date: Date }> = []
  for (const record of history) {
    if (!record || !record.subject) continue
    const date = record.date instanceof Date ? record.date : new Date(record.date)
    if (Number.isNaN(date.getTime())) continue
    chronological.push({ record, date })
  }
  chronological.sort((a, b) => a.date.getTime() - b.date.getTime())

  for (const { record, date } of chronological) {
    const flowMode = normalizeFlowMode(record)
    const practice = isPracticeRecord(flowMode)
    const answered = countAnswered(record)
    const day = dayOf(date)

    totalSessions++
    totalAnswered += answered

    for (const isCorrect of primaryAnswerOutcomes(record)) {
      if (isCorrect) {
        currentAnswerRun++
        if (currentAnswerRun > bestAnswerStreak) {
          bestAnswerStreak = currentAnswerRun
        }
      } else {
        currentAnswerRun = 0
      }
    }

    if (
      typeof record.duration === 'number' &&
      Number.isFinite(record.duration) &&
      record.duration > 0
    ) {
      totalDurationMs += Math.min(record.duration, MAX_SINGLE_DURATION_MS)
    }

    if (!firstPracticeDate || date.getTime() < firstPracticeDate.getTime()) {
      firstPracticeDate = date
    }

    // 每日活躍度（有交卷就算一次作答，熱力圖高度依作答題數）
    const existingDay = dailyActivity.get(day)
    if (existingDay) {
      existingDay.answered += answered
      existingDay.sessions++
    } else {
      dailyActivity.set(day, { date: day, answered, sessions: 1 })
    }

    // 模式分布
    if (flowMode === 'practice') {
      modeBreakdown.practice.sessions++
      modeBreakdown.practice.answered += answered
    } else if (flowMode === 'review') {
      modeBreakdown.review.sessions++
      modeBreakdown.review.answered += answered
    } else {
      modeBreakdown.quiz.sessions++
      modeBreakdown.quiz.answered += answered
    }

    // 科目彙總（舊科目 ID 對應至目前科目）
    const canonical = findSubject(record.subject.id)
    const subjectId = canonical?.id ?? record.subject.id
    const subjectName = canonical?.name ?? record.subject.name

    let acc = subjectMap.get(subjectId)
    if (!acc) {
      acc = {
        subjectId,
        subjectName,
        totalAnswered: 0,
        sessionCount: 0,
        quizCount: 0,
        quizAnswered: 0,
        practiceCount: 0,
        practiceAnswered: 0,
        scoreSum: 0,
        bestScore: null,
        officialPassedCount: 0,
        officialAttemptCount: 0,
        lastPracticedAt: date,
      }
      subjectMap.set(subjectId, acc)
    }

    acc.totalAnswered += answered
    acc.sessionCount++
    if (date.getTime() > acc.lastPracticedAt.getTime()) {
      acc.lastPracticedAt = date
    }

    if (practice) {
      acc.practiceCount++
      acc.practiceAnswered += answered
      const score = extractQuizScore(record)
      if (score !== null) {
        const point: RecentQuizPoint = {
          id: record.id,
          date,
          day,
          subjectId,
          subjectName,
          score: Math.round(score),
          flowMode,
        }
        if (flowMode === 'review') reviewPoints.push(point)
        else practicePoints.push(point)
      }
    } else {
      acc.quizAnswered += answered
      const score = extractQuizScore(record)
      if (score !== null) {
        quizCount++
        quizScoreSum += score
        bestQuizScore =
          bestQuizScore === null ? score : Math.max(bestQuizScore, score)
        acc.quizCount++
        acc.scoreSum += score
        acc.bestScore =
          acc.bestScore === null ? score : Math.max(acc.bestScore, score)
        quizPoints.push({
          id: record.id,
          date,
          day,
          subjectId,
          subjectName,
          score: Math.round(score),
          flowMode,
        })
      }
      if (flowMode === 'pvqc_official') {
        officialAttemptCount++
        acc.officialAttemptCount++
        if (record.results?.overallPassed) {
          officialPassedCount++
          acc.officialPassedCount++
        }
      }
    }
  }

  // 計算練習天數、最長連續天數與目前連續天數
  const sortedDays = [...dailyActivity.keys()].sort()
  const activeDays = sortedDays.length
  const today = dayOf(now)
  const yesterday = shiftDay(today, -1)
  const practicedToday = dailyActivity.has(today)

  let longestStreak = 0
  let run = 0
  for (let i = 0; i < sortedDays.length; i++) {
    if (i > 0 && diffDays(sortedDays[i - 1], sortedDays[i]) === 1) {
      run++
    } else {
      run = 1
    }
    if (run > longestStreak) longestStreak = run
  }

  // 目前連續天數：今天或昨天有練習才算延續中
  let currentStreak = 0
  if (sortedDays.length > 0) {
    const lastDay = sortedDays[sortedDays.length - 1]
    if (lastDay === today || lastDay === yesterday) {
      currentStreak = 1
      for (let i = sortedDays.length - 2; i >= 0; i--) {
        if (diffDays(sortedDays[i], sortedDays[i + 1]) === 1) {
          currentStreak++
        } else {
          break
        }
      }
    }
  }

  // 近期走勢：依時間由舊到新取最近 N 筆（chronological 已排序）
  const recentQuizScores = quizPoints.slice(-RECENT_QUIZ_LIMIT)
  const recentPracticeScores = practicePoints.slice(-RECENT_QUIZ_LIMIT)
  const recentReviewScores = reviewPoints.slice(-RECENT_QUIZ_LIMIT)

  // 各題庫表現：最近練習的排在最前面
  const subjectStats: SubjectStat[] = [...subjectMap.values()]
    .sort((a, b) => b.lastPracticedAt.getTime() - a.lastPracticedAt.getTime())
    .map((acc) => ({
      subjectId: acc.subjectId,
      subjectName: acc.subjectName,
      totalAnswered: acc.totalAnswered,
      sessionCount: acc.sessionCount,
      quizCount: acc.quizCount,
      quizAnswered: acc.quizAnswered,
      practiceCount: acc.practiceCount,
      practiceAnswered: acc.practiceAnswered,
      averageScore:
        acc.quizCount > 0 ? Math.round(acc.scoreSum / acc.quizCount) : null,
      bestScore: acc.bestScore !== null ? Math.round(acc.bestScore) : null,
      officialPassedCount: acc.officialPassedCount,
      officialAttemptCount: acc.officialAttemptCount,
      lastPracticedAt: acc.lastPracticedAt,
    }))

  return {
    totalSessions,
    totalAnswered,
    quizCount,
    averageQuizScore:
      quizCount > 0 ? Math.round(quizScoreSum / quizCount) : null,
    bestQuizScore: bestQuizScore !== null ? Math.round(bestQuizScore) : null,
    officialPassedCount,
    officialAttemptCount,
    bestAnswerStreak,
    totalDurationMs,
    activeDays,
    currentStreak,
    longestStreak,
    practicedToday,
    firstPracticeDate,
    dailyActivity,
    heatmap: buildHeatmap(dailyActivity, now),
    recentQuizScores,
    recentPracticeScores,
    recentReviewScores,
    subjectStats,
    modeBreakdown,
  }
}

// 跨日（凌晨 3 點）後重算 streak 與熱力圖今天位置
const stats = deriveFromHistory(
  (history) => collectLearningStats(history),
  () => dayOf(new Date()),
)

/** 目前的學習統計（紀錄變動或跨日後自動重新計算）。 */
export function useLearningStats(): LearningStats {
  return useSyncExternalStore(stats.subscribe, stats.get)
}
