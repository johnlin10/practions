import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import SegmentedControl from '@/components/SegmentedControl/SegmentedControl'
import MasteryBar, { MasteryPercent } from '@/components/MasteryBar/MasteryBar'
import { findSubject, subjects } from '@/data/subjects'
import {
  useCustomBankStatus,
  useCustomBanks,
  useJoinedBanks,
} from '@/data/customBankStore'
import { isSharing, useShares } from '@/data/sharedBanks'
import { countLabel } from '@/pages/Bank/utils/bankHelpers'
import { isCustomBankId } from '@/schemas/custom-bank'
import { sectionSubjects } from '@/data/subject-groups'
import {
  archiveSubject,
  enrollSubject,
  removeSubject,
  setActiveSubject,
  useEnrollment,
} from '@/data/enrollmentStore'
import { signIn, useAuth } from '@/data/authStore'
import { useHistoryStore } from '@/data/historyStore'
import { masteryPercent, useMastery } from '@/data/mastery'
import { showAlert, showConfirm } from '@/utils/dialog'
import { isStandalone } from '@/utils/serviceWorker'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { useSwipeToClose } from '@/hooks/useSwipeToClose'
import './MySubjects.scss'

type Tab = 'mine' | 'catalog'

// 打開這頁的頁面（測驗、練習、題庫、設定），關閉或切換題庫後回去。
// 存在模組裡：從這頁點進題庫再關掉回來時，網址的 state 已經換成題庫頁的，仍記得最初從哪裡打開
let openedFrom: string | undefined

/**
 * [page] MySubjects
 * 獨立的「我的題庫」管理與探索題庫頁面：切換、封存（保留紀錄）、加入／解除封存
 * 同題庫、紀錄詳情頁：從底部滑入，右上角關閉或在最上面往下拉，回到打開它的頁面
 */
function MySubjects(): React.ReactElement {
  const [searchParams] = useSearchParams()
  const slideTo = useSlideNavigate()
  const pageRef = useRef<HTMLDivElement>(null)
  const from = (useLocation().state as { from?: string } | null)?.from
  useEffect(() => {
    if (from) openedFrom = from
  }, [from])
  const enrollment = useEnrollment()
  const mastery = useMastery()
  const customBanks = useCustomBanks()
  const joinedBanks = useJoinedBanks()
  const shares = useShares()
  const customBankError = useCustomBankStatus() === 'error'
  const history = useHistoryStore()
  const guest = useAuth().status === 'guest'

  // 記錄哪些題庫至少有一筆作答紀錄：有紀錄的才顯示「封存」，沒有紀錄的直接「移除」（不留封存痕跡）
  const subjectsWithHistory = useMemo(() => {
    const set = new Set<string>()
    for (const record of history) {
      const canonical = findSubject(record.subject?.id ?? '')?.id
      if (canonical) set.add(canonical)
    }
    return set
  }, [history])

  const [tab, setTab] = useState<Tab>(() =>
    searchParams.get('tab') === 'catalog' ? 'catalog' : 'mine',
  )

  const enrolledSet = useMemo(
    () => new Set(enrollment.enrolled),
    [enrollment.enrolled],
  )
  const allSubjects = useMemo(() => Object.values(subjects), [])

  // 沒有題庫時，測驗、練習、題庫頁都不能用，回首頁
  const handleClose = (): void =>
    slideTo(
      enrollment.enrolled.length === 0
        ? '/'
        : (from ?? openedFrom ?? '/practice'),
      'down',
    )
  useSwipeToClose(pageRef, handleClose)

  const handleArchive = async (
    subjectId: string,
    name: string,
  ): Promise<void> => {
    const isLast = enrollment.enrolled.length === 1
    const ok = await showConfirm(
      isLast
        ? `封存「${name}」後，將退回「開始練習」狀態。\n\n封存只會移出清單，所有測驗紀錄與個人中心統計都會完整保留，隨時都能重新加入。`
        : `封存「${name}」會將它從我的題庫移出，但所有測驗紀錄與個人中心統計都會完整保留，隨時都能重新加入。`,
      {
        title: '要封存這個題庫嗎？',
        confirmText: '封存',
      },
    )
    if (!ok) return
    archiveSubject(subjectId)
  }

  const handleRemove = async (
    subjectId: string,
    name: string,
  ): Promise<void> => {
    const isLast = enrollment.enrolled.length === 1
    const ok = await showConfirm(
      isLast
        ? `將「${name}」從我的題庫移除後，會退回「開始練習」狀態。此題庫目前沒有任何作答紀錄。`
        : `確定要將「${name}」從我的題庫移除嗎？此題庫目前沒有任何作答紀錄。`,
      {
        title: '移除題庫',
        confirmText: '移除',
      },
    )
    if (!ok) return
    removeSubject(subjectId)
  }

  const handleEnroll = (subjectId: string): void => {
    enrollSubject(subjectId, { activate: true })
  }

  const handleSwitch = (subjectId: string): void => {
    setActiveSubject(subjectId)
    handleClose()
  }

  const openCreate = async (): Promise<void> => {
    // 未登入又不是從主畫面開啟時，瀏覽器可能自行清除題庫，先提醒並建議登入
    if (guest && !isStandalone()) {
      const wantsSignIn = await showConfirm(
        '目前尚未登入，也不是從主畫面開啟 Practions。一段時間未使用時，瀏覽器可能會清除題庫資料。\n\n登入後，題庫會自動保存到帳號，並同步到其他裝置。',
        {
          title: '題庫只會保存在這台裝置',
          confirmText: 'Google 登入',
          cancelText: '暫不登入',
        },
      )
      if (wantsSignIn) {
        try {
          await signIn()
        } catch (error) {
          void showAlert((error as Error).message)
          return
        }
      }
    }
    slideTo('/subjects/new', 'up')
  }

  // 探索題庫只列還沒加入的題庫：加入過的在「進行中」
  const catalogSections = sectionSubjects(
    allSubjects.filter((s) => !enrolledSet.has(s.id)),
  )

  // 這台裝置上沒有加入的自訂題庫（已封存）
  const customCatalog = [...customBanks.keys(), ...joinedBanks.keys()]
    .filter((id) => !enrolledSet.has(id))
    .flatMap((id) => findSubject(id) ?? [])

  /** 第三行：由誰分享，或自己的題庫正在分享。 */
  const shareLine = (id: string): React.ReactNode => {
    const joined = joinedBanks.get(id)
    const text = joined
      ? joined.stopped
        ? `${joined.author || '作者'}已停止分享`
        : `由 ${joined.author || '未設定暱稱'} 分享`
      : isSharing(shares.get(id))
        ? '以連結分享中'
        : ''
    return text && <span className="my-subject-meta">{text}</span>
  }

  // before：排在題庫之前的列（建立自訂題庫）
  const renderCatalogGroup = (
    title: string,
    list: typeof allSubjects,
    before?: React.ReactNode,
  ) => {
    return (
      <section key={title} className="my-subjects-group has-title">
        <h5>{title}</h5>
        {before}
        {list.map((subject) => {
          const isArchived =
            Boolean(enrollment.archivedAt[subject.id]) &&
            (isCustomBankId(subject.id) || subjectsWithHistory.has(subject.id))
          const itemMastery = mastery.get(subject.id)

          return (
            <div key={subject.id} className="my-subject-row">
              {/* 點題庫先看題目；關閉題庫頁時回到探索題庫 */}
              <button
                type="button"
                className="my-subject-info clickable"
                onClick={() =>
                  slideTo(`/bank/${subject.id}`, 'up', {
                    state: { from: '/subjects?tab=catalog' },
                  })
                }
              >
                <div className="my-subject-title-row">
                  <strong>{subject.name}</strong>
                  {isArchived && (
                    <span className="subject-badge archived">已封存</span>
                  )}
                </div>
                <span className="my-subject-meta">
                  {countLabel(subject)}
                  {subject.baseQuestionType === 'vocabulary' &&
                  !isCustomBankId(subject.id)
                    ? ' · PVQC 單字'
                    : ''}
                </span>
                {/* 補充說明（等級、廠商系統…）：同名的模組靠這行分辨 */}
                {subject.details && (
                  <span className="my-subject-meta">
                    {subject.details.join(' · ')}
                  </span>
                )}
                {shareLine(subject.id)}
                {itemMastery && (
                  <div className="my-subject-mastery">
                    <MasteryBar percent={masteryPercent(itemMastery)} />
                    <MasteryPercent percent={masteryPercent(itemMastery)} />
                  </div>
                )}
              </button>

              <div className="my-subject-actions">
                <button
                  type="button"
                  className="my-subject-btn primary"
                  onClick={() => handleEnroll(subject.id)}
                >
                  {isArchived ? '解除封存' : '加入'}
                </button>
              </div>
            </div>
          )
        })}
      </section>
    )
  }

  return (
    <div className="page my-subjects-page" ref={pageRef}>
      <button
        type="button"
        className="close-btn"
        aria-label="關閉"
        onClick={handleClose}
      >
        <span className="material-symbols-rounded" aria-hidden="true">
          close
        </span>
      </button>
      <div className="page-container">
        <h1>我的題庫</h1>

        <SegmentedControl
          className="my-subjects-switch"
          size="lg"
          label="切換管理檢視"
          value={tab}
          onChange={setTab}
          options={[
            {
              value: 'mine',
              label: `進行中 (${enrollment.enrolled.length})`,
            },
            { value: 'catalog', label: '探索題庫' },
          ]}
        />

        {tab === 'mine' ? (
          <div className="my-subjects-section">
            {enrollment.enrolled.length === 0 ? (
              <div className="my-subjects-empty">
                <p>目前沒有進行中的題庫。</p>
                <button
                  type="button"
                  className="my-subject-btn primary"
                  onClick={() => setTab('catalog')}
                >
                  前往探索題庫
                </button>
              </div>
            ) : (
              <>
                <p className="my-subjects-hint">
                  點擊題庫即可切換為當前練習科目；有紀錄的題庫可封存保留統計，無紀錄的題庫可直接移除。
                </p>
                <div className="my-subjects-group">
                  {enrollment.enrolled.map((id) => {
                    const subject = findSubject(id)
                    if (!subject) return null
                    const isActive = enrollment.activeSubjectId === id
                    const itemMastery = mastery.get(id)

                    return (
                      <div
                        key={id}
                        className={`my-subject-row${isActive ? ' active' : ''}`}
                      >
                        <button
                          type="button"
                          className="my-subject-info clickable"
                          onClick={() => handleSwitch(id)}
                        >
                          <div className="my-subject-title-row">
                            <strong>{subject.name}</strong>
                            {isCustomBankId(id) && (
                              <span className="subject-badge">
                                {joinedBanks.has(id) ? '分享' : '自訂'}
                              </span>
                            )}
                            {isActive && (
                              <span
                                className="material-symbols-rounded my-subject-check"
                                aria-label="目前的題庫"
                              >
                                check
                              </span>
                            )}
                          </div>
                          <span className="my-subject-meta">
                            {countLabel(subject)}
                          </span>
                          {subject.details && (
                            <span className="my-subject-meta">
                              {subject.details.join(' · ')}
                            </span>
                          )}
                          {shareLine(id)}
                          {itemMastery && (
                            <div className="my-subject-mastery">
                              <MasteryBar
                                percent={masteryPercent(itemMastery)}
                              />
                              <MasteryPercent
                                percent={masteryPercent(itemMastery)}
                              />
                            </div>
                          )}
                        </button>
                        <div className="my-subject-actions">
                          {isCustomBankId(id) ? (
                            <button
                              type="button"
                              className="my-subject-btn subtle"
                              onClick={() =>
                                slideTo(`/subjects/${id}`, 'up', {
                                  state: { from: '/subjects' },
                                })
                              }
                            >
                              {joinedBanks.has(id) ? '資訊' : '編輯'}
                            </button>
                          ) : subjectsWithHistory.has(id) ? (
                            <button
                              type="button"
                              className="my-subject-btn subtle"
                              onClick={() =>
                                void handleArchive(id, subject.name)
                              }
                            >
                              封存
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="my-subject-btn subtle"
                              onClick={() =>
                                void handleRemove(id, subject.name)
                              }
                            >
                              移除
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="my-subjects-section">
            {renderCatalogGroup(
              '自訂題庫',
              customCatalog,
              <div className="my-subject-row">
                <button
                  type="button"
                  className="my-subject-info clickable"
                  onClick={() => void openCreate()}
                >
                  <div className="my-subject-title-row">
                    <strong>建立自訂題庫</strong>
                  </div>
                  <span className="my-subject-meta">
                    {customBankError
                      ? '目前無法讀取這台裝置上的自訂題庫，請重新載入頁面'
                      : '輸入自己的題目或單字，建立後即可練習與測驗'}
                  </span>
                </button>
                <div className="my-subject-actions">
                  <button
                    type="button"
                    className="my-subject-btn primary"
                    onClick={() => void openCreate()}
                  >
                    建立
                  </button>
                </div>
              </div>,
            )}
            {catalogSections.length === 0 ? (
              <div className="my-subjects-empty">
                <p>其他題庫都已加入。</p>
              </div>
            ) : (
              catalogSections.map((section) =>
                renderCatalogGroup(section.title, section.subjects),
              )
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default MySubjects
