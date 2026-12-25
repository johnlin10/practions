import { describe, expect, it } from 'vitest'
import type { Question } from '@/types/questions'
import {
  changeType,
  describeAnswer,
  emptyForm,
  parseForm,
  toForm,
} from '../utils'

const option = (text: string, correct = false) => ({ text, correct })

describe('parseForm', () => {
  it('略過沒有填寫的選項，正確答案的位置跟著調整', () => {
    const form = {
      ...emptyForm(),
      question: ' 揮發性記憶體？ ',
      options: [option('ROM'), option(' '), option('RAM', true), option('')],
    }
    expect(parseForm(form, '')).toEqual({
      question: {
        type: 'single_choice',
        id: '',
        question: '揮發性記憶體？',
        options: ['ROM', 'RAM'],
        correctIndex: 1,
      },
    })
  })

  it('缺少內容時指出欄位與原因', () => {
    const filled = [option('A', true), option('B')]
    const cases = [
      [emptyForm(), 'question', '請輸入題目'],
      [{ ...emptyForm(), question: 'Q' }, 'answer', '至少需要 2 個選項'],
      [
        { ...emptyForm(), question: 'Q', options: [option('A'), option('B')] },
        'answer',
        '請選擇正確答案',
      ],
      [
        {
          ...emptyForm('multiple_choice'),
          question: 'Q',
          options: [option('A'), option('B')],
        },
        'answer',
        '請選擇正確答案',
      ],
      [
        { ...emptyForm('true_false'), question: 'Q' },
        'answer',
        '請選擇正確答案',
      ],
      [
        { ...emptyForm(), question: 'Q', options: [...filled, option('A')] },
        'answer',
        '選項內容不能重複',
      ],
      [
        {
          ...emptyForm(),
          question: 'Q',
          options: [option('A'), option('B'), option('', true)],
        },
        'answer',
        '選項不能空白',
      ],
      [
        { ...emptyForm(), question: 'Q'.repeat(1001), options: filled },
        'answer',
        '題目與選項合計不能超過 1000 字',
      ],
    ] as const
    for (const [form, field, message] of cases)
      expect(parseForm({ ...form, options: [...form.options] }, '')).toEqual({
        error: { field, message },
      })
  })

  it('題目轉成表單再轉回來，內容不變', () => {
    const questions: Question[] = [
      {
        type: 'single_choice',
        id: '1',
        question: 'Q1',
        options: ['a', 'b', 'c'],
        correctIndex: 2,
      },
      {
        type: 'multiple_choice',
        id: '2',
        question: 'Q2',
        options: ['a', 'b', 'c'],
        correctIndexes: [0, 2],
      },
      { type: 'true_false', id: '3', question: 'Q3', correctAnswer: false },
    ]
    for (const question of questions)
      expect(parseForm(toForm(question), question.id)).toEqual({ question })
    expect(questions.map(describeAnswer)).toEqual([
      '單選 · C c',
      '多選 · A a、C c',
      '是非 · X',
    ])
  })
})

it('改成單選時只留第一個正確答案', () => {
  const form = {
    ...emptyForm('multiple_choice'),
    options: [option('a'), option('b', true), option('c', true)],
  }
  expect(
    changeType(form, 'single_choice').options.map((o) => o.correct),
  ).toEqual([false, true, false])
})
