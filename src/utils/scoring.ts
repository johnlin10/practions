// types
import { Question, VocabularyQuestion } from '../types/questions'
import { AnswerRecord } from '../types/answers'
import { QuizModeId } from '../types/quiz-modes'

// interfaces
export interface ScoringStrategy {
  evaluate: (question: Question, answer: AnswerRecord) => boolean
}

// 英文 / 拼音正規化：去前後空白、轉小寫，彎引號（手機鍵盤的智慧標點）視為直引號，連續空白視為一個
const normalizeEnglish = (s: string): string =>
  s.trim().toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ')

// 拼字題：中文一樣的其他英文也算對（例如「人工智慧」打 AI 或 artificial intelligence）
export const isSpelledRight = (input: string, question: VocabularyQuestion): boolean =>
  [question.english, ...(question.sameMeaning ?? [])].some(
    (e) => normalizeEnglish(e) === normalizeEnglish(input),
  )

// 差一個字母時，太短的單字常常就是另一個字（cat 與 cut）
const NEAR_MIN_LENGTH = 5

/**
 * 逐字比對拼字：distance 為相差幾個字母（打錯、少打、多打，或相鄰兩個顛倒各算一個），
 * marks 標出 answer 中拼錯的位置；多打的字母標在重複的那個字母或它前面的字母上。
 */
export function compareSpelling(
  input: string,
  answer: string,
): { distance: number; marks: boolean[] } {
  const a = normalizeEnglish(input)
  const b = normalizeEnglish(answer)
  const swapped = (i: number, j: number): boolean =>
    i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]
  const cost: number[][] = []
  for (let i = 0; i <= a.length; i++) {
    cost.push([i])
    for (let j = 1; j <= b.length; j++) {
      cost[i][j] =
        i === 0
          ? j
          : Math.min(
              cost[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
              cost[i - 1][j] + 1,
              cost[i][j - 1] + 1,
              swapped(i, j) ? cost[i - 2][j - 2] + 1 : Infinity,
            )
    }
  }
  const marks = [...b].map(() => false)
  let i = a.length
  let j = b.length
  while (i > 0 || j > 0) {
    const now = cost[i][j]
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1] && now === cost[i - 1][j - 1]) {
      i--
      j--
    } else if (swapped(i, j) && now === cost[i - 2][j - 2] + 1) {
      marks[j - 1] = marks[j - 2] = true
      i -= 2
      j -= 2
    } else if (i > 0 && j > 0 && now === cost[i - 1][j - 1] + 1) {
      marks[j - 1] = true
      i--
      j--
    } else if (j > 0 && now === cost[i][j - 1] + 1) {
      marks[j - 1] = true
      j--
    } else {
      if (b) marks[a[i - 1] === b[j] ? j : Math.max(j - 1, 0)] = true
      i--
    }
  }
  return { distance: cost[a.length][b.length], marks }
}

/** 只差一個字母：先提醒再檢查一次，不直接算錯。 */
export const isNearlySpelled = (input: string, question: VocabularyQuestion): boolean =>
  [question.english, ...(question.sameMeaning ?? [])].some(
    (e) =>
      normalizeEnglish(e).length >= NEAR_MIN_LENGTH &&
      compareSpelling(input, e).distance === 1,
  )

// 中文正規化（僅去前後空白，不轉大小寫）
const normalizeChinese = (s: string): string => s.trim()

/**
 * [function] standardScoringStrategy
 * 標準測驗評分（處理單選、多選、是非題）
 * @param {Question} question - 題目
 * @param {AnswerRecord} answer - 答案
 * @returns {boolean} - 是否正確
 */
export const standardScoringStrategy: ScoringStrategy = {
  evaluate: (question, answer) => {
    switch (question.type) {
      case 'single_choice':
        return (
          typeof answer.answer === 'number' &&
          answer.answer === question.correctIndex
        )

      case 'multiple_choice': {
        // 如果答案不是數組，則返回 false
        if (!Array.isArray(answer.answer)) return false
        // 獲取正確答案索引
        const correctIndexes = question.correctIndexes
        // 返回是否正確
        return (
          answer.answer.length === correctIndexes.length &&
          answer.answer.every((idx: number) => correctIndexes.includes(idx))
        )
      }

      case 'true_false':
        return (
          typeof answer.answer === 'boolean' &&
          answer.answer === question.correctAnswer
        )

      default:
        return false
    }
  },
}

/**
 * [function] pvqcWriteScoringStrategy
 * PVQC 拼寫題評分
 * @param {Question} question - 題目
 * @param {AnswerRecord} answer - 答案
 * @returns {boolean} - 是否正確
 */
export const pvqcWriteScoringStrategy: ScoringStrategy = {
  evaluate: (question, answer) => {
    if (question.type !== 'vocabulary' || typeof answer.answer !== 'string') {
      return false
    }
    return isSpelledRight(answer.answer, question)
  },
}

/**
 * [function] pvqcChineseScoringStrategy
 * PVQC 看英選中、聽英選中評分
 * @param {Question} question - 題目
 * @param {AnswerRecord} answer - 答案
 * @returns {boolean} - 是否正確
 */
export const pvqcChineseScoringStrategy: ScoringStrategy = {
  evaluate: (question, answer) => {
    if (question.type !== 'vocabulary' || typeof answer.answer !== 'string') {
      return false
    }
    return normalizeChinese(answer.answer) === normalizeChinese(question.chinese)
  },
}

/**
 * [function] pvqcEnglishScoringStrategy
 * PVQC 聽英選英評分
 * @param {Question} question - 題目
 * @param {AnswerRecord} answer - 答案
 * @returns {boolean} - 是否正確
 */
export const pvqcEnglishScoringStrategy: ScoringStrategy = {
  evaluate: (question, answer) => {
    if (question.type !== 'vocabulary' || typeof answer.answer !== 'string') {
      return false
    }
    return normalizeEnglish(answer.answer) === normalizeEnglish(question.english)
  },
}

/**
 * [function] pvqcPronunciationScoringStrategy
 * PVQC 發音題評分
 * @param {Question} question - 題目
 * @param {AnswerRecord} answer - 答案
 * @returns {boolean} - 是否正確
 */
export const pvqcPronunciationScoringStrategy: ScoringStrategy = {
  evaluate: (question, answer) => {
    if (question.type !== 'vocabulary' || typeof answer.answer !== 'string') {
      return false
    }
    return normalizeEnglish(answer.answer) === normalizeEnglish(question.english)
  },
}

/**
 * [function] getScoringStrategy
 * 獲取評分策略
 * @param {QuizModeId} mode - 測驗模式 ID
 * @returns {ScoringStrategy} - 評分策略
 */
export const getScoringStrategy = (mode: QuizModeId): ScoringStrategy => {
  // 根據測驗模式返回評分策略
  switch (mode) {
    case 'pvqc_write':
      return pvqcWriteScoringStrategy
    case 'pvqc_read':
    case 'pvqc_listen_chinese':
      return pvqcChineseScoringStrategy
    case 'pvqc_listen_english':
      return pvqcEnglishScoringStrategy
    case 'pvqc_pronunciation':
    case 'pvqc_read_listen':
      return pvqcPronunciationScoringStrategy
    case 'standard':
      return standardScoringStrategy
    default:
      return standardScoringStrategy
  }
}
