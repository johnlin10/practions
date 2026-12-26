import { collectMastery, computeMasteryGain } from '@/data/mastery'
import { setCustomSubjects } from '@/data/subjects'
import {
  EASIER,
  NEW_WORD,
  answerWord,
  buildPuzzle,
  buildWordRecord,
  chooseWords,
  collectWordStates,
  countStages,
  familiarityOf,
  isEased,
  isWordDue,
  meetWord,
  moveTile,
  planWords,
  splitWord,
  type WordState,
} from '@/data/wordPractice'
import {
  collectWrongQuestions,
  reviewSummary,
  wordResultsOf,
} from '@/data/wrongQuestions'
import type { HistoryRecord, WordKind, WordResult } from '@/types'
import type { VocabularyQuestion } from '@/types/questions'
import type { SubjectConfig } from '@/types/quiz-flows'

const words: VocabularyQuestion[] = Array.from({ length: 20 }, (_, i) => ({
  type: 'vocabulary',
  id: String(i + 1),
  english: `word${String.fromCharCode(97 + i)}`,
  chinese: `單字${i + 1}`,
}))
const subject = {
  id: 'cb_abcdefghijkl',
  name: '測試單字',
  baseQuestionType: 'vocabulary',
  flowConfig: { stages: [] },
  quizOpen: true,
  questions: words,
} as unknown as SubjectConfig

const day = (n: number, hour = 12): Date => new Date(2026, 0, 1 + n, hour)
const at = (patch: Partial<WordState>): WordState => ({ ...NEW_WORD, ...patch })
const run = (
  state: WordState,
  ...answers: [WordKind, boolean, boolean?][]
): number[] => {
  const end = answers.reduce(
    (s, [kind, isCorrect, hinted], i) =>
      answerWord(s, { kind, isCorrect, hinted }, day(20 + i)),
    state,
  )
  return [end.stage, end.count, end.miss]
}

describe('answerWord', () => {
  it('答對 2 次進入下一階段；認得的單字這一輪答對就進入重組', () => {
    const known = meetWord(NEW_WORD, true, day(0))
    expect(run(known, ['read', true])).toEqual([2, 0, 0])
    expect(run(known, ['read', false])).toEqual([1, 0, 1])
    expect(
      run(meetWord(NEW_WORD, false, day(0)), ['read', true], ['recall', true]),
    ).toEqual([2, 0, 0])
  })

  it('連續兩輪答錯才換成較簡單的題目，中間答對就重新計算', () => {
    const build = at({ stage: 2, count: 1 })
    expect(run(build, ['build', false])).toEqual([2, 1, 1])
    expect(run(build, ['build', false], ['build', false])).toEqual([2, 0, 0])
    expect(run(build, ['build', false], ['build', true])).toEqual([3, 0, 0])
    expect(run(at({ stage: 2 }), ['fill', false], ['fill', false])).toEqual([
      1, 0, 0,
    ])
    expect(
      run(at({ stage: 3, count: 1 }), ['dict', false], ['spell', false]),
    ).toEqual([2, 1, 0])
    expect(run(at({ stage: 4 }), ['spell', false], ['spell', false])).toEqual([
      2, 1, 0,
    ])

    const first = answerWord(build, { kind: 'build', isCorrect: false }, day(1))
    const second = answerWord(
      first,
      { kind: 'build', isCorrect: false },
      day(2),
    )
    expect([isEased(build, first), isEased(first, second)]).toEqual([
      false,
      true,
    ])
  })

  it('使用提示、比目前階段簡單的題型不計入答對次數', () => {
    const build = at({ stage: 2, count: 1 })
    expect(run(build, ['build', true, true])).toEqual([2, 1, 0])
    expect(run(build, ['read', true])).toEqual([2, 1, 0])
  })

  it('拼寫要在不同日子答對 2 次才算已掌握，之後 3、7、14 天再次確認', () => {
    const spell = { kind: 'spell', isCorrect: true } as const
    let state = answerWord(at({ stage: 3 }), spell, day(0, 21))
    expect(isWordDue(state, day(0, 22))).toBe(false)
    expect(answerWord(state, spell, day(0, 22)).stage).toBe(3)
    expect(isWordDue(state, day(1))).toBe(true)
    state = answerWord(state, spell, day(1))
    expect([state.stage, state.count]).toEqual([4, 0])
    let today = 1
    for (const gap of [3, 7, 14, 14]) {
      expect(isWordDue(state, day(today + gap - 1))).toBe(false)
      expect(isWordDue(state, day(today + gap))).toBe(true)
      state = answerWord(state, spell, day((today += gap)))
    }
  })
})

describe('planWords', () => {
  it('每輪不超過設定的單字數，每個單字只考一次，最後全部掌握', () => {
    for (const [limit, newLimit, errorRate] of [
      [5, 3, 0],
      [10, 5, 0.2],
      [15, 5, 0.2],
    ]) {
      const history: HistoryRecord[] = []
      let round = 0
      for (; round < 300; round++) {
        const now = day(round)
        const states = collectWordStates(history, subject.id)
        if (countStages(words, states)[4] === words.length) break
        const chosen = chooseWords(words, states, { limit, newLimit }, now)
        const steps = planWords(chosen, states)
        const tests = steps.filter((s) => !/card|match|hear/.test(s.kind))
        const ids = tests.map((s) => s.words[0].id)
        expect(new Set(ids).size).toBe(ids.length)
        expect(ids.length).toBeLessThanOrEqual(limit)
        expect(chosen.fresh.length).toBeLessThanOrEqual(newLimit)
        if (!tests.length) continue
        const cards = new Set(
          steps.filter((s) => s.kind === 'card').map((s) => s.words[0].id),
        )
        const results = tests.map((step): WordResult => {
          const [{ id, english, chinese }] = step.words
          return {
            questionId: id,
            english,
            chinese,
            kind: step.kind as WordKind,
            isCorrect: Math.random() >= errorRate,
            ...(cards.has(id) && { card: 'new' }),
          }
        })
        history.push(buildWordRecord(subject, results, now, now))
      }
      expect(round).toBeLessThan(300)
    }
  })

  it('最多新單字設為 0 時只複習；配對的英文與中文都不重複', () => {
    const none = chooseWords(words, new Map(), { limit: 10, newLimit: 0 })
    expect(planWords(none, new Map())).toEqual([])
    const same = words.slice(0, 5).map((w) => ({ ...w, chinese: '一樣' }))
    const steps = planWords({ review: [], fresh: same }, new Map())
    expect(steps.some((s) => s.kind === 'match')).toBe(false)
  })

  it('再練一次的題型都比較簡單或同一階段', () => {
    expect(EASIER.spell).toBe('build')
    expect(EASIER.build).toBe('fill')
  })
})

describe('buildPuzzle', () => {
  const texts = (english: string) => splitWord(english).map((t) => t.text)

  it('拆出的方塊合起來是原本的單字，數量適中', () => {
    for (const english of [
      'a',
      'aa',
      'AI',
      "don't",
      'fare',
      'reservation',
      'strengths',
      'itinerary',
      'internationalization',
      'check-in counter',
      'artificial intelligence and machine learning',
      'rhythm and blues',
      '3D printing',
      'café',
      'New York City',
    ]) {
      for (const kind of ['fill', 'build'] as const) {
        const { tiles, gaps, choices } = buildPuzzle(english, kind)
        expect(tiles.map((t) => t.text).join('')).toBe(english)
        expect(gaps.length).toBeGreaterThan(0)
        expect(gaps.length).toBeLessThanOrEqual(12)
        const left = [...choices]
        for (const i of gaps) {
          expect(left).toContain(tiles[i].text)
          left.splice(left.indexOf(tiles[i].text), 1)
        }
      }
    }
    expect(texts("don't")).toEqual(['d', 'o', 'n', "'", 't'])
    expect(texts('reservation').length).toBeLessThan(6)
  })
})

describe('單字練習紀錄', () => {
  beforeAll(() => setCustomSubjects({ [subject.id]: subject }))
  afterAll(() => setCustomSubjects({}))

  const result = (id: number, patch: Partial<WordResult> = {}): WordResult => ({
    questionId: String(id),
    english: words[id - 1].english,
    chinese: words[id - 1].chinese,
    kind: 'read',
    isCorrect: true,
    ...patch,
  })

  const quiz = (answers: Record<string, boolean>, now: Date): HistoryRecord =>
    ({
      id: `quiz${now.getTime()}`,
      subject,
      flowMode: 'custom',
      date: now,
      results: {
        questionResults: Object.entries(answers).map(
          ([questionId, isCorrect]) => ({
            questionId,
            isCorrect,
            userAnswer: 'x',
          }),
        ),
      },
    }) as unknown as HistoryRecord

  it('測驗答錯的單字優先出題，不改變階段，也不列入錯題', () => {
    const spell = { kind: 'spell', isCorrect: true } as const
    const learn = [0, 1, 2, 3, 4, 5].map((n) =>
      buildWordRecord(
        subject,
        [1, 2].map((id) =>
          result(id, { kind: n < 2 ? 'read' : n < 4 ? 'build' : 'spell' }),
        ),
        day(n),
        day(n),
      ),
    )
    const history = [
      ...learn,
      quiz({ 1: true, 2: false, 3: true, 9: false }, day(6)),
    ]
    const states = collectWordStates(history, subject.id)
    expect(countStages(words, states)).toEqual([18, 0, 0, 0, 2])
    expect(collectWrongQuestions(history)).toEqual([])

    const pick = (map: typeof states) => {
      const { review, fresh } = chooseWords(
        words,
        map,
        { limit: 5, newLimit: 2 },
        day(6, 13),
      )
      return [review, fresh].map((list) => list.map((word) => word.id))
    }
    // 已掌握的 2 還沒到期也出現；沒學過的 9 排在新單字最前面
    expect(pick(states)).toEqual([['2'], ['9', '3']])

    // 提前答對：確認過就恢復原本的安排；答錯回到拼寫；使用提示還要再確認
    const mastered = states.get('2')!
    const checked = answerWord(mastered, spell, day(6, 13))
    expect(checked).toMatchObject({
      stage: 4,
      gap: mastered.gap,
      day: mastered.day,
    })
    expect(isWordDue(checked, day(6, 14))).toBe(false)
    expect(
      answerWord(mastered, { ...spell, isCorrect: false }, day(6, 13)).stage,
    ).toBe(3)
    expect(
      answerWord(mastered, { ...spell, hinted: true }, day(6, 13)).missed,
    ).toBe(true)

    // 同一天拼寫第二次，不會因為測驗答錯就提前掌握
    const once = answerWord(at({ stage: 3 }), spell, day(0))
    const early = { ...once, missed: true }
    expect(isWordDue(early, day(0, 13))).toBe(true)
    expect(answerWord(early, spell, day(0, 13)).stage).toBe(3)

    // 之後的測驗答對，不再優先
    const later = [...history, quiz({ 2: true, 9: true }, day(6, 13))]
    expect(pick(collectWordStates(later, subject.id))).toEqual([[], ['3', '4']])
  })

  it('不會影響錯題，結算與掌握度以單字計算，格式不對的項目略過', () => {
    const record = JSON.parse(
      JSON.stringify(
        buildWordRecord(
          subject,
          [
            result(1, { card: 'known' }),
            result(2, { isCorrect: false, retryCorrect: true }),
            result(3, { isCorrect: false }),
          ],
          day(0),
          day(0),
        ),
      ),
    ) as HistoryRecord
    expect(collectWrongQuestions([record])).toEqual([])
    expect(reviewSummary(record)).toEqual({
      first: 1,
      retry: 1,
      remaining: 1,
      total: 3,
    })
    expect(countStages(words, collectWordStates([record], subject.id))).toEqual(
      [17, 2, 1, 0, 0],
    )
    expect(collectMastery([record]).get(subject.id)).toMatchObject({
      mastered: 0,
      total: 20,
    })
    expect(computeMasteryGain([], record)).toBeNull()

    record.results.words!.push(null as never, { kind: 'x' } as never)
    expect(wordResultsOf(record)).toHaveLength(3)
  })
})

describe('moveTile', () => {
  const _ = null
  it('重組：拖到其他字母上會插入，其餘依序讓位', () => {
    expect(moveTile([0, 1, 2, 3], 3, 1, true)).toEqual([0, 3, 1, 2])
    expect(moveTile([0, 1, 2, 3], 0, 2, true)).toEqual([1, 2, 0, 3])
  })
  it('拖到空格：直接放過去，其他字母不動', () => {
    expect(moveTile([0, 1, _, _], 0, 3, true)).toEqual([_, 1, _, 0])
    expect(moveTile([0, _, _], 5, 2, true)).toEqual([0, _, 5])
  })
  it('從下方插入：往最近的空格擠，不會弄丟字母', () => {
    expect(moveTile([0, 1, _, 2], 5, 0, true)).toEqual([5, 0, 1, 2])
    expect(moveTile([_, 1, 2], 5, 2, true)).toEqual([1, 2, 5])
  })
  it('填空：互換或取代，不移動其他格', () => {
    expect(moveTile([0, 1, 2], 0, 2, false)).toEqual([2, 1, 0])
    expect(moveTile([0, 1, _], 5, 0, false)).toEqual([5, 1, _])
  })
  it('拖回原位不變', () => {
    expect(moveTile([0, 1, 2], 1, 1, true)).toEqual([0, 1, 2])
  })
})

describe('familiarityOf', () => {
  type Answer = [WordKind, day: number, patch?: Partial<WordResult>]
  const X = { isCorrect: false }
  const retried = { isCorrect: false, retryCorrect: true }
  const stateAfter = (answers: Answer[], quiz: HistoryRecord[] = []) =>
    collectWordStates(
      [
        ...answers.map(([kind, d, patch], i) => {
          const date = day(d, 12 + i * 0.1)
          const word: WordResult = {
            questionId: '1',
            english: 'worda',
            chinese: '單字1',
            kind,
            isCorrect: true,
            ...patch,
          }
          return buildWordRecord(subject, [word], date, date)
        }),
        ...quiz,
      ],
      subject.id,
    ).get('1')!
  // 目前階段的熟練度，最後一次作答當天看
  const level = (
    answers: Answer[],
    now = answers[answers.length - 1][1],
    quiz?: HistoryRecord[],
  ): number => {
    const state = stateAfter(answers, quiz)
    return familiarityOf(state, day(now, 13.5))[state.stage - 1]
  }
  const clean: Answer[] = [
    ['read', 0],
    ['recall', 0],
    ['fill', 0],
    ['build', 0],
  ]

  it('通過的階段固定滿格，還沒到的階段是 0', () => {
    expect(familiarityOf(stateAfter(clean), day(3650))).toEqual([1, 1, 0])
    expect(familiarityOf(at({ stage: 4 }))).toEqual([1, 1, 1])
    expect(familiarityOf(NEW_WORD)).toEqual([0, 0, 0])
  })

  it('同樣答對過一次，過程越順利越高', () => {
    const smooth = level([...clean, ['spell', 0]])
    const hinted = level([...clean, ['spell', 0, { hinted: true }]])
    const fixed = level([...clean, ['spell', 0, retried], ['spell', 0]])
    const wrong = level([...clean, ['spell', 0, X], ['spell', 0]])
    // 前面的階段也答錯過
    const shaky = level([
      ['read', 0],
      ['recall', 0],
      ['fill', 0, retried],
      ['fill', 0],
      ['build', 0],
      ['spell', 0, retried],
      ['spell', 0],
    ])
    expect(smooth).toBeGreaterThan(fixed)
    expect(fixed).toBeGreaterThan(wrong)
    expect(fixed).toBeGreaterThan(shaky)
    expect(smooth).toBeGreaterThan(hinted)
    expect(hinted).toBeGreaterThan(0)
  })

  it('答對上升、答錯下降；已掌握後答錯會退回，但不會歸零', () => {
    const once = level([...clean, ['spell', 0]])
    const missed = level([...clean, ['spell', 0], ['spell', 1, X]])
    expect(missed).toBeLessThan(once)
    expect(
      level([...clean, ['spell', 0], ['spell', 1, X], ['spell', 2]]),
    ).toBeGreaterThan(missed)
    const lapsed: Answer[] = [
      ...clean,
      ['spell', 0],
      ['spell', 1],
      ['spell', 5, X],
    ]
    expect(stateAfter(lapsed).stage).toBe(3)
    expect(level(lapsed)).toBeGreaterThan(0.2)
  })

  it('久沒練慢慢下降但有下限，練過越多天降得越慢', () => {
    const once: Answer[] = [...clean, ['spell', 0]]
    const kept = (answers: Answer[], after: number): number => {
      const last = answers[answers.length - 1][1]
      return level(answers, last + after) / level(answers)
    }
    expect(kept(once, 14)).toBeCloseTo(0.7, 1)
    expect(kept(once, 3650)).toBeCloseTo(0.4)
    const spread: Answer[] = clean.map(([kind], i) => [kind, i * 2])
    expect(kept([...spread, ['spell', 8]], 14)).toBeGreaterThan(kept(once, 14))
  })

  it('測驗的對錯也列入；通過前最多九成', () => {
    const quiz = (isCorrect: boolean): HistoryRecord =>
      ({
        subject: { id: subject.id, name: '', baseQuestionType: 'vocabulary' },
        date: day(0, 13),
        results: {
          stageResults: [
            {
              mode: 'pvqc_write',
              questionResults: [
                { questionId: '1', userAnswer: 'x', isCorrect },
              ],
            },
          ],
        },
      }) as unknown as HistoryRecord
    const once: Answer[] = [...clean, ['spell', 0]]
    expect(level(once, 0, [quiz(true)])).toBeGreaterThan(level(once))
    expect(level(once, 0, [quiz(false)])).toBeLessThan(level(once))
    expect(
      level(
        once,
        0,
        Array.from({ length: 9 }, () => quiz(true)),
      ),
    ).toBe(0.9)
  })
})
