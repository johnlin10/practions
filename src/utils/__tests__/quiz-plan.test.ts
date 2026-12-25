import { describe, expect, it } from 'vitest'
import { subjects } from '@/data/subjects'
import {
  buildQuizFlow,
  buildWordQuizFlow,
  maxQuizCount,
  scaleComposition,
  suggestMinutes,
  suggestPvqcMinutes,
} from '@/utils/quiz-plan'

const erp = subjects.erp_distribution
const ail = subjects.ail_certification_exam
const accounting = subjects.accounting

describe('suggestMinutes', () => {
  it('預設題數維持題庫原本的時間（不一定是 10 的倍數）', () => {
    expect(suggestMinutes(erp, 50)).toBe(60)
    expect(suggestMinutes(accounting, 25)).toBe(25)
  })

  it('其他題數照每題預估秒數換算，向上取到 5 分鐘', () => {
    // ERP 每題 72 秒：60 題 = 72 分 → 75
    expect(suggestMinutes(erp, 60)).toBe(75)
    // AIL 每題 36 秒：60 題 = 36 分 → 40
    expect(suggestMinutes(ail, 60)).toBe(40)
    // 會計每題 60 秒：30 題 = 30 分，剛好整數不再進位
    expect(suggestMinutes(accounting, 30)).toBe(30)
    // AIL 10 題 = 6 分 → 10；題數很少時至少 5 分鐘
    expect(suggestMinutes(ail, 10)).toBe(10)
  })
})

describe('suggestPvqcMinutes', () => {
  it('預設 50 題 10 分鐘，其他題數每題 12 秒、向上取到 5 分鐘', () => {
    expect(suggestPvqcMinutes(50)).toBe(10)
    expect(suggestPvqcMinutes(100)).toBe(20)
    expect(suggestPvqcMinutes(55)).toBe(15)
    expect(suggestPvqcMinutes(5)).toBe(5)
  })
})

describe('scaleComposition', () => {
  it('等比例縮放且總和等於題數', () => {
    const scaled = scaleComposition(
      { single_choice: 35, multiple_choice: 10, true_false: 5 },
      70,
    )
    expect(scaled).toEqual({
      single_choice: 49,
      multiple_choice: 14,
      true_false: 7,
    })
    const small = scaleComposition(
      { single_choice: 35, multiple_choice: 10, true_false: 5 },
      15,
    )
    expect(Object.values(small).reduce((a, b) => a! + b!, 0)).toBe(15)
  })
})

describe('buildQuizFlow', () => {
  it('題數與時間套到每個階段', () => {
    const flow = buildQuizFlow(ail, 30, 20)
    expect(flow.totalTimeLimit).toBe(20)
    expect(flow.stages[0].questionCount).toBe(30)
    expect(flow.stages[0].timeLimit).toBe(20)
    const composition = flow.stages[0].composition!
    expect(Object.values(composition).reduce((a, b) => a! + b!, 0)).toBe(30)
  })

  it('題數上限不超過題庫題數', () => {
    // 題目不足最少題數的自訂題庫：全部題目
    expect(maxQuizCount({ ...erp, questions: erp.questions.slice(0, 3) })).toBe(
      3,
    )
    expect(maxQuizCount(erp)).toBe(100)
    expect(maxQuizCount(accounting)).toBe(
      Math.min(100, Math.floor(accounting.questions.length / 5) * 5),
    )
  })
})

describe('buildWordQuizFlow（自訂單字題庫的測驗）', () => {
  const words = subjects.pvqc_ai

  it('題數平均分給各題型，不出現 PVQC 的測驗名稱', () => {
    const { stages, totalTimeLimit } = buildWordQuizFlow(words, 18, 10)
    expect(stages.map((s) => s.questionCount)).toEqual([5, 5, 4, 4])
    expect(totalTimeLimit).toBe(10)
    stages.forEach((s) => expect(s.label).not.toMatch(/PVQC|測驗/))
  })

  it('關掉聽力與拼寫時只剩看英文選中文；題數比題型少時不留空的階段', () => {
    const only = buildWordQuizFlow(words, 20, 10, {
      listening: false,
      spelling: false,
    })
    expect(only.stages.map((s) => s.mode)).toEqual(['pvqc_read'])
    expect(only.mixStages).toBe(false)
    expect(buildWordQuizFlow(words, 2, 5).stages).toHaveLength(2)
  })
})
