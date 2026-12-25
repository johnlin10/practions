import React, { useRef, useState } from 'react'
import { Navigate, useLocation, useParams } from 'react-router-dom'
import SegmentedControl from '@/components/SegmentedControl/SegmentedControl'
import SubjectNotFound from '@/components/SubjectNotFound/SubjectNotFound'
import { getCustomBank } from '@/data/customBankStore'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { CUSTOM_BANK_LIMITS, type CustomBank } from '@/schemas/custom-bank'
import type { Question } from '@/types/questions'
import Field from './Field'
import {
  changeType,
  deleteQuestion,
  emptyForm,
  optionLetter,
  parseForm,
  saveQuestion,
  toForm,
  useUnsavedGuard,
  type FormType,
  type QuestionForm,
} from './utils'
import '../MySubjects/MySubjects.scss'
import './CustomBank.scss'

const TYPES: { value: FormType; label: string }[] = [
  { value: 'single_choice', label: '單選' },
  { value: 'multiple_choice', label: '多選' },
  { value: 'true_false', label: '是非' },
]

/**
 * [page] EditQuestion
 * 新增或編輯一題（單選、多選、是非）。題庫或題目不存在時改顯示對應畫面。
 */
function EditQuestion(): React.ReactElement {
  const { bankId = '', questionId } = useParams()
  // 只在開啟時讀取一次：編輯途中其他分頁的修改不會換掉正在輸入的內容，儲存時再比對
  const [opened] = useState(() => {
    const bank = getCustomBank(bankId)
    return { bank, original: bank?.questions.find((q) => q.id === questionId) }
  })
  if (!opened.bank) return <SubjectNotFound subjectId={bankId} />
  if (
    opened.bank.kind === 'vocabulary' ||
    (questionId !== undefined && !opened.original)
  )
    return <Navigate to={`/subjects/${bankId}`} replace />
  return <QuestionEditor bank={opened.bank} original={opened.original} />
}

function QuestionEditor({
  bank,
  original,
}: {
  bank: CustomBank
  original?: Question
}): React.ReactElement {
  const slideTo = useSlideNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from
  const [initial, setInitial] = useState<QuestionForm>(() =>
    original ? toForm(original) : emptyForm(),
  )
  const [form, setForm] = useState(initial)
  const [error, setError] =
    useState<
      Extract<ReturnType<typeof parseForm>, { error: unknown }>['error']
    >()
  const [saved, setSaved] = useState('')
  const [saving, setSaving] = useState(false)
  const questionRef = useRef<HTMLTextAreaElement>(null)

  // 只換題型不算輸入內容
  const dirty =
    JSON.stringify({ ...form, type: original && form.type }) !==
    JSON.stringify({ ...initial, type: original && initial.type })
  const confirmLeave = useUnsavedGuard(dirty && !saving)

  const leave = (): void => slideTo(from ?? `/subjects/${bank.id}`, 'down')
  const close = async (): Promise<void> => {
    if (await confirmLeave()) leave()
  }

  const update = (next: Partial<QuestionForm>): void => {
    setForm((prev) => ({ ...prev, ...next }))
    setError(undefined)
  }

  const setOption = (
    index: number,
    next: Partial<QuestionForm['options'][number]>,
  ): void =>
    update({
      options: form.options.map((option, i) =>
        i === index ? { ...option, ...next } : option,
      ),
    })

  // 單選只能有一個正確答案，多選可以切換
  const markCorrect = (index: number): void =>
    form.type === 'single_choice'
      ? update({
          options: form.options.map((option, i) => ({
            ...option,
            correct: i === index,
          })),
        })
      : setOption(index, { correct: !form.options[index].correct })

  const save = async (next: boolean): Promise<void> => {
    const result = parseForm(form, original?.id ?? '')
    if ('error' in result) {
      setError(result.error)
      return
    }
    setSaving(true)
    const updated = await saveQuestion(bank.id, result.question, original)
    if (!updated) {
      setSaving(false)
      return
    }
    if (!next) return leave()
    const blank = emptyForm(form.type)
    setInitial(blank)
    setForm(blank)
    setSaving(false)
    setSaved(`已儲存 #${updated.nextQuestionNumber - 1}`)
    window.scrollTo({ top: 0 })
    questionRef.current?.focus()
  }

  const remove = async (): Promise<void> => {
    if (!original || !(await deleteQuestion(bank.id, original))) return
    leave()
  }

  const multiple = form.type === 'multiple_choice'

  return (
    <div className="page my-subjects-page custom-bank-page">
      <button
        type="button"
        className="close-btn"
        aria-label="關閉"
        onClick={() => void close()}
      >
        <span className="material-symbols-rounded" aria-hidden="true">
          close
        </span>
      </button>
      <div className="page-container">
        <h1>{original ? `編輯題目 #${original.id}` : '新增題目'}</h1>
        <div role="status">
          {saved && (
            <div className="custom-bank-status">
              <span className="material-symbols-rounded" aria-hidden="true">
                check
              </span>
              <span>{saved}</span>
            </div>
          )}
        </div>
        <SegmentedControl
          className="my-subjects-switch"
          size="lg"
          label="題型"
          value={form.type}
          onChange={(type) => update(changeType(form, type))}
          options={TYPES}
        />
        <div className="custom-bank-section">
          <Field
            label="題目"
            error={error?.field === 'question' ? error.message : undefined}
          >
            <textarea
              ref={questionRef}
              className="custom-bank-textarea"
              aria-label="題目"
              rows={3}
              value={form.question}
              onChange={(e) => update({ question: e.target.value })}
            />
          </Field>

          {form.type === 'true_false' ? (
            <Field
              label="正確答案"
              error={error?.field === 'answer' ? error.message : undefined}
            >
              <div className="custom-bank-answer">
                <SegmentedControl<'' | 'O' | 'X'>
                  size="lg"
                  label="正確答案"
                  value={form.answer === null ? '' : form.answer ? 'O' : 'X'}
                  onChange={(value) => update({ answer: value === 'O' })}
                  options={[
                    { value: 'O', label: 'O 正確' },
                    { value: 'X', label: 'X 錯誤' },
                  ]}
                />
              </div>
            </Field>
          ) : (
            <Field
              label="選項與正確答案"
              note={multiple ? '可標示多個' : '標示一個'}
              error={error?.field === 'answer' ? error.message : undefined}
            >
              <div className="custom-bank-options">
                {form.options.map((option, index) => {
                  const letter = optionLetter(index)
                  return (
                    <div
                      key={index}
                      className={`custom-bank-option${option.correct ? ' correct' : ''}`}
                    >
                      <button
                        type="button"
                        className="custom-bank-option-mark"
                        role={multiple ? 'checkbox' : 'radio'}
                        aria-checked={option.correct}
                        aria-label={`選項 ${letter} 為正確答案`}
                        onClick={() => markCorrect(index)}
                      >
                        <span
                          className={`material-symbols-rounded${option.correct ? ' fill' : ''}`}
                          aria-hidden="true"
                        >
                          {option.correct
                            ? multiple
                              ? 'check_box'
                              : 'check_circle'
                            : multiple
                              ? 'check_box_outline_blank'
                              : 'radio_button_unchecked'}
                        </span>
                        {letter}
                      </button>
                      <input
                        type="text"
                        aria-label={`選項 ${letter}`}
                        autoComplete="off"
                        value={option.text}
                        onChange={(e) =>
                          setOption(index, { text: e.target.value })
                        }
                      />
                      {form.options.length > CUSTOM_BANK_LIMITS.minOptions && (
                        <button
                          type="button"
                          className="custom-bank-option-remove"
                          aria-label={`刪除選項 ${letter}`}
                          onClick={() =>
                            update({
                              options: form.options.filter(
                                (_, i) => i !== index,
                              ),
                            })
                          }
                        >
                          <span
                            className="material-symbols-rounded"
                            aria-hidden="true"
                          >
                            close
                          </span>
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
              {form.options.length < CUSTOM_BANK_LIMITS.maxOptions && (
                <button
                  type="button"
                  className="custom-bank-add"
                  onClick={() =>
                    update({
                      options: [...form.options, { text: '', correct: false }],
                    })
                  }
                >
                  <span className="material-symbols-rounded" aria-hidden="true">
                    add
                  </span>
                  新增選項
                </button>
              )}
            </Field>
          )}

          {original && (
            <section className="custom-bank-group">
              <button
                type="button"
                className="custom-bank-row danger"
                onClick={() => void remove()}
              >
                <span className="custom-bank-row-main">
                  <strong>刪除題目</strong>
                </span>
                <span
                  className="material-symbols-rounded custom-bank-icon"
                  aria-hidden="true"
                >
                  delete
                </span>
              </button>
            </section>
          )}
        </div>
      </div>
      <div className="custom-bank-dock">
        {!original && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void save(true)}
          >
            儲存並新增下一題
          </button>
        )}
        <button
          type="button"
          className="primary"
          disabled={saving}
          onClick={() => void save(false)}
        >
          儲存
        </button>
      </div>
    </div>
  )
}

export default EditQuestion
