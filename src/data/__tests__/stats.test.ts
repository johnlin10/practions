import {
  buildHeatmap,
  collectLearningStats,
  formatStudyDuration,
  heatmapLevel,
} from '@/data/stats'
import { resolveAccountName } from '@/data/authStore'
import type { HistoryRecord } from '@/types'
import type { FlowMode } from '@/types/quiz-flows'

function makeRecord(opts: {
  id?: string
  subjectId?: string
  subjectName?: string
  date: string
  flowMode?: FlowMode
  recordType?: 'standard' | 'pvqc'
  duration?: number
  correct?: number
  wrong?: number
  unanswered?: number
  overallPassed?: boolean
}): HistoryRecord {
  const correct = opts.correct ?? 0
  const wrong = opts.wrong ?? 0
  const unanswered = opts.unanswered ?? 0
  const total = correct + wrong + unanswered
  const questionResults = [
    ...Array.from({ length: correct }, (_, i) => ({
      questionId: `c-${i}`,
      userAnswer: 0,
      correctAnswer: 0,
      isCorrect: true,
      isUnanswered: false,
    })),
    ...Array.from({ length: wrong }, (_, i) => ({
      questionId: `w-${i}`,
      userAnswer: 1,
      correctAnswer: 0,
      isCorrect: false,
      isUnanswered: false,
    })),
    ...Array.from({ length: unanswered }, (_, i) => ({
      questionId: `u-${i}`,
      userAnswer: undefined,
      correctAnswer: 0,
      isCorrect: false,
      isUnanswered: true,
    })),
  ]

  return {
    id: opts.id ?? `${opts.subjectId ?? 'accounting'}-${opts.date}`,
    subject: {
      id: opts.subjectId ?? 'accounting',
      name: opts.subjectName ?? '會計學',
      baseQuestionType:
        opts.recordType === 'pvqc' ? 'vocabulary' : 'single_choice',
    },
    recordType: opts.recordType ?? 'standard',
    flowMode: opts.flowMode ?? 'standard',
    date: new Date(opts.date),
    duration: opts.duration ?? 60_000,
    results: {
      totalCorrect: correct,
      totalQuestions: total,
      overallCorrectRate: total ? `${Math.round((correct / total) * 100)}%` : '0%',
      questionResults,
      overallPassed: opts.overallPassed,
    },
  } as unknown as HistoryRecord
}

describe('collectLearningStats', () => {
  it('沒有紀錄時回傳乾淨的預設值', () => {
    const stats = collectLearningStats([], new Date('2026-12-10T15:00:00'))
    expect(stats.totalSessions).toBe(0)
    expect(stats.totalAnswered).toBe(0)
    expect(stats.quizCount).toBe(0)
    expect(stats.averageQuizScore).toBeNull()
    expect(stats.bestQuizScore).toBeNull()
    expect(stats.officialPassedCount).toBe(0)
    expect(stats.officialAttemptCount).toBe(0)
    expect(stats.bestAnswerStreak).toBe(0)
    expect(stats.totalDurationMs).toBe(0)
    expect(stats.activeDays).toBe(0)
    expect(stats.currentStreak).toBe(0)
    expect(stats.longestStreak).toBe(0)
    expect(stats.practicedToday).toBe(false)
    expect(stats.firstPracticeDate).toBeNull()
    expect(stats.subjectStats).toEqual([])
    expect(stats.recentQuizScores).toEqual([])
    expect(stats.recentPracticeScores).toEqual([])
    expect(stats.recentReviewScores).toEqual([])
  })

  it('測驗平均僅計算正式測驗，排除隨手練與錯題複習；未作答不計入作答題數', () => {
    const history = [
      makeRecord({
        id: 'q1',
        date: '2026-12-08T10:00:00',
        flowMode: 'standard',
        correct: 8,
        wrong: 2,
        unanswered: 0,
        duration: 5 * 60_000,
      }),
      makeRecord({
        id: 'q2',
        date: '2026-12-09T10:00:00',
        flowMode: 'standard',
        correct: 6,
        wrong: 2,
        unanswered: 2, // 總題數 10，答對 6 → 60%，但實際作答 8 題
        duration: 10 * 60_000,
      }),
      makeRecord({
        id: 'p1',
        date: '2026-12-10T10:00:00',
        flowMode: 'practice',
        correct: 1,
        wrong: 9, // 隨手練 10% 不應拉低測驗平均
        duration: 5 * 60 * 60_000, // 超過 2 小時應被截斷為 2 小時
      }),
      makeRecord({
        id: 'r1',
        date: '2026-12-10T11:00:00',
        flowMode: 'review',
        correct: 5,
        wrong: 0,
        duration: 3 * 60_000,
      }),
    ]

    const stats = collectLearningStats(history, new Date('2026-12-10T15:00:00'))
    expect(stats.totalSessions).toBe(4)
    expect(stats.totalAnswered).toBe(10 + 8 + 10 + 5)
    expect(stats.quizCount).toBe(2)
    // (80 + 60) / 2 = 70，最高 80
    expect(stats.averageQuizScore).toBe(70)
    expect(stats.bestQuizScore).toBe(80)
    // 5m + 10m + 120m (clamped) + 3m = 138m
    expect(stats.totalDurationMs).toBe(138 * 60_000)
    expect(stats.modeBreakdown).toEqual({
      quiz: { sessions: 2, answered: 18 },
      practice: { sessions: 1, answered: 10 },
      review: { sessions: 1, answered: 5 },
    })
    expect(stats.subjectStats[0]).toMatchObject({
      quizCount: 2,
      quizAnswered: 18,
      practiceCount: 2,
      practiceAnswered: 15,
    })
    expect(stats.recentQuizScores.map((p) => p.score)).toEqual([80, 60])
    expect(stats.recentPracticeScores.map((p) => p.score)).toEqual([10])
    expect(stats.recentReviewScores.map((p) => p.score)).toEqual([100])
  })

  it('跨場計算最高連對（依時間排序、跨測驗與練習、未作答歸零、不含再練一次）', () => {
    const r1 = makeRecord({
      id: 's1',
      date: '2026-12-08T10:00:00',
      flowMode: 'practice',
      correct: 6,
      wrong: 0,
    })
    const r2 = makeRecord({
      id: 's2',
      date: '2026-12-08T11:00:00',
      flowMode: 'standard',
      correct: 5,
      wrong: 1,
    })
    // 接在錯題後的 r3 全對 4 題，未作答 1 題會中斷連對，再加 retryResults 不應計入
    const r3 = makeRecord({
      id: 's3',
      date: '2026-12-09T10:00:00',
      flowMode: 'review',
      correct: 4,
      wrong: 0,
      unanswered: 1,
    })
    r3.results.retryResults = Array.from({ length: 20 }, (_, i) => ({
      questionId: `retry-${i}`,
      mode: 'standard',
      userAnswer: 0,
      isCorrect: true,
    }))
    const r4 = makeRecord({
      id: 's4',
      date: '2026-12-09T11:00:00',
      flowMode: 'practice',
      correct: 3,
      wrong: 0,
    })

    // 刻意打亂順序傳入，仍應依日期排序算出 r1(6) + r2前5題(5) = 11 連對
    const stats = collectLearningStats(
      [r4, r2, r3, r1],
      new Date('2026-12-10T15:00:00'),
    )
    expect(stats.bestAnswerStreak).toBe(11)
  })

  it('正確計算連續天數（凌晨 3 點換日、昨天練習仍延續、中斷後歸零但保留最長紀錄）', () => {
    const history = [
      // 12/01 ~ 12/05：連續 5 天（12/06 凌晨 1:30 算作 12/05）
      makeRecord({ id: 'd1', date: '2026-12-01T14:00:00', correct: 5 }),
      makeRecord({ id: 'd2', date: '2026-12-02T14:00:00', correct: 5 }),
      makeRecord({ id: 'd3', date: '2026-12-03T14:00:00', correct: 5 }),
      makeRecord({ id: 'd4', date: '2026-12-04T14:00:00', correct: 5 }),
      makeRecord({ id: 'd5', date: '2026-12-06T01:30:00', correct: 5 }), // 算 12/05
      // 中斷 12/06，接著 12/07 ~ 12/09 連續 3 天
      makeRecord({ id: 'd7', date: '2026-12-07T14:00:00', correct: 5 }),
      makeRecord({ id: 'd8', date: '2026-12-08T14:00:00', correct: 5 }),
      makeRecord({ id: 'd9', date: '2026-12-09T14:00:00', correct: 5 }),
    ]

    // 12/10 尚未練習，昨天（12/09）有練 → currentStreak 仍為 3
    const onDec10 = collectLearningStats(
      history,
      new Date('2026-12-10T15:00:00'),
    )
    expect(onDec10.activeDays).toBe(8)
    expect(onDec10.longestStreak).toBe(5)
    expect(onDec10.currentStreak).toBe(3)
    expect(onDec10.practicedToday).toBe(false)

    // 12/10 練習後 → currentStreak 變為 4（超過 3 天）
    const withToday = collectLearningStats(
      [
        ...history,
        makeRecord({ id: 'd10', date: '2026-12-10T10:00:00', correct: 5 }),
      ],
      new Date('2026-12-10T15:00:00'),
    )
    expect(withToday.currentStreak).toBe(4)
    expect(withToday.practicedToday).toBe(true)

    // 到 12/11 還沒練（最後練習是 12/09）→ currentStreak 歸零，longestStreak 仍是 5
    const onDec11 = collectLearningStats(
      history,
      new Date('2026-12-11T15:00:00'),
    )
    expect(onDec11.currentStreak).toBe(0)
    expect(onDec11.longestStreak).toBe(5)
  })

  it('舊科目 ID 合併至目前科目，並累計 PVQC 官方模擬通過次數', () => {
    const history = [
      makeRecord({
        id: 'ail-old',
        subjectId: 'ail_certification_exam_multiple_choice',
        subjectName: '舊 AIL',
        date: '2026-12-01T10:00:00',
        correct: 9,
        wrong: 1,
      }),
      makeRecord({
        id: 'ail-new',
        subjectId: 'ail_certification_exam',
        subjectName: 'AIL 證照',
        date: '2026-12-05T10:00:00',
        correct: 7,
        wrong: 3,
      }),
      makeRecord({
        id: 'pvqc-1',
        subjectId: 'pvqc_ai',
        subjectName: 'PVQC AI',
        recordType: 'pvqc',
        flowMode: 'pvqc_official',
        date: '2026-12-09T10:00:00',
        correct: 40,
        wrong: 10,
        overallPassed: true,
      }),
      makeRecord({
        id: 'pvqc-2',
        subjectId: 'pvqc_ai',
        subjectName: 'PVQC AI',
        recordType: 'pvqc',
        flowMode: 'pvqc_official',
        date: '2026-12-10T10:00:00',
        correct: 20,
        wrong: 30,
        overallPassed: false,
      }),
    ]

    const stats = collectLearningStats(history, new Date('2026-12-10T15:00:00'))
    expect(stats.officialAttemptCount).toBe(2)
    expect(stats.officialPassedCount).toBe(1)
    expect(stats.subjectStats).toHaveLength(2)
    // 最近練習的 pvqc_ai 排前面
    expect(stats.subjectStats[0]).toMatchObject({
      subjectId: 'pvqc_ai',
      officialAttemptCount: 2,
      officialPassedCount: 1,
      bestScore: 80,
      averageScore: 60,
    })
    expect(stats.subjectStats[1]).toMatchObject({
      subjectId: 'ail_certification_exam',
      quizCount: 2,
      averageScore: 80,
      bestScore: 90,
    })
  })
})

describe('buildHeatmap & heatmapLevel', () => {
  it('依基準上限動態切分 0–4 五個色階（預設基準 100 題）', () => {
    expect(heatmapLevel(0)).toBe(0)
    expect(heatmapLevel(1)).toBe(1)
    expect(heatmapLevel(15)).toBe(1)
    expect(heatmapLevel(16)).toBe(2)
    expect(heatmapLevel(35)).toBe(2)
    expect(heatmapLevel(36)).toBe(3)
    expect(heatmapLevel(65)).toBe(3)
    expect(heatmapLevel(66)).toBe(4)

    // 高刷題量（最高 360 題）時能清楚區分輕、中、重度練習日
    expect(heatmapLevel(30, 360)).toBe(1)
    expect(heatmapLevel(90, 360)).toBe(2)
    expect(heatmapLevel(180, 360)).toBe(3)
    expect(heatmapLevel(360, 360)).toBe(4)
  })

  it('產生指定週數的 7 天欄位並依區間最高題數動態計算色階', () => {
    const daily = new Map([
      ['2026-12-08', { date: '2026-12-08', answered: 90, sessions: 3 }],
      ['2026-12-09', { date: '2026-12-09', answered: 180, sessions: 6 }],
      ['2026-12-10', { date: '2026-12-10', answered: 360, sessions: 14 }],
    ])
    // 2026-12-10 為週四（getDay() === 4）
    const heatmap = buildHeatmap(daily, new Date('2026-12-10T15:00:00'), 10)
    expect(heatmap.weeks).toHaveLength(10)
    expect(heatmap.weeks.every((w) => w.length === 7)).toBe(true)

    const lastWeek = heatmap.weeks[9]
    expect(lastWeek[2]).toMatchObject({ date: '2026-12-08', level: 2 })
    expect(lastWeek[3]).toMatchObject({ date: '2026-12-09', level: 3 })
    expect(lastWeek[4]).toMatchObject({
      date: '2026-12-10',
      answered: 360,
      sessions: 14,
      level: 4,
      isToday: true,
      isFuture: false,
    })
    expect(lastWeek[5].isFuture).toBe(true)
    expect(lastWeek[6].isFuture).toBe(true)
    expect(heatmap.totalAnsweredInRange).toBe(630)
  })
})

describe('formatStudyDuration & resolveAccountName', () => {
  it('格式化不同長度的練習時間', () => {
    expect(formatStudyDuration(0)).toBe('0 分鐘')
    expect(formatStudyDuration(25_000)).toBe('< 1 分鐘')
    expect(formatStudyDuration(12 * 60_000)).toBe('12 分鐘')
    expect(formatStudyDuration(60 * 60_000)).toBe('1 小時')
    expect(formatStudyDuration(125 * 60_000)).toBe('2 小時 5 分')
  })

  it('帳號顯示名稱依序優先採用自訂暱稱、Google 名稱與 Email', () => {
    expect(
      resolveAccountName({
        nickname: ' 小明 ',
        displayName: 'Ming Wang',
        email: 'ming@example.com',
      }),
    ).toBe('小明')
    expect(
      resolveAccountName({
        nickname: '   ',
        displayName: 'Ming Wang',
        email: 'ming@example.com',
      }),
    ).toBe('Ming Wang')
    expect(
      resolveAccountName({
        nickname: '',
        displayName: '',
        email: 'ming@example.com',
      }),
    ).toBe('ming@example.com')
  })
})
