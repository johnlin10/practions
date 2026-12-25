import type { QuizFlowConfig, SubjectConfig } from '@/types/quiz-flows'
import { stageLabel, type QuizModeId } from '@/types/quiz-modes'
import { DEFAULT_SETTINGS, PVQC_LIMITS } from '@/types/settings'

// 測驗頁可調整的題數與時間（分鐘），每次增減 5
export const QUIZ_COUNT = { min: 10, max: 100, step: 5 }
export const QUIZ_MINUTES = { min: 5, max: 180, step: 5 }

/** 題數上限：不超過題庫題數（取到 5 的倍數）；題庫不足最少題數時就是全部題目 */
export function maxQuizCount(subject: SubjectConfig): number {
  if (subject.questions.length < QUIZ_COUNT.min) return subject.questions.length
  const available = Math.floor(subject.questions.length / 5) * 5
  return Math.max(QUIZ_COUNT.min, Math.min(QUIZ_COUNT.max, available))
}

/**
 * 依題數建議測驗時間：預設題數就用題庫原本的時間；
 * 其他題數照每題預估秒數換算，向上取到 5 分鐘
 */
export function suggestMinutes(subject: SubjectConfig, count: number): number {
  const stage = subject.flowConfig.stages[0]
  if (count === stage.questionCount) return subject.flowConfig.totalTimeLimit
  const seconds =
    subject.secondsPerQuestion ??
    (subject.flowConfig.totalTimeLimit * 60) / stage.questionCount
  const minutes = Math.ceil((count * seconds) / 60 / 5) * 5
  return Math.min(QUIZ_MINUTES.max, Math.max(QUIZ_MINUTES.min, minutes))
}

// PVQC 自訂測驗：照預設（50 題 10 分鐘）換算，每題 12 秒
const PVQC_DEFAULT = DEFAULT_SETTINGS.pvqc
const PVQC_SECONDS_PER_QUESTION =
  (PVQC_DEFAULT.defaultTimePerStage * 60) / PVQC_DEFAULT.defaultQuestionCount

/** PVQC 自訂測驗每個測驗的建議時間：預設題數用預設時間，其他題數向上取到 5 分鐘 */
export function suggestPvqcMinutes(count: number): number {
  if (count === PVQC_DEFAULT.defaultQuestionCount)
    return PVQC_DEFAULT.defaultTimePerStage
  const { min, max } = PVQC_LIMITS.timePerStage
  const minutes = Math.ceil((count * PVQC_SECONDS_PER_QUESTION) / 60 / 5) * 5
  return Math.min(max, Math.max(min, minutes))
}

/** 出題組成依題數等比例縮放，四捨五入後的誤差由餘數最大的題型補齊，總和等於題數 */
export function scaleComposition<K extends string>(
  composition: Partial<Record<K, number>>,
  count: number,
): Partial<Record<K, number>> {
  const entries = Object.entries(composition) as [K, number][]
  const total = entries.reduce((sum, [, n]) => sum + n, 0)
  if (total === 0 || total === count) return composition
  const exact = entries.map(([type, n]) => [type, (n * count) / total] as const)
  const result = exact.map(([type, x]) => [type, Math.floor(x)] as [K, number])
  let left = count - result.reduce((sum, [, n]) => sum + n, 0)
  const byRemainder = exact
    .map(([, x], i) => [x - Math.floor(x), i] as const)
    .sort((a, b) => b[0] - a[0])
  for (const [, i] of byRemainder) {
    if (left <= 0) break
    result[i][1] += 1
    left -= 1
  }
  return Object.fromEntries(result) as Partial<Record<K, number>>
}

/** 照使用者調整的題數與時間組出這次測驗的流程 */
export function buildQuizFlow(
  subject: SubjectConfig,
  count: number,
  minutes: number,
): QuizFlowConfig {
  const flow = subject.flowConfig
  return {
    ...flow,
    totalTimeLimit: minutes,
    stages: flow.stages.map((stage) => ({
      ...stage,
      questionCount: count,
      composition:
        stage.composition && scaleComposition(stage.composition, count),
      timeLimit: minutes,
    })),
  }
}

/**
 * 自訂單字題庫的測驗：各種作答方式平均分配、打散成一份，每個單字只考一次（QuizContext 抽題時去重複）。
 * 沿用 PVQC 的作答方式，v4.4 也能讀這些紀錄。
 */
export function buildWordQuizFlow(
  subject: SubjectConfig,
  count: number,
  minutes: number,
  { listening = true, spelling = true } = {},
): QuizFlowConfig {
  const modes: QuizModeId[] = [
    'pvqc_read',
    ...(listening
      ? (['pvqc_listen_chinese', 'pvqc_listen_english'] as const)
      : []),
    ...(spelling ? (['pvqc_write'] as const) : []),
  ]
  const stages = modes
    .map((mode, i) => ({
      stageId: `word-${mode}`,
      mode,
      // 除不盡時，前面的作答方式多一題
      questionCount:
        Math.floor(count / modes.length) + (i < count % modes.length ? 1 : 0),
      timeLimit: minutes,
      label: stageLabel(mode, true),
    }))
    .filter((stage) => stage.questionCount > 0)
  return {
    ...subject.flowConfig,
    type: stages.length > 1 ? 'multi_stage' : 'single_stage',
    flowMode: 'standard',
    totalTimeLimit: minutes,
    stages,
    mixStages: stages.length > 1,
  }
}
