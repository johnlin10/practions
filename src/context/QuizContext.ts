import React, { createContext, useContext, useState } from 'react'
import {
  generateDetailedResults,
  determineQuizRecordType,
  generateFlowConfigSummary,
  evaluateAnswer,
} from '../utils/detailed-results'
import { QuizRecordType, HistoryRecord, RetryResult } from '../types'
import {
  // Subject,
  QuizContextType,
  QuizProviderProps,
} from '../types'
import { addHistoryRecord, getAllHistory } from '@/data/historyStore'
import { masteredQuestions } from '@/data/mastery'
import { findSubject } from '@/data/subjects'
import { Question } from '../types/questions'
import { QuizState } from '../types/answers'
import {
  QuizFlowConfig,
  QuizStageConfig,
  SubjectConfig,
} from '../types/quiz-flows'
import { QUIZ_MODES, needsCheckButton } from '../types/quiz-modes'
import { answerKey, isRetryStage, retryStageId } from '../utils/answer-key'
import { pickQuestions, shuffle } from '../utils/pick-questions'

type AnswerHandler = (
  state: QuizState,
  questionId: string,
  answer: string | number | number[] | boolean
) => QuizState

const QuizContext = createContext<QuizContextType | undefined>(undefined)

/**
 * [component] QuizProvider
 * 測驗上下文提供者
 * @param {React.ReactNode} children - 子元件
 * @returns {JSX.Element} - 測驗上下文提供者
 */
export function QuizProvider({ children }: QuizProviderProps): JSX.Element {
  // 測驗狀態
  const [quizState, setQuizState] = useState<QuizState>({
    subjectId: '',
    subjectName: '',
    baseQuestionType: 'single_choice',
    flowConfig: {} as QuizFlowConfig,
    currentStageIndex: 0,
    currentStage: {} as QuizStageConfig,
    allStagesQuestions: {},
    currentQuestions: [],
    answers: {},
    feedback: {},
    pvqcOptionsCache: {},
    currentQuestionIndex: 0,
    startTime: null,
    stageStartTime: null,
    endTime: null,
  })

  /**
   * [function] startQuiz
   * 開始測驗
   * @param {SubjectConfig} subjectConfig - 科目配置
   * @returns {void}
   */
  const startQuiz = (subjectConfig: SubjectConfig) => {
    // 取得科目資訊
    const { flowConfig, questions, id, name, baseQuestionType } = subjectConfig

    // 準備所有階段題目
    const allStagesQuestions: Record<string, Question[]> = {}

    // 只有隨手練優先抽還沒掌握的題目；測驗與 PVQC 模擬全隨機（同正式考試），錯題複習有自己的選題
    const mastered =
      flowConfig.flowMode === 'practice' && !flowConfig.debug
        ? masteredQuestions(getAllHistory())
        : undefined

    // 遍歷所有階段
    flowConfig.stages.forEach((stage) => {
      // 依題數（與出題組成）抽題；偵錯模式依原本順序出全部題目
      allStagesQuestions[stage.stageId] = flowConfig.debug
        ? [...questions]
        : pickQuestions(
            questions,
            stage,
            mastered?.get(`${id}/${stage.mode || 'standard'}`),
          )
    })

    // 取得第一階段
    const firstStage = flowConfig.stages[0]

    // 打散各階段：所有題目混成一條流程，記下每題所屬的階段
    const sequence = flowConfig.mixStages
      ? shuffle(
          flowConfig.stages.flatMap((stage) =>
            allStagesQuestions[stage.stageId].map((question) => ({
              stage,
              question,
            })),
          ),
        )
      : null

    // 創建新的測驗狀態
    const newState: QuizState = {
      subjectId: id,
      subjectName: name,
      baseQuestionType,
      flowConfig,
      currentStageIndex: 0,
      currentStage: sequence?.[0]?.stage ?? firstStage,
      allStagesQuestions,
      currentQuestions: sequence
        ? sequence.map((item) => item.question)
        : allStagesQuestions[firstStage.stageId],
      sequenceStages: sequence?.map((item) => item.stage),
      answers: {},
      feedback: {},
      currentQuestionIndex: 0,
      startTime: new Date(),
      stageStartTime: new Date(),
      endTime: null,
    }

    // 設定新的測驗狀態
    setQuizState(newState)
  }

  /**
   * [function] hadleSingleChoiceAnswer
   * 單選題答案處理
   * @param {QuizState} state - 測驗狀態
   * @param {string} questionId - 題目 ID
   * @param {number} answer - 使用者答案
   * @returns {QuizState} - 測驗狀態
   */
  const hadleSingleChoiceAnswer: AnswerHandler = (
    state,
    questionId,
    answer
  ) => {
    // 如果答案不是數字，則返回原狀態
    if (typeof answer !== 'number') return state

    // 找到當前題目的索引
    const currentQuestion = state.currentQuestions.findIndex(
      (q) => q.id === questionId
    )

    // 返回新的測驗狀態
    return {
      ...state,
      answers: {
        // 更新答案
        ...state.answers,
        [answerKey(state.currentStage.stageId, questionId)]: {
          questionId,
          questionIndex: currentQuestion,
          answer,
          timestamp: new Date(),
          stageId: state.currentStage.stageId,
        },
      },
      // 單選題自動跳下一題
      currentQuestionIndex: Math.min(
        state.currentQuestionIndex + 1,
        state.currentQuestions.length - 1
      ),
    }
  }

  /**
   * [function] handleMultipleChoiceAnswer
   * 多選題答案處理
   * @param {QuizState} state - 測驗狀態
   * @param {string} questionId - 題目 ID
   * @param {number[]} answer - 使用者答案
   * @returns {QuizState} - 測驗狀態
   */
  const handleMultipleChoiceAnswer: AnswerHandler = (
    state,
    questionId,
    answer
  ) => {
    // 如果答案不是數組，則返回原狀態
    if (!Array.isArray(answer)) return state

    // 找到當前題目的索引
    const currentQuestion = state.currentQuestions.findIndex(
      (q) => q.id === questionId
    )

    // 更新使用者答案，並返回新的測驗狀態
    return {
      ...state,
      answers: {
        ...state.answers,
        [answerKey(state.currentStage.stageId, questionId)]: {
          questionId,
          questionIndex: currentQuestion,
          answer,
          timestamp: new Date(),
          stageId: state.currentStage.stageId,
        },
      },
    }
  }

  /**
   * [function] handleTrueFalseAnswer
   * 是非題答案處理
   * @param {QuizState} state - 測驗狀態
   * @param {string} questionId - 題目 ID
   * @param {boolean} answer - 使用者答案
   * @returns {QuizState} - 測驗狀態
   */
  const handleTrueFalseAnswer: AnswerHandler = (state, questionId, answer) => {
    // 如果答案不是 boolean，則返回原狀態
    if (typeof answer !== 'boolean') return state

    // 找到當前題目的索引
    const currentQuestion = state.currentQuestions.findIndex(
      (q) => q.id === questionId
    )

    // 更新使用者答案，並返回新的測驗狀態
    return {
      ...state,
      answers: {
        ...state.answers,
        [answerKey(state.currentStage.stageId, questionId)]: {
          questionId,
          questionIndex: currentQuestion,
          answer,
          timestamp: new Date(),
          stageId: state.currentStage.stageId,
        },
      },
      // 是非題自動跳下一題
      currentQuestionIndex: Math.min(
        state.currentQuestionIndex + 1,
        state.currentQuestions.length - 1
      ),
    }
  }

  /**
   * [function] handleTextAnswer
   * 文字題答案處理
   * @param {QuizState} state - 測驗狀態
   * @param {string} questionId - 題目 ID
   * @param {string} answer - 使用者答案
   * @returns {QuizState} - 測驗狀態
   */
  const handleTextAnswer: AnswerHandler = (state, questionId, answer) => {
    // 如果答案不是字串，則返回原狀態
    if (typeof answer !== 'string') return state

    // 找到當前題目的索引
    const currentQuestion = state.currentQuestions.findIndex(
      (q) => q.id === questionId
    )

    // 是否不是 PVQC 發音題或寫題
    const notPvqcPronunciationMode =
      state.currentStage.mode !== 'pvqc_pronunciation'
    // 是否不是 PVQC 寫題
    const notPvqcWriteMode = state.currentStage.mode !== 'pvqc_write'
    // 是否不是 PVQC 讀聽題
    const notPvqcReadListenMode =
      state.currentStage.mode !== 'pvqc_read_listen'

    // 更新使用者答案，並返回新的測驗狀態
    return {
      ...state,
      answers: {
        ...state.answers,
        [answerKey(state.currentStage.stageId, questionId)]: {
          questionId,
          questionIndex: currentQuestion,
          answer,
          timestamp: new Date(),
          stageId: state.currentStage.stageId,
        },
      },
      // 如果不是 PVQC 發音題、寫題或讀聽題，則自動跳下一題
      ...(notPvqcPronunciationMode &&
        notPvqcWriteMode &&
        notPvqcReadListenMode && {
          currentQuestionIndex: Math.min(
            state.currentQuestionIndex + 1,
            state.currentQuestions.length - 1
          ),
        }),
    }
  }

  /**
   * [function] submitAnswer
   * 提交答案
   * @param {string} questionId - 題目 ID
   * @param {string | number | number[] | boolean} answer - 使用者答案
   * @returns {void}
   */
  const submitAnswer = (
    questionId: string,
    answer: string | number | number[] | boolean
  ): void => {
    setQuizState((prev) => {
      // 取得當前階段、題目和題目索引
      const { currentStage, currentQuestions, currentQuestionIndex } = prev
      // 即時回饋：檢查過的題目答案鎖定
      const instant = prev.flowConfig.instantFeedback === true
      const key = answerKey(currentStage.stageId, questionId)
      if (instant && key in prev.feedback) return prev
      // 取得當前階段模式
      const mode = QUIZ_MODES[currentStage.mode]
      // 取得當前題目
      const currentQuestion = currentQuestions[currentQuestionIndex]

      // 定義答案處理器
      let handler: AnswerHandler

      // 如果是 dynamic 模式（standard），根據題目實際類型選擇答案處理器
      if (mode.answerType === 'dynamic') {
        // 根據題目實際類型選擇答案處理器
        switch (currentQuestion?.type) {
          case 'single_choice':
            handler = hadleSingleChoiceAnswer
            break
          case 'multiple_choice':
            handler = handleMultipleChoiceAnswer
            break
          case 'true_false':
            handler = handleTrueFalseAnswer
            break
          default:
            console.warn('未知的題目類型:', currentQuestion?.type)
            return prev
        }
      } else {
        // 非 dynamic 模式，根據 mode.answerType 選擇答案處理器
        switch (mode.answerType) {
          case 'single_choice':
            handler = hadleSingleChoiceAnswer
            break
          case 'multiple_choice':
            handler = handleMultipleChoiceAnswer
            break
          case 'text':
            handler = handleTextAnswer
            break
          default:
            return prev
        }
      }

      const next = handler(prev, questionId, answer)
      if (!instant || next === prev) return next

      // 即時回饋：不自動跳題（按「繼續」才往下）；不用按「檢查」的題目點了就檢查
      const autoCheck = !needsCheckButton(
        currentStage.mode,
        currentQuestion?.type,
      )
      return {
        ...next,
        currentQuestionIndex,
        feedback: autoCheck
          ? {
              ...next.feedback,
              [key]: evaluateAnswer(currentQuestion, answer, currentStage.mode),
            }
          : next.feedback,
      }
    })
  }

  /**
   * [function] checkAnswer
   * 即時回饋：檢查目前這題（多選題按「檢查」時呼叫）
   * @returns {void}
   */
  const checkAnswer = (): void => {
    setQuizState((prev) => {
      const question = prev.currentQuestions[prev.currentQuestionIndex]
      if (!question) return prev
      const key = answerKey(prev.currentStage.stageId, question.id)
      const record = prev.answers[key]
      if (!record || key in prev.feedback) return prev
      return {
        ...prev,
        feedback: {
          ...prev.feedback,
          [key]: evaluateAnswer(question, record.answer, prev.currentStage.mode),
        },
      }
    })
  }

  /**
   * [function] continueFeedback
   * 即時回饋：按「繼續」。依序是下一題 → 這個階段答錯的題目再練一次 → 下一階段 → 交卷
   * @returns {'continue' | 'finish'} - 'finish' 表示全部做完，由頁面交卷
   */
  const continueFeedback = (): 'continue' | 'finish' => {
    const {
      currentQuestions,
      currentQuestionIndex,
      currentStage,
      allStagesQuestions,
      feedback,
      sequenceStages,
    } = quizState

    if (currentQuestionIndex < currentQuestions.length - 1) {
      setQuizState((prev) => {
        const index = prev.currentQuestionIndex + 1
        return {
          ...prev,
          currentQuestionIndex: index,
          // 打散各階段時，每題切到自己階段的作答方式
          currentStage: prev.sequenceStages?.[index] ?? prev.currentStage,
        }
      })
      return 'continue'
    }

    // 第一輪做完：答錯的題目再練一次（只練一輪）
    if (!isRetryStage(currentStage.stageId)) {
      // 這一輪的題目：打散時是全部階段，否則是目前階段
      const round = sequenceStages
        ? currentQuestions.map((question, i) => ({
            question,
            stage: sequenceStages[i],
          }))
        : (allStagesQuestions[currentStage.stageId] ?? []).map((question) => ({
            question,
            stage: currentStage,
          }))
      const wrong = round.filter(
        ({ question, stage }) =>
          feedback[answerKey(stage.stageId, question.id)] === false,
      )
      if (wrong.length > 0) {
        const retryStages = wrong.map(({ stage }) => ({
          ...stage,
          stageId: retryStageId(stage.stageId),
        }))
        setQuizState((prev) => ({
          ...prev,
          currentStage: retryStages[0],
          currentQuestions: wrong.map(({ question }) => question),
          currentQuestionIndex: 0,
          sequenceStages: prev.sequenceStages && retryStages,
        }))
        return 'continue'
      }
    }

    // 打散各階段時沒有下一階段，全部做完就交卷
    if (sequenceStages) return 'finish'
    return finishStage() ? 'continue' : 'finish'
  }

  /**
   * [function] skipListening
   * 隨手練按「現在不做聽力題」：從目前這題起，要聽聲音的題目都拿掉（不計分、不算錯題）；
   * 第一輪時改從不用聽的作答方式補上同樣的題數，打散到剩下的題目裡。再練一次時不補，只拿掉。
   * @returns {'continue' | 'finish'} - 'finish' 表示沒有題目了，由頁面交卷
   */
  const skipListening = (): 'continue' | 'finish' => {
    const { sequenceStages, currentQuestions, currentQuestionIndex: index } =
      quizState
    if (!sequenceStages) return 'continue'
    const audio = (stage: QuizStageConfig) => QUIZ_MODES[stage.mode].requiresAudio
    const items = currentQuestions.map((question, i) => ({
      question,
      stage: sequenceStages[i],
    }))
    const skipped = items.filter((item, i) => i >= index && audio(item.stage))
    const kept = items.filter((item, i) => i < index || !audio(item.stage))
    let { allStagesQuestions, flowConfig } = quizState
    let upcoming = kept.slice(index)

    if (!isRetryStage(quizState.currentStage.stageId)) {
      // 補題：跳過的題數平均分給不用聽的作答方式，抽題方式同開始時（隨手練優先出還沒掌握的）
      const quiet = flowConfig.stages.filter((stage) => !audio(stage))
      const questions = findSubject(quizState.subjectId)?.questions ?? []
      const mastered =
        flowConfig.flowMode === 'practice'
          ? masteredQuestions(getAllHistory())
          : undefined
      const extra = quiet.flatMap((stage, i) => {
        const count =
          Math.floor(skipped.length / quiet.length) +
          (i < skipped.length % quiet.length ? 1 : 0)
        const used = new Set(
          (allStagesQuestions[stage.stageId] ?? []).map((q) => q.id),
        )
        return pickQuestions(
          questions.filter((q) => !used.has(q.id)),
          { questionCount: count },
          mastered?.get(`${quizState.subjectId}/${stage.mode}`),
        ).map((question) => ({ question, stage }))
      })
      upcoming = shuffle([...upcoming, ...extra])

      // 各階段的題目跟著改：聽力題拿掉跳過的，不用聽的加上補的；沒有題目的階段整個拿掉
      const skippedKeys = new Set(
        skipped.map(({ stage, question }) => answerKey(stage.stageId, question.id)),
      )
      allStagesQuestions = Object.fromEntries(
        flowConfig.stages.map((stage) => [
          stage.stageId,
          [
            ...(allStagesQuestions[stage.stageId] ?? []).filter(
              (q) => !skippedKeys.has(answerKey(stage.stageId, q.id)),
            ),
            ...extra
              .filter((item) => item.stage === stage)
              .map((item) => item.question),
          ],
        ]),
      )
      flowConfig = {
        ...flowConfig,
        stages: flowConfig.stages
          .map((stage) => ({
            ...stage,
            questionCount: allStagesQuestions[stage.stageId].length,
          }))
          .filter((stage) => stage.questionCount > 0),
      }
    }

    // ponytail: 第一輪補不到題目（題庫太小）時直接交卷，不進再練一次
    const sequence = [...kept.slice(0, index), ...upcoming]
    setQuizState((prev) => ({
      ...prev,
      flowConfig,
      allStagesQuestions,
      currentQuestions: sequence.map((item) => item.question),
      sequenceStages: sequence.map((item) => item.stage),
      currentStage: sequence[index]?.stage ?? prev.currentStage,
    }))
    return upcoming.length > 0 ? 'continue' : 'finish'
  }

  /**
   * [function] finishQuiz
   * 完成測驗
   * @returns {string | null} - 歷史記錄 ID
   */
  const finishQuiz = (): string | null => {
    // 取得結束時間
    const endTime = new Date()

    // 生成詳細的評分報告
    const detailedResults = generateDetailedResults(quizState)

    // 「再練一次」的結果另外存（不計分），錯題複習會接在第一輪後面計算
    const retryResults: RetryResult[] = quizState.flowConfig.stages.flatMap(
      (stage) => {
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
      },
    )
    if (retryResults.length > 0) detailedResults.retryResults = retryResults

    // 確保 subject 資料存在，避免儲存 undefined
    if (!quizState.subjectId) {
      return null
    }

    // 判斷測驗記錄類型
    const recordType: QuizRecordType = determineQuizRecordType(
      quizState.flowConfig
    )

    // 生成流程配置摘要（適用於 PVQC）
    const flowConfigSummary = generateFlowConfigSummary(quizState.flowConfig)

    // 生成唯一 ID（YYYYMMDDHHMMSS-xxxx 格式）
    const generateRecordId = (date: Date): string => {
      // 取得年、月、日、時、分、秒
      const year = date.getFullYear()
      const month = String(date.getMonth() + 1).padStart(2, '0')
      const day = String(date.getDate()).padStart(2, '0')
      const hours = String(date.getHours()).padStart(2, '0')
      const minutes = String(date.getMinutes()).padStart(2, '0')
      const seconds = String(date.getSeconds()).padStart(2, '0')

      // 隨機字尾：登入後多台裝置共用紀錄，避免同一秒交卷撞號
      const randomSuffix = Math.random().toString(36).slice(2, 6)

      return `${year}${month}${day}${hours}${minutes}${seconds}-${randomSuffix}`
    }

    // 生成唯一 ID
    const recordId = generateRecordId(endTime)

    // 推斷 flowMode：優先沿用 flowConfig 上的 flowMode；若無則依 recordType fallback
    const flowMode =
      quizState.flowConfig.flowMode ||
      (recordType === 'pvqc' ? 'pvqc_custom' : 'standard')

    // 建立新的歷史記錄格式
    const historyRecord: HistoryRecord = {
      id: recordId,
      subject: {
        id: quizState.subjectId,
        name: quizState.subjectName,
        baseQuestionType: quizState.baseQuestionType,
      },
      recordType,
      flowMode,
      flowConfig: flowConfigSummary,
      date: endTime,
      // 計算測驗時間
      duration: quizState.startTime
        ? endTime.getTime() - quizState.startTime.getTime()
        : 0,
      results: detailedResults,
      // 向後兼容的舊格式資料
      correctRate: detailedResults.overallCorrectRate,
      correctCount: detailedResults.totalCorrect,
    }

    // 透過資料層新增歷史記錄（集中持久化並通知所有訂閱者）
    addHistoryRecord(historyRecord)

    // Results 頁面直接讀取 detailedResults（含 stageResults / overallPassed）
    setQuizState((prev) => ({
      ...prev,
      endTime,
      results: detailedResults,
    }))

    // 返回記錄 ID，用於導航
    return recordId
  }

  /**
   * [function] handlePrev
   * 上一題
   * @returns {void}
   */
  const handlePrev = (): void => {
    setQuizState((prev) => ({
      ...prev,
      currentQuestionIndex:
        prev.currentQuestionIndex > 0
          ? prev.currentQuestionIndex - 1
          : prev.currentQuestionIndex,
    }))
  }

  /**
   * [function] handleNext
   * 下一題
   * @param {number} targetIndex - 目標索引
   * @returns {void}
   */
  const handleNext = (targetIndex?: number): void => {
    setQuizState((prev) => {
      if (typeof targetIndex === 'number') {
        // 如果提供了目標索引，直接跳轉到該索引（PreviewAllQuestions 使用）
        return {
          ...prev,
          currentQuestionIndex: Math.min(
            Math.max(0, targetIndex),
            prev.currentQuestions.length - 1
          ),
        }
      }

      // 否則按照原邏輯進行下一題
      return {
        ...prev,
        currentQuestionIndex:
          prev.currentQuestionIndex < prev.currentQuestions.length - 1
            ? prev.currentQuestionIndex + 1
            : prev.currentQuestionIndex,
      }
    })
  }

  /**
   * [function] finishStage
   * 完成當前階段
   * @returns {boolean} - 是否還有下一階段
   */
  const finishStage = (): boolean => {
    // 取得下一階段索引
    const nextStageIndex = quizState.currentStageIndex + 1
    // 取得下一階段
    const nextStage = quizState.flowConfig.stages[nextStageIndex]

    // 如果下一階段存在，則設定新的測驗狀態
    if (nextStage) {
      setQuizState((prev) => ({
        ...prev,
        currentStageIndex: nextStageIndex,
        currentStage: nextStage,
        currentQuestions: prev.allStagesQuestions[nextStage.stageId],
        currentQuestionIndex: 0,
        stageStartTime: new Date(),
      }))
      return true // 還有下一階段
    }

    return false // 沒有下一階段
  }

  /**
   * [function] goToStage
   * 跳轉到指定階段
   * @param {number} stageIndex - 階段索引
   * @returns {void}
   */
  const goToStage = (stageIndex: number) => {
    // 取得指定階段
    const stage = quizState.flowConfig.stages[stageIndex]
    // 如果指定階段存在，則設定新的測驗狀態
    if (stage) {
      setQuizState((prev) => ({
        ...prev,
        currentStageIndex: stageIndex,
        currentStage: stage,
        currentQuestions: prev.allStagesQuestions[stage.stageId],
        currentQuestionIndex: 0,
        stageStartTime: new Date(),
      }))
    }
  }

  /**
   * 檢查是否有下一階段
   * @returns {boolean} - 是否還有下一階段
   */
  const hasNextStage = (): boolean => {
    // 如果流程配置不存在或階段不存在，則返回 false
    if (!quizState.flowConfig || !quizState.flowConfig.stages) {
      return false
    }
    return quizState.currentStageIndex < quizState.flowConfig.stages.length - 1
  }

  /**
   * 上下文值
   * @returns {QuizContextType} - 上下文值
   */
  const contextValue: QuizContextType = {
    quizState,
    startQuiz,
    submitAnswer,
    finishStage,
    finishQuiz,
    checkAnswer,
    continueFeedback,
    skipListening,
    handlePrev,
    handleNext,
    goToStage,
    hasNextStage,
  }

  // 返回上下文提供者
  return React.createElement(
    QuizContext.Provider,
    { value: contextValue },
    children
  )
}

/**
 * [hook] useQuiz
 * 使用測驗上下文
 * @returns {QuizContextType} - 測驗上下文
 */
export const useQuiz = (): QuizContextType => {
  const context = useContext(QuizContext)
  if (context === undefined) {
    throw new Error('useQuiz 必須在 QuizProvider 內使用')
  }
  return context
}
