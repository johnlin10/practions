import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import '../Settings/Settings.scss'
import './Me.scss'
import SlideLink from '@/components/SlideLink/SlideLink'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import Modal from '@/components/Modal/Modal'
import { ADMIN_UID } from '@/data/feedback'
import { playDetentSound, playFlatSound } from '@/utils/sound'
import { hasNewUpdate, readSeenAt, useMyReports } from '@/data/myReports'
import MasteryBar, { MasteryPercent } from '@/components/MasteryBar/MasteryBar'
import SegmentedControl from '@/components/SegmentedControl/SegmentedControl'
import {
  NICKNAME_MAX_LENGTH,
  resolveAccountName,
  signIn,
  updateNickname,
  useAuth,
} from '@/data/authStore'
import { useHistoryReady } from '@/data/historyStore'
import {
  HEATMAP_WEEKS,
  buildHeatmap,
  formatShortDay,
  formatStudyDuration,
  useLearningStats,
  type HeatmapCell,
  type RecentQuizPoint,
} from '@/data/stats'
import { masteryPercent, useMastery } from '@/data/mastery'
import { dueToday, useWrongQuestions } from '@/data/wrongQuestions'
import { useEnrollment } from '@/data/enrollmentStore'
import { useNewVersion } from '@/utils/serviceWorker'
import { showAlert } from '@/utils/dialog'

const SYNC_LABELS = {
  synced: { icon: 'check', label: '已同步' },
  syncing: { icon: 'sync', label: '同步中' },
  offline: { icon: 'cloud_off', label: '離線' },
} as const

// 星期標籤（僅標一、三、五，與 GitHub 熱力圖一致）
const WEEKDAY_LABELS = ['', '一', '', '三', '', '五', '']

// 熱力圖單欄基準寬度（格子 13px + 間距 3px）
const HEATMAP_CELL_BASE = 13
const HEATMAP_GAP = 3
const MIN_HEATMAP_WEEKS = 8
const MAX_HEATMAP_WEEKS = 52

function computeFitWeeks(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return HEATMAP_WEEKS
  const fit = Math.floor(
    (width + HEATMAP_GAP) / (HEATMAP_CELL_BASE + HEATMAP_GAP),
  )
  return Math.max(MIN_HEATMAP_WEEKS, Math.min(MAX_HEATMAP_WEEKS, fit))
}

/** Google 標誌（官方配色） */
function GoogleIcon(): React.ReactElement {
  return (
    <svg className="me-google-icon" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}

/** 近期正確率走勢圖（純 SVG，不引入外部圖表套件） */
function ScoreTrendChart({
  points,
  label = '正式測驗',
  tone = 'primary',
}: {
  points: RecentQuizPoint[]
  label?: string
  tone?: 'primary' | 'review'
}): React.ReactElement {
  const gradientId = useId()
  const [selectedIndex, setSelectedIndex] = useState<number>(points.length - 1)
  const safeIndex = Math.min(selectedIndex, points.length - 1)
  const active = points[safeIndex]

  const width = 360
  const height = 140
  const padLeft = 34
  const padRight = 14
  const padTop = 14
  const padBottom = 22
  const innerW = width - padLeft - padRight
  const innerH = height - padTop - padBottom

  const coords = points.map((p, i) => {
    const x =
      points.length === 1
        ? padLeft + innerW / 2
        : padLeft + (i / (points.length - 1)) * innerW
    const y = padTop + ((100 - p.score) / 100) * innerH
    return { x, y, point: p }
  })

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ')
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(
    padTop + innerH
  ).toFixed(1)} L${coords[0].x.toFixed(1)},${(padTop + innerH).toFixed(1)} Z`

  // 點或按住左右滑動圖表任一處，選取水平位置最近的節點
  const scrubbedRef = useRef(false)
  const scrub = (
    e: React.PointerEvent<SVGSVGElement>,
    sound: boolean,
  ): void => {
    if (points.length < 2) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - rect.left) / rect.width) * width
    const ratio = Math.min(1, Math.max(0, (x - padLeft) / innerW))
    const index = Math.round(ratio * (points.length - 1))
    if (index === safeIndex) return
    setSelectedIndex(index)
    if (!sound) return
    scrubbedRef.current = true
    playFlatSound(index / (points.length - 1))
  }

  return (
    <div className={`trend-chart-wrap${tone === 'review' ? ' review' : ''}`}>
      <div className="trend-chart-plot">
        <svg
          className="trend-chart"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`最近 ${points.length} 次${label}正確率走勢，最近一次為 ${points[points.length - 1].score}%`}
          onPointerDown={(e) => {
            // 由圖表接手這次按壓，手指滑出圖表也持續收到移動
            e.currentTarget.setPointerCapture(e.pointerId)
            scrubbedRef.current = false
            scrub(e, false)
          }}
          onPointerMove={(e) => {
            // 只在按住時跟著換節點（每換一個發出卡位聲），滑鼠單純移過不算
            if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e, true)
          }}
          onClick={() => {
            // 單純點一下選取：在 click 發聲，iPhone 第一次觸控也能解鎖音效；滑動過就不重複
            if (!scrubbedRef.current && points.length > 1)
              playFlatSound(safeIndex / (points.length - 1))
          }}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor="var(--trend-color)"
                stopOpacity="0.26"
              />
              <stop
                offset="100%"
                stopColor="var(--trend-color)"
                stopOpacity="0"
              />
            </linearGradient>
          </defs>

          {[0, 50, 100].map((val) => {
            const y = padTop + ((100 - val) / 100) * innerH
            return (
              <g key={val}>
                <line
                  className="trend-grid-line"
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                />
                <text className="trend-axis-label" x={padLeft - 6} y={y + 3.5}>
                  {val}%
                </text>
              </g>
            )
          })}

          <path
            className="trend-area"
            d={areaPath}
            fill={`url(#${gradientId})`}
          />
          {coords[safeIndex] && (
            <line
              className="trend-cursor"
              x1={coords[safeIndex].x}
              x2={coords[safeIndex].x}
              y1={padTop}
              y2={padTop + innerH}
            />
          )}
          <path className="trend-line" d={linePath} />

          {coords.map(({ x, y, point }, index) => {
            const isSelected = index === safeIndex
            return (
              <g
                key={point.id}
                className={`trend-point${isSelected ? ' selected' : ''}`}
                role="button"
                tabIndex={0}
                aria-label={`${formatShortDay(point.day)} ${point.subjectName} ${point.score}%`}
                onFocus={() => setSelectedIndex(index)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setSelectedIndex(index)
                  }
                }}
              >
                <circle
                  className="trend-dot"
                  cx={x}
                  cy={y}
                  r={isSelected ? '5' : '3.5'}
                />
              </g>
            )
          })}
        </svg>
      </div>

      {active && (
        <div className="trend-caption">
          <span className="trend-caption-meta">
            {formatShortDay(active.day)} · {active.subjectName}
          </span>
          <strong className="trend-caption-score">{active.score}%</strong>
        </div>
      )}
    </div>
  )
}

/**
 * [page] Me page
 * 個人中心：個人檔案、暱稱編輯與完整學習統計；右上角進入「設定」
 */
function Me(): React.ReactElement {
  const slideTo = useSlideNavigate()
  const auth = useAuth()
  const newVersion = useNewVersion()
  const signedIn = auth.status === 'signed-in'
  const ready = useHistoryReady()
  const stats = useLearningStats()
  const mastery = useMastery()
  const dueGroups = dueToday(useWrongQuestions())
  const enrollment = useEnrollment()
  const enrolledSet = useMemo(
    () => new Set(enrollment.enrolled),
    [enrollment.enrolled],
  )

  const [avatarFailed, setAvatarFailed] = useState(false)
  const [selectedCell, setSelectedCell] = useState<HeatmapCell | null>(null)
  const [heatmapWeeks, setHeatmapWeeks] = useState<number>(HEATMAP_WEEKS)
  const [selectedModeTab, setSelectedModeTab] = useState<
    'quiz' | 'practice' | null
  >(null)
  const [selectedPracticeTrend, setSelectedPracticeTrend] = useState<
    'practice' | 'review' | null
  >(null)
  const [nicknameOpen, setNicknameOpen] = useState(false)
  const [nicknameDraft, setNicknameDraft] = useState('')
  const [savingNickname, setSavingNickname] = useState(false)
  const [nicknameError, setNicknameError] = useState('')
  const [authBusy, setAuthBusy] = useState(false)

  const overviewHeadingId = useId()
  const heatmapAreaRef = useRef<HTMLDivElement>(null)
  const nicknameInputRef = useRef<HTMLInputElement>(null)

  // 依熱力圖容器寬度自動計算可完整填滿的週數（不橫向滾動）
  useEffect(() => {
    const el = heatmapAreaRef.current
    if (!el) return
    const update = (): void => {
      const next = computeFitWeeks(el.clientWidth)
      setHeatmapWeeks((prev) => (prev === next ? prev : next))
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [signedIn, ready, stats.totalSessions])

  const heatmap = useMemo(
    () =>
      heatmapWeeks === stats.heatmap.weeks.length
        ? stats.heatmap
        : buildHeatmap(stats.dailyActivity, new Date(), heatmapWeeks),
    [heatmapWeeks, stats.dailyActivity, stats.heatmap],
  )

  // 按住熱力圖滑動時選取手指下的那一天，點錯格子可以直接滑過去微調；
  // 滑到新的一天時發出卡位聲（按下那一下由全站按鈕音效負責），同題庫分析的題目地圖
  const scrubHeatmap = (
    e: React.PointerEvent<HTMLDivElement>,
    sound: boolean,
  ): void => {
    const date = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>('.heatmap-cell')?.dataset.date
    if (!date || date === selectedCell?.date) return
    const cells = heatmap.weeks.flat()
    const index = cells.findIndex((c) => c.date === date)
    if (index < 0) return
    setSelectedCell(cells[index])
    if (sound) playDetentSound(index / Math.max(1, cells.length - 1))
  }

  // 開啟修改暱稱彈窗後聚焦輸入框
  useEffect(() => {
    if (!nicknameOpen) return
    const timer = setTimeout(() => nicknameInputRef.current?.focus(), 60)
    return () => clearTimeout(timer)
  }, [nicknameOpen])

  const openNicknameModal = (): void => {
    setNicknameDraft(auth.nickname ?? '')
    setNicknameError('')
    setNicknameOpen(true)
  }

  const handleSaveNickname = async (e?: React.FormEvent): Promise<void> => {
    e?.preventDefault()
    if (savingNickname) return
    setSavingNickname(true)
    setNicknameError('')
    try {
      await updateNickname(nicknameDraft)
      setNicknameOpen(false)
    } catch (error) {
      setNicknameError((error as Error).message)
    } finally {
      setSavingNickname(false)
    }
  }

  const handleSignIn = async (): Promise<void> => {
    if (authBusy || auth.status !== 'guest') return
    setAuthBusy(true)
    try {
      await signIn()
    } catch (error) {
      void showAlert((error as Error).message)
    } finally {
      setAuthBusy(false)
    }
  }

  // 有上次看過之後才回覆或改階段的回報：設定圖示顯示小圓點（同新版本提示）
  const { reports: myReports } = useMyReports()
  const seenAt = auth.uid ? readSeenAt(auth.uid) : 0
  const hasNewReply = Boolean(
    myReports?.some((report) => hasNewUpdate(report, seenAt)),
  )

  const accountName = resolveAccountName(auth)
  const showEmailSub = Boolean(auth.email && accountName !== auth.email)

  // 全部題庫累計已掌握項數
  let totalMastered = 0
  for (const m of mastery.values()) totalMastered += m.mastered

  // 各科目今日待複習錯題數與全站合計（只計進行中題庫，已封存題庫不催複習）
  const dueBySubject = new Map<string, number>()
  let totalDue = 0
  for (const g of dueGroups) {
    if (!enrolledSet.has(g.subject.id)) continue
    dueBySubject.set(g.subject.id, g.items.length)
    totalDue += g.items.length
  }

  const activeSubjectStats = stats.subjectStats.filter((item) =>
    enrolledSet.has(item.subjectId),
  )
  const archivedSubjectStats = stats.subjectStats.filter(
    (item) => !enrolledSet.has(item.subjectId),
  )

  // 練習（隨手練 + 錯題複習）彙總與組成分布
  const practiceSessions =
    stats.modeBreakdown.practice.sessions + stats.modeBreakdown.review.sessions
  const practiceTotalAnswered =
    stats.modeBreakdown.practice.answered + stats.modeBreakdown.review.answered
  const practiceRows = [
    {
      key: 'practice',
      label: '隨手練',
      stat: stats.modeBreakdown.practice,
      colorClass: 'practice',
    },
    {
      key: 'review',
      label: '錯題複習',
      stat: stats.modeBreakdown.review,
      colorClass: 'review',
    },
  ] as const

  // 預設顯示有紀錄的模式（有正式測驗時預設「測驗」，僅有練習時預設「練習」）
  const activeModeTab: 'quiz' | 'practice' =
    selectedModeTab ?? (stats.quizCount > 0 ? 'quiz' : 'practice')

  // 練習走勢子切換：預設「隨手練」，若僅錯題複習滿 2 筆則自動切過去
  const activePracticeTrend: 'practice' | 'review' =
    selectedPracticeTrend ??
    (stats.recentPracticeScores.length >= 2 ||
    stats.recentReviewScores.length < 2
      ? 'practice'
      : 'review')
  const activePracticePoints =
    activePracticeTrend === 'review'
      ? stats.recentReviewScores
      : stats.recentPracticeScores

  const firstDateLabel = stats.firstPracticeDate
    ? stats.firstPracticeDate.toLocaleDateString('zh-TW', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : null

  return (
    <div className="page">
      <div className="page-container">
        {/* 標題列右側純設定圖標，與標題垂直置中對齊 */}
        <h1 className="me-header">
          個人中心
          <span className="me-header-actions">
            {/* 管理員入口只在管理員登入時顯示，權限由 firestore.rules 判斷 */}
            {auth.uid === ADMIN_UID && (
              <SlideLink
                to="/admin"
                className="no-style me-settings-link"
                aria-label="管理回報"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  admin_panel_settings
                </span>
              </SlideLink>
            )}
            <SlideLink
              to="/settings"
              className="no-style me-settings-link"
              aria-label={
                newVersion !== null
                  ? '設定（有新版本）'
                  : hasNewReply
                    ? '設定（回報有新回覆）'
                    : '設定'
              }
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                settings
              </span>
              {(newVersion !== null || hasNewReply) && (
                <span className="me-update-dot" aria-hidden="true" />
              )}
            </SlideLink>
          </span>
        </h1>

        <div className="stats-page">
          {auth.status === 'checking' ? (
            <div className="stats-empty-card">
              <p>正在確認登入狀態…</p>
            </div>
          ) : !signedIn ? (
            <>
              <div className="stats-empty-card">
                <span
                  className="material-symbols-rounded stats-empty-icon"
                  aria-hidden="true"
                >
                  bar_chart
                </span>
                <h2>登入查看學習統計</h2>
                <p>
                  使用 Google
                  帳號登入後，測驗紀錄會自動同步到雲端，並顯示每日活躍熱力圖、測驗分數走勢與各題庫表現。
                </p>
                <div className="stats-empty-actions">
                  <button
                    type="button"
                    className="me-google-btn"
                    disabled={authBusy}
                    onClick={() => void handleSignIn()}
                  >
                    <GoogleIcon />
                    使用 Google 登入
                  </button>
                </div>
                <p className="me-guest-terms">
                  登入即表示同意
                  <SlideLink to="/settings/terms">服務條款</SlideLink>與
                  <SlideLink to="/settings/privacy">隱私權政策</SlideLink>。
                </p>
                {auth.error && <p className="me-auth-error">{auth.error}</p>}
              </div>
            </>
          ) : (
            <>
              {/* 個人標頭卡 */}
              <section className="stats-profile-card" aria-label="個人資料">
                <div className="stats-profile-main">
                  {auth.photoURL && !avatarFailed ? (
                    <img
                      className="stats-avatar"
                      src={auth.photoURL}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                    />
                  ) : (
                    <span
                      className="material-symbols-outlined stats-avatar-fallback"
                      aria-hidden="true"
                    >
                      account_circle
                    </span>
                  )}
                  <div className="stats-profile-info">
                    <div className="stats-name-row">
                      <h2 title={accountName}>{accountName}</h2>
                      <button
                        type="button"
                        className="stats-edit-btn"
                        aria-label="修改暱稱"
                        onClick={openNicknameModal}
                      >
                        <span
                          className="material-symbols-outlined"
                          aria-hidden="true"
                        >
                          edit
                        </span>
                      </button>
                    </div>
                    {showEmailSub && (
                      <p className="stats-email" title={auth.email}>
                        {auth.email}
                      </p>
                    )}
                    <div className="stats-profile-meta">
                      <span className="stats-sync-pill">
                        <span
                          className="material-symbols-outlined"
                          aria-hidden="true"
                        >
                          {SYNC_LABELS[auth.sync ?? 'syncing'].icon}
                        </span>
                        {SYNC_LABELS[auth.sync ?? 'syncing'].label}
                      </span>
                      {firstDateLabel && (
                        <span className="stats-since">
                          自 {firstDateLabel} 起學習
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                {auth.error && (
                  <p className="me-auth-error profile">{auth.error}</p>
                )}
              </section>

              {!ready ? (
                <div className="stats-empty-card">
                  <p>正在載入測驗紀錄…</p>
                </div>
              ) : stats.totalSessions === 0 ? (
                <div className="stats-empty-card">
                  <span
                    className="material-symbols-rounded stats-empty-icon"
                    aria-hidden="true"
                  >
                    quiz
                  </span>
                  <h2>尚無學習紀錄</h2>
                  <p>完成首次測驗或練習後，將於此顯示學習統計與熱力圖。</p>
                  <div className="stats-empty-actions">
                    <button
                      type="button"
                      className="stats-primary-btn"
                      onClick={() => slideTo('/quiz', 'jump')}
                    >
                      前往測驗
                    </button>
                    <button
                      type="button"
                      onClick={() => slideTo('/practice', 'jump')}
                    >
                      開始練習
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* 概覽（全站共通口徑） */}
                  <section
                    className="stats-overview"
                    aria-labelledby={overviewHeadingId}
                  >
                    <h5 id={overviewHeadingId} className="stats-group-title">
                      概覽
                    </h5>
                    <div className="stats-summary-grid">
                      <div className="stats-kpi-card">
                        <span className="kpi-label">已掌握</span>
                        <strong className="kpi-value">
                          {totalMastered.toLocaleString()}
                          <small>項</small>
                        </strong>
                        <span className="kpi-sub">
                          {totalDue > 0
                            ? `待複習 ${totalDue} 題`
                            : '跨日答對 2 次'}
                        </span>
                      </div>
                      <div className="stats-kpi-card">
                        <span className="kpi-label">累計作答</span>
                        <strong className="kpi-value">
                          {stats.totalAnswered.toLocaleString()}
                          <small>題</small>
                        </strong>
                        <span className="kpi-sub">
                          測驗 {stats.quizCount} · 練習 {practiceSessions}
                        </span>
                      </div>
                      <div className="stats-kpi-card">
                        <span className="kpi-label">最高連對</span>
                        <strong className="kpi-value">
                          {stats.bestAnswerStreak.toLocaleString()}
                          <small>題</small>
                        </strong>
                        <span className="kpi-sub">跨場連續答對</span>
                      </div>
                      <div className="stats-kpi-card">
                        <span className="kpi-label">累計時間</span>
                        <strong className="kpi-value kpi-duration">
                          {formatStudyDuration(stats.totalDurationMs)}
                        </strong>
                        <span className="kpi-sub">
                          活躍 {stats.activeDays} 天
                        </span>
                      </div>
                    </div>
                  </section>

                  {/* GitHub 風格熱力圖 */}
                  <section className="settings-list-group has-title stats-section">
                    <h5>學習活躍度</h5>
                    <div className="streak-bar">
                      <div className="streak-item">
                        <span>學習天數</span>
                        <strong>{stats.activeDays} 天</strong>
                      </div>
                      <div
                        className={`streak-item${stats.currentStreak > 3 ? ' hot' : ''}`}
                      >
                        <span>目前連續</span>
                        <strong>{stats.currentStreak} 天</strong>
                      </div>
                      <div className="streak-item">
                        <span>最長連續</span>
                        <strong>{stats.longestStreak} 天</strong>
                      </div>
                    </div>
                    <div className="stats-card-body">
                      <div
                        className="heatmap-layout"
                        style={
                          {
                            '--hm-weeks': heatmap.weeks.length,
                          } as React.CSSProperties
                        }
                      >
                        <div className="heatmap-months-row" aria-hidden="true">
                          <span className="heatmap-corner" />
                          <div className="heatmap-months" ref={heatmapAreaRef}>
                            {heatmap.weeks.map((_, weekIdx) => {
                              const m = heatmap.months.find(
                                (item) => item.weekIndex === weekIdx,
                              )
                              const isEnd = weekIdx >= heatmap.weeks.length - 1
                              return (
                                <span
                                  key={weekIdx}
                                  className={`heatmap-month${isEnd ? ' end' : ''}`}
                                >
                                  {m?.label ?? ''}
                                </span>
                              )
                            })}
                          </div>
                        </div>
                        <div className="heatmap-body-row">
                          <div className="heatmap-weekdays" aria-hidden="true">
                            {WEEKDAY_LABELS.map((label, i) => (
                              <span key={i}>{label}</span>
                            ))}
                          </div>
                          <div
                            className="heatmap-grid"
                            role="grid"
                            aria-label={`近 ${heatmap.weeks.length} 週每日作答熱力圖`}
                            onPointerDown={(e) => {
                              // 由格線接手這次按壓，手指滑到別格也持續收到移動
                              e.currentTarget.setPointerCapture(e.pointerId)
                              scrubHeatmap(e, false)
                            }}
                            onPointerMove={(e) => {
                              // 只在按住時跟著換日，滑鼠單純移過不算
                              if (
                                e.currentTarget.hasPointerCapture(e.pointerId)
                              )
                                scrubHeatmap(e, true)
                            }}
                          >
                            {heatmap.weeks.map((week, wIdx) => (
                              <div
                                key={wIdx}
                                className="heatmap-col"
                                role="row"
                              >
                                {week.map((cell) =>
                                  cell.isFuture ? (
                                    <span
                                      key={cell.date}
                                      className="heatmap-cell future"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <button
                                      key={cell.date}
                                      type="button"
                                      data-date={cell.date}
                                      className={`heatmap-cell level-${cell.level}${
                                        cell.isToday ? ' today' : ''
                                      }${
                                        selectedCell?.date === cell.date
                                          ? ' is-selected'
                                          : ''
                                      }`}
                                      aria-label={`${formatShortDay(cell.date)}：${
                                        cell.answered > 0
                                          ? `${cell.answered} 題，${cell.sessions} 次作答`
                                          : '未作答'
                                      }`}
                                      onClick={() => setSelectedCell(cell)}
                                    />
                                  ),
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="heatmap-footer">
                        <p className="heatmap-detail">
                          {selectedCell ? (
                            selectedCell.answered > 0 ? (
                              <>
                                <strong>
                                  {formatShortDay(selectedCell.date)}
                                </strong>
                                {' · '}
                                {selectedCell.answered} 題（
                                {selectedCell.sessions} 次作答）
                              </>
                            ) : (
                              <>
                                <strong>
                                  {formatShortDay(selectedCell.date)}
                                </strong>
                                {' · 無作答紀錄'}
                              </>
                            )
                          ) : (
                            `近 ${heatmap.weeks.length} 週共作答 ${heatmap.totalAnsweredInRange.toLocaleString()} 題`
                          )}
                        </p>
                        <div className="heatmap-legend" aria-hidden="true">
                          <span>少</span>
                          {[0, 1, 2, 3, 4].map((lv) => (
                            <span
                              key={lv}
                              className={`heatmap-swatch level-${lv}`}
                            />
                          ))}
                          <span>多</span>
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* 測驗 / 練習分流統計 */}
                  <div className="stats-mode-block">
                    <SegmentedControl
                      size="lg"
                      className="attached"
                      label="切換測驗或練習統計"
                      value={activeModeTab}
                      onChange={setSelectedModeTab}
                      options={[
                        {
                          value: 'quiz',
                          label: '測驗',
                          icon: 'assignment_turned_in',
                        },
                        {
                          value: 'practice',
                          label: '練習',
                          icon: 'exercise',
                        },
                      ]}
                    />

                    <section
                      className="settings-list-group stats-section"
                      aria-label={
                        activeModeTab === 'quiz' ? '測驗統計' : '練習統計'
                      }
                    >
                      {activeModeTab === 'quiz' ? (
                        stats.quizCount === 0 ? (
                          <div className="stats-mode-empty">
                            <p>尚未完成正式測驗</p>
                            <span>
                              完成測驗後，將於此顯示成績摘要與近期走勢。
                            </span>
                          </div>
                        ) : (
                          <>
                            <div className="streak-bar">
                              <div className="streak-item">
                                <span>測驗次數</span>
                                <strong>{stats.quizCount} 次</strong>
                              </div>
                              <div className="streak-item">
                                <span>平均正確率</span>
                                <strong>
                                  {stats.averageQuizScore !== null
                                    ? `${stats.averageQuizScore}%`
                                    : '—'}
                                </strong>
                              </div>
                              <div className="streak-item">
                                <span>最高正確率</span>
                                <strong>
                                  {stats.bestQuizScore !== null
                                    ? `${stats.bestQuizScore}%`
                                    : '—'}
                                </strong>
                              </div>
                            </div>

                            {stats.recentQuizScores.length >= 2 ? (
                              <ScoreTrendChart
                                key="quiz"
                                points={stats.recentQuizScores}
                                label="正式測驗"
                              />
                            ) : (
                              <p className="stats-mode-note">
                                完成 2 次正式測驗後顯示正確率走勢
                              </p>
                            )}

                            {stats.officialAttemptCount > 0 && (
                              <div className="stats-mode-footnote">
                                <span>PVQC 官方模擬</span>
                                <strong>
                                  通過 {stats.officialPassedCount} /{' '}
                                  {stats.officialAttemptCount} 次
                                </strong>
                              </div>
                            )}
                          </>
                        )
                      ) : practiceSessions === 0 ? (
                        <div className="stats-mode-empty">
                          <p>尚未進行練習</p>
                          <span>
                            使用隨手練或錯題複習後，將於此顯示練習組成與待複習狀態。
                          </span>
                        </div>
                      ) : (
                        <>
                          <div className="streak-bar">
                            <div className="streak-item">
                              <span>隨手練</span>
                              <strong>
                                {stats.modeBreakdown.practice.sessions} 次
                              </strong>
                            </div>
                            <div className="streak-item">
                              <span>錯題複習</span>
                              <strong>
                                {stats.modeBreakdown.review.sessions} 次
                              </strong>
                            </div>
                            <div
                              className={`streak-item${totalDue > 0 ? ' due' : ''}`}
                            >
                              <span>待複習錯題</span>
                              <strong>{totalDue} 題</strong>
                            </div>
                          </div>

                          <div className="practice-trend-head">
                            <span className="practice-trend-title">
                              近期走勢
                            </span>
                            <SegmentedControl
                              size="sm"
                              className={
                                activePracticeTrend === 'review'
                                  ? 'review'
                                  : undefined
                              }
                              label="切換練習走勢類型"
                              value={activePracticeTrend}
                              onChange={setSelectedPracticeTrend}
                              options={[
                                { value: 'practice', label: '隨手練' },
                                { value: 'review', label: '錯題複習' },
                              ]}
                            />
                          </div>

                          {activePracticePoints.length >= 2 ? (
                            <ScoreTrendChart
                              key={activePracticeTrend}
                              points={activePracticePoints}
                              label={
                                activePracticeTrend === 'review'
                                  ? '錯題複習'
                                  : '隨手練'
                              }
                              tone={
                                activePracticeTrend === 'review'
                                  ? 'review'
                                  : 'primary'
                              }
                            />
                          ) : (
                            <p className="stats-mode-note">
                              完成 2 次
                              {activePracticeTrend === 'review'
                                ? '錯題複習'
                                : '隨手練'}
                              後顯示正確率走勢
                            </p>
                          )}

                          <div className="stats-card-body with-divider">
                            {practiceTotalAnswered > 0 && (
                              <div className="mode-bar" aria-hidden="true">
                                {practiceRows.map(
                                  ({ key, stat, colorClass }) => {
                                    if (stat.answered === 0) return null
                                    const pct =
                                      (stat.answered / practiceTotalAnswered) *
                                      100
                                    return (
                                      <span
                                        key={key}
                                        className={`mode-bar-seg ${colorClass}`}
                                        style={{ width: `${pct}%` }}
                                      />
                                    )
                                  },
                                )}
                              </div>
                            )}
                            <div className="mode-list">
                              {practiceRows.map(
                                ({ key, label, stat, colorClass }) => {
                                  const pct =
                                    practiceTotalAnswered > 0
                                      ? Math.round(
                                          (stat.answered /
                                            practiceTotalAnswered) *
                                            100,
                                        )
                                      : 0
                                  return (
                                    <div key={key} className="mode-row">
                                      <span className="mode-label">
                                        <span
                                          className={`mode-dot ${colorClass}`}
                                          aria-hidden="true"
                                        />
                                        {label}
                                      </span>
                                      <span className="mode-value">
                                        {stat.sessions} 次 ·{' '}
                                        {stat.answered.toLocaleString()} 題
                                        {practiceTotalAnswered > 0 &&
                                          ` (${pct}%)`}
                                      </span>
                                    </div>
                                  )
                                },
                              )}
                            </div>
                          </div>
                        </>
                      )}
                    </section>
                  </div>

                  {/* 各題庫表現明細（區分「進行中」與「已封存」） */}
                  {activeSubjectStats.length > 0 && (
                    <section className="settings-list-group has-title stats-section">
                      <h5>進行中題庫</h5>
                      {activeSubjectStats.map((item) => {
                        const subjectMastery = mastery.get(item.subjectId)
                        const dueCount = dueBySubject.get(item.subjectId) ?? 0

                        return (
                          <SlideLink
                            key={item.subjectId}
                            to={`/me/subject/${item.subjectId}`}
                            className="subject-stat-item no-style"
                          >
                            <div className="subject-stat-head">
                              <span className="subject-stat-name">
                                {item.subjectName}
                              </span>
                              {dueCount > 0 && (
                                <span className="subject-due-badge">
                                  {dueCount} 題待複習
                                </span>
                              )}
                              <span
                                className="material-symbols-rounded subject-stat-chevron"
                                aria-hidden="true"
                              >
                                chevron_right
                              </span>
                            </div>

                            {subjectMastery && (
                              <div className="subject-stat-mastery">
                                <span>掌握度</span>
                                <MasteryBar
                                  percent={masteryPercent(subjectMastery)}
                                />
                                <strong>
                                  <MasteryPercent
                                    percent={masteryPercent(subjectMastery)}
                                  />
                                </strong>
                              </div>
                            )}

                            {(item.quizCount > 0 || item.practiceCount > 0) && (
                              <div className="subject-stat-lines">
                                {item.quizCount > 0 && (
                                  <div className="subject-stat-line">
                                    <span className="subject-stat-tag quiz">
                                      測驗
                                    </span>
                                    <span className="subject-stat-detail">
                                      {item.averageScore !== null && (
                                        <>
                                          平均{' '}
                                          <strong>{item.averageScore}%</strong>
                                          {' · '}
                                        </>
                                      )}
                                      {item.bestScore !== null && (
                                        <>
                                          最高{' '}
                                          <strong>{item.bestScore}%</strong>
                                          {' · '}
                                        </>
                                      )}
                                      {item.quizCount} 次
                                      {item.officialAttemptCount > 0 &&
                                        ` · 官方通過 ${item.officialPassedCount}/${item.officialAttemptCount}`}
                                    </span>
                                  </div>
                                )}
                                {item.practiceCount > 0 && (
                                  <div className="subject-stat-line">
                                    <span className="subject-stat-tag practice">
                                      練習
                                    </span>
                                    <span className="subject-stat-detail">
                                      {item.practiceCount} 次 ·{' '}
                                      {item.practiceAnswered.toLocaleString()}{' '}
                                      題
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}
                          </SlideLink>
                        )
                      })}
                    </section>
                  )}

                  {archivedSubjectStats.length > 0 && (
                    <section className="settings-list-group has-title stats-section">
                      <h5>已封存題庫</h5>
                      {archivedSubjectStats.map((item) => {
                        const subjectMastery = mastery.get(item.subjectId)

                        return (
                          <SlideLink
                            key={item.subjectId}
                            to={`/me/subject/${item.subjectId}`}
                            className="subject-stat-item archived no-style"
                          >
                            <div className="subject-stat-head">
                              <span className="subject-stat-name">
                                {item.subjectName}
                              </span>
                              <span
                                className="material-symbols-rounded subject-stat-chevron"
                                aria-hidden="true"
                              >
                                chevron_right
                              </span>
                            </div>

                            {subjectMastery && (
                              <div className="subject-stat-mastery">
                                <span>掌握度</span>
                                <MasteryBar
                                  percent={masteryPercent(subjectMastery)}
                                />
                                <strong>
                                  <MasteryPercent
                                    percent={masteryPercent(subjectMastery)}
                                  />
                                </strong>
                              </div>
                            )}

                            {(item.quizCount > 0 || item.practiceCount > 0) && (
                              <div className="subject-stat-lines">
                                {item.quizCount > 0 && (
                                  <div className="subject-stat-line">
                                    <span className="subject-stat-tag quiz">
                                      測驗
                                    </span>
                                    <span className="subject-stat-detail">
                                      {item.averageScore !== null && (
                                        <>
                                          平均{' '}
                                          <strong>{item.averageScore}%</strong>
                                          {' · '}
                                        </>
                                      )}
                                      {item.bestScore !== null && (
                                        <>
                                          最高{' '}
                                          <strong>{item.bestScore}%</strong>
                                          {' · '}
                                        </>
                                      )}
                                      {item.quizCount} 次
                                      {item.officialAttemptCount > 0 &&
                                        ` · 官方通過 ${item.officialPassedCount}/${item.officialAttemptCount}`}
                                    </span>
                                  </div>
                                )}
                                {item.practiceCount > 0 && (
                                  <div className="subject-stat-line">
                                    <span className="subject-stat-tag practice">
                                      練習
                                    </span>
                                    <span className="subject-stat-detail">
                                      {item.practiceCount} 次 ·{' '}
                                      {item.practiceAnswered.toLocaleString()}{' '}
                                      題
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}
                          </SlideLink>
                        )
                      })}
                    </section>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {/* 修改暱稱彈窗 */}
        <Modal
          open={nicknameOpen}
          onClose={() => !savingNickname && setNicknameOpen(false)}
          title="修改暱稱"
          actions={
            <>
              <button
                type="button"
                disabled={savingNickname}
                onClick={() => setNicknameOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="nickname-save-btn"
                disabled={savingNickname}
                onClick={() => void handleSaveNickname()}
              >
                {savingNickname ? '儲存中…' : '儲存'}
              </button>
            </>
          }
        >
          <form
            className="nickname-form"
            onSubmit={(e) => void handleSaveNickname(e)}
          >
            <label htmlFor="practions-nickname" className="nickname-label">
              在 Practions 顯示的暱稱
            </label>
            <input
              ref={nicknameInputRef}
              id="practions-nickname"
              type="text"
              className="nickname-input"
              value={nicknameDraft}
              maxLength={NICKNAME_MAX_LENGTH}
              placeholder={auth.displayName || '輸入暱稱'}
              disabled={savingNickname}
              onChange={(e) => setNicknameDraft(e.target.value)}
            />
            <div className="nickname-meta">
              <span className="nickname-hint">
                留空將恢復顯示 Google 帳號名稱，不影響你的 Google 帳號。
              </span>
              <span className="nickname-count">
                {nicknameDraft.trim().length}/{NICKNAME_MAX_LENGTH}
              </span>
            </div>
            {nicknameError && (
              <p className="nickname-error" role="alert">
                {nicknameError}
              </p>
            )}
          </form>
        </Modal>
      </div>
    </div>
  )
}

export default Me
