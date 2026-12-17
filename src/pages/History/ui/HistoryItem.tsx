import React from 'react'
import SlideLink from '@/components/SlideLink/SlideLink'
import { reviewSummary } from '@/data/wrongQuestions'
import type { HistoryRecord } from '@/types'
import { flowModeOf, recordModeLabel, recordSubjectName } from '../meta'
import '../History.scss'

/**
 * [component] HistoryItem
 * 一筆紀錄的列：題庫名稱、類型與編號、右側正確率。紀錄頁與測驗頁共用
 */
function HistoryItem({
  record,
  to,
  from,
}: {
  record: HistoryRecord
  to: string
  // 從列表以外的頁面打開時，關閉後回到那一頁
  from?: string
}): React.ReactElement {
  const flowMode = flowModeOf(record)
  // 錯題複習、隨手練：顯示答對的題數（含再練答對），不顯示正確率
  const review = reviewSummary(record)
  // 官方模擬：顯示通過與否
  const officialPassed =
    flowMode === 'pvqc_official' ? record.results?.overallPassed : undefined

  return (
    <SlideLink
      className="history-item no-style"
      to={to}
      direction="up"
      state={from ? { from } : undefined}
    >
      <div className="history-info">
        <p className="history-subject">{recordSubjectName(record)}</p>
        <p>
          <span
            className={
              flowMode === 'review'
                ? 'review-label'
                : flowMode === 'practice'
                  ? 'practice-label'
                  : undefined
            }
          >
            {recordModeLabel(record)}
          </span>{' '}
          · #
          {new Date(record.date)
            .toLocaleString('zh-TW', {
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              hour12: false,
            })
            .replace(/[/-]/g, '')
            .replace(/[\s:]/g, '')}
          {typeof officialPassed === 'boolean' && (
            <>
              {' · '}
              <span
                className={`official-result ${
                  officialPassed ? 'passed' : 'failed'
                }`}
              >
                {officialPassed ? '通過' : '未通過'}
              </span>
            </>
          )}
        </p>
        <p className={`correct-rate${flowMode === 'review' ? ' review' : ''}`}>
          {review ? (
            <>
              {review.first + review.retry}
              {/* 總題數是次要資訊，小字淡色 */}
              <span className="correct-total">/{review.total}</span>
            </>
          ) : (
            record.results?.overallCorrectRate || record.correctRate || '0%'
          )}
        </p>
      </div>
    </SlideLink>
  )
}

export default HistoryItem
