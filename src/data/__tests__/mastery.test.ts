import {
  collectMastery,
  computeMasteryGain,
  masteredQuestions,
  masteryPercent,
} from '@/data/mastery'
import { subjects } from '@/data/subjects'
import type { HistoryRecord } from '@/types'

const accounting = subjects.accounting.questions.map((q) => q.id)
const words = subjects.pvqc_ai.questions.map((q) => q.id)

type Answer = { id: string; correct: boolean; unanswered?: boolean }

const result = ({ id, correct, unanswered }: Answer) => ({
  questionId: id,
  userAnswer: unanswered ? undefined : 0,
  correctAnswer: 0,
  isCorrect: correct,
  isUnanswered: !!unanswered,
})

const standard = (subjectId: string, date: string, answers: Answer[]) =>
  ({
    id: `${subjectId}-${date}`,
    subject: {
      id: subjectId,
      name: subjectId,
      baseQuestionType: 'single_choice',
    },
    recordType: 'standard',
    flowMode: 'standard',
    date: new Date(date),
    duration: 0,
    results: { questionResults: answers.map(result) },
  }) as unknown as HistoryRecord

const pvqc = (date: string, stages: Record<string, Answer[]>) =>
  ({
    id: `pvqc-${date}`,
    subject: { id: 'pvqc_ai', name: 'PVQC AI', baseQuestionType: 'vocabulary' },
    recordType: 'pvqc',
    flowMode: 'pvqc_custom',
    date: new Date(date),
    duration: 0,
    results: {
      stageResults: Object.entries(stages).map(([mode, answers]) => ({
        stageId: mode,
        mode,
        questionResults: answers.map(result),
      })),
    },
  }) as unknown as HistoryRecord

describe('collectMastery', () => {
  const [q1, q2, q3] = accounting

  it('在兩個不同的日子答對才算掌握，再答錯就掉回來；沒作答不算', () => {
    const history = [
      standard('accounting', '2026-10-01', [
        { id: q1, correct: true },
        { id: q2, correct: true },
        { id: q3, correct: true },
      ]),
      standard('accounting', '2026-10-02', [
        { id: q1, correct: true },
        { id: q2, correct: true },
        { id: q3, correct: false, unanswered: true },
      ]),
      standard('accounting', '2026-10-03', [{ id: q2, correct: false }]),
    ]
    const m = collectMastery(history).get('accounting')!
    expect(m.mastered).toBe(1)
    expect(m.total).toBe(accounting.length)
    expect(masteryPercent(m)).toBe(Math.floor(1000 / accounting.length) / 10)
  })

  it('同一天答對兩次不算掌握，隔天再答對才算', () => {
    const history = [
      standard('accounting', '2026-10-01T20:00', [{ id: q1, correct: true }]),
      standard('accounting', '2026-10-01T20:30', [{ id: q1, correct: true }]),
    ]
    expect(collectMastery(history).get('accounting')!.mastered).toBe(0)
    history.push(
      standard('accounting', '2026-10-02T12:00', [{ id: q1, correct: true }]),
    )
    expect(collectMastery(history).get('accounting')!.mastered).toBe(1)
  })

  it('沒作答過的題庫不列出', () => {
    const history = [
      standard('accounting', '2026-10-01', [
        { id: q1, correct: false, unanswered: true },
      ]),
    ]
    expect(collectMastery(history).has('accounting')).toBe(false)
    expect(collectMastery(history).has('information_security')).toBe(false)
  })

  it('舊 AIL 科目換算成目前題號', () => {
    const history = ['2026-10-01', '2026-10-02'].map((date) =>
      standard('ail_certification_exam_multiple_choice', date, [
        { id: '1', correct: true },
      ]),
    )
    expect(
      collectMastery(history).get('ail_certification_exam')?.mastered,
    ).toBe(1)
  })

  it('PVQC 依作答方式分開算，總數是字數 × 6', () => {
    const [w1] = words
    const history = [
      pvqc('2026-10-01', {
        pvqc_write: [{ id: w1, correct: true }],
        pvqc_read: [{ id: w1, correct: true }],
      }),
      pvqc('2026-10-02', { pvqc_write: [{ id: w1, correct: true }] }),
    ]
    // 練過「寫」、沒手動設定：自動算進去
    const m = collectMastery(history, {}).get('pvqc_ai')!
    expect(m.total).toBe(words.length * 6)
    expect(m.mastered).toBe(1)
    const byMode = Object.fromEntries(m.modes.map((x) => [x.mode, x]))
    expect(byMode.pvqc_write).toMatchObject({ mastered: 1, practiced: true })
    expect(byMode.pvqc_read).toMatchObject({ mastered: 0, practiced: true })
    expect(byMode.pvqc_listen_english.practiced).toBe(false)
  })

  it('沒練過「寫」也沒報考 Spelling：總數是字數 × 5；手動設定優先', () => {
    const [w1] = words
    const read = [
      pvqc('2026-10-01', { pvqc_read: [{ id: w1, correct: true }] }),
    ]
    const noWrite = collectMastery(read, {}).get('pvqc_ai')!
    expect(noWrite.total).toBe(words.length * 5)
    expect(noWrite.modes.map((m) => m.mode)).not.toContain('pvqc_write')
    // 手動打開：沒練過也算 6 種
    expect(collectMastery(read, { pvqc_ai: true }).get('pvqc_ai')!.total).toBe(
      words.length * 6,
    )
    // 練過「寫」但手動關掉：照手動的，不算
    const wrote = [
      pvqc('2026-10-01', { pvqc_write: [{ id: w1, correct: true }] }),
      pvqc('2026-10-02', { pvqc_write: [{ id: w1, correct: true }] }),
    ]
    const off = collectMastery(wrote, { pvqc_ai: false }).get('pvqc_ai')!
    expect(off).toMatchObject({ total: words.length * 5, mastered: 0 })
  })

  it('百分比無條件捨去，0–1% 與 99–100% 取到小數一位', () => {
    const percent = (mastered: number, total: number) =>
      masteryPercent({ mastered, total, modes: [] })
    expect(percent(0, 0)).toBe(0)
    expect(percent(0, 200)).toBe(0)
    expect(percent(1, 1362)).toBe(0) // 0.07% → 0%
    expect(percent(6, 1362)).toBe(0.4)
    expect(percent(3, 200)).toBe(1)
    expect(percent(57, 200)).toBe(28)
    expect(percent(199, 200)).toBe(99.5)
    expect(percent(1361, 1362)).toBe(99.9)
    expect(percent(200, 200)).toBe(100)
  })
})

describe('masteredQuestions', () => {
  it('依科目與作答方式列出已掌握的題號', () => {
    const [q1, q2] = accounting
    const history = [
      standard('accounting', '2026-10-01T20:00', [
        { id: q1, correct: true },
        { id: q2, correct: true },
      ]),
      standard('accounting', '2026-10-02T20:00', [
        { id: q1, correct: true },
        { id: q2, correct: false },
      ]),
      pvqc('2026-10-01T20:00', {
        pvqc_write: [{ id: words[0], correct: true }],
      }),
      pvqc('2026-10-02T20:00', {
        pvqc_write: [{ id: words[0], correct: true }],
      }),
    ]
    const mastered = masteredQuestions(history)
    expect([...mastered.get('accounting/standard')!]).toEqual([q1])
    expect([...mastered.get('pvqc_ai/pvqc_write')!]).toEqual([words[0]])
    expect(mastered.get('pvqc_ai/pvqc_read')).toBeUndefined()
  })
})

describe('computeMasteryGain', () => {
  const [q1, q2] = accounting

  it('隔天答對使掌握數上升時回傳前後掌握度與增量', () => {
    const before = [
      standard('accounting', '2026-10-01T10:00', [
        { id: q1, correct: true },
        { id: q2, correct: true },
      ]),
    ]
    const pending = standard('accounting', '2026-10-02T10:00', [
      { id: q1, correct: true },
      { id: q2, correct: true },
    ])
    const gain = computeMasteryGain(before, pending)
    expect(gain).not.toBeNull()
    expect(gain!.before.mastered).toBe(0)
    expect(gain!.after.mastered).toBe(2)
    expect(gain!.gained).toBe(2)
    expect(gain!.afterRatio).toBeGreaterThan(gain!.beforeRatio)
    expect(gain!.isVocabulary).toBe(false)
    expect(gain!.reachedComplete).toBe(false)
  })

  it('同一天重複答對沒有新增掌握度時回傳 null', () => {
    const before = [
      standard('accounting', '2026-10-01T10:00', [{ id: q1, correct: true }]),
    ]
    const pending = standard('accounting', '2026-10-01T14:00', [
      { id: q1, correct: true },
    ])
    expect(computeMasteryGain(before, pending)).toBeNull()
  })

  it('掌握數持平或下降時回傳 null', () => {
    const before = [
      standard('accounting', '2026-10-01T10:00', [{ id: q1, correct: true }]),
      standard('accounting', '2026-10-02T10:00', [{ id: q1, correct: true }]),
    ]
    const pending = standard('accounting', '2026-10-03T10:00', [
      { id: q1, correct: false },
    ])
    expect(computeMasteryGain(before, pending)).toBeNull()
  })

  it('單字題庫標記為 isVocabulary 且正確計算增量', () => {
    const [w1] = words
    const before = [
      pvqc('2026-10-01T10:00', { pvqc_read: [{ id: w1, correct: true }] }),
    ]
    const pending = pvqc('2026-10-02T10:00', {
      pvqc_read: [{ id: w1, correct: true }],
    })
    const gain = computeMasteryGain(before, pending, {})
    expect(gain).not.toBeNull()
    expect(gain!.gained).toBe(1)
    expect(gain!.isVocabulary).toBe(true)
    expect(gain!.tier).toBe('small')
  })

  it('跨越整十大節點時回傳 milestone 與對應百分比，達 100% 時回傳 complete', () => {
    // 讓 accounting 從 <10% 跨越到 >=10%
    const tenPctCount = Math.ceil(accounting.length * 0.1)
    const almostTen = tenPctCount - 1
    const day1 = accounting.slice(0, tenPctCount).map((id) => ({
      id,
      correct: true,
    }))
    const day2 = accounting.slice(0, almostTen).map((id) => ({
      id,
      correct: true,
    }))
    const before = [
      standard('accounting', '2026-10-01T10:00', day1),
      standard('accounting', '2026-10-02T10:00', day2),
    ]
    const pendingMilestone = standard('accounting', '2026-10-03T10:00', [
      { id: accounting[almostTen], correct: true },
    ])
    const milestoneGain = computeMasteryGain(before, pendingMilestone)
    expect(milestoneGain?.tier).toBe('milestone')
    expect(milestoneGain?.milestonePercent).toBe(10)

    // 達成 100%
    const allDay1 = accounting.map((id) => ({ id, correct: true }))
    const almostAllDay2 = accounting.slice(0, -1).map((id) => ({
      id,
      correct: true,
    }))
    const beforeComplete = [
      standard('accounting', '2026-10-01T10:00', allDay1),
      standard('accounting', '2026-10-02T10:00', almostAllDay2),
    ]
    const pendingComplete = standard('accounting', '2026-10-03T10:00', [
      { id: accounting[accounting.length - 1], correct: true },
    ])
    const completeGain = computeMasteryGain(beforeComplete, pendingComplete)
    expect(completeGain?.tier).toBe('complete')
    expect(completeGain?.milestonePercent).toBe(100)
    expect(completeGain?.reachedComplete).toBe(true)
  })
})
