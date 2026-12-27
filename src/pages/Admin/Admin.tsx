import React, { useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import SlideLink from '@/components/SlideLink/SlideLink'
import SegmentedControl from '@/components/SegmentedControl/SegmentedControl'
import Modal from '@/components/Modal/Modal'
import { useAuth } from '@/data/authStore'
import {
  ADMIN_UID,
  FEEDBACK_STATUSES,
  REPLY_MAX_LENGTH,
  categoryOf,
  reportLabel,
  formatDateTime,
  statusOf,
  type FeedbackStatus,
  type Report,
} from '@/data/feedback'
import { findSubject } from '@/data/subjects'
// 管理員一定已登入，雲端模組早就載入了；這頁本身另外打包，不影響一般同學
import {
  deleteReport,
  fetchShared,
  getNicknames,
  loadShared,
  removeSharedBank,
  updateReport,
  watchAllReports,
} from '@/data/cloud'
import { isCustomBankId } from '@/schemas/custom-bank'
import { showConfirm } from '@/utils/dialog'
import { usePageMeta } from '@/hooks/usePageMeta'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import './Admin.scss'

type Filter = FeedbackStatus | 'all'

/**
 * [page] Admin
 * 管理員頁面：查看全部回報、回覆與調整階段。
 * 入口只在管理員登入時顯示；其他人打開會被導回首頁，資料本身由 firestore.rules 保護。
 */
function Admin(): React.ReactElement {
  usePageMeta('管理回報｜Practions', '查看與回覆同學的回報。')
  const auth = useAuth()
  const isAdmin = auth.status === 'signed-in' && auth.uid === ADMIN_UID

  const [reports, setReports] = useState<Report[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [nicknames, setNicknames] = useState<Map<string, string>>(new Map())
  const [filter, setFilter] = useState<Filter>('new')
  const [editing, setEditing] = useState<Report | null>(null)

  // 即時監聽全部回報
  useEffect(() => {
    if (!isAdmin) return
    return watchAllReports(setReports, (error) => {
      console.error('[admin] 讀取回報失敗：', error)
      setLoadError('讀取回報失敗，請確認網路後重新整理')
    })
  }, [isAdmin])

  // 補上還沒讀過的回報者暱稱
  const uidKey = useMemo(
    () => [...new Set(reports?.map((r) => r.uid) ?? [])].sort().join(','),
    [reports],
  )
  useEffect(() => {
    if (!uidKey) return
    let cancelled = false
    void getNicknames(uidKey.split(',')).then((map) => {
      if (!cancelled) setNicknames(map)
    })
    return () => {
      cancelled = true
    }
  }, [uidKey])

  if (auth.status === 'checking') {
    return (
      <div className="page">
        <div className="page-container">
          <p className="admin-empty">正在確認登入狀態…</p>
        </div>
      </div>
    )
  }
  if (!isAdmin) return <Navigate to="/" replace />

  const counts = new Map<Filter, number>([['all', reports?.length ?? 0]])
  reports?.forEach((r) => counts.set(r.status, (counts.get(r.status) ?? 0) + 1))
  const shown =
    reports?.filter((r) => filter === 'all' || r.status === filter) ?? []

  const filterOptions = [
    ...FEEDBACK_STATUSES.map((s) => ({
      value: s.id as Filter,
      label: `${s.admin} ${counts.get(s.id) ?? 0}`,
    })),
    { value: 'all' as Filter, label: `全部 ${counts.get('all')}` },
  ]

  const reporterName = (uid: string) =>
    nicknames.get(uid) ?? `未設定暱稱 · ${uid.slice(0, 6)}`

  return (
    <div className="page">
      <div className="page-container admin-page">
        <h1>
          <SlideLink direction="pop" className="pre-path no-style" to="/me">
            個人中心 /
          </SlideLink>{' '}
          管理回報
        </h1>

        <SegmentedControl
          className="admin-filter"
          options={filterOptions}
          value={filter}
          onChange={setFilter}
          label="依階段篩選"
          size="lg"
        />

        {loadError ? (
          <p className="admin-empty">{loadError}</p>
        ) : reports === null ? (
          <p className="admin-empty">正在載入回報…</p>
        ) : shown.length === 0 ? (
          <p className="admin-empty">沒有回報</p>
        ) : (
          <ul className="admin-list">
            {shown.map((report) => {
              const category = categoryOf(report.category)
              return (
                <li key={report.id}>
                  <button
                    type="button"
                    className="admin-card"
                    onClick={() => setEditing(report)}
                  >
                    <div className="admin-card-head">
                      <span className="admin-category">
                        <span
                          className="material-symbols-rounded"
                          aria-hidden="true"
                        >
                          {category.icon}
                        </span>
                        {reportLabel(report)}
                      </span>
                      <span className={`admin-status ${report.status}`}>
                        {statusOf(report.status).admin}
                      </span>
                    </div>
                    <p className="admin-message">{report.message}</p>
                    <p className="admin-card-meta">
                      {reporterName(report.uid)} ·{' '}
                      {formatDateTime(report.createdAt)}
                      {report.reply && ' · 已回覆'}
                    </p>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <ReportEditor
        report={editing}
        reporter={editing ? reporterName(editing.uid) : ''}
        onClose={() => setEditing(null)}
      />
    </div>
  )
}

interface ReportEditorProps {
  report: Report | null
  reporter: string
  onClose: () => void
}

/**
 * [component] ReportEditor
 * 單一回報的完整內容、回覆與階段。
 */
function ReportEditor({
  report,
  reporter,
  onClose,
}: ReportEditorProps): React.ReactElement {
  // 關閉動畫播放時內容還要留著，所以另外記住最後一筆
  const [current, setCurrent] = useState<Report | null>(report)
  const [status, setStatus] = useState<FeedbackStatus>('new')
  const [reply, setReply] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const slideTo = useSlideNavigate()
  // 分享的自訂題庫：名稱要從雲端讀取，讀不到時顯示原因
  const [sharedName, setSharedName] = useState('')
  const [removable, setRemovable] = useState(false)
  const sharedId =
    report && isCustomBankId(report.subjectId) ? report.subjectId : ''

  useEffect(() => {
    setSharedName('')
    setRemovable(false)
    if (!sharedId) return
    let cancelled = false
    void (async () => {
      const info = await fetchShared(sharedId)
      const readable = info.status !== 'removed' && Boolean(info.readable)
      const name = readable
        ? (await loadShared(sharedId)).bank.name
        : info.status === 'removed'
          ? '已移除的題庫'
          : '已停止分享的題庫'
      if (cancelled) return
      setSharedName(name)
      setRemovable(readable)
    })().catch(() => {
      if (!cancelled) setSharedName('無法讀取題庫')
    })
    return () => {
      cancelled = true
    }
  }, [sharedId])

  useEffect(() => {
    if (!report) return
    setCurrent(report)
    setStatus(report.status)
    setReply(report.reply)
    setError('')
  }, [report])

  const close = (): void => {
    if (!saving) onClose()
  }

  const save = async (): Promise<void> => {
    if (!current || saving) return
    setSaving(true)
    setError('')
    try {
      await updateReport(current.id, { status, reply: reply.trim() })
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const remove = async (): Promise<void> => {
    if (!current || saving) return
    const ok = await showConfirm('刪除後無法復原，同學也看不到這筆回報。', {
      title: '刪除這筆回報？',
      confirmText: '刪除',
      danger: true,
    })
    if (!ok) return
    setSaving(true)
    try {
      await deleteReport(current.id)
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const removeBank = async (): Promise<void> => {
    if (!sharedId || saving) return
    const ok = await showConfirm(
      '連結會失效，已加入的人也無法再使用這個題庫，且無法復原。作者自己的題庫不受影響，但不能再分享。',
      {
        title: `要完全移除「${sharedName}」嗎？`,
        confirmText: '完全移除',
        danger: true,
      },
    )
    if (!ok) return
    setSaving(true)
    setError('')
    try {
      await removeSharedBank(sharedId)
      setSharedName('已移除的題庫')
      setRemovable(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const subject = current?.subjectId ? findSubject(current.subjectId) : null
  const changed =
    current !== null &&
    (status !== current.status || reply.trim() !== current.reply)

  return (
    <Modal
      open={report !== null}
      onClose={close}
      title={current ? reportLabel(current) : ''}
      className="admin-editor"
      actions={
        <>
          <button
            type="button"
            className="admin-save-btn"
            disabled={saving || !changed}
            onClick={() => void save()}
          >
            {saving ? '儲存中…' : '儲存'}
          </button>
          <div className="admin-editor-secondary">
            <button
              type="button"
              className="admin-delete-btn"
              disabled={saving}
              onClick={() => void remove()}
            >
              刪除
            </button>
            <button type="button" disabled={saving} onClick={close}>
              取消
            </button>
          </div>
        </>
      }
    >
      {current && (
        <div className="admin-editor-body">
          <p className="admin-message full">{current.message}</p>
          <dl className="admin-context">
            <dt>回報者</dt>
            <dd>{reporter}</dd>
            <dt>時間</dt>
            <dd>{formatDateTime(current.createdAt)}</dd>
            <dt>頁面</dt>
            <dd>{current.page || '—'}</dd>
            {current.subjectId && (
              <>
                <dt>{current.questionId ? '題目' : '題庫'}</dt>
                <dd>
                  {/* 打開題庫並只顯示這一題 */}
                  <button
                    type="button"
                    className="admin-question-link"
                    onClick={() => {
                      onClose()
                      slideTo(
                        `/bank/${current.subjectId}${
                          current.questionId
                            ? `?q=${encodeURIComponent(`#${current.questionId}`)}`
                            : ''
                        }`,
                        'up',
                      )
                    }}
                  >
                    {sharedName || (subject?.name ?? current.subjectId)}
                    {current.questionId && ` #${current.questionId}`}
                  </button>
                  {removable && (
                    <button
                      type="button"
                      className="admin-question-link danger"
                      disabled={saving}
                      onClick={() => void removeBank()}
                    >
                      完全移除題庫
                    </button>
                  )}
                </dd>
              </>
            )}
            {current.answer && (
              <>
                <dt>同學作答</dt>
                <dd>{current.answer}</dd>
                {/* 回報當下的題庫答案，修正題庫後可能和現在不同 */}
                <dt>題庫答案</dt>
                <dd>{current.expected}</dd>
              </>
            )}
            <dt>裝置</dt>
            <dd>{current.device}</dd>
            <dt>版本</dt>
            <dd>v{current.version}</dd>
          </dl>

          <p className="admin-editor-label">階段</p>
          <div
            className="admin-status-picker"
            role="radiogroup"
            aria-label="階段"
          >
            {FEEDBACK_STATUSES.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={status === s.id}
                className={status === s.id ? `active ${s.id}` : undefined}
                disabled={saving}
                onClick={() => setStatus(s.id)}
              >
                {s.admin}
              </button>
            ))}
          </div>

          <label htmlFor="admin-reply" className="admin-editor-label">
            回覆
          </label>
          <textarea
            id="admin-reply"
            className="admin-reply"
            value={reply}
            maxLength={REPLY_MAX_LENGTH}
            rows={4}
            placeholder="例如：已修正，下次更新後就會看到正確答案，謝謝！"
            disabled={saving}
            onChange={(e) => setReply(e.target.value)}
          />
          {error && (
            <p className="admin-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}

export default Admin
