import React from 'react'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { useCustomBankStatus } from '@/data/customBankStore'
import { useEnrollment } from '@/data/enrollmentStore'
import { isCustomBankId } from '@/schemas/custom-bank'
import './SubjectNotFound.scss'

/**
 * [component] SubjectNotFound
 * 網址指定的題庫不存在時的整頁畫面（題庫、測驗共用）：說明可能的原因，並提供前往其他頁面的按鈕
 */
function SubjectNotFound({
  subjectId,
  shared,
}: {
  subjectId: string
  /** 打開分享連結的結果：gone 不能加入，error 沒有讀到 */
  shared?: 'gone' | 'error'
}): React.ReactElement {
  const slideTo = useSlideNavigate()
  const hasSubjects = useEnrollment().enrolled.length > 0
  const status = useCustomBankStatus()
  const custom = isCustomBankId(subjectId)
  // 題庫可能還在，只是這次沒有讀到，不能說成找不到
  const unreadable = shared === 'error' || (custom && status === 'error')
  const gone = shared === 'gone' && !unreadable

  return (
    <div className="subject-not-found">
      <span className="material-symbols-rounded" aria-hidden="true">
        {unreadable ? 'error' : gone ? 'link_off' : 'search_off'}
      </span>
      <h1>
        {unreadable
          ? '無法讀取這個題庫'
          : gone
            ? '無法加入這個題庫'
            : '找不到這個題庫'}
      </h1>
      <p>
        {unreadable
          ? shared === 'error'
            ? '請確認網路後重新載入。'
            : '讀取自訂題庫時發生問題，請重新載入後再試一次。'
          : gone
            ? '作者可能已停止分享或刪除題庫，也可能是連結不完整。'
            : custom
              ? '這個題庫可能已被刪除，或儲存在其他裝置上。'
              : '這個題庫可能已被移除，或網址不正確。'}
      </p>
      <div className="subject-not-found-actions">
        {unreadable ? (
          <button
            type="button"
            className="primary"
            onClick={() => window.location.reload()}
          >
            重新載入
          </button>
        ) : (
          <button
            type="button"
            className="primary"
            onClick={() =>
              slideTo(hasSubjects ? '/subjects' : '/subjects?tab=catalog', 'up')
            }
          >
            {hasSubjects ? '前往我的題庫' : '探索題庫'}
          </button>
        )}
        <button type="button" onClick={() => slideTo('/', 'jump')}>
          回到首頁
        </button>
      </div>
    </div>
  )
}

export default SubjectNotFound
