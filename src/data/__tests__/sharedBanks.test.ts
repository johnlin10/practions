import { describe, expect, it } from 'vitest'
import type { CustomBank } from '@/schemas/custom-bank'
import type { Question } from '@/types/questions'
import { diffBank } from '../sharedBanks'

const bank = (name: string, ...questions: [string, string][]): CustomBank => ({
  id: 'cb_abcdefgh1234',
  kind: 'questions',
  name,
  description: '',
  questions: questions.map(
    ([id, question]): Question => ({
      type: 'true_false',
      id,
      question,
      correctAnswer: true,
    }),
  ),
  version: 1,
  nextQuestionNumber: 9,
  createdAt: 1,
  updatedAt: 1,
})

describe('發布前的差異', () => {
  it('依題號計算新增、修改與刪除，移動順序不算修改', () => {
    const published = bank('甲', ['1', '一'], ['2', '二'], ['3', '三'])
    expect(
      diffBank(bank('乙', ['3', '三'], ['1', '改'], ['4', '四']), published),
    ).toEqual({ added: 1, changed: 1, deleted: 1, info: true })
    expect(diffBank(published, published)).toEqual({
      added: 0,
      changed: 0,
      deleted: 0,
      info: false,
    })
  })
})
