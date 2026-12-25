import React from 'react'
import type { AnswerSnapshot } from '@/data/feedback'
import { findSubject } from '@/data/subjects'
import { isCustomBankId } from '@/schemas/custom-bank'
import { openFeedback } from '@/utils/feedbackModal'
import './QuestionReportButton.scss'

interface QuestionReportButtonProps {
  subjectId: string
  questionId: string
  /** 作答過的題目帶入作答與題庫答案，管理員才看得出問題 */
  answer?: AnswerSnapshot
  className?: string
}

/**
 * [component] QuestionReportButton
 * 題目旁的小旗子：打開回報彈窗，自動帶入題庫與題號。自訂題庫由使用者自行修改，不顯示。
 */
function QuestionReportButton({
  subjectId,
  questionId,
  answer,
  className,
}: QuestionReportButtonProps): React.ReactElement | null {
  if (isCustomBankId(subjectId)) return null
  const name = findSubject(subjectId)?.name ?? subjectId
  return (
    <button
      type="button"
      className={`question-report-btn${className ? ` ${className}` : ''}`}
      aria-label={`回報第 ${questionId} 題`}
      title="回報這題"
      onClick={(e) => {
        // 題目卡片本身可能可以點（例如展開），回報不要觸發
        e.stopPropagation()
        openFeedback({
          subjectId,
          questionId,
          label: `${name} #${questionId}`,
          answer,
        })
      }}
    >
      <span className="material-symbols-outlined" aria-hidden="true">
        flag
      </span>
    </button>
  )
}

export default QuestionReportButton
