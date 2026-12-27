import React, { useEffect, useId, useRef, useState } from 'react'
import Modal from '@/components/Modal/Modal'
import { signIn, submitFeedback, useAuth } from '@/data/authStore'
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_MAX_LENGTH,
  issuesFor,
  buildFeedback,
  describeDevice,
  issueOf,
  type FeedbackCategory,
  type QuestionIssue,
} from '@/data/feedback'
import { closeFeedback, useFeedbackRequest } from '@/utils/feedbackModal'
import { showAlert } from '@/utils/dialog'
import packageJson from '../../../package.json'
import './FeedbackModal.scss'

/**
 * [component] FeedbackModal
 * 回報問題或建議的彈窗（全站一個，掛在 App；用 openFeedback 打開）。
 * 只限登入；未登入時改顯示登入按鈕。從題目點進來時帶入題庫與題號，類別固定為「題目有誤」。
 */
function FeedbackModal(): React.ReactElement {
  const { open, target } = useFeedbackRequest()
  const onClose = closeFeedback
  const auth = useAuth()
  const signedIn = auth.status === 'signed-in'
  const [category, setCategory] = useState<FeedbackCategory | null>(null)
  // 從題目回報時要先選問題種類
  const [issue, setIssue] = useState<QuestionIssue | null>(null)
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const [error, setError] = useState('')
  const messageId = useId()
  const messageRef = useRef<HTMLTextAreaElement>(null)

  // 每次打開都從頭開始；從題目點進來時固定為「題目有誤」
  useEffect(() => {
    if (!open) return
    setCategory(target ? 'question' : null)
    setIssue(null)
    setMessage('')
    setError('')
  }, [open, target])

  const trimmed = message.trim()
  const canSend =
    signedIn &&
    category !== null &&
    (!target || issue !== null) &&
    trimmed.length > 0 &&
    !sending

  const close = (): void => {
    if (!sending) onClose()
  }

  const handleSend = async (): Promise<void> => {
    if (!canSend || !category) return
    setSending(true)
    setError('')
    try {
      const result = await submitFeedback(
        buildFeedback(category, message, target, issue ?? ''),
      )
      onClose()
      void showAlert(
        result === 'queued'
          ? '已送出，連上網路後會自動傳送。謝謝你的回報！'
          : '已收到你的回報，謝謝！',
      )
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  const handleSignIn = async (): Promise<void> => {
    if (signingIn) return
    setSigningIn(true)
    try {
      await signIn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSigningIn(false)
    }
  }

  // 會自動附上的資訊，讓同學知道送出了什麼
  const attached = [
    target?.label,
    target?.answer && `你的作答 ${target.answer.answer}`,
    describeDevice(),
    `v${packageJson.version}`,
  ].filter(Boolean)

  // 類別或問題種類的選項（兩欄按鈕）
  function renderChoices<T extends string>(
    label: string,
    options: readonly { id: T; label: string; icon: string }[],
    selected: T | null,
    onSelect: (id: T) => void,
  ): React.ReactElement {
    return (
      <div className="feedback-categories" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={selected === o.id}
            className={selected === o.id ? 'active' : undefined}
            disabled={sending}
            onClick={() => {
              onSelect(o.id)
              messageRef.current?.focus()
            }}
          >
            <span className="material-symbols-rounded" aria-hidden="true">
              {o.icon}
            </span>
            {o.label}
          </button>
        ))}
      </div>
    )
  }

  return (
    <Modal
      open={open}
      onClose={close}
      // 從題目開啟時只能回報題目有誤，不顯示類別
      title={
        !target
          ? '回報問題或建議'
          : target.questionId
            ? '回報題目有誤'
            : '回報題庫問題'
      }
      className="feedback-modal"
      actions={
        signedIn ? (
          <>
            <button type="button" disabled={sending} onClick={close}>
              取消
            </button>
            <button
              type="button"
              className="feedback-send-btn"
              disabled={!canSend}
              onClick={() => void handleSend()}
            >
              {sending ? '送出中…' : '送出'}
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={close}>
              取消
            </button>
            <button
              type="button"
              className="feedback-send-btn"
              disabled={signingIn || auth.status === 'checking'}
              onClick={() => void handleSignIn()}
            >
              {signingIn ? '登入中…' : '使用 Google 登入'}
            </button>
          </>
        )
      }
    >
      <div className="feedback-body">
        {!signedIn ? (
          <p className="feedback-guest">
            登入後才能回報，之後也能在「設定」的「我的回報」看到處理進度。
          </p>
        ) : (
          <>
            {target
              ? renderChoices(
                  '哪一種問題',
                  issuesFor(target.shared),
                  issue,
                  setIssue,
                )
              : renderChoices(
                  '想回報什麼',
                  FEEDBACK_CATEGORIES,
                  category,
                  setCategory,
                )}
            <label htmlFor={messageId} className="feedback-label">
              說明
            </label>
            <textarea
              ref={messageRef}
              id={messageId}
              className="feedback-message"
              value={message}
              maxLength={FEEDBACK_MAX_LENGTH}
              rows={5}
              placeholder={
                target
                  ? (issueOf(issue ?? '')?.placeholder ?? '先選問題種類')
                  : '發生了什麼事？你覺得應該怎麼樣？'
              }
              disabled={sending}
              onChange={(e) => setMessage(e.target.value)}
            />
            <div className="feedback-meta">
              <span>會附上：{attached.join('、')}</span>
              <span className="feedback-count">
                {trimmed.length}/{FEEDBACK_MAX_LENGTH}
              </span>
            </div>
            {target?.shared && (
              <div className="feedback-meta">
                <span>
                  回報由 Practions
                  處理，內容之後可能提供給題庫作者，但不會透露你的身分。
                </span>
              </div>
            )}
          </>
        )}
        {error && (
          <p className="feedback-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

export default FeedbackModal
