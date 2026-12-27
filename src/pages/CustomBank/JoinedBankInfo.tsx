import React, { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { CustomBankOfflineError, useJoinedBanks } from '@/data/customBankStore'
import {
  archiveSubject,
  enrollSubject,
  useEnrollment,
} from '@/data/enrollmentStore'
import { leaveBank } from '@/data/sharedBanks'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { useSwipeToClose } from '@/hooks/useSwipeToClose'
import type { JoinedBank } from '@/schemas/custom-bank'
import { showAlert, showConfirm } from '@/utils/dialog'
import { openFeedback } from '@/utils/feedbackModal'
import { sendBankLink } from './useShareBank'
import '../MySubjects/MySubjects.scss'
import './CustomBank.scss'

/**
 * [page] JoinedBankInfo
 * 加入的別人分享的題庫：作者、更新狀態、回報、封存與移除（網址與編輯自己的題庫相同）
 */
function JoinedBankInfo({ bankId }: { bankId: string }): React.ReactElement {
  const slideTo = useSlideNavigate()
  const pageRef = useRef<HTMLDivElement>(null)
  const from = (useLocation().state as { from?: string } | null)?.from
  const enrolled = useEnrollment().enrolled.includes(bankId)
  const live = useJoinedBanks().get(bankId)
  // 移除後、離開這頁前仍顯示原本的內容
  const [last, setLast] = useState(live)
  useEffect(() => {
    if (live) setLast(live)
  }, [live])
  const [busy, setBusy] = useState(false)

  const close = (): void => slideTo(from ?? '/subjects', 'down')
  useSwipeToClose(pageRef, close)

  const { bank, author, ownerUid, stopped } = (live ?? last) as JoinedBank
  const isVocabulary = bank.kind === 'vocabulary'

  const archive = async (): Promise<void> => {
    if (!enrolled) {
      enrollSubject(bankId)
      return
    }
    const ok = await showConfirm(
      `封存「${bank.name}」會將它從我的題庫移出，作答紀錄會保留，可以從探索題庫重新加入。`,
      { title: '要封存這個題庫嗎？', confirmText: '封存' },
    )
    if (!ok) return
    archiveSubject(bankId)
    slideTo('/subjects', 'down')
  }

  const remove = async (): Promise<void> => {
    const ok = await showConfirm(
      stopped
        ? `作者已停止分享，移除後無法再加入。作答紀錄仍會保留。${enrolled ? '\n\n如果只是暫時不用，可以改為封存。' : ''}`
        : '作答紀錄仍會保留，之後可以用同一個連結重新加入。',
      { title: '要移除這個題庫嗎？', confirmText: '移除', danger: true },
    )
    if (!ok) return
    setBusy(true)
    try {
      await leaveBank(bankId)
      slideTo('/subjects', 'down', { replace: true })
    } catch (error) {
      console.error('[JoinedBankInfo] 移除題庫失敗：', error)
      setBusy(false)
      void showAlert(
        error instanceof CustomBankOfflineError
          ? '連上網路後才能移除。'
          : '題庫沒有移除，請再試一次。',
        { title: '無法移除' },
      )
    }
  }

  const facts = [
    ['說明', bank.description || '未填寫'],
    [
      isVocabulary ? '單字數' : '題數',
      `${bank.questions.length.toLocaleString()} ${isVocabulary ? '個' : '題'}`,
    ],
    [
      '最後更新',
      new Date(bank.updatedAt).toLocaleDateString('zh-TW', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }),
    ],
  ]

  return (
    <div className="page my-subjects-page custom-bank-page" ref={pageRef}>
      <button
        type="button"
        className="close-btn"
        aria-label="關閉"
        onClick={close}
      >
        <span className="material-symbols-rounded" aria-hidden="true">
          close
        </span>
      </button>
      <div className="page-container">
        <h1>{bank.name}</h1>
        <div
          className={`custom-bank-status${stopped ? ' warn' : ''}`}
          role="status"
        >
          <span className="material-symbols-rounded" aria-hidden="true">
            {stopped ? 'link_off' : 'link'}
          </span>
          <span>
            {stopped
              ? `${author || '作者'}已停止分享，不會再收到更新`
              : `由 ${author || '未設定暱稱'} 分享，更新後會自動收到`}
          </span>
        </div>
        <div className="custom-bank-section after-status">
          <section className="custom-bank-group has-title">
            <h5>題庫資料</h5>
            {facts.map(([label, value]) => (
              <div key={label} className="custom-bank-row">
                <span className="custom-bank-row-main">
                  <strong>{label}</strong>
                </span>
                <span className="custom-bank-meta fact">{value}</span>
              </div>
            ))}
          </section>
          {stopped && (
            <p className="custom-bank-note">
              目前是最後發布的版本，練習、測驗與紀錄都不受影響。
            </p>
          )}
          <section className="custom-bank-group has-title">
            <h5>管理</h5>
            {!stopped && (
              <button
                type="button"
                className="custom-bank-row"
                onClick={() => void sendBankLink(bank)}
              >
                <span className="custom-bank-row-main">
                  <strong>分享連結</strong>
                </span>
                <span
                  className="material-symbols-rounded custom-bank-icon"
                  aria-hidden="true"
                >
                  ios_share
                </span>
              </button>
            )}
            <button
              type="button"
              className="custom-bank-row"
              onClick={() =>
                openFeedback({
                  subjectId: bankId,
                  questionId: '',
                  label: bank.name,
                  shared: true,
                  bankOwnerUid: ownerUid ?? undefined,
                })
              }
            >
              <span className="custom-bank-row-main">
                <strong>回報題庫問題</strong>
                <span className="custom-bank-meta">題目有誤，或內容不適當</span>
              </span>
              <span
                className="material-symbols-rounded custom-bank-icon"
                aria-hidden="true"
              >
                chevron_right
              </span>
            </button>
            <button
              type="button"
              className="custom-bank-row"
              onClick={() => void archive()}
            >
              <span className="custom-bank-row-main">
                <strong>{enrolled ? '封存題庫' : '解除封存'}</strong>
                <span className="custom-bank-meta">
                  {enrolled
                    ? '從我的題庫移除，保留作答紀錄'
                    : '重新加入我的題庫'}
                </span>
              </span>
            </button>
            <button
              type="button"
              className="custom-bank-row danger"
              disabled={busy}
              onClick={() => void remove()}
            >
              <span className="custom-bank-row-main">
                <strong>移除題庫</strong>
              </span>
            </button>
          </section>
        </div>
      </div>
    </div>
  )
}

export default JoinedBankInfo
