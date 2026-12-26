import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useSearchParams } from 'react-router-dom'
import Modal from '@/components/Modal/Modal'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { subjects, findSubject } from '@/data/subjects'
import { sectionSubjects } from '@/data/subject-groups'
import {
  completeOnboarding,
  setPendingOnboardingSelection,
  useEnrollment,
  useEnrollmentReady,
} from '@/data/enrollmentStore'
import { signIn, useAuth } from '@/data/authStore'
import { useHistoryStore } from '@/data/historyStore'
import { showAlert } from '@/utils/dialog'
import IntroDemo, { DemoKind } from './IntroDemo'
import LegalSheet, { LegalDoc } from '@/pages/Legal/LegalSheet'
import './Onboarding.scss'

type Step = 'pick' | 'intro-quiz' | 'intro-practice' | 'intro-bank' | 'login'

const INTRO_STEPS: Step[] = ['intro-quiz', 'intro-practice', 'intro-bank']

// 登入的好處：同練習介紹的列表（主題色圖示方塊＋名稱與一句說明）
const LOGIN_BENEFITS = [
  ['cloud_done', '自動備份', '每次作答都即時存進帳號，不用手動匯出。'],
  [
    'account_circle',
    '資料跟著帳號',
    '換手機或清除瀏覽器資料，重新登入後紀錄都還在。',
  ],
  ['insights', '學習分析', '解鎖個人中心的學習熱力圖與各題庫分析。'],
]

function subjectTypeTag(id: string): string {
  const s = subjects[id]
  if (!s) return ''
  if (s.baseQuestionType === 'vocabulary') return '單字 · 6 種作答方式'
  if (s.flowConfig.stages[0]?.composition) return '混合題型'
  if (s.baseQuestionType === 'multiple_choice') return '多選題'
  if (s.baseQuestionType === 'true_false') return '是非題'
  return '單選題'
}

/**
 * [component] ScrollArea
 * 標題與按鈕之間唯一捲動的區域：上方還有內容時，頂端顯示 2px 分隔線與往下的陰影；
 * 下方還有內容時，底端顯示分隔線與往上的陰影（同一般頁面 sticky 標題）
 */
function ScrollArea({
  children,
}: {
  children: React.ReactNode
}): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(false)
  const [bottom, setBottom] = useState(false)
  const update = (): void => {
    const el = ref.current
    if (!el) return
    setTop(el.scrollTop > 0)
    setBottom(el.scrollTop + el.clientHeight < el.scrollHeight - 1)
  }
  useLayoutEffect(() => {
    update()
    const observer = new ResizeObserver(update)
    if (ref.current) observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return (
    <div
      className="onboarding-scroll-frame"
      data-top={top || undefined}
      data-bottom={bottom || undefined}
    >
      <div ref={ref} className="onboarding-scroll" onScroll={update}>
        {children}
      </div>
    </div>
  )
}

/**
 * [page] Onboarding
 * 新手引導與快速選題庫：
 * - 完整模式：Step 1「我要練習…」→ Step 2~4 功能介紹（依題庫微調、可略過）→ Step 5 Google 登入／本機確認
 * - 快速模式（?mode=pick）：已完成過引導、全部封存後再回來，只顯示「我要練習…」
 */
function Onboarding(): React.ReactElement {
  const [searchParams] = useSearchParams()
  const slideTo = useSlideNavigate()
  const auth = useAuth()
  const enrollment = useEnrollment()
  const enrollmentReady = useEnrollmentReady()
  const history = useHistoryStore()
  const signedIn = auth.status === 'signed-in'

  const subjectsWithHistory = useMemo(() => {
    const set = new Set<string>()
    for (const record of history) {
      const canonical = findSubject(record.subject?.id ?? '')?.id
      if (canonical) set.add(canonical)
    }
    return set
  }, [history])

  const mode = searchParams.get('mode')
  const preselectParam = searchParams.get('preselect')
  const pickOnly = mode === 'pick' || enrollment.onboardingCompleted

  const initialSelected = useMemo(() => {
    if (!preselectParam) return []
    const canonical = findSubject(preselectParam)?.id
    return canonical && subjects[canonical] ? [canonical] : []
  }, [preselectParam])

  const [step, setStep] = useState<Step>('pick')
  const [selected, setSelected] = useState<string[]>(initialSelected)
  const [localConfirmOpen, setLocalConfirmOpen] = useState(false)
  // 條款與隱私權政策：在目前畫面從底部彈出，看完關掉還在登入這一步
  const [legalDoc, setLegalDoc] = useState<LegalDoc | null>(null)
  const [authBusy, setAuthBusy] = useState(false)
  const [isOnline, setIsOnline] = useState(() => navigator.onLine)

  useEffect(() => {
    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  // 若透過 Step 1「直接登入」或 Step 5 登入成功且已帶回題庫，自動進入練習頁
  useEffect(() => {
    if (signedIn && enrollment.enrolled.length > 0) {
      slideTo('/practice', 'jump', { replace: true })
    }
  }, [signedIn, enrollment.enrolled.length, slideTo])

  const allSubjects = useMemo(() => Object.values(subjects), [])
  const subjectSections = useMemo(
    () => sectionSubjects(allSubjects),
    [allSubjects],
  )

  const hasPvqc = selected.some(
    (id) => subjects[id]?.baseQuestionType === 'vocabulary',
  )
  const hasStandard = selected.some(
    (id) => subjects[id]?.baseQuestionType !== 'vocabulary',
  )

  const toggleSubject = (id: string): void => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  const finishLocally = (): void => {
    completeOnboarding(selected)
    slideTo('/practice', 'jump', { replace: true })
  }

  const handleNextFromPick = (): void => {
    if (selected.length === 0) return
    if (pickOnly) {
      finishLocally()
      return
    }
    setStep('intro-quiz')
  }

  const handleSkipIntro = (): void => {
    if (signedIn) finishLocally()
    else setStep('login')
  }

  const handleEarlySignIn = async (): Promise<void> => {
    if (authBusy) return
    setAuthBusy(true)
    try {
      setPendingOnboardingSelection([])
      await signIn()
    } catch (error) {
      void showAlert((error as Error).message)
    } finally {
      setAuthBusy(false)
    }
  }

  const handleStep5SignIn = async (): Promise<void> => {
    if (authBusy) return
    setAuthBusy(true)
    try {
      setPendingOnboardingSelection(selected)
      await signIn()
      // 彈窗登入成功時，若雲端快照尚未觸發跳轉，確保本機與雲端完成設定
      completeOnboarding(selected)
      slideTo('/practice', 'jump', { replace: true })
    } catch (error) {
      setPendingOnboardingSelection([])
      void showAlert((error as Error).message)
    } finally {
      setAuthBusy(false)
    }
  }

  const renderSubjectGroup = (
    title: string,
    list: typeof allSubjects,
  ): React.ReactElement | null => {
    return (
      <section key={title} className="onboarding-group has-title">
        <h5>{title}</h5>
        {list.map((subject) => {
          const isSelected = selected.includes(subject.id)
          const wasArchived =
            Boolean(enrollment.archivedAt[subject.id]) &&
            subjectsWithHistory.has(subject.id)
          return (
            <button
              key={subject.id}
              type="button"
              className={`onboarding-row${isSelected ? ' selected' : ''}`}
              aria-pressed={isSelected}
              onClick={() => toggleSubject(subject.id)}
            >
              <span
                className="material-symbols-rounded onboarding-checkbox"
                aria-hidden="true"
              >
                {isSelected ? 'check_box' : 'check_box_outline_blank'}
              </span>
              <div className="onboarding-card-main">
                <span className="onboarding-card-name">
                  {subject.name}
                  {wasArchived && (
                    <span className="onboarding-archived-tag">曾練過</span>
                  )}
                </span>
                <span className="onboarding-card-meta">
                  {subject.questions.length} 題 · {subjectTypeTag(subject.id)}
                </span>
                {/* 補充說明（等級、廠商系統…）：同名的模組靠這行分辨 */}
                {subject.details && (
                  <span className="onboarding-card-meta">
                    {subject.details.join(' · ')}
                  </span>
                )}
              </div>
            </button>
          )
        })}
      </section>
    )
  }

  const introContent = (() => {
    if (step === 'intro-quiz') {
      const desc =
        hasPvqc && hasStandard
          ? '一般科目提供貼近正式考的限時測驗；PVQC 題庫支援六種作答方式的自訂測驗與官方模擬。'
          : hasPvqc
            ? '專為 PVQC 打造六種作答方式（拼寫、閱讀、聽力、發音），可自由搭配自訂測驗，也能挑戰官方規格模擬考。'
            : '貼近正式考試的隨機出題與限時作答，交卷後立即看到分數、正確率與逐題解析。'
      return {
        demo: 'quiz' as DemoKind,
        eyebrow: '功能介紹 1 / 3',
        title: '測驗：檢驗真正實力',
        desc,
        next: () => setStep('intro-practice'),
        prev: () => setStep('pick'),
        nextLabel: '下一步',
      }
    }
    if (step === 'intro-practice') {
      return {
        demo: 'practice' as DemoKind,
        eyebrow: '功能介紹 2 / 3',
        title: '練習：隨手練與錯題複習',
        desc: '',
        // 兩種練習各用自己的主題色（同練習頁）：隨手練藍、錯題複習橘
        features: [
          {
            tone: 'practice',
            icon: 'exercise',
            title: '隨手練',
            desc: '不計時，答一題看一題對錯，優先出還沒掌握的題目，逐步累積掌握度。',
          },
          {
            tone: 'review',
            icon: 'replay',
            title: '錯題複習',
            desc: '答錯的題自動收進來，跨日再確認，直到真正記住。',
          },
        ],
        next: () => setStep('intro-bank'),
        prev: () => setStep('intro-quiz'),
        nextLabel: '下一步',
      }
    }
    const bankDesc = hasPvqc
      ? '隨時瀏覽當前題庫的所有題目與答案，PVQC 單字題庫更支援中英遮罩背誦與即時發音。'
      : '隨時查閱當前題庫的所有題目與正解，支援關鍵字搜尋、題型篩選與掌握度追蹤。'
    return {
      demo: 'bank' as DemoKind,
      eyebrow: '功能介紹 3 / 3',
      title: '題庫：隨時查閱與背誦',
      desc: bankDesc,
      next: () => {
        if (signedIn) finishLocally()
        else setStep('login')
      },
      prev: () => setStep('intro-practice'),
      nextLabel: signedIn ? '開始練習' : '下一步',
    }
  })()

  // 登入導向回來（頁面重新載入）或剛登入、還在等帳號資料：先顯示登入中，
  // 不要閃出第一步選題庫；有題庫就直接進練習頁，沒有（新帳號）才回到選題庫
  if (
    auth.status === 'checking' ||
    (signedIn && !enrollmentReady && enrollment.enrolled.length === 0)
  ) {
    return (
      <div className="page onboarding-page">
        <p className="onboarding-signing-in" role="status">
          登入中…
        </p>
      </div>
    )
  }

  return (
    <div className="page onboarding-page">
      <div className="page-container onboarding-container">
        <div className="onboarding-topbar">
          {step === 'pick' ? (
            <button
              type="button"
              className="onboarding-text-btn"
              onClick={() => slideTo('/', 'pop')}
            >
              <span className="material-symbols-rounded" aria-hidden="true">
                arrow_back
              </span>
              回首頁
            </button>
          ) : (
            <button
              type="button"
              className="onboarding-text-btn"
              onClick={() => {
                if (step === 'login') setStep('intro-bank')
                else introContent.prev()
              }}
            >
              <span className="material-symbols-rounded" aria-hidden="true">
                arrow_back
              </span>
              上一步
            </button>
          )}

          {INTRO_STEPS.includes(step) && (
            <button
              type="button"
              className="onboarding-text-btn"
              onClick={handleSkipIntro}
            >
              略過
            </button>
          )}
        </div>

        {step === 'pick' && (
          <div className="onboarding-step">
            <div className="onboarding-header">
              <h1>我要練習…</h1>
              <p>可複選，之後隨時都能切換、加入或封存題庫。</p>
            </div>

            <ScrollArea>
              <div className="onboarding-groups">
                {subjectSections.map((section) =>
                  renderSubjectGroup(section.title, section.subjects),
                )}
              </div>
            </ScrollArea>

            <div className="onboarding-footer">
              <button
                type="button"
                className="onboarding-primary-btn"
                disabled={selected.length === 0}
                onClick={handleNextFromPick}
              >
                {pickOnly
                  ? `開始練習${selected.length > 0 ? `（已選 ${selected.length} 個）` : ''}`
                  : `下一步${selected.length > 0 ? `（已選 ${selected.length} 個）` : ''}`}
              </button>

              {!signedIn && (
                <button
                  type="button"
                  className="onboarding-link-btn"
                  disabled={authBusy || !isOnline}
                  onClick={() => void handleEarlySignIn()}
                >
                  {isOnline
                    ? '已經有帳號？直接登入同步'
                    : '離線狀態，連網後可登入既有帳號'}
                </button>
              )}
            </div>
          </div>
        )}

        {INTRO_STEPS.includes(step) && (
          <div className="onboarding-step onboarding-intro">
            <ScrollArea>
              <div className="onboarding-intro-card">
                <IntroDemo
                  key={step}
                  kind={introContent.demo}
                  vocabulary={hasPvqc && !hasStandard}
                />
                <span className="onboarding-intro-eyebrow">
                  {introContent.eyebrow}
                </span>
                <h2>{introContent.title}</h2>
                {introContent.features ? (
                  <ul className="onboarding-features">
                    {introContent.features.map((f) => (
                      <li key={f.title} className={f.tone}>
                        <span
                          className="material-symbols-rounded fill"
                          aria-hidden="true"
                        >
                          {f.icon}
                        </span>
                        <p>
                          <strong>{f.title}</strong>
                          {f.desc}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>{introContent.desc}</p>
                )}
              </div>
            </ScrollArea>

            <div className="onboarding-footer">
              <div className="onboarding-dots" aria-hidden="true">
                {INTRO_STEPS.map((s) => (
                  <span
                    key={s}
                    className={`onboarding-dot${step === s ? ' active' : ''}`}
                  />
                ))}
              </div>
              <button
                type="button"
                className="onboarding-primary-btn"
                onClick={introContent.next}
              >
                {introContent.nextLabel}
              </button>
            </div>
          </div>
        )}

        {step === 'login' && (
          <div className="onboarding-step onboarding-login">
            <ScrollArea>
              <div className="onboarding-intro-card">
                <IntroDemo kind="sync" vocabulary={hasPvqc && !hasStandard} />
                <h2>登入保存你的練習紀錄</h2>
                <ul className="onboarding-features">
                  {LOGIN_BENEFITS.map(([icon, title, desc]) => (
                    <li key={title}>
                      <span
                        className="material-symbols-rounded fill"
                        aria-hidden="true"
                      >
                        {icon}
                      </span>
                      <p>
                        <strong>{title}</strong>
                        {desc}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            </ScrollArea>

            <div className="onboarding-footer">
              <button
                type="button"
                className="onboarding-primary-btn"
                disabled={authBusy || !isOnline}
                onClick={() => void handleStep5SignIn()}
              >
                {authBusy
                  ? '登入中…'
                  : isOnline
                    ? '使用 Google 登入'
                    : '目前沒有網路（無法登入）'}
              </button>
              <p className="onboarding-terms">
                登入即表示同意
                <button type="button" onClick={() => setLegalDoc('terms')}>
                  服務條款
                </button>
                與
                <button type="button" onClick={() => setLegalDoc('privacy')}>
                  隱私權政策
                </button>
                。
              </p>
              {!isOnline && (
                <p className="onboarding-offline-hint">
                  可先以本機模式開始，連網後隨時於個人中心登入同步。
                </p>
              )}
              <button
                type="button"
                className="onboarding-secondary-btn"
                disabled={authBusy}
                onClick={() => setLocalConfirmOpen(true)}
              >
                不登入直接使用
              </button>
            </div>
          </div>
        )}

        <LegalSheet
          doc={legalDoc}
          onChange={setLegalDoc}
          onClose={() => setLegalDoc(null)}
        />

        <Modal
          open={localConfirmOpen}
          onClose={() => setLocalConfirmOpen(false)}
          title="確定先不登入嗎？"
          actions={
            <>
              <button type="button" onClick={() => setLocalConfirmOpen(false)}>
                取消
              </button>
              <button
                type="button"
                className="onboarding-confirm-local-btn"
                onClick={() => {
                  setLocalConfirmOpen(false)
                  finishLocally()
                }}
              >
                確定，在本機使用
              </button>
            </>
          }
        >
          <div className="onboarding-local-notice">
            <p>不登入也能使用所有練習與測驗功能，但請留意資料保存方式：</p>
            <ul>
              <li>
                題庫清單與作答紀錄僅儲存在<strong>目前這個瀏覽器</strong>中。
              </li>
              <li>
                更換裝置、使用不同瀏覽器（例如 Safari 與 Chrome）時資料
                <strong>不會互通</strong>。
              </li>
              <li>若清除瀏覽器資料，本機紀錄可能會一併遺失。</li>
            </ul>
            <p className="onboarding-local-tip">
              之後隨時都可以在「個人中心」登入 Google
              帳號，將本機紀錄自動同步到雲端。
            </p>
          </div>
        </Modal>
      </div>
    </div>
  )
}

export default Onboarding
