import { describe, expect, it } from 'vitest'
import { reportLabel, snapshotAnswer } from '../feedback'
import type { Question } from '@/types/questions'

const single = {
  type: 'single_choice',
  id: '1',
  question: 'Q',
  options: ['a', 'b', 'c'],
  correctIndex: 0,
} as Question
const multiple = {
  type: 'multiple_choice',
  id: '201',
  question: 'Q',
  options: ['a', 'b', 'c', 'd'],
  correctIndexes: [3, 1],
} as Question
const trueFalse = {
  type: 'true_false',
  id: '301',
  question: 'Q',
  correctAnswer: true,
} as Question
const vocab = {
  type: 'vocabulary',
  id: '84',
  english: 'assumption',
  chinese: '(n)假定；設想',
} as Question

describe('snapshotAnswer', () => {
  it('選擇題用字母，多選依序', () => {
    expect(snapshotAnswer(single, 1)).toEqual({ answer: 'B', expected: 'A' })
    expect(snapshotAnswer(multiple, [2, 0])).toEqual({
      answer: 'A, C',
      expected: 'B, D',
    })
  })

  it('是非題 O／X，單字題原文', () => {
    expect(snapshotAnswer(trueFalse, false)).toEqual({
      answer: 'X',
      expected: 'O',
    })
    expect(snapshotAnswer(vocab, '(n)永續')).toEqual({
      answer: '(n)永續',
      expected: 'assumption／(n)假定；設想',
    })
  })

  it('沒作答顯示未作答', () => {
    expect(snapshotAnswer(single, undefined).answer).toBe('未作答')
    expect(snapshotAnswer(multiple, []).answer).toBe('未作答')
  })

  it('選項洗牌時顯示畫面字母並附上原題庫字母；位置未變時不重複括號', () => {
    // single options [a, b, c]，optionOrder [2, 0, 1] → 畫面 A=原C(2), B=原A(0), C=原B(1)
    expect(snapshotAnswer(single, 1, [2, 0, 1])).toEqual({
      answer: 'C（原 B）',
      expected: 'B（原 A）',
    })
    // optionOrder [0, 2, 1] → 原 A(0) 仍在畫面 A，不加括號；原 B(1) 移到畫面 C
    expect(snapshotAnswer(single, 1, [0, 2, 1])).toEqual({
      answer: 'C（原 B）',
      expected: 'A',
    })
    // multiple correctIndexes [3, 1]，optionOrder [2, 0, 3, 1] → 畫面 A=2, B=0, C=3, D=1
    expect(snapshotAnswer(multiple, [2, 0], [2, 0, 3, 1])).toEqual({
      answer: 'A, B（原 A, C）',
      expected: 'C, D（原 B, D）',
    })
  })
})

describe('reportLabel', () => {
  it('題目回報加上問題種類', () => {
    expect(reportLabel({ category: 'question', issue: 'answer' })).toBe(
      '題目有誤 · 答案有誤',
    )
    expect(reportLabel({ category: 'ui', issue: '' })).toBe('畫面顯示')
  })
})
