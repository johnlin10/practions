import React from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { QuizProvider, useQuiz } from '@/context/QuizContext'
import { buildPracticeFlow } from '@/data/practice'
import { updateSettings } from '@/data/settingsStore'
import { subjects } from '@/data/subjects'
import { QUIZ_MODES } from '@/types/quiz-modes'
import type { SubjectConfig } from '@/types/quiz-flows'
import { buildWordQuizFlow } from '@/utils/quiz-plan'
import { answerKey, retryStageId } from '@/utils/answer-key'
import { generateDetailedResults } from '@/utils/detailed-results'
import { isShuffledOrder } from '@/utils/option-order'

const audio = (mode: keyof typeof QUIZ_MODES) => QUIZ_MODES[mode].requiresAudio

describe('skipListening（隨手練「現在不做聽力題」）', () => {
  it('剩下的聽力題換成不用聽的題目，總題數不變，跳過的不計分', () => {
    const subject = subjects.pvqc_ai
    const { result } = renderHook(() => useQuiz(), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QuizProvider>{children}</QuizProvider>
      ),
    })
    act(() =>
      result.current.startQuiz({
        ...subject,
        flowConfig: buildPracticeFlow(subject, 20, false),
      }),
    )
    // 先答兩題（不管對錯），再跳過
    for (let i = 0; i < 2; i++) {
      act(() => {
        const { currentQuestions, currentQuestionIndex } =
          result.current.quizState
        result.current.submitAnswer(currentQuestions[currentQuestionIndex].id, '?')
        result.current.checkAnswer()
      })
      act(() => void result.current.continueFeedback())
    }
    let outcome = ''
    act(() => void (outcome = result.current.skipListening()))
    expect(outcome).toBe('continue')

    const state = result.current.quizState
    expect(state.currentQuestions).toHaveLength(20)
    // 從目前這題起都不用聽
    state.sequenceStages!.slice(2).forEach((stage) =>
      expect(audio(stage.mode)).toBe(false),
    )
    // 各階段的題目加起來還是 20 題，階段的題數跟著改
    const stageTotal = state.flowConfig.stages.reduce(
      (sum, stage) => sum + state.allStagesQuestions[stage.stageId].length,
      0,
    )
    expect(stageTotal).toBe(20)
    state.flowConfig.stages.forEach((stage) =>
      expect(stage.questionCount).toBe(
        state.allStagesQuestions[stage.stageId].length,
      ),
    )
    // 同一個作答方式不會重複出同一題
    state.flowConfig.stages.forEach((stage) => {
      const ids = state.allStagesQuestions[stage.stageId].map((q) => q.id)
      expect(new Set(ids).size).toBe(ids.length)
    })
    expect(generateDetailedResults(state).totalQuestions).toBe(20)
  })
})

describe('optionOrders（隨機排列選項與再練一次重洗）', () => {
  const testSubject: SubjectConfig = {
    id: 'test_choice',
    name: '測試選擇題',
    baseQuestionType: 'single_choice',
    quizOpen: true,
    flowConfig: {
      id: 'test_flow',
      name: '測試',
      type: 'single_stage',
      instantFeedback: true,
      stages: [
        {
          stageId: 'main',
          mode: 'standard',
          questionCount: 2,
          timeLimit: 10,
        },
      ],
      totalTimeLimit: 10,
    },
    questions: [
      {
        type: 'single_choice',
        id: 'q1',
        question: '第一題',
        options: ['甲', '乙', '丙', '以上皆非'],
        correctIndex: 0,
      },
      {
        type: 'single_choice',
        id: 'q2',
        question: '第二題',
        options: ['是', '否', '不一定'],
        correctIndex: 0,
        keepOptionOrder: true,
      },
    ],
  }

  afterEach(() => {
    updateSettings({ shuffleOptions: true })
  })

  it('開啟時產生 optionOrders，關閉或 debug 模式時不洗牌', () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QuizProvider>{children}</QuizProvider>
    )

    updateSettings({ shuffleOptions: false })
    const { result } = renderHook(() => useQuiz(), { wrapper })
    act(() => result.current.startQuiz(testSubject))
    expect(result.current.quizState.optionOrders).toEqual({})

    updateSettings({ shuffleOptions: true })
    act(() =>
      result.current.startQuiz({
        ...testSubject,
        flowConfig: { ...testSubject.flowConfig, debug: true },
      }),
    )
    expect(result.current.quizState.optionOrders).toEqual({})
  })

  it('答錯進入「再練一次」時重新洗牌，且不覆蓋第一輪存入歷史紀錄的排列', () => {
    updateSettings({ shuffleOptions: true })
    const { result } = renderHook(() => useQuiz(), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QuizProvider>{children}</QuizProvider>
      ),
    })

    act(() => result.current.startQuiz(testSubject))
    const q1Key = answerKey('main', 'q1')
    const q2Key = answerKey('main', 'q2')
    const round1Order = result.current.quizState.optionOrders?.[q1Key]

    expect(round1Order).toBeDefined()
    expect(round1Order![3]).toBe(3) // 「以上皆非」固定在最後
    expect(result.current.quizState.optionOrders?.[q2Key]).toBeUndefined() // keepOptionOrder

    // 兩題都作答，讓 q1 答錯（選原索引 1）、q2 答對（選原索引 0）
    for (let i = 0; i < 2; i++) {
      const cur =
        result.current.quizState.currentQuestions[
          result.current.quizState.currentQuestionIndex
        ]
      act(() => {
        result.current.submitAnswer(cur.id, cur.id === 'q1' ? 1 : 0)
      })
      act(() => void result.current.continueFeedback())
    }

    // 進入再練一次（main~retry），q1 必須洗出不同於第一輪的排列
    const retryKey = answerKey(retryStageId('main'), 'q1')
    const retryOrder = result.current.quizState.optionOrders?.[retryKey]
    expect(retryOrder).toBeDefined()
    expect(retryOrder![3]).toBe(3)
    expect(retryOrder).not.toEqual(round1Order)

    // 第一輪的排列完整保留，寫進詳細結果時只記錄第一輪（且僅有洗牌時才存）
    expect(result.current.quizState.optionOrders?.[q1Key]).toEqual(round1Order)
    const detailed = generateDetailedResults(result.current.quizState)
    const q1Result = detailed.questionResults?.find((r) => r.questionId === 'q1')
    const q2Result = detailed.questionResults?.find((r) => r.questionId === 'q2')
    expect(q1Result?.userAnswer).toBe(1)
    expect(q1Result?.isCorrect).toBe(false)
    expect(q1Result?.optionOrder).toEqual(
      isShuffledOrder(round1Order) ? round1Order : undefined,
    )
    expect(q2Result?.optionOrder).toBeUndefined()
  })
})

describe('自訂單字題庫的混合測驗', () => {
  it('每個單字只考一次；作答、上一題、跳題後都切到那一題的題型', () => {
    const subject = subjects.pvqc_ai
    const { result } = renderHook(() => useQuiz(), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QuizProvider>{children}</QuizProvider>
      ),
    })
    act(() =>
      result.current.startQuiz({
        ...subject,
        flowConfig: buildWordQuizFlow(subject, 20, 10),
      }),
    )
    const inSync = () => {
      const { currentStage, sequenceStages, currentQuestionIndex } =
        result.current.quizState
      expect(currentStage.stageId).toBe(
        sequenceStages![currentQuestionIndex].stageId,
      )
    }
    const ids = result.current.quizState.currentQuestions.map((q) => q.id)
    expect(ids).toHaveLength(20)
    expect(new Set(ids).size).toBe(20)
    expect(result.current.hasNextStage()).toBe(false)
    inSync()
    ids.forEach((id, i) => {
      act(() => result.current.handleNext(i))
      inSync()
      act(() => result.current.submitAnswer(id, '?'))
      inSync()
    })
    act(() => result.current.handlePrev())
    inSync()
    const state = result.current.quizState
    expect(Object.keys(state.answers)).toHaveLength(20)
    expect(generateDetailedResults(state).totalQuestions).toBe(20)
  })
})
