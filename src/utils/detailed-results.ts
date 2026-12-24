// types
import { Question } from '../types/questions'
import { QuizState } from '../types/answers'
import {
  DetailedQuestionResult,
  DetailedStageResult,
  DetailedQuizResults,
  HistoryRecord,
  QuizRecordType,
  RetryResult,
} from '../types'
import { QUIZ_MODES } from '../types/quiz-modes'

// utils
import { getScoringStrategy } from './scoring'
import { answerKey, retryStageId } from './answer-key'
import { isShuffledOrder } from './option-order'

/**
 * [function] getCorrectAnswer
 * 獲取題目的正確答案（格式化的字串表示）
 * @param {Question} question - 題目
 * @returns {string | number | number[] | boolean} - 正確答案
 */
export function getCorrectAnswer(
  question: Question
): string | number | number[] | boolean {
  switch (question.type) {
    case 'single_choice':
      return question.correctIndex
    case 'multiple_choice':
      return question.correctIndexes
    case 'true_false':
      return question.correctAnswer
    case 'vocabulary':
      return question.english // 對於單字題，正確答案是英文
    default:
      return '未知'
  }
}

/**
 * [function] evaluateAnswer
 * 根據題目類型和測驗模式評估答案是否正確
 * @param {Question} question - 題目
 * @param {string | number | number[] | boolean | undefined} userAnswer - 使用者答案
 * @param {string} mode - 測驗模式
 * @returns {boolean} - 是否正確
 */
export function evaluateAnswer(
  question: Question,
  userAnswer: string | number | number[] | boolean | undefined,
  mode: string
): boolean {
  // 如果使用者答案不存在，則返回 false
  if (userAnswer === undefined || userAnswer === null) {
    return false
  }

  // 獲取評分策略
  const strategy = getScoringStrategy(mode as any)
  // 評估答案
  return strategy.evaluate(question, { answer: userAnswer } as any)
}

/**
 * [function] generateQuestionResult
 * 生成單一題目的詳細結果
 * @param {Question} question - 題目
 * @param {string | number | number[] | boolean | undefined} userAnswer - 使用者答案
 * @param {string} stageId - 階段 ID
 * @param {string} mode - 測驗模式
 * @returns {DetailedQuestionResult} - 單一題目的詳細結果
 */
function generateQuestionResult(
  question: Question,
  userAnswer: string | number | number[] | boolean | undefined,
  stageId?: string,
  mode?: string,
  optionOrder?: number[],
): DetailedQuestionResult {
  // 獲取正確答案
  const correctAnswer = getCorrectAnswer(question)
  // 評估答案
  const isCorrect = mode ? evaluateAnswer(question, userAnswer, mode) : false
  // 是否未回答
  const isUnanswered = userAnswer === undefined || userAnswer === null

  // 返回單一題目的詳細結果（僅在有實際洗牌時寫入 optionOrder，節省空間且與舊紀錄相容）
  return {
    questionId: question.id,
    question,
    userAnswer,
    correctAnswer,
    isCorrect,
    isUnanswered,
    stageId,
    ...(isShuffledOrder(optionOrder) ? { optionOrder } : {}),
  }
}

/**
 * [function] generateStageResult
 * 生成階段的詳細結果
 * @param {string} stageId - 階段 ID
 * @param {string} mode - 測驗模式
 * @param {Question[]} questions - 題目列表
 * @param {Record<string, any>} answers - 答案集合
 * @returns {DetailedStageResult} - 階段的詳細結果
 */
function generateStageResult(
  stageId: string,
  mode: string,
  questions: Question[],
  answers: Record<string, any>,
  passingScore?: number,
  label?: string,
  optionOrders?: Record<string, number[]>,
): DetailedStageResult {
  const questionResults: DetailedQuestionResult[] = questions.map(
    (question) => {
      // 優先用 compound key（stageId::questionId）；
      // fallback 到舊格式（純 questionId），確保舊紀錄仍能讀取
      const key = answerKey(stageId, question.id)
      const answerRecord = answers[key] ?? answers[question.id]
      const userAnswer = answerRecord?.answer
      return generateQuestionResult(
        question,
        userAnswer,
        stageId,
        mode,
        optionOrders?.[key],
      )
    },
  )

  const correctCount = questionResults.filter((q) => q.isCorrect).length
  const totalCount = questions.length
  const correctRate =
    totalCount > 0
      ? `${((correctCount / totalCount) * 100).toFixed(0)}%`
      : '0%'

  const passed =
    typeof passingScore === 'number' ? correctCount >= passingScore : undefined

  return {
    stageId,
    mode,
    correctCount,
    totalCount,
    correctRate,
    questionResults,
    passingScore,
    passed,
    label,
  }
}

/**
 * [function] generateDetailedResults
 * 生成完整的詳細評分報告
 * @param {QuizState} quizState - 測驗狀態
 * @returns {DetailedQuizResults} - 完整的詳細評分報告
 */
export function generateDetailedResults(
  quizState: QuizState
): DetailedQuizResults {
  // 獲取測驗狀態
  const { flowConfig, allStagesQuestions, answers, optionOrders } = quizState

  // 檢查是否為 PVQC 測驗（任何階段的模式以 'pvqc' 開頭）
  const isPVQC = flowConfig.stages.some((stage) =>
    stage.mode.startsWith('pvqc')
  )

  // 如果為 PVQC 測驗
  if (isPVQC) {
    const stageResults: DetailedStageResult[] = flowConfig.stages.map(
      (stage) => {
        const questions = allStagesQuestions[stage.stageId] || []
        return generateStageResult(
          stage.stageId,
          stage.mode,
          questions,
          answers,
          stage.passingScore,
          stage.label,
          optionOrders,
        )
      }
    )

    const totalCorrect = stageResults.reduce(
      (sum, stage) => sum + stage.correctCount,
      0
    )
    const totalQuestions = stageResults.reduce(
      (sum, stage) => sum + stage.totalCount,
      0
    )
    const overallCorrectRate =
      totalQuestions > 0
        ? `${((totalCorrect / totalQuestions) * 100).toFixed(0)}%`
        : '0%'

    // 僅官方模式判定整體通過：所有階段都需 passed===true
    const overallPassed =
      flowConfig.flowMode === 'pvqc_official'
        ? stageResults.every((s) => s.passed === true)
        : undefined

    return {
      totalCorrect,
      totalQuestions,
      overallCorrectRate,
      stageResults,
      overallPassed,
    }
  } else {
    // 生成單階段的詳細結果
    const questions = Object.values(allStagesQuestions).flat()
    const singleStageId = flowConfig.stages[0]?.stageId
    // 生成單一題目的詳細結果
    const questionResults: DetailedQuestionResult[] = questions.map(
      (question) => {
        // 獲取答案記錄與選項排列（compound key 優先，fallback 到舊格式）
        const key = singleStageId
          ? answerKey(singleStageId, question.id)
          : question.id
        const answerRecord = singleStageId
          ? answers[key] ?? answers[question.id]
          : answers[question.id]
        // 獲取使用者答案
        const userAnswer = answerRecord?.answer
        // 獲取測驗模式
        const mode = flowConfig.stages[0]?.mode || 'standard'
        // 生成單一題目的詳細結果
        return generateQuestionResult(
          question,
          userAnswer,
          undefined,
          mode,
          optionOrders?.[key],
        )
      },
    )

    // 計算總正確答案數量
    const totalCorrect = questionResults.filter((q) => q.isCorrect).length
    // 計算總題數
    const totalQuestions = questions.length
    // 計算總正確率
    const overallCorrectRate = `${(
      (totalCorrect / totalQuestions) *
      100
    ).toFixed(0)}%`

    // 返回完整的詳細評分報告
    return {
      totalCorrect, // 總正確答案數量
      totalQuestions, // 總題數
      overallCorrectRate, // 總正確率
      questionResults, // 單一題目的詳細結果
    }
  }
}

/**
 * [function] determineQuizRecordType
 * 判斷測驗記錄類型
 * @param {any} flowConfig - 流程配置
 * @returns {QuizRecordType} - 測驗記錄類型
 */
export function determineQuizRecordType(flowConfig: any): QuizRecordType {
  // 檢查是否有任何階段的模式是以 'pvqc' 開頭
  const hasPVQCStages = flowConfig.stages.some(
    (stage: any) => stage.mode && stage.mode.startsWith('pvqc')
  )

  // 返回測驗記錄類型
  return hasPVQCStages ? 'pvqc' : 'standard'
}

/**
 * [function] generateFlowConfigSummary
 * 生成歷史記錄的流程配置摘要（用於 PVQC）
 * @param {any} flowConfig - 流程配置
 * @returns {any} - 流程配置摘要
 */
export function generateFlowConfigSummary(flowConfig: any) {
  // 如果流程配置不存在或階段數量為 0，則返回 undefined
  if (!flowConfig || flowConfig.stages.length <= 0) {
    return undefined
  }

  // 返回流程配置摘要
  return {
    id: flowConfig.id,
    name: flowConfig.name,
    stages: flowConfig.stages.map((stage: any) => ({
      stageId: stage.stageId,
      mode: stage.mode,
      questionCount: stage.questionCount,
      passingScore: stage.passingScore,
      label: stage.label,
    })),
  }
}

/**
 * [function] getStageDisplayName
 * 獲取階段的顯示名稱
 * @param {string} mode - 測驗模式
 * @param {number} stageIndex - 階段索引
 * @returns {string} - 階段的顯示名稱
 */
export function getStageDisplayName(mode: string, stageIndex?: number): string {
  // 獲取測驗模式配置
  const modeConfig = QUIZ_MODES[mode as keyof typeof QUIZ_MODES]
  // 如果測驗模式配置存在，則返回測驗模式名稱和描述
  if (modeConfig) {
    return modeConfig.name + '（' + modeConfig.description + '）'
  }

  // 回退到舊的顯示方式
  switch (mode) {
    case 'pvqc_write':
      return 'PVQC 測驗一：寫（看中文，拼寫英文）'
    case 'pvqc_read':
      return 'PVQC 測驗二：讀（看英文，選中文）'
    case 'pvqc_listen_chinese':
      return 'PVQC 測驗三：聽（聽英文，選中文）'
    case 'pvqc_listen_english':
      return 'PVQC 測驗四：聽（聽英文，選英文）'
    case 'pvqc_pronunciation':
      return 'PVQC 測驗五：聽（看中文，選發音）'
    case 'pvqc_read_listen':
      return 'PVQC 測驗六：讀聽（看英文，聽選發音）'
    default:
      return `階段 ${stageIndex ? stageIndex + 1 : ''}`
  }
}

/**
 * [function] buildHistoryRecord
 * 從目前的 QuizState 產生一筆待儲存（或用於預估掌握度變化）的歷史紀錄，不修改任何 store。
 */
export function buildHistoryRecord(
  quizState: QuizState,
  endTime: Date = new Date(),
  recordId?: string,
): HistoryRecord | null {
  if (!quizState.subjectId) return null

  const detailedResults = generateDetailedResults(quizState)

  // 「再練一次」的結果另外存（不計分），錯題複習與掌握度會接在第一輪後面計算
  const retryResults: RetryResult[] = (
    quizState.flowConfig.stages ?? []
  ).flatMap((stage) => {
    const retryId = retryStageId(stage.stageId)
    return (quizState.allStagesQuestions[stage.stageId] ?? []).flatMap(
      (question) => {
        const key = answerKey(retryId, question.id)
        if (!(key in quizState.feedback)) return []
        return [
          {
            questionId: question.id,
            mode: stage.mode,
            userAnswer: quizState.answers[key]?.answer,
            isCorrect: quizState.feedback[key],
          },
        ]
      },
    )
  })
  if (retryResults.length > 0) detailedResults.retryResults = retryResults

  const recordType: QuizRecordType = determineQuizRecordType(
    quizState.flowConfig,
  )
  const flowConfigSummary = generateFlowConfigSummary(quizState.flowConfig)

  const id =
    recordId ??
    (() => {
      const year = endTime.getFullYear()
      const month = String(endTime.getMonth() + 1).padStart(2, '0')
      const day = String(endTime.getDate()).padStart(2, '0')
      const hours = String(endTime.getHours()).padStart(2, '0')
      const minutes = String(endTime.getMinutes()).padStart(2, '0')
      const seconds = String(endTime.getSeconds()).padStart(2, '0')
      // 隨機字尾：登入後多台裝置共用紀錄，避免同一秒交卷撞號
      const randomSuffix = Math.random().toString(36).slice(2, 6)
      return `${year}${month}${day}${hours}${minutes}${seconds}-${randomSuffix}`
    })()

  // 推斷 flowMode：優先沿用 flowConfig 上的 flowMode；若無則依 recordType fallback
  const flowMode =
    quizState.flowConfig.flowMode ||
    (recordType === 'pvqc' ? 'pvqc_custom' : 'standard')

  return {
    id,
    subject: {
      id: quizState.subjectId,
      name: quizState.subjectName,
      baseQuestionType: quizState.baseQuestionType,
    },
    recordType,
    flowMode,
    flowConfig: flowConfigSummary,
    date: endTime,
    duration: quizState.startTime
      ? endTime.getTime() - quizState.startTime.getTime()
      : 0,
    results: detailedResults,
    // 向後兼容的舊格式資料
    correctRate: detailedResults.overallCorrectRate,
    correctCount: detailedResults.totalCorrect,
  }
}
