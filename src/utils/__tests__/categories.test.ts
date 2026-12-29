import { expect, it } from 'vitest'
import { subjects } from '@/data/subjects'
import type { Question } from '@/types/questions'
import { groupByCategory, listCategories } from '../categories'

const q = (id: string, category?: string): Question => ({
  type: 'true_false',
  id,
  question: id,
  correctAnswer: true,
  category,
})

it('分類依第一次出現的順序，列表內維持題目順序，未分類排最後', () => {
  const questions = [q('1'), q('2', '流程'), q('3', '概念'), q('4', '流程')]
  expect(listCategories(questions)).toEqual(['流程', '概念'])
  expect(
    groupByCategory(questions).map((g) => [
      g.title,
      g.questions.map((x) => x.id).join(),
    ]),
  ).toEqual([
    ['流程', '2,4'],
    ['概念', '3'],
    ['未分類', '1'],
  ])
})

it('ERP 題庫的每一題都有分類', () => {
  for (const subject of Object.values(subjects).filter(
    (s) => s.group === 'erp',
  ))
    expect(
      subject.questions.filter((x) => !x.category).map((x) => x.id),
    ).toEqual([])
})
