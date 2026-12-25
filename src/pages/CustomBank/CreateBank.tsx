import React, { useRef, useState } from 'react'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { useSwipeToClose } from '@/hooks/useSwipeToClose'
import { useAuth } from '@/data/authStore'
import { createCustomBank } from '@/data/customBankStore'
import { enrollSubject } from '@/data/enrollmentStore'
import { CUSTOM_BANK_LIMITS, type CustomBankKind } from '@/schemas/custom-bank'
import Field from './Field'
import { showSaveError, useUnsavedGuard } from './utils'
import '../MySubjects/MySubjects.scss'
import './CustomBank.scss'

const KINDS: { value: CustomBankKind; title: string; text: string }[] = [
  {
    value: 'questions',
    title: '題目',
    text: '單選、多選與是非，可混合在同一個題庫',
  },
  {
    value: 'vocabulary',
    title: '單字',
    text: '英文與中文，使用單字的作答方式練習',
  },
]

/**
 * [page] CreateBank
 * 建立自訂題庫：選擇種類、填寫名稱與說明，建立後直接進入編輯頁
 */
function CreateBank(): React.ReactElement {
  const slideTo = useSlideNavigate()
  const pageRef = useRef<HTMLDivElement>(null)
  const guest = useAuth().status === 'guest'
  const [kind, setKind] = useState<CustomBankKind>('questions')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [saving, setSaving] = useState(false)
  const confirmLeave = useUnsavedGuard(
    !saving && Boolean(name.trim() || description.trim()),
  )

  const close = async (): Promise<void> => {
    if (await confirmLeave()) slideTo('/subjects?tab=catalog', 'down')
  }
  useSwipeToClose(
    pageRef,
    () => void close(),
    !saving,
    Boolean(name.trim() || description.trim()),
  )

  const create = async (): Promise<void> => {
    setSaving(true)
    try {
      const bank = await createCustomBank(kind, {
        name,
        description,
        questions: [],
      })
      enrollSubject(bank.id, { activate: true })
      slideTo(`/subjects/${bank.id}`, 'jump', {
        replace: true,
        state: { from: '/subjects' },
      })
    } catch (error) {
      setSaving(false)
      showSaveError(error)
    }
  }

  return (
    <div className="page my-subjects-page custom-bank-page" ref={pageRef}>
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
        <h1>建立題庫</h1>
        <div className="custom-bank-section">
          <section
            className="custom-bank-group has-title"
            role="radiogroup"
            aria-labelledby="custom-bank-kind"
          >
            <h5 id="custom-bank-kind">種類</h5>
            {KINDS.map(({ value, title, text }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={kind === value}
                className="custom-bank-row"
                onClick={() => setKind(value)}
              >
                <span
                  className={`material-symbols-rounded custom-bank-icon${kind === value ? ' on' : ''}`}
                  aria-hidden="true"
                >
                  {kind === value
                    ? 'radio_button_checked'
                    : 'radio_button_unchecked'}
                </span>
                <span className="custom-bank-row-main">
                  <strong>{title}</strong>
                  <span className="custom-bank-meta">{text}</span>
                </span>
              </button>
            ))}
          </section>
          <p className="custom-bank-note">建立後無法變更種類。</p>
          <Field
            label="名稱"
            note={`${name.length}/${CUSTOM_BANK_LIMITS.name}`}
          >
            <input
              type="text"
              className="custom-bank-input"
              aria-label="名稱"
              maxLength={CUSTOM_BANK_LIMITS.name}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field
            label="說明（選填）"
            note={`${description.length}/${CUSTOM_BANK_LIMITS.description}`}
          >
            <textarea
              className="custom-bank-textarea"
              aria-label="說明"
              rows={3}
              maxLength={CUSTOM_BANK_LIMITS.description}
              placeholder="例如：範圍、教材或考試日期"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <p className="custom-bank-note">
            {guest
              ? '題庫只會儲存在這台裝置，清除瀏覽器資料時會一併刪除。'
              : '題庫會自動同步到帳號，在其他裝置登入也能使用。'}
          </p>
        </div>
      </div>
      <div className="custom-bank-dock">
        <button
          type="button"
          className="primary"
          disabled={!name.trim() || saving}
          onClick={() => void create()}
        >
          建立
        </button>
      </div>
    </div>
  )
}

export default CreateBank
