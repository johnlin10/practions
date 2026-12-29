/** 題目分類：沒有獨立的清單，一律從題目上設定的分類整理出來。 */
import type { Question } from '@/types/questions'

export const UNCATEGORIZED = '未分類'

export const categoryOf = (question: Question): string =>
  question.category || UNCATEGORIZED

/** 題庫用到的分類，依第一次出現的順序；不含未分類。 */
export const listCategories = (questions: readonly Question[]): string[] => [
  ...new Set(questions.flatMap((q) => q.category || [])),
]

/** 依分類分成多個列表，各列表內維持傳入的順序，未分類排最後。 */
export function groupByCategory<T extends Question>(
  questions: readonly T[],
): { title: string; questions: T[] }[] {
  const groups = new Map<string, T[]>()
  for (const question of questions) {
    const title = categoryOf(question)
    const group = groups.get(title)
    if (group) group.push(question)
    else groups.set(title, [question])
  }
  return [...groups]
    .map(([title, list]) => ({ title, questions: list }))
    .sort(
      (a, b) =>
        Number(a.title === UNCATEGORIZED) - Number(b.title === UNCATEGORIZED),
    )
}
