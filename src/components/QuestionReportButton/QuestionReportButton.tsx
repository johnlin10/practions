import React from 'react'
import { findSubject } from '@/data/subjects'
import { openFeedback } from '@/utils/feedbackModal'
import './QuestionReportButton.scss'

interface QuestionReportButtonProps {
  subjectId: string
  questionId: string
  className?: string
}

/**
 * [component] QuestionReportButton
 * 題目旁的小旗子：打開回報彈窗，自動帶入題庫與題號。
 */
function QuestionReportButton({
  subjectId,
  questionId,
  className,
}: QuestionReportButtonProps): React.ReactElement {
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
        openFeedback({ subjectId, questionId, label: `${name} #${questionId}` })
      }}
    >
      <span className="material-symbols-outlined" aria-hidden="true">
        flag
      </span>
    </button>
  )
}

export default QuestionReportButton
