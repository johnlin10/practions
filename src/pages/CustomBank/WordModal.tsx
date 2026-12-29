import React, { useEffect, useRef, useState } from 'react'
import Modal from '@/components/Modal/Modal'
import type { VocabularyQuestion } from '@/types/questions'
import CategoryField from './CategoryField'
import Field from './Field'
import OfflineNote from './OfflineNote'
import { customQuestionSchema } from '@/schemas/custom-bank'
import { deleteQuestion, saveQuestion, useUnsavedGuard } from './utils'

interface WordModalProps {
  bankId: string
  open: boolean
  // 要編輯的單字；新增時為空
  word?: VocabularyQuestion
  // 題庫裡已經用過的分類
  categories: string[]
  // 已同步的題庫目前離線，不能儲存
  offline: boolean
  onClose: () => void
}

/**
 * [component] WordModal
 * 新增或編輯一個單字。新增時可以連續輸入；彈窗每次開啟由外層換 key，內容從頭開始。
 */
function WordModal({
  bankId,
  open,
  word,
  categories,
  offline,
  onClose,
}: WordModalProps): React.ReactElement {
  const [english, setEnglish] = useState(word?.english ?? '')
  const [chinese, setChinese] = useState(word?.chinese ?? '')
  const [category, setCategory] = useState(word?.category ?? '')
  const [error, setError] = useState<{ field: string; message: string }>()
  const [saved, setSaved] = useState('')
  const [saving, setSaving] = useState(false)
  const englishRef = useRef<HTMLInputElement>(null)
  const confirmLeave = useUnsavedGuard(
    open &&
      !saving &&
      (english !== (word?.english ?? '') ||
        chinese !== (word?.chinese ?? '') ||
        category !== (word?.category ?? '')),
  )

  // 等彈窗打開（Modal 的 effect 會先把焦點放在彈窗本身）再移到英文欄
  useEffect(() => {
    if (open && !word) englishRef.current?.focus()
  }, [open, word])

  const close = async (): Promise<void> => {
    if (await confirmLeave()) onClose()
  }

  const save = async (next: boolean): Promise<void> => {
    if (saving || offline) return
    const result = customQuestionSchema.safeParse({
      type: 'vocabulary',
      id: word?.id ?? '1',
      english,
      chinese,
      category,
    })
    if (!result.success) {
      const [issue] = result.error.issues
      setError({ field: String(issue.path[0]), message: issue.message })
      return
    }
    setError(undefined)
    setSaving(true)
    const bank = await saveQuestion(
      bankId,
      { ...result.data, id: word?.id ?? '' },
      word,
    )
    setSaving(false)
    if (!bank) return
    if (!next) return onClose()
    setSaved(`已新增「${english.trim()}」`)
    setEnglish('')
    setChinese('')
    setCategory('')
    englishRef.current?.focus()
  }

  const remove = async (): Promise<void> => {
    if (word && (await deleteQuestion(bankId, word))) onClose()
  }

  return (
    <Modal
      open={open}
      onClose={() => void close()}
      title={word ? '編輯單字' : '新增單字'}
      actions={
        <>
          <button
            type="submit"
            form="custom-bank-word"
            className="custom-bank-primary"
            disabled={saving || offline}
          >
            {saving ? '儲存中' : word ? '儲存' : '儲存並新增下一個'}
          </button>
          {word ? (
            <button
              type="button"
              className="custom-bank-danger"
              disabled={saving || offline}
              onClick={() => void remove()}
            >
              刪除單字
            </button>
          ) : (
            <button
              type="button"
              disabled={saving || offline}
              onClick={() => void save(false)}
            >
              儲存
            </button>
          )}
          <button type="button" onClick={() => void close()}>
            取消
          </button>
        </>
      }
    >
      <form
        id="custom-bank-word"
        className="custom-bank-form"
        onSubmit={(e) => {
          e.preventDefault()
          void save(!word)
        }}
      >
        <Field
          label="英文"
          error={error?.field === 'english' ? error.message : undefined}
        >
          <input
            ref={englishRef}
            type="text"
            className="custom-bank-input"
            aria-label="英文"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            value={english}
            onChange={(e) => setEnglish(e.target.value)}
          />
        </Field>
        <Field
          label="中文"
          error={error && error.field !== 'english' ? error.message : undefined}
        >
          <input
            type="text"
            className="custom-bank-input"
            aria-label="中文"
            autoComplete="off"
            value={chinese}
            onChange={(e) => setChinese(e.target.value)}
          />
        </Field>
        <CategoryField
          value={category}
          categories={categories}
          onChange={setCategory}
        />
        <div className="custom-bank-meta" role="status">
          {offline ? <OfflineNote /> : saved}
        </div>
      </form>
    </Modal>
  )
}

export default WordModal
