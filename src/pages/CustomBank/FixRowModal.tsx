import React, { useState } from 'react'
import Modal from '@/components/Modal/Modal'
import CategoryField from './CategoryField'
import Field from './Field'
import { QuestionFields, QuestionTypeSwitch } from './QuestionFields'
import { parseWord, type ImportRow } from './table'
import { parseForm, type FormError } from './utils'

interface FixRowModalProps {
  open: boolean
  row: ImportRow
  // 題庫裡已經用過的分類
  categories: string[]
  onClose: () => void
  onApply: (row: ImportRow) => void
  onSkip: () => void
}

/**
 * [component] FixRowModal
 * 修正匯入內容中有問題的一列。彈窗每次開啟由外層換 key，內容從頭開始。
 */
function FixRowModal({
  open,
  row,
  categories,
  onClose,
  onApply,
  onSkip,
}: FixRowModalProps): React.ReactElement {
  const [form, setForm] = useState(row.form)
  const [word, setWord] = useState(row.word)
  // 單字的錯誤顯示在最下面，不分欄位
  const [error, setError] = useState<FormError>()

  const apply = (): void => {
    if (form) {
      const result = parseForm(form, row.id)
      if ('error' in result) return setError(result.error)
      onApply({ ...row, form, question: result.question, message: undefined })
    } else if (word) {
      const result = parseWord(word, row.id)
      if ('message' in result)
        return setError({ field: 'answer', message: result.message })
      onApply({ ...row, word, question: result.question, message: undefined })
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`修正第 ${row.line} 列`}
      className="custom-bank-fix"
      actions={
        <>
          <button
            type="submit"
            form="custom-bank-fix"
            className="custom-bank-primary"
          >
            套用
          </button>
          <button type="button" onClick={onSkip}>
            略過這一{form ? '題' : '個單字'}
          </button>
        </>
      }
    >
      <form
        id="custom-bank-fix"
        className="custom-bank-form"
        onSubmit={(e) => {
          e.preventDefault()
          apply()
        }}
      >
        <p className="custom-bank-reason">{row.message}</p>
        {form && (
          <>
            <QuestionTypeSwitch
              form={form}
              onChange={(next) => {
                setForm(next)
                setError(undefined)
              }}
            />
            <QuestionFields
              form={form}
              categories={categories}
              error={error}
              onChange={(next) => {
                setForm(next)
                setError(undefined)
              }}
            />
          </>
        )}
        {word && (
          <>
            {(['english', 'chinese'] as const).map((key) => {
              const label = key === 'english' ? '英文' : '中文'
              return (
                <Field
                  key={key}
                  label={label}
                  error={key === 'chinese' ? error?.message : undefined}
                >
                  <input
                    type="text"
                    className="custom-bank-input"
                    aria-label={label}
                    autoCapitalize="none"
                    autoComplete="off"
                    value={word[key]}
                    onChange={(e) => {
                      setWord({ ...word, [key]: e.target.value })
                      setError(undefined)
                    }}
                  />
                </Field>
              )
            })}
            <CategoryField
              value={word.category}
              categories={categories}
              onChange={(category) => {
                setWord({ ...word, category })
                setError(undefined)
              }}
            />
          </>
        )}
      </form>
    </Modal>
  )
}

export default FixRowModal
