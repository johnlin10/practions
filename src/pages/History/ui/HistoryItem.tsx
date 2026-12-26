import React from 'react'
import SlideLink from '@/components/SlideLink/SlideLink'
import { reviewSummary } from '@/data/wrongQuestions'
import type { HistoryRecord } from '@/types'
import { flowModeOf, recordModeLabel, recordSubjectName } from '../meta'
import '../History.scss'

/**
 * [component] HistoryItem
 * 一筆紀錄的列：題庫名稱、類型與時間；右側測驗是正確率，練習是各項題數與橫條。
 * 紀錄頁、測驗頁與練習頁共用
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
  // 錯題複習、隨手練不是考試，不顯示分數：列出一次答對／重練答對／待加強的題數
  const review = reviewSummary(record)
  const share = (count: number): string =>
    `${(count / Math.max(review?.total ?? 0, 1)) * 100}%`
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
          · {/* 紀錄頁已依日期分組，只寫時間；其他頁面的最近紀錄要寫日期 */}
          {new Date(record.date).toLocaleString('zh-TW', {
            ...(from && { month: 'numeric', day: 'numeric' }),
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
          })}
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
        {review ? (
          <p className="practice-result">
            {/* 顏色與順序同橫條，0 題的用淡色 */}
            <span
              className="practice-result-counts"
              role="img"
              aria-label={`答對 ${review.first}、重練答對 ${review.retry}、待加強 ${review.remaining}`}
            >
              <span className={review.first ? 'first' : ''}>
                {review.first}
              </span>
              /
              <span className={review.retry ? 'retry' : ''}>
                {review.retry}
              </span>
              /
              <span className={review.remaining ? 'remaining' : ''}>
                {review.remaining}
              </span>
            </span>
            {/* 同紀錄單頁的橫條：一次答對（藍）、重練答對（橘）、待加強（底色） */}
            <span className="practice-result-bar" aria-hidden="true">
              <span style={{ width: share(review.first) }} />
              <span className="retry" style={{ width: share(review.retry) }} />
            </span>
          </p>
        ) : (
          <p className="correct-rate">
            {record.results?.overallCorrectRate || record.correctRate || '0%'}
          </p>
        )}
      </div>
    </SlideLink>
  )
}

export default HistoryItem
