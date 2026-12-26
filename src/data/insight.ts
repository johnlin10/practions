/**
 * 題庫分析：從作答紀錄算出單一題庫的概覽洞察（一句話總結、三格數字、強項、待加強與建議）
 *
 * 洞察 = 訊號 + 句型：每種訊號有觸發條件，成立的依優先順序排好，畫面取第一個。
 * 同一種連續出現太多天就換下一個（pickWithMemory），每種有兩種說法依日期輪替。
 * 全部在本機從紀錄計算，不增加雲端讀寫。
 */
import { useSyncExternalStore } from 'react'
import type { HistoryRecord } from '@/types'
import type { SubjectConfig } from '@/types/quiz-flows'
import { QUESTION_TYPE_LABELS, type Question } from '@/types/questions'
import { isCustomBankId } from '@/schemas/custom-bank'
import { QUIZ_MODES, modeName, type QuizModeId } from '@/types/quiz-modes'
import { deriveFromHistory } from '@/data/historyStore'
import { findSubject } from '@/data/subjects'
import { getSpellingPrefs, type SpellingPrefs } from '@/data/spelling'
import { collectMastery, masteryPercent, countedModes } from '@/data/mastery'
import {
  REMOVE_AFTER,
  answeredInOrder,
  collectWrongQuestions,
  dayOf,
  dueToday,
  nextStreak,
  type AnsweredEvent,
  type Streak,
} from '@/data/wrongQuestions'

// 門檻：作答滿 30 題、在 2 個以上不同的日子作答過，分析才有參考價值
export const MIN_ANSWERED = 30
export const MIN_DAYS = 2

// 正確率走勢：比較最近 50 題與前 50 題（只算測驗與隨手練）
const TREND_WINDOW = 50
const SESSION_COUNT = 7
// 只答幾題的紀錄正確率起伏太大，不畫進走勢
const MIN_SESSION_ANSWERED = 5
// 同一種洞察連續出現幾天後換下一個
const MAX_REPEAT_DAYS = 3
// 依題型（作答方式）比較時，每種至少要做過幾題
const MIN_GROUP_ANSWERED = 15
// 強項、待加強除了跟其他題型比，正確率本身也要夠高／夠低，不然寧可不顯示
const STRONG_ACCURACY = 80
const WEAK_ACCURACY = 70

const DAY_MS = 24 * 60 * 60 * 1000

export interface InsightGate {
  answered: number
  days: number
  unlocked: boolean
}

/** 下一步按鈕：錯題複習、這個題庫的隨手練 */
export type InsightAction = 'review' | 'practice'

export interface InsightLine {
  kind: string
  title: string
  detail?: string
  advice?: string
  action?: InsightAction
  actionLabel?: string
}

export interface SubjectInsight {
  subject: SubjectConfig
  gate: InsightGate
  /** PVQC 以「字」計，其他以「題」計 */
  unit: '題' | '字'
  mastery: { percent: number; weekGain: number; unit: '題' | '項' }
  accuracy: { recent: number | null; previous: number | null }
  done: number
  /** PVQC：算進掌握度的作答方式有幾種（沒報考 Spelling 選考是 5），每一種都練過的字有幾個 */
  coverage?: { modes: number; words: number }
  bankSize: number
  /** 依優先順序排好的候選，畫面用 pickWithMemory 決定顯示哪一個 */
  headlines: InsightLine[]
  strengths: InsightLine[]
  weaknesses: InsightLine[]
  /** 題目地圖：題庫順序的每一題 */
  map: MapCell[]
  /** 卡住的題目（PVQC 為某個字的某種作答方式），最卡的在前；分析頁只取前 STUCK_LIMIT 個 */
  stuck: StuckItem[]
  /** 最近 7 次測驗與隨手練各自的正確率，舊到新；不到 2 次時是空的 */
  sessions: number[]
  /** 越練越熟：答錯過、現在已經記住的題數（PVQC 為項數） */
  improved: number
  /** 算進掌握度的作答方式（一般題庫只有 standard；PVQC 依有沒有報考 Spelling 是 5 或 6 種） */
  modes: QuizModeId[]
}

/** 0 未作答、1 待加強（最近答錯）、2 學習中（答對過）、3 已掌握（不同的日子答對 2 次） */
export type MapStatus = 0 | 1 | 2 | 3

/** 一題（PVQC 為一個字的一種作答方式）的狀態與作答紀錄 */
export interface MapRecord {
  status: MapStatus
  attempts: number
  correct: number
  /** 最後作答的時間；還沒做過時沒有 */
  last?: Date
}

export interface MapCell extends MapRecord {
  question: Question
  /** 各作答方式分開的狀態與紀錄（一般題庫只有 standard）；沒練過的作答方式不在裡面 */
  byMode: Partial<Record<QuizModeId, MapRecord>>
  /** 已掌握的作答方式有幾種（PVQC「全部」依這個深淺上色） */
  masteredModes: number
}

// 只在測驗答對過的沒有 streak，算學習中
const statusOf = (streak: Streak | undefined): MapStatus =>
  !streak || streak.count === 1 ? 2 : streak.count >= REMOVE_AFTER ? 3 : 1

/**
 * 每一題的狀態與作答紀錄，依題庫順序。
 * 一般題庫只有一種作答方式，狀態就是那一種的。PVQC 的「全部」：算進掌握度的作答方式都記住了才算記住了
 *（跟掌握度同一套標準）；有任何一種最近答錯算還不熟（橘色在每個檢視都是「最近答錯」）；
 * 其餘練過的算快記住了。作答次數是全部作答方式加起來。
 */
function buildMap(
  subject: SubjectConfig,
  events: readonly AnsweredEvent[],
  modes: readonly QuizModeId[],
): MapCell[] {
  const records = new Map<
    string,
    Map<QuizModeId, MapRecord & { streak: Streak | undefined }>
  >()
  for (const e of events) {
    let byMode = records.get(e.questionId)
    if (!byMode) records.set(e.questionId, (byMode = new Map()))
    const prev = byMode.get(e.mode)
    const streak = nextStreak(prev?.streak, e.isCorrect, e.date, e.isTest)
    byMode.set(e.mode, {
      streak,
      status: statusOf(streak),
      attempts: (prev?.attempts ?? 0) + 1,
      correct: (prev?.correct ?? 0) + (e.isCorrect ? 1 : 0),
      last: e.date,
    })
  }
  return subject.questions.map((question) => {
    const byMode = records.get(question.id)
    const list = byMode ? [...byMode.values()] : []
    const mastered = list.filter((r) => r.status === 3).length
    const status: MapStatus = !list.length
      ? 0
      : modes.length === 1
        ? list[0].status
        : mastered === modes.length
          ? 3
          : list.some((r) => r.status === 1)
            ? 1
            : 2
    const last = list.reduce<Date | undefined>(
      (latest, r) => (!latest || (r.last && r.last > latest) ? r.last : latest),
      undefined,
    )
    return {
      question,
      status,
      attempts: list.reduce((sum, r) => sum + r.attempts, 0),
      correct: list.reduce((sum, r) => sum + r.correct, 0),
      last,
      byMode: Object.fromEntries(
        [...(byMode ?? [])].map(([mode, { streak: _, ...r }]) => [mode, r]),
      ),
      masteredModes: mastered,
    }
  })
}

export interface StuckItem {
  question: Question
  mode: QuizModeId
  attempts: number
  wrong: number
  /** 答錯的模式，例如：3 次皆誤選「庫存明細帳」 */
  pattern: string
  /** 模式裡引用的錯誤答案（畫面標出跟正確答案不同的字）；每次都不同時沒有 */
  answer?: string
  /** 正確答案，跟答錯的模式放在一起比對 */
  correct: string
}

/** 分析頁只列最常卡住的前幾題，全部的在「卡住的題目」頁 */
export const STUCK_LIMIT = 5
const MIN_STUCK_ATTEMPTS = 2

/** 作答轉成同學看得懂的文字：選項內容、O／X、單字 */
function answerText(
  question: Question,
  answer: AnsweredEvent['userAnswer'],
): string {
  switch (question.type) {
    case 'single_choice':
      return question.options[answer as number] ?? ''
    case 'multiple_choice':
      // 舊紀錄或資料不完整時可能不是陣列
      return [answer as number | number[]]
        .flat()
        .sort((a, b) => a - b)
        .map((i) => question.options[i])
        .join('、')
    case 'true_false':
      return answer ? 'O' : 'X'
    case 'vocabulary':
      return String(answer)
  }
}

/** 正確答案，單字題依同學作答是中文還是英文挑同一邊 */
function correctText(question: Question, wrongAnswer: string): string {
  switch (question.type) {
    case 'single_choice':
      return question.options[question.correctIndex]
    case 'multiple_choice':
      return question.correctIndexes.map((i) => question.options[i]).join('、')
    case 'true_false':
      return question.correctAnswer ? 'O' : 'X'
    case 'vocabulary':
      return /[一-鿿]/.test(wrongAnswer) ? question.chinese : question.english
  }
}

// 答錯時的動詞：誤選、誤拼為…
const VERBS: Partial<Record<QuizModeId, string>> = {
  pvqc_write: '誤拼為',
  pvqc_pronunciation: '誤唸為',
}

/** 答錯的模式：一直選同一個、只錯過一次、或每次都不一樣；附上正確答案 */
function wrongPattern(
  question: Question,
  mode: QuizModeId,
  wrongAnswers: string[],
): Pick<StuckItem, 'pattern' | 'answer' | 'correct'> {
  const verb = VERBS[mode] ?? (question.type === 'true_false' ? '誤答' : '誤選')
  const counts = new Map<string, number>()
  for (const a of wrongAnswers) counts.set(a, (counts.get(a) ?? 0) + 1)
  const [top, times] = [...counts].sort((a, b) => b[1] - a[1])[0]
  const [first, second] = counts.keys()
  const correct = correctText(question, top)
  if (times === 1 && counts.size === 2)
    return { pattern: `曾${verb}「${first}」與「${second}」`, correct }
  if (times === 1 && counts.size > 2)
    return { pattern: '每次答錯的答案皆不同', correct }
  const pattern =
    wrongAnswers.length === 1
      ? `${verb}「${top}」`
      : counts.size === 1
        ? `${times} 次皆${verb}「${top}」`
        : `其中 ${times} 次${verb}「${top}」`
  return { pattern, answer: top, correct }
}

/**
 * 最常卡住的題目：作答 2 次以上、答錯過、現在還沒記住的，答錯多的在前，
 * 同樣次數時錯得比例高的在前。PVQC 每種作答方式分開算。
 */
function findStuck(
  events: readonly AnsweredEvent[],
  map: readonly MapCell[],
): StuckItem[] {
  const questions = new Map(map.map((c) => [c.question.id, c.question]))
  const tally = new Map<string, { attempts: number; wrong: string[] }>()
  for (const e of events) {
    const key = `${e.questionId}/${e.mode}`
    const t = tally.get(key) ?? { attempts: 0, wrong: [] }
    t.attempts++
    if (!e.isCorrect)
      t.wrong.push(answerText(questions.get(e.questionId)!, e.userAnswer))
    tally.set(key, t)
  }
  const items: StuckItem[] = []
  for (const cell of map)
    for (const [mode, record] of Object.entries(cell.byMode) as [
      QuizModeId,
      MapRecord,
    ][]) {
      const t = tally.get(`${cell.question.id}/${mode}`)!
      if (
        record.status === 3 ||
        !t.wrong.length ||
        t.attempts < MIN_STUCK_ATTEMPTS
      )
        continue
      items.push({
        question: cell.question,
        mode,
        attempts: t.attempts,
        wrong: t.wrong.length,
        ...wrongPattern(cell.question, mode, t.wrong),
      })
    }
  return items.sort(
    (a, b) => b.wrong - a.wrong || b.wrong / b.attempts - a.wrong / a.attempts,
  )
}

const isFallback = (kind: string): boolean => kind.startsWith('fallback')

/** 兩種說法依日期輪替：同一天固定，隔天換另一種。 */
function variant(options: string[], today: string): string {
  const day = Math.floor(new Date(today).getTime() / DAY_MS)
  return options[Math.abs(day) % options.length]
}

const accuracyOf = (events: readonly AnsweredEvent[]): number | null =>
  events.length
    ? Math.round(
        (events.filter((e) => e.isCorrect).length / events.length) * 100,
      )
    : null

/** 題型或作答方式的名稱（PVQC 用「測驗一：寫」，其他用「單選題」） */
function groupName(subject: SubjectConfig, event: AnsweredEvent): string {
  if (event.mode !== 'standard')
    return modeName(event.mode, isCustomBankId(subject.id))
  const question = subject.questions.find((q) => q.id === event.questionId)
  return question ? QUESTION_TYPE_LABELS[question.type] : ''
}

/** 各題庫是否達到分析門檻（個人中心的題庫列表用）。 */
export function collectGates(
  history: readonly HistoryRecord[],
): Map<string, InsightGate> {
  const counts = new Map<string, { answered: number; days: Set<string> }>()
  for (const event of answeredInOrder(history)) {
    let entry = counts.get(event.subject.id)
    if (!entry)
      counts.set(event.subject.id, (entry = { answered: 0, days: new Set() }))
    entry.answered++
    entry.days.add(dayOf(event.date))
  }
  const gates = new Map<string, InsightGate>()
  for (const [id, { answered, days }] of counts) {
    gates.set(id, {
      answered,
      days: days.size,
      unlocked: answered >= MIN_ANSWERED && days.size >= MIN_DAYS,
    })
  }
  return gates
}

const gates = deriveFromHistory(collectGates)

/** 各題庫的分析門檻（紀錄變動時自動重新計算）。 */
export function useInsightGates(): Map<string, InsightGate> {
  return useSyncExternalStore(gates.subscribe, gates.get)
}

/** 每一種作答方式都練過的字數 */
function fullyPracticed(
  events: readonly AnsweredEvent[],
  modeCount: number,
): number {
  const modes = new Map<string, Set<QuizModeId>>()
  for (const e of events) {
    const set = modes.get(e.questionId)
    if (set) set.add(e.mode)
    else modes.set(e.questionId, new Set([e.mode]))
  }
  return [...modes.values()].filter((set) => set.size === modeCount).length
}

/**
 * 算出單一題庫的洞察；沒作答過或題庫不存在時回傳 null。
 * 沒達到門檻時仍回傳 gate，畫面只顯示還差多少。
 */
export function analyzeSubject(
  history: readonly HistoryRecord[],
  subjectId: string,
  now = new Date(),
  prefs: SpellingPrefs = getSpellingPrefs(),
  options?: { archived?: boolean },
): SubjectInsight | null {
  const archived = options?.archived === true
  const subject = findSubject(subjectId)
  if (!subject) return null
  const past = history.filter((r) => new Date(r.date) <= now)
  const allEvents = [...answeredInOrder(past)].filter(
    (e) => e.subject.id === subjectId,
  )
  // 沒報考 Spelling 選考的 PVQC 題庫，「寫」的作答不算進分析（門檻照樣算）
  const modes = countedModes(
    subject,
    allEvents.some((e) => e.mode === 'pvqc_write'),
    prefs,
  )
  const events = allEvents.filter((e) => modes.includes(e.mode))
  // 一週前的掌握度用同一個設定算，避免這週才練「寫」讓本週變化失真
  const fixedPrefs = { ...prefs, [subjectId]: modes.includes('pvqc_write') }
  if (!events.length) return null

  const today = dayOf(now)
  const days = [...new Set(events.map((e) => dayOf(e.date)))].sort()
  const gate: InsightGate = {
    answered: events.length,
    days: days.length,
    unlocked: events.length >= MIN_ANSWERED && days.length >= MIN_DAYS,
  }
  const isVocabulary = subject.baseQuestionType === 'vocabulary'
  const unit = isVocabulary ? '字' : '題'
  const bankSize = subject.questions.length
  const done = new Set(events.map((e) => e.questionId)).size

  // 掌握度與本週新記住（PVQC 一項 = 單字 × 作答方式）
  const mastery = collectMastery(past, fixedPrefs).get(subjectId)
  const weekAgo = new Date(now.getTime() - 7 * DAY_MS)
  const masteryWeekAgo = collectMastery(
    past.filter((r) => new Date(r.date) <= weekAgo),
    fixedPrefs,
  ).get(subjectId)
  const masteredCount = mastery?.mastered ?? 0
  const percent = mastery ? masteryPercent(mastery) : 0
  const weekGain = Math.max(0, masteredCount - (masteryWeekAgo?.mastered ?? 0))

  // 正確率走勢只算測驗與隨手練：錯題複習只出答錯過的題目，算進來會一直像在退步
  const trendEvents = [
    ...answeredInOrder(past.filter((r) => r.flowMode !== 'review')),
  ].filter((e) => e.subject.id === subjectId)
  const recentEvents = trendEvents.slice(-TREND_WINDOW)
  const previousEvents = trendEvents.slice(-2 * TREND_WINDOW, -TREND_WINDOW)
  const recent = accuracyOf(recentEvents)
  const previous =
    previousEvents.length >= TREND_WINDOW ? accuracyOf(previousEvents) : null
  const delta = recent !== null && previous !== null ? recent - previous : 0

  // 每次紀錄的正確率（同一份紀錄的作答時間相同）
  const bySession = new Map<number, AnsweredEvent[]>()
  for (const e of trendEvents) {
    const list = bySession.get(e.date.getTime()) ?? []
    list.push(e)
    bySession.set(e.date.getTime(), list)
  }
  const sessionRates = [...bySession.values()]
    .filter((list) => list.length >= MIN_SESSION_ANSWERED)
    .slice(-SESSION_COUNT)
    .map((list) => accuracyOf(list)!)

  // 每題（題目＋作答方式）第一次作答、答錯次數
  const firstTry = new Map<string, boolean>()
  const recentFirstTimes = new Set<number>()
  events.forEach((e, i) => {
    const key = `${e.questionId}/${e.mode}`
    if (!firstTry.has(key)) {
      firstTry.set(key, e.isCorrect)
      recentFirstTimes.add(i)
    }
  })
  const lastWindowStart = Math.max(0, events.length - TREND_WINDOW)
  const newShare =
    [...recentFirstTimes].filter((i) => i >= lastWindowStart).length /
    Math.min(TREND_WINDOW, events.length)
  const firstTryRate =
    [...firstTry.values()].filter(Boolean).length / firstTry.size

  let bestStreak = 0
  let streak = 0
  for (const e of events) {
    streak = e.isCorrect ? streak + 1 : 0
    bestStreak = Math.max(bestStreak, streak)
  }

  // 錯題：答錯後還沒記住的、答錯 3 次以上的、今天可以複習的
  const wrongGroups = collectWrongQuestions(past)
  const wrongItems =
    wrongGroups
      .find((g) => g.subject.id === subjectId)
      ?.items.filter((item) => item.streak.count < REMOVE_AFTER) ?? []
  const stuck = wrongItems.filter((item) => item.wrongCount >= 3).length
  const dueCount =
    dueToday(wrongGroups, now).find((g) => g.subject.id === subjectId)?.items
      .length ?? 0

  // 依題型（PVQC 依作答方式）比較正確率
  const groups = new Map<string, AnsweredEvent[]>()
  for (const e of events) {
    const name = groupName(subject, e)
    const list = groups.get(name)
    if (list) list.push(e)
    else groups.set(name, [e])
  }
  const ranked = [...groups]
    .filter(([, list]) => list.length >= MIN_GROUP_ANSWERED)
    .map(([name, list]) => ({ name, accuracy: accuracyOf(list) ?? 0 }))
    .sort((a, b) => a.accuracy - b.accuracy)
  const weakest = ranked.length >= 2 ? ranked[0] : null
  const strongest = ranked.length >= 2 ? ranked[ranked.length - 1] : null
  const groupGap =
    weakest && strongest ? strongest.accuracy - weakest.accuracy : 0
  const isWeakGroup =
    !!weakest && groupGap >= 15 && weakest.accuracy < WEAK_ACCURACY
  const isStrongGroup =
    !!strongest && groupGap >= 10 && strongest.accuracy >= STRONG_ACCURACY
  const untriedModes = isVocabulary
    ? modes.filter((mode) => !events.some((e) => e.mode === mode))
    : []

  // 這次和上次練習隔了 14 天以上，回來後 3 天內
  const lastDay = days[days.length - 1]
  const gapDays =
    days.length >= 2
      ? Math.round(
          (new Date(lastDay).getTime() -
            new Date(days[days.length - 2]).getTime()) /
            DAY_MS,
        )
      : 0
  const returned =
    gapDays >= 14 && (now.getTime() - new Date(lastDay).getTime()) / DAY_MS < 3

  const left = Math.max(0, bankSize - done)
  // 今天有錯題可以複習才建議錯題複習，沒有的話改建議隨手練
  const practiceAction = {
    action: 'practice',
    actionLabel: '開始隨手練',
  } as const
  const reviewAction =
    dueCount > 0
      ? ({ action: 'review', actionLabel: '開始錯題複習' } as const)
      : practiceAction
  const reviewAdvice = (what: string): string =>
    dueCount > 0
      ? `先進行一次錯題複習，${what}`
      : '今日的錯題皆已複習完畢，可透過隨手練增加練習量，明日再進行複習。'
  const v = (options: string[]): string => variant(options, today)

  // 一句話總結：正面、中性的在前，需要加強的留給「待加強」
  const headlines: InsightLine[] = []
  if (percent >= 100)
    headlines.push({
      kind: 'all-mastered',
      title: v(['整個題庫都掌握了！', '這個題庫已經全部掌握']),
      detail:
        '掌握的題目之後偶爾還會出現，幫你確認沒有忘記；答錯的話會回到錯題複習。',
    })
  if (!archived && returned)
    headlines.push({
      kind: 'returned',
      title: v([
        `歡迎回來，距離上次練習 ${gapDays} 天`,
        `隔了 ${gapDays} 天，再次開始練習`,
      ]),
      detail: '先從答錯過的題目開始，很快就能找回熟悉感。',
    })
  if (delta >= 10)
    headlines.push({
      kind: 'improving',
      title: v(['最近越答越準了', '正確率明顯進步了']),
      detail: `測驗與隨手練的正確率，從 ${previous}% 進步到 ${recent}%。`,
    })
  if (!archived && weekGain >= 5)
    headlines.push({
      kind: 'week-gain',
      title: v([
        `這週多掌握了 ${weekGain} ${isVocabulary ? '項' : '題'}`,
        `這週又掌握了 ${weekGain} ${isVocabulary ? '項' : '題'}`,
      ]),
      detail: `目前掌握度 ${percent}%，繼續保持。`,
    })
  if (percent >= 80 && percent < 100) {
    const remain = (mastery?.total ?? 0) - masteredCount
    const remainUnit = isVocabulary ? '項' : '題'
    headlines.push({
      kind: 'almost-done',
      title: v([
        `只差 ${remain} ${remainUnit}就全部掌握了`,
        `剩下 ${remain} ${remainUnit}，就快完成了`,
      ]),
      detail: '隨手練會優先出還沒掌握的題目，再練幾次就能補齊。',
    })
  }
  if (recent !== null && recent >= 90 && percent < 80)
    headlines.push({
      kind: 'accurate',
      title: v([`最近答對 ${recent}%，基礎很穩`, '最近幾乎都答對']),
      detail: `再多練幾天，這些${isVocabulary ? '單字' : '題目'}就會一一掌握。`,
    })
  if (delta <= -10)
    headlines.push(
      newShare >= 0.5
        ? {
            kind: 'new-questions',
            title: `最近練了不少新${isVocabulary ? '單字' : '題目'}`,
            detail: '第一次作答的題目比較多，正確率暫時低一點很正常。',
          }
        : {
            kind: 'dropping',
            title: v(['有些做過的題目又忘了', '最近有幾題又答錯了']),
            detail: `正確率從 ${previous}% 降到 ${recent}%，先複習答錯過的題目，很快就能追回來。`,
          },
    )
  if (isWeakGroup)
    headlines.push({
      kind: 'weak-group',
      title: v([
        `${weakest.name}是最常失分的地方`,
        `${weakest.name}還可以再加強`,
      ]),
      detail: `${weakest.name}正確率 ${weakest.accuracy}%，${strongest!.name} ${strongest!.accuracy}%。`,
    })
  if (stuck >= 3)
    headlines.push({
      kind: 'stuck',
      title: v([
        `有 ${stuck} ${unit}一直答錯`,
        `有 ${stuck} ${unit}特別容易答錯`,
      ]),
      detail: '錯題複習會反覆出這些題目，直到你在不同天都答對。',
    })
  if (done / bankSize < 0.5)
    headlines.push({
      kind: 'not-covered',
      title: v([`還有 ${left} ${unit}等你挑戰`, '這個題庫還有一大半沒練過']),
      detail: '隨手練會優先出還沒掌握的題目，沒作答過的也包含在內。',
    })
  const summary = `正確率 ${recent ?? accuracyOf(events)}%，已作答 ${done} ${unit}。`
  headlines.push(
    percent < 30
      ? {
          kind: 'fallback-start',
          title: v([
            `已經掌握 ${masteredCount} ${isVocabulary ? '項' : '題'}，好的開始`,
            `起步了，已經掌握 ${masteredCount} ${isVocabulary ? '項' : '題'}`,
          ]),
          detail: summary,
        }
      : {
          kind: 'fallback-progress',
          title: v([
            `已經掌握 ${Math.floor(percent / 10)} 成了`,
            `掌握度超過 ${Math.floor(percent / 10)} 成了`,
          ]),
          detail: summary,
        },
  )

  // 強項：取第一個成立的
  const strengths: InsightLine[] = []
  if (isStrongGroup)
    strengths.push({
      kind: 'strong-group',
      title: `${strongest.name}正確率 ${strongest.accuracy}%`,
    })
  // 答錯過、後來記住的題數在下方「越練越熟」小卡，強項不再重複
  if (firstTryRate >= 0.8)
    strengths.push({
      kind: 'first-try',
      title: `首次作答即答對的比例達 ${Math.floor(firstTryRate * 10)} 成`,
    })
  if (bestStreak >= 10)
    strengths.push({ kind: 'streak', title: `最多連續答對 ${bestStreak} 題` })

  // 待加強：附上建議與下一步
  const weaknesses: InsightLine[] = []
  if (isWeakGroup)
    weaknesses.push({
      kind: 'weak-group',
      title: `${weakest.name}正確率 ${weakest.accuracy}%`,
      advice: reviewAdvice(`答錯的${weakest.name}將一併出現。`),
      ...reviewAction,
    })
  if (untriedModes.length) {
    const mode = QUIZ_MODES[untriedModes[0] as QuizModeId]
    const name = mode.name.replace('PVQC ', '')
    weaknesses.push({
      kind: 'untried-mode',
      title: `尚未練習${name}（${mode.description}）`,
      advice:
        untriedModes[0] === 'pvqc_write'
          ? '隨手練包含 Spelling 時，即可練習看中拼英；可於練習頁隨手練的「調整」開啟。'
          : '隨手練會混合各種作答方式出題，以不同方式練習這些單字。',
      ...(untriedModes[0] === 'pvqc_write' ? {} : practiceAction),
    })
  }
  if (wrongItems.length >= 10 && dueCount > 0)
    weaknesses.push({
      kind: 'wrong-pending',
      title: `有 ${wrongItems.length} ${isVocabulary ? '項' : '題'}答錯後尚未掌握`,
      advice: reviewAdvice('鞏固這些題目。'),
      ...reviewAction,
    })
  if (stuck >= 3)
    weaknesses.push({
      kind: 'stuck',
      title: `有 ${stuck} ${unit}答錯 3 次以上`,
      advice: reviewAdvice('作答後請仔細確認正確答案，避免重複選錯。'),
      ...reviewAction,
    })
  if (done / bankSize < 0.5)
    weaknesses.push({
      kind: 'not-covered',
      title: `尚有 ${left} ${unit}未作答`,
      advice:
        '透過隨手練增加作答量，系統會優先出現尚未掌握的題目，包含未作答的題目。',
      ...practiceAction,
    })

  const map = buildMap(subject, events, modes)
  return {
    subject,
    gate,
    unit,
    mastery: {
      percent,
      weekGain,
      unit: isVocabulary ? '項' : '題',
    },
    accuracy: { recent, previous },
    done,
    coverage: isVocabulary
      ? { modes: modes.length, words: fullyPracticed(events, modes.length) }
      : undefined,
    bankSize,
    headlines,
    strengths,
    weaknesses,
    map,
    stuck: findStuck(events, map),
    sessions: sessionRates.length >= 2 ? sessionRates : [],
    improved: map
      .flatMap((cell) => Object.values(cell.byMode))
      .filter((r) => r.status === 3 && r.correct < r.attempts).length,
    modes,
  }
}

export interface ShownMemory {
  kind: string
  day: string
  times: number
}

/**
 * 從候選中挑要顯示的一個，並更新記錄：
 * 同一天維持同一個；同一種連續出現 MAX_REPEAT_DAYS 天後，換下一個成立的（保底不算）。
 */
export function pickWithMemory<T extends { kind: string }>(
  candidates: readonly T[],
  memory: ShownMemory | undefined,
  today: string,
): { picked: T | null; memory: ShownMemory | undefined } {
  if (!candidates.length) return { picked: null, memory }
  if (memory?.day === today) {
    const same = candidates.find((c) => c.kind === memory.kind)
    if (same) return { picked: same, memory }
  }
  let picked = candidates[0]
  const others = candidates.slice(1).filter((c) => !isFallback(c.kind))
  if (
    memory?.kind === picked.kind &&
    memory.times >= MAX_REPEAT_DAYS &&
    others.length
  )
    picked = others[0]
  const times =
    memory?.kind === picked.kind && memory.day !== today ? memory.times + 1 : 1
  return { picked, memory: { kind: picked.kind, day: today, times } }
}

// 每個題庫上次顯示了哪一種（只存在這台裝置）
const MEMORY_KEY = 'practions-insight-shown'

type MemorySlot = 'headline' | 'strength' | 'weakness'
type MemoryStore = Record<string, Partial<Record<MemorySlot, ShownMemory>>>

function readMemory(): MemoryStore {
  try {
    return JSON.parse(localStorage.getItem(MEMORY_KEY) ?? '{}') as MemoryStore
  } catch {
    return {}
  }
}

export interface ShownInsight {
  headline: InsightLine | null
  strength: InsightLine | null
  weakness: InsightLine | null
}

/**
 * 決定這次顯示的總結、強項與待加強，並記下來（同一天重開不會換）。
 * 強項、待加強不重複標題講過的事。
 */
export function chooseShown(
  insight: SubjectInsight,
  now = new Date(),
): ShownInsight {
  const today = dayOf(now)
  const store = readMemory()
  const slot = store[insight.subject.id] ?? {}
  const head = pickWithMemory(insight.headlines, slot.headline, today)
  const notHead = (line: InsightLine) => line.kind !== head.picked?.kind
  const strength = pickWithMemory(
    insight.strengths.filter(notHead),
    slot.strength,
    today,
  )
  const weakness = pickWithMemory(
    insight.weaknesses.filter(notHead),
    slot.weakness,
    today,
  )
  store[insight.subject.id] = {
    headline: head.memory,
    strength: strength.memory,
    weakness: weakness.memory,
  }
  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify(store))
  } catch {
    // 無痕模式等存不了就算了，只是少了換句的記憶
  }
  return {
    headline: head.picked,
    strength: strength.picked,
    weakness: weakness.picked,
  }
}
