import React from 'react'
import SegmentedControl from '@/components/SegmentedControl/SegmentedControl'
import { CUSTOM_BANK_LIMITS } from '@/schemas/custom-bank'
import CategoryField from './CategoryField'
import Field from './Field'
import {
  changeType,
  optionLetter,
  type FormError,
  type FormType,
  type QuestionForm,
} from './utils'

const TYPES: { value: FormType; label: string }[] = [
  { value: 'single_choice', label: '單選' },
  { value: 'multiple_choice', label: '多選' },
  { value: 'true_false', label: '是非' },
]

interface QuestionTypeSwitchProps {
  form: QuestionForm
  onChange: (form: QuestionForm) => void
}

/**
 * [component] QuestionTypeSwitch
 * 切換題型，題目與選項都保留
 */
export function QuestionTypeSwitch({
  form,
  onChange,
}: QuestionTypeSwitchProps): React.ReactElement {
  return (
    <SegmentedControl
      className="my-subjects-switch"
      size="lg"
      label="題型"
      value={form.type}
      onChange={(type) => onChange(changeType(form, type))}
      options={TYPES}
    />
  )
}

interface QuestionFieldsProps {
  form: QuestionForm
  // 題庫裡已經用過的分類
  categories: string[]
  error?: FormError
  questionRef?: React.Ref<HTMLTextAreaElement>
  onChange: (form: QuestionForm) => void
}

/**
 * [component] QuestionFields
 * 題目、選項、正確答案與分類的欄位（編輯題目、匯入時修正共用）
 */
export function QuestionFields({
  form,
  categories,
  error,
  questionRef,
  onChange,
}: QuestionFieldsProps): React.ReactElement {
  const update = (next: Partial<QuestionForm>): void =>
    onChange({ ...form, ...next })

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

  const multiple = form.type === 'multiple_choice'

  return (
    <>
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
                    onChange={(e) => setOption(index, { text: e.target.value })}
                  />
                  {form.options.length > CUSTOM_BANK_LIMITS.minOptions && (
                    <button
                      type="button"
                      className="custom-bank-option-remove"
                      aria-label={`刪除選項 ${letter}`}
                      onClick={() =>
                        update({
                          options: form.options.filter((_, i) => i !== index),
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

      <CategoryField
        value={form.category}
        categories={categories}
        error={error?.field === 'category' ? error.message : undefined}
        onChange={(category) => update({ category })}
      />
    </>
  )
}
