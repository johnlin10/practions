import { describe, expect, it } from 'vitest'
import {
  buildPracticeFlow,
  defaultPracticeSubject,
  recommendPracticeMode,
} from '@/data/practice'
import type { WrongItem } from '@/data/wrongQuestions'
import { subjects } from '@/data/subjects'
import { appSettingsSchema } from '@/schemas/settings'
import type { HistoryRecord } from '@/types'

const record = (subjectId: string, date: string) =>
  ({ subject: { id: subjectId }, date }) as unknown as HistoryRecord

describe('buildPracticeFlow', () => {
  it('一般題庫：一個階段，不計時、即時回饋', () => {
    const flow = buildPracticeFlow(subjects.accounting, 25)
    expect(flow.flowMode).toBe('practice')
    expect(flow.instantFeedback).toBe(true)
    expect(flow.totalTimeLimit).toBe(0)
    expect(flow.stages).toHaveLength(1)
    expect(flow.stages[0]).toMatchObject({
      mode: 'standard',
      questionCount: 25,
    })
  })

  it('單字題庫：題數平均分給六種作答方式，打散成一條流程', () => {
    const flow = buildPracticeFlow(subjects.pvqc_ai, 20)
    expect(flow.mixStages).toBe(true)
    expect(flow.stages.map((s) => s.questionCount)).toEqual([4, 4, 3, 3, 3, 3])
  })

  it('單字題庫不含 Spelling：不出看中拼英，題數分給其餘五種', () => {
    const flow = buildPracticeFlow(subjects.pvqc_ai, 20, false)
    expect(flow.stages.map((s) => s.mode)).not.toContain('pvqc_write')
    expect(flow.stages.map((s) => s.questionCount)).toEqual([4, 4, 4, 4, 4])
  })
})

describe('defaultPracticeSubject', () => {
  const history = [
    record('accounting', '2026-10-01T10:00:00'),
    record('erp_distribution', '2026-10-02T10:00:00'),
  ]

  const at = (date: string) => new Date(date).getTime()

  it('手動選擇比最後一次作答新，就用選的', () => {
    const savedAt = at('2026-10-03T10:00:00')
    expect(defaultPracticeSubject('accounting', savedAt, history)?.id).toBe(
      'accounting',
    )
  })

  it('選了之後又作答，就用最後作答的題庫', () => {
    const savedAt = at('2026-10-01T12:00:00')
    expect(
      defaultPracticeSubject('information_security', savedAt, history)?.id,
    ).toBe('erp_distribution')
  })

  it('沒選過（或選過的已經不在）就用最近作答的題庫', () => {
    expect(defaultPracticeSubject('', 0, history)?.id).toBe('erp_distribution')
    expect(defaultPracticeSubject('gone', at('2026-10-09'), history)?.id).toBe(
      'erp_distribution',
    )
  })

  it('沒有作答紀錄時用選的，都沒有時為 undefined', () => {
    expect(defaultPracticeSubject('accounting', 1, [])?.id).toBe('accounting')
    expect(defaultPracticeSubject('', 0, [])).toBeUndefined()
  })
})

describe('appSettingsSchema 隨手練', () => {
  it('舊版設定沒有隨手練欄位時預設 20 題、還沒選題庫；超出範圍退回預設', () => {
    const settings = appSettingsSchema.parse({})
    expect(settings.practiceLimit).toBe(20)
    expect(settings.practiceSubject).toBe('')
    expect(appSettingsSchema.parse({ practiceLimit: 80 }).practiceLimit).toBe(
      20,
    )
  })
})

describe('recommendPracticeMode', () => {
  const subject = subjects.accounting
  const now = new Date('2026-10-10T14:00:00')
  const itemWithStreak = (count: number) =>
    ({ streak: { count, day: '2026-10-08', at: 1 } }) as unknown as WrongItem

  const makeHistory = (
    date: string,
    flowMode: 'standard' | 'practice' | 'review',
    questionIds: string[],
    correctCount = questionIds.length,
  ) =>
    ({
      id: `${flowMode}-${date}`,
      subject: {
        id: subject.id,
        name: subject.name,
        baseQuestionType: subject.baseQuestionType,
      },
      recordType: 'standard',
      flowMode,
      date: new Date(date),
      duration: 0,
      results: {
        totalQuestions: questionIds.length,
        totalCorrect: correctCount,
        overallCorrectRate: String(
          Math.round((correctCount / Math.max(questionIds.length, 1)) * 100),
        ),
        questionResults: questionIds.map((id, i) => ({
          questionId: id,
          userAnswer: 0,
          correctAnswer: 0,
          isCorrect: i < correctCount,
          isUnanswered: false,
        })),
      },
    }) as unknown as HistoryRecord

  it('無待複習錯題：未完全掌握時推薦隨手練，100% 掌握時不特別推薦', () => {
    expect(
      recommendPracticeMode({
        subject,
        history: [],
        dueItems: [],
        reviewLimit: 15,
        now,
      }),
    ).toBe('practice')

    expect(
      recommendPracticeMode({
        subject,
        history: [],
        dueItems: [],
        reviewLimit: 15,
        mastery: {
          mastered: subject.questions.length,
          total: subject.questions.length,
          modes: [],
        },
        now,
      }),
    ).toBeNull()
  })

  it('錯題積壓很多時，前幾輪會持續穩定推薦錯題複習，今日複習達相當份量後才轉隨手練', () => {
    const halfSeen = subject.questions
      .slice(0, Math.floor(subject.questions.length * 0.5))
      .map((q) => q.id)
    const baseHistory = [makeHistory('2026-10-08T10:00:00', 'practice', halfSeen)]
    const bigDue = Array.from({ length: 82 }, (_, i) =>
      itemWithStreak(i < 20 ? 1 : 0),
    )

    // 還沒複習、複習 1 輪（15 題）、複習 2 輪（30 題）：都穩定推薦錯題複習
    expect(
      recommendPracticeMode({
        subject,
        history: baseHistory,
        dueItems: bigDue,
        reviewLimit: 15,
        now,
      }),
    ).toBe('review')

    const after1Round = [
      ...baseHistory,
      makeHistory('2026-10-10T10:00:00', 'review', halfSeen.slice(0, 15)),
    ]
    expect(
      recommendPracticeMode({
        subject,
        history: after1Round,
        dueItems: bigDue,
        reviewLimit: 15,
        now,
      }),
    ).toBe('review')

    const after2Rounds = [
      ...after1Round,
      makeHistory('2026-10-10T11:00:00', 'review', halfSeen.slice(15, 30)),
    ]
    expect(
      recommendPracticeMode({
        subject,
        history: after2Rounds,
        dueItems: bigDue,
        reviewLimit: 15,
        now,
      }),
    ).toBe('review')

    // 複習達 3 輪（45 題）後，今日複習迫切度衰減，自然轉推薦隨手練
    const after3Rounds = [
      ...after2Rounds,
      makeHistory('2026-10-10T12:00:00', 'review', halfSeen.slice(30, 45)),
    ]
    expect(
      recommendPracticeMode({
        subject,
        history: after3Rounds,
        dueItems: bigDue,
        reviewLimit: 15,
        now,
      }),
    ).toBe('practice')
  })

  it('題庫絕大多數沒看過且只剩少數 3/7/14 天回顧題時，不硬綁在錯題複習', () => {
    const fewSeen = subject.questions.slice(0, 15).map((q) => q.id)
    const rec = recommendPracticeMode({
      subject,
      history: [makeHistory('2026-10-01T10:00:00', 'practice', fewSeen)],
      dueItems: [itemWithStreak(2), itemWithStreak(3), itemWithStreak(2)],
      reviewLimit: 15,
      now,
    })
    expect(rec).toBe('practice')
  })

  it('剛做完低正確率的模擬測驗產生新錯題時，強烈推薦錯題複習', () => {
    const seen = subject.questions.slice(0, 50).map((q) => q.id)
    const rec = recommendPracticeMode({
      subject,
      history: [makeHistory('2026-10-10T13:00:00', 'standard', seen, 18)],
      dueItems: Array.from({ length: 20 }, () => itemWithStreak(0)),
      reviewLimit: 15,
      now,
    })
    expect(rec).toBe('review')
  })
})
