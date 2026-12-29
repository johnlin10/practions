/** 自訂題庫的編輯畫面共用：題目表單與題目格式互轉、儲存與錯誤訊息。 */
import { useCallback, useEffect } from 'react'
import { useBlocker } from 'react-router-dom'
import { ZodError } from 'zod'
import {
  CustomBankConflictError,
  CustomBankOfflineError,
  getCustomBank,
  updateCustomBank,
  type CustomBankDraft,
} from '@/data/customBankStore'
import { customQuestionSchema, type CustomBank } from '@/schemas/custom-bank'
import { QUESTION_TYPE_LABELS, type Question } from '@/types/questions'
import { showAlert, showConfirm } from '@/utils/dialog'

export type FormType = 'single_choice' | 'multiple_choice' | 'true_false'

export interface QuestionForm {
  type: FormType
  question: string
  options: { text: string; correct: boolean }[]
  // 是非題的答案；還沒選時為 null
  answer: boolean | null
  // 空字串為未分類
  category: string
}

export const optionLetter = (index: number): string =>
  String.fromCharCode(65 + index)

export const emptyForm = (type: FormType = 'single_choice'): QuestionForm => ({
  type,
  question: '',
  options: Array.from({ length: 4 }, () => ({ text: '', correct: false })),
  answer: null,
  category: '',
})

export function toForm(question: Question): QuestionForm {
  if (question.type === 'vocabulary') return emptyForm()
  const form = {
    ...emptyForm(question.type),
    question: question.question,
    category: question.category ?? '',
  }
  if (question.type === 'true_false')
    return { ...form, answer: question.correctAnswer }
  return {
    ...form,
    options: question.options.map((text, index) => ({
      text,
      correct:
        question.type === 'single_choice'
          ? index === question.correctIndex
          : question.correctIndexes.includes(index),
    })),
  }
}

/** 換題型：題目與選項都保留；改成單選時只留第一個正確答案。 */
export function changeType(form: QuestionForm, type: FormType): QuestionForm {
  if (type !== 'single_choice') return { ...form, type }
  const first = form.options.findIndex((option) => option.correct)
  return {
    ...form,
    type,
    options: form.options.map((option, index) => ({
      ...option,
      correct: index === first,
    })),
  }
}

export interface FormError {
  field: 'question' | 'answer' | 'category'
  message: string
}

/** 檢查表單並轉成題目。沒有填寫、也沒有標為正確答案的選項不會存進題庫。 */
export function parseForm(
  form: QuestionForm,
  id: string,
): { question: Question } | { error: FormError } {
  const options = form.options.filter((o) => o.text.trim() || o.correct)
  const correct = options.flatMap((o, index) => (o.correct ? [index] : []))
  const result = customQuestionSchema.safeParse({
    type: form.type,
    // 新題目儲存時才編題號，檢查時先借用一個
    id: id || '1',
    question: form.question,
    category: form.category,
    options: options.map((o) => o.text),
    correctIndex: correct[0],
    correctIndexes: correct,
    correctAnswer: form.answer,
  })
  if (result.success) return { question: { ...result.data, id } }
  const [issue] = result.error.issues
  const field = String(issue.path[0] ?? '')
  return {
    error: {
      field: field === 'question' || field === 'category' ? field : 'answer',
      message:
        field === 'correctIndex' || field === 'correctAnswer'
          ? '請選擇正確答案'
          : issue.message,
    },
  }
}

/** 題目列表的第二行：分類、題型與正確答案。 */
export function describeAnswer(question: Question): string {
  const prefix = question.category ? `${question.category} · ` : ''
  if (question.type === 'vocabulary') return prefix + question.chinese
  const label = prefix + QUESTION_TYPE_LABELS[question.type].replace('題', '')
  if (question.type === 'true_false')
    return `${label} · ${question.correctAnswer ? 'O' : 'X'}`
  const indexes =
    question.type === 'single_choice'
      ? [question.correctIndex]
      : question.correctIndexes
  return `${label} · ${indexes
    .map((index) => `${optionLetter(index)} ${question.options[index]}`)
    .join('、')}`
}

/** 儲存失敗時顯示原因。 */
export function showSaveError(error: unknown): void {
  console.error('[CustomBank] 儲存失敗：', error)
  const message =
    error instanceof ZodError
      ? error.issues[0].message
      : error instanceof CustomBankConflictError ||
          error instanceof CustomBankOfflineError
        ? error.message
        : (error as Error | null)?.name === 'QuotaExceededError'
          ? '這台裝置的儲存空間不足，內容尚未儲存。'
          : '儲存時發生問題，內容尚未儲存，請再試一次。'
  void showAlert(message, { title: '無法儲存' })
}

/** 修改題庫的部分內容。成功時回傳新的題庫，失敗時顯示原因並回傳 null。 */
export async function saveBank(
  bankId: string,
  change: (bank: CustomBank) => Partial<CustomBankDraft>,
): Promise<CustomBank | null> {
  try {
    const bank = getCustomBank(bankId)
    if (!bank) throw new CustomBankConflictError()
    const { name, description, questions } = bank
    return await updateCustomBank(bankId, bank.version, {
      name,
      description,
      questions,
      ...change(bank),
    })
  } catch (error) {
    showSaveError(error)
    return null
  }
}

/**
 * 新增一題（original 為空）或取代原本的題目。
 * 以目前最新的題庫為準，其他分頁改了別題不受影響；同一題已被修改或刪除時不覆蓋。
 */
export function saveQuestion(
  bankId: string,
  question: Question,
  original?: Question,
): Promise<CustomBank | null> {
  return saveBank(bankId, ({ questions }) => {
    if (!original) return { questions: [...questions, question] }
    const current = questions.find((q) => q.id === original.id)
    if (JSON.stringify(current) !== JSON.stringify(original))
      throw new CustomBankConflictError()
    return {
      questions: questions.map((q) => (q.id === original.id ? question : q)),
    }
  })
}

/** 確認後刪除一題，回傳是否已刪除。 */
export async function deleteQuestion(
  bankId: string,
  question: Question,
): Promise<boolean> {
  const word = question.type === 'vocabulary'
  const ok = await showConfirm('刪除後無法復原，作答紀錄仍會保留。', {
    title: word ? `要刪除「${question.english}」嗎？` : '要刪除這一題嗎？',
    confirmText: '刪除',
    danger: true,
  })
  if (!ok) return false
  const saved = await saveBank(bankId, ({ questions }) => ({
    questions: questions.filter((q) => q.id !== question.id),
  }))
  return saved !== null
}

/** 詢問是否放棄未儲存的內容。 */
export const confirmDiscard = (): Promise<boolean> =>
  showConfirm('目前輸入的內容尚未儲存，離開後將會遺失。', {
    title: '要放棄未儲存的內容嗎？',
    confirmText: '放棄',
    cancelText: '繼續編輯',
    danger: true,
  })

/** 有未儲存的內容時，上一頁與關閉分頁前先詢問。回傳的函式給關閉按鈕用，可以離開時為 true。 */
export function useUnsavedGuard(dirty: boolean): () => Promise<boolean> {
  const blocker = useBlocker(
    useCallback(
      ({ historyAction }: { historyAction: string }) =>
        dirty && historyAction === 'POP',
      [dirty],
    ),
  )
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    void confirmDiscard().then((ok) =>
      ok ? blocker.proceed() : blocker.reset(),
    )
  }, [blocker])

  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent): void => e.preventDefault()
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  return useCallback(
    () => (dirty ? confirmDiscard() : Promise.resolve(true)),
    [dirty],
  )
}
