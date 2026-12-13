import React, { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import SlideLink from '@/components/SlideLink/SlideLink'
import FeedbackModal from '@/components/FeedbackModal/FeedbackModal'
import { useAuth } from '@/data/authStore'
import {
  categoryOf,
  formatDateTime,
  statusOf,
  type Report,
} from '@/data/feedback'
import {
  hasNewUpdate,
  markSeen,
  readSeenAt,
  useMyReports,
} from '@/data/myReports'
import { findSubject } from '@/data/subjects'
import { usePageMeta } from '@/hooks/usePageMeta'
import './MyReports.scss'

/**
 * [page] MyReports
 * 自己送出的回報、處理進度與 Practions 的回覆。
 */
function MyReports(): React.ReactElement {
  usePageMeta('我的回報｜Practions', '查看回報的處理進度與回覆。')
  const auth = useAuth()
  const uid = auth.status === 'signed-in' ? auth.uid : undefined
  const { reports, error } = useMyReports()
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  // 進來時記住上次看過的時間，這次之前的新回覆才標「新回覆」
  const [seenAt] = useState(() => (uid ? readSeenAt(uid) : 0))

  // 看過了：設定的小圓點跟著消失（停在這頁時有新回覆也算看過）
  useEffect(() => {
    if (uid && reports) markSeen(uid)
  }, [uid, reports])

  if (auth.status === 'guest') return <Navigate to="/settings" replace />

  return (
    <div className="page">
      <div className="page-container my-reports-page">
        <h1>
          <SlideLink
            direction="pop"
            className="pre-path no-style"
            to="/settings"
          >
            設定 /
          </SlideLink>{' '}
          我的回報
        </h1>

        <button
          type="button"
          className="my-reports-new"
          onClick={() => setFeedbackOpen(true)}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            feedback
          </span>
          回報問題或建議
        </button>

        {error ? (
          <p className="my-reports-empty">讀取失敗，請確認網路後再試一次</p>
        ) : reports === null ? (
          <p className="my-reports-empty">正在載入…</p>
        ) : reports.length === 0 ? (
          <p className="my-reports-empty">
            還沒有回報。遇到問題或有想法，都歡迎告訴我們。
          </p>
        ) : (
          <ul className="my-reports-list">
            {reports.map((report) => (
              <ReportCard
                key={report.id}
                report={report}
                isNew={hasNewUpdate(report, seenAt)}
              />
            ))}
          </ul>
        )}
      </div>

      <FeedbackModal
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
      />
    </div>
  )
}

function ReportCard({
  report,
  isNew,
}: {
  report: Report
  isNew: boolean
}): React.ReactElement {
  const category = categoryOf(report.category)
  const subject = report.subjectId ? findSubject(report.subjectId) : null
  return (
    <li className="my-report">
      <div className="my-report-main">
        <div className="my-report-head">
          <span className="my-report-category">
            <span className="material-symbols-rounded" aria-hidden="true">
              {category.icon}
            </span>
            {category.label}
          </span>
          <span className={`my-report-status ${report.status}`}>
            {statusOf(report.status).student}
          </span>
        </div>
        <p className="my-report-message">{report.message}</p>
        <p className="my-report-meta">
          {formatDateTime(report.createdAt)}
          {subject && ` · ${subject.name}`}
        </p>
      </div>
      {report.reply && (
        <div className="my-report-reply">
          <p className="my-report-reply-title">
            Practions 回覆
            {isNew && (
              <>
                <span className="my-report-new-dot" aria-hidden="true" />
                <span className="visually-hidden">（新回覆）</span>
              </>
            )}
          </p>
          <p className="my-report-reply-text">{report.reply}</p>
        </div>
      )}
    </li>
  )
}

export default MyReports
