import React from 'react'
import { useLocation } from 'react-router-dom'
import { useJoinedBanks } from '@/data/customBankStore'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { CUSTOM_BANK_LIMITS } from '@/schemas/custom-bank'
import type { SubjectConfig } from '@/types/quiz-flows'
import './BankNotReady.scss'

/**
 * [component] BankNotReady
 * 自訂題庫的題目不足以開始作答時，測驗、練習與題庫頁顯示的說明與「編輯題庫」按鈕（別人分享的為「題庫資訊」）
 */
function BankNotReady({
  subject,
}: {
  subject: SubjectConfig
}): React.ReactElement {
  const slideTo = useSlideNavigate()
  const { pathname } = useLocation()
  const joined = useJoinedBanks().has(subject.id)
  return (
    <div className="bank-not-ready">
      <p>
        {subject.baseQuestionType === 'vocabulary'
          ? `至少需要 ${CUSTOM_BANK_LIMITS.minWords} 個不同的單字才能開始練習。`
          : '這個題庫尚未新增題目。'}
      </p>
      <button
        type="button"
        onClick={() =>
          slideTo(`/subjects/${subject.id}`, 'up', {
            state: { from: pathname },
          })
        }
      >
        {joined ? '題庫資訊' : '編輯題庫'}
      </button>
    </div>
  )
}

export default BankNotReady
