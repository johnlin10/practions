import { subjects } from '../../data/subjects'
import type { SubjectConfig } from '../../types/quiz-flows'
import { QUESTION_TYPE_LABELS } from '../../types/questions'

// 題庫頁的標題與描述：頁面元件與 vite.config.ts（產生靜態 HTML 給搜尋引擎與 bot）共用
export const BANK_PATH = '/bank'

const all = Object.values(subjects)
const total = all.reduce((sum, s) => sum + s.questions.length, 0)

export const BANK_TITLE = 'Practions 題庫'
export const BANK_DESCRIPTION = `收錄${all.map((s) => s.name).join('、')}，共 ${all.length} 個題庫、${total.toLocaleString('en-US')} 題，附正確答案。`

const isVocabulary = (subject: SubjectConfig) =>
  subject.baseQuestionType === 'vocabulary'

// 名稱以英數字結尾時（如「企業資源規劃 ERP」）接中文前空一格
const withSpace = (name: string) =>
  /[A-Za-z0-9]$/.test(name) ? `${name} ` : name

export const bankTitle = (subject: SubjectConfig): string =>
  `${withSpace(subject.name)}題庫｜Practions`

// 只寫題庫的內容（題數、題型），不重複標題的題庫名稱
export const bankDescription = (subject: SubjectConfig): string => {
  const count = subject.questions.length
  if (count === 0) return '這個題庫目前沒有題目。'
  if (isVocabulary(subject)) return `共 ${count} 個單字，英中對照，附發音。`
  const types = [...new Set(subject.questions.map((q) => q.type))].map(
    (t) => QUESTION_TYPE_LABELS[t],
  )
  return types.length === 1
    ? `共 ${count} 題${types[0]}，附正確答案。`
    : `共 ${count} 題，含${types.slice(0, -1).join('、')}與${types[types.length - 1]}，附正確答案。`
}
