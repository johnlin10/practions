import { describe, expect, it } from 'vitest'
import {
  buildOptionOrder,
  isPinnedTailOption,
  isShuffleableChoiceQuestion,
  isShuffledOrder,
  normalizeOptionOrder,
  toDisplayIndex,
} from '../option-order'
import type { Question } from '@/types/questions'

const choice = (
  options: string[],
  extra: Partial<Extract<Question, { type: 'single_choice' }>> = {},
): Question => ({
  type: 'single_choice',
  id: '1',
  question: 'Q',
  options,
  correctIndex: 0,
  ...extra,
})

describe('isPinnedTailOption', () => {
  it('辨識常見的「以上／上述皆…」尾部彙整選項', () => {
    for (const opt of [
      '以上皆是',
      '以上皆是。',
      '以上皆非',
      '以上都是',
      '以上皆可',
      '以上皆否',
      '以上皆有。',
      '以上皆正確',
      '以上皆不可',
      '以上方式皆佳',
      '上述皆是',
    ]) {
      expect(isPinnedTailOption(opt)).toBe(true)
    }
  })

  it('不誤判內含「以上」或「皆」的一般敘述選項', () => {
    for (const opt of [
      '80 歲以上的年長者。',
      '獎品價值是否有超過一萬元以上。',
      '皆可新增',
      '客戶編碼',
      '兩者皆可修改',
    ]) {
      expect(isPinnedTailOption(opt)).toBe(false)
    }
  })
})

describe('buildOptionOrder', () => {
  it('關閉開關、是非題、單字題或標記 keepOptionOrder 時不洗牌', () => {
    const q = choice(['A', 'B', 'C', 'D'])
    expect(buildOptionOrder(q, false)).toBeUndefined()
    expect(
      buildOptionOrder(choice(['是', '否', '不一定'], { keepOptionOrder: true }), true),
    ).toBeUndefined()
    expect(
      buildOptionOrder(
        { type: 'true_false', id: '2', question: 'TF', correctAnswer: true },
        true,
      ),
    ).toBeUndefined()
    expect(
      buildOptionOrder(
        { type: 'vocabulary', id: '3', english: 'cat', chinese: '貓' },
        true,
      ),
    ).toBeUndefined()
  })

  it('將「以上皆是／以上皆非」固定在最後且保留相對順序，只洗前面的選項', () => {
    const q = choice(['顯示訊息', 'BBCALL', '以上皆是', '以上皆非'])
    for (let i = 0; i < 30; i++) {
      const order = buildOptionOrder(q, true)!
      expect(order).toHaveLength(4)
      expect(order.slice(2)).toEqual([2, 3])
      expect(new Set(order.slice(0, 2))).toEqual(new Set([0, 1]))
    }
  })

  it('原題庫把「以上皆是」放在中間時，洗牌後也會整理到最後一格', () => {
    const q = choice(['以上皆有。', '性別刻板印象。', '性別偏見。', '性別歧視。'])
    for (let i = 0; i < 20; i++) {
      const order = buildOptionOrder(q, true)!
      expect(order[3]).toBe(0)
      expect(new Set(order.slice(0, 3))).toEqual(new Set([1, 2, 3]))
    }
  })

  it('傳入 previousOrder（再練一次）時保證洗出不同排列', () => {
    // 只有兩個可洗選項（外加一個尾部釘選），也要保證翻轉成不同順序
    const q = choice(['選項一', '選項二', '以上皆非'])
    const first = [0, 1, 2]
    for (let i = 0; i < 30; i++) {
      const retry = buildOptionOrder(q, true, first)!
      expect(retry).toEqual([1, 0, 2])
    }

    const q4 = choice(['甲', '乙', '丙', '丁'])
    const prev4 = [2, 0, 3, 1]
    for (let i = 0; i < 30; i++) {
      const retry = buildOptionOrder(q4, true, prev4)!
      expect(retry).not.toEqual(prev4)
      expect(new Set(retry)).toEqual(new Set([0, 1, 2, 3]))
    }
  })

  it('可洗選項不足 2 個時不洗牌', () => {
    const q = choice(['唯一選項', '以上皆非'])
    expect(isShuffleableChoiceQuestion(q)).toBe(false)
    expect(buildOptionOrder(q, true)).toBeUndefined()
  })
})

describe('normalizeOptionOrder / isShuffledOrder / toDisplayIndex', () => {
  it('不合法或長度不符的 optionOrder 安全退回原順序', () => {
    expect(normalizeOptionOrder(4, undefined)).toEqual([0, 1, 2, 3])
    expect(normalizeOptionOrder(4, [0, 1])).toEqual([0, 1, 2, 3])
    expect(normalizeOptionOrder(4, [0, 0, 2, 3])).toEqual([0, 1, 2, 3])
    expect(normalizeOptionOrder(4, [0, 1, 2, 9])).toEqual([0, 1, 2, 3])
    expect(normalizeOptionOrder(4, [3, 1, 0, 2])).toEqual([3, 1, 0, 2])
  })

  it('判斷是否確實洗牌並正確對應顯示索引', () => {
    expect(isShuffledOrder(undefined)).toBe(false)
    expect(isShuffledOrder([0, 1, 2, 3])).toBe(false)
    expect(isShuffledOrder([2, 0, 3, 1])).toBe(true)

    expect(toDisplayIndex(2, [2, 0, 3, 1])).toBe(0)
    expect(toDisplayIndex(1, [2, 0, 3, 1])).toBe(3)
    expect(toDisplayIndex(1, undefined)).toBe(1)
  })
})
