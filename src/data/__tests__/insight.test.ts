import { analyzeSubject, collectGates, pickWithMemory } from '@/data/insight'
import { subjects } from '@/data/subjects'
import type { HistoryRecord } from '@/types'

const ids = subjects.accounting.questions.map((q) => q.id)

const record = (
  date: string,
  answers: [string, boolean, number?][],
  flowMode = 'standard',
) =>
  ({
    id: `${flowMode}-${date}`,
    subject: {
      id: 'accounting',
      name: '會計',
      baseQuestionType: 'single_choice',
    },
    recordType: 'standard',
    flowMode,
    date: new Date(date),
    duration: 0,
    results: {
      questionResults: answers.map(([id, correct, answer]) => ({
        questionId: id,
        userAnswer: answer ?? 0,
        correctAnswer: 0,
        isCorrect: correct,
        isUnanswered: false,
      })),
    },
  }) as unknown as HistoryRecord

// 第 from 題起 n 題，答對率約 rate
const batch = (from: number, n: number, rate: number): [string, boolean][] =>
  ids.slice(from, from + n).map((id, i) => [id, i < n * rate])

describe('collectGates', () => {
  it('作答滿 30 題、2 天以上才達到門檻', () => {
    const oneDay = [record('2026-12-01T10:00', batch(0, 40, 1))]
    expect(collectGates(oneDay).get('accounting')).toMatchObject({
      answered: 40,
      days: 1,
      unlocked: false,
    })
    const twoDays = [...oneDay, record('2026-12-02T10:00', batch(40, 5, 1))]
    expect(collectGates(twoDays).get('accounting')?.unlocked).toBe(true)
  })
})

describe('analyzeSubject', () => {
  const now = new Date('2026-12-10T20:00')

  it('正確率走勢不算錯題複習', () => {
    const history = [
      record('2026-12-01T10:00', batch(0, 50, 0.5)),
      record('2026-12-05T10:00', batch(50, 50, 0.8)),
      // 錯題複習全錯，不應該拉低走勢
      record('2026-12-06T10:00', batch(0, 30, 0), 'review'),
    ]
    const insight = analyzeSubject(history, 'accounting', now)!
    expect(insight.accuracy).toEqual({ recent: 80, previous: 50 })
    expect(insight.headlines.map((h) => h.kind)).toContain('improving')
    expect(insight.headlines.map((h) => h.kind)).not.toContain('dropping')
  })

  it('答得很準時不會只說「剛開始」', () => {
    const history = [
      record('2026-12-01T10:00', batch(0, 40, 1)),
      record('2026-12-02T10:00', batch(40, 20, 1)),
    ]
    const insight = analyzeSubject(history, 'accounting', now)!
    expect(insight.headlines[0].kind).toBe('accurate')
    // 保底永遠在最後
    expect(insight.headlines[insight.headlines.length - 1].kind).toMatch(
      /^fallback/,
    )
  })

  it('隔很久回來會先打招呼', () => {
    const history = [
      record('2026-10-01T10:00', batch(0, 40, 0.6)),
      record('2026-12-09T10:00', batch(40, 10, 0.6)),
    ]
    const kinds = analyzeSubject(history, 'accounting', now)!.headlines.map(
      (h) => h.kind,
    )
    expect(kinds[0]).toBe('returned')
  })

  it('還沒做完時，待加強建議隨手練', () => {
    const history = [
      record('2026-12-01T10:00', batch(0, 20, 0.7)),
      record('2026-12-02T10:00', batch(20, 15, 0.7)),
    ]
    const weak = analyzeSubject(history, 'accounting', now)!.weaknesses
    expect(weak.find((w) => w.kind === 'not-covered')).toMatchObject({
      action: 'practice',
      actionLabel: '開始隨手練',
    })
  })

  it('題目地圖：還沒做過、還不熟、快記住了、記住了', () => {
    const [a, b, c, d] = ids
    const history = [
      record('2026-12-01T10:00', [
        [a, true],
        [b, false],
        [c, true],
      ]),
      record('2026-12-02T10:00', [
        [a, true],
        [b, true],
        [c, false],
      ]),
    ]
    const map = analyzeSubject(history, 'accounting', now)!.map
    const cell = (id: string) => map.find((m) => m.question.id === id)!
    expect(cell(a)).toMatchObject({ status: 3, attempts: 2, correct: 2 })
    expect(cell(b)).toMatchObject({ status: 2, attempts: 2, correct: 1 })
    expect(cell(c).status).toBe(1)
    expect(cell(d)).toMatchObject({ status: 0, attempts: 0 })
    expect(map).toHaveLength(subjects.accounting.questions.length)
  })

  it('PVQC 單字地圖的「全部」：都記住才算記住了，有一種最近答錯算還不熟（沒報考 Spelling 是 5 種）', () => {
    const words = subjects.pvqc_ai.questions.map((q) => q.id)
    const modes = [
      'pvqc_read',
      'pvqc_listen_chinese',
      'pvqc_listen_english',
      'pvqc_pronunciation',
      'pvqc_read_listen',
    ]
    const pvqc = (date: string, answers: [string, string, boolean][]) =>
      ({
        id: `pvqc-${date}`,
        subject: {
          id: 'pvqc_ai',
          name: 'PVQC AI',
          baseQuestionType: 'vocabulary',
        },
        recordType: 'pvqc',
        flowMode: 'practice',
        date: new Date(date),
        duration: 0,
        results: {
          stageResults: modes.map((mode) => ({
            stageId: mode,
            mode,
            questionResults: answers
              .filter(([m]) => m === mode)
              .map(([, id, correct]) => ({
                questionId: id,
                userAnswer: 0,
                correctAnswer: 0,
                isCorrect: correct,
                isUnanswered: false,
              })),
          })),
        },
      }) as unknown as HistoryRecord
    const [all, some, none, once] = words
    // all：5 種都在兩天答對；some：只有讀記住了；none：讀最近答錯；once：只答對過一次
    const day = (date: string) =>
      pvqc(date, [
        ...modes.map((m): [string, string, boolean] => [m, all, true]),
        ['pvqc_read', some, true],
        ['pvqc_read', none, false],
      ])
    const history = [
      day('2026-12-01T10:00'),
      day('2026-12-02T10:00'),
      pvqc('2026-12-03T10:00', [['pvqc_listen_english', once, true]]),
    ]
    const insight = analyzeSubject(history, 'pvqc_ai', now, {})!
    expect(insight.modes).toEqual(modes)
    const cell = (id: string) => insight.map.find((m) => m.question.id === id)!
    expect(cell(all)).toMatchObject({ status: 3, attempts: 10 })
    expect(cell(some).status).toBe(2)
    expect(cell(some).byMode.pvqc_read?.status).toBe(3)
    expect(cell(some).byMode.pvqc_listen_english).toBeUndefined()
    expect(cell(some).masteredModes).toBeGreaterThan(0)
    expect(cell(all).masteredModes).toBe(modes.length)
    expect(cell(none).status).toBe(1)
    // 沒答錯過的字不會變成橘色
    expect(cell(once).status).toBe(2)
    expect(cell(words[4]).status).toBe(0)
  })

  it('最常卡住的題目：作答 2 次以上、還沒記住，寫出答錯的模式', () => {
    const [same, once, single, mastered] = ids
    const q = (id: string) =>
      subjects.accounting.questions.find((x) => x.id === id) as {
        options: string[]
        correctIndex: number
      }
    const wrongOf = (id: string) => (q(id).correctIndex + 1) % 4
    const history = [1, 2, 3].map((day) =>
      record(`2026-12-0${day}T10:00`, [
        ...batch(10, 30, 1),
        [same, false, wrongOf(same)],
        ...(day === 1
          ? ([
              [single, false, wrongOf(single)],
              [mastered, false, wrongOf(mastered)],
            ] as [string, boolean, number][])
          : ([
              [once, day === 2, wrongOf(once)],
              [mastered, true],
            ] as [string, boolean, number?][])),
      ]),
    )
    const stuck = analyzeSubject(history, 'accounting', now)!.stuck
    expect(stuck.map((s) => s.question.id)).toEqual([same, once])
    expect(stuck[0]).toMatchObject({
      wrong: 3,
      attempts: 3,
      pattern: `3 次皆誤選「${q(same).options[wrongOf(same)]}」`,
      answer: q(same).options[wrongOf(same)],
      correct: q(same).options[q(same).correctIndex],
    })
    expect(stuck[1]).toMatchObject({
      pattern: `誤選「${q(once).options[wrongOf(once)]}」`,
      correct: q(once).options[q(once).correctIndex],
    })
  })

  it('最近幾次的正確率與越練越熟', () => {
    const [comeback] = ids
    const history = [
      record('2026-12-01T10:00', [...batch(10, 10, 0.5), [comeback, false]]),
      // 只答 3 題的紀錄不畫進走勢；錯題複習也不算
      record('2026-12-01T12:00', batch(20, 3, 1)),
      record('2026-12-02T10:00', [...batch(30, 10, 1), [comeback, true]]),
      record('2026-12-03T10:00', [[comeback, true]], 'review'),
      record('2026-12-03T11:00', batch(40, 20, 0.8)),
    ]
    const insight = analyzeSubject(history, 'accounting', now)!
    expect(insight.sessions).toEqual([45, 100, 80])
    // comeback 答錯過、後來在兩天答對 → 記住了
    expect(insight.improved).toBe(1)
  })

  it('強項、待加強要正確率本身夠高／夠低才顯示', () => {
    const bank = subjects.ail_certification_exam.questions
    const tf = bank.filter((q) => q.type === 'multiple_choice').map((q) => q.id)
    const sc = bank.filter((q) => q.type === 'single_choice').map((q) => q.id)
    const ail = (date: string, answers: [string, boolean][]) =>
      ({
        ...record(date, answers),
        subject: {
          id: 'ail_certification_exam',
          name: 'AIL',
          baseQuestionType: 'single_choice',
        },
      }) as HistoryRecord
    const run = (tfRate: number, scRate: number) => {
      const answers = (from: number): [string, boolean][] => [
        ...tf
          .slice(from, from + 20)
          .map((id, i): [string, boolean] => [id, i < 20 * tfRate]),
        ...sc
          .slice(from, from + 20)
          .map((id, i): [string, boolean] => [id, i < 20 * scRate]),
      ]
      const insight = analyzeSubject(
        [
          ail('2026-12-01T10:00', answers(0)),
          ail('2026-12-02T10:00', answers(20)),
        ],
        'ail_certification_exam',
        now,
      )!
      return {
        strong: insight.strengths.some((l) => l.kind === 'strong-group'),
        weak: insight.weaknesses.some((l) => l.kind === 'weak-group'),
      }
    }
    // 50% 比 20% 高很多，但 50% 不算強項；20% 才算待加強
    expect(run(0.5, 0.2)).toEqual({ strong: false, weak: true })
    // 85% 比 100% 低，但 85% 不算待加強；100% 算強項
    expect(run(1, 0.85)).toEqual({ strong: true, weak: false })
  })

  it('只在測驗答對過的題目是學習中，不是待加強或已掌握', () => {
    const insight = analyzeSubject(
      [
        record('2027-01-01T10:00', batch(0, 2, 0.5)),
        record('2027-01-02T10:00', batch(0, 2, 0.5)),
      ],
      'accounting',
      new Date('2027-01-03T10:00'),
    )!
    expect(insight.map.slice(0, 3).map((c) => c.status)).toEqual([2, 1, 0])
  })

  it('沒作答過的題庫回傳 null', () => {
    expect(analyzeSubject([], 'accounting', now)).toBeNull()
  })
})

describe('pickWithMemory', () => {
  const lines = [
    { kind: 'improving' },
    { kind: 'stuck' },
    { kind: 'fallback-start' },
  ]

  it('同一天維持同一個', () => {
    const memory = { kind: 'stuck', day: '2026-12-10', times: 1 }
    expect(pickWithMemory(lines, memory, '2026-12-10').picked?.kind).toBe(
      'stuck',
    )
  })

  it('連續 3 天同一種就換下一個，隔天再換回來', () => {
    let memory = { kind: 'improving', day: '2026-12-09', times: 3 }
    const next = pickWithMemory(lines, memory, '2026-12-10')
    expect(next.picked?.kind).toBe('stuck')
    memory = next.memory!
    expect(pickWithMemory(lines, memory, '2026-12-11').picked?.kind).toBe(
      'improving',
    )
  })

  it('只剩保底時照舊顯示', () => {
    const memory = { kind: 'improving', day: '2026-12-09', times: 5 }
    const only = [{ kind: 'improving' }, { kind: 'fallback-start' }]
    expect(pickWithMemory(only, memory, '2026-12-10').picked?.kind).toBe(
      'improving',
    )
  })
})
