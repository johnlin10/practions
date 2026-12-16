import React, { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import SegmentedControl from '@/components/SegmentedControl/SegmentedControl'
import SlideLink from '@/components/SlideLink/SlideLink'
import MasteryBar, { MasteryPercent } from '@/components/MasteryBar/MasteryBar'
import { findSubject, subjects } from '@/data/subjects'
import {
  archiveSubject,
  enrollSubject,
  removeSubject,
  setActiveSubject,
  useEnrollment,
} from '@/data/enrollmentStore'
import { useHistoryStore } from '@/data/historyStore'
import { masteryPercent, useMastery } from '@/data/mastery'
import { showConfirm } from '@/utils/dialog'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import './MySubjects.scss'

type Tab = 'mine' | 'catalog'

/**
 * [page] MySubjects
 * 獨立的「我的題庫」管理與探索題庫頁面：切換、封存（保留紀錄）、加入／解除封存
 */
function MySubjects(): React.ReactElement {
  const [searchParams] = useSearchParams()
  const slideTo = useSlideNavigate()
  const enrollment = useEnrollment()
  const mastery = useMastery()
  const history = useHistoryStore()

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
  const standardSubjects = useMemo(
    () => allSubjects.filter((s) => s.group !== 'pvqc'),
    [allSubjects],
  )
  const pvqcSubjects = useMemo(
    () => allSubjects.filter((s) => s.group === 'pvqc'),
    [allSubjects],
  )

  const backTo = enrollment.enrolled.length === 0 ? '/' : '/practice'
  const backLabel = enrollment.enrolled.length === 0 ? '首頁 /' : '練習 /'

  const handleArchive = async (subjectId: string, name: string): Promise<void> => {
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

  const handleRemove = async (subjectId: string, name: string): Promise<void> => {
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
    slideTo('/practice', 'pop')
  }

  const renderCatalogGroup = (title: string, list: typeof allSubjects) => {
    if (list.length === 0) return null
    return (
      <section className="my-subjects-group has-title">
        <h5>{title}</h5>
        {list.map((subject) => {
          const isEnrolled = enrolledSet.has(subject.id)
          const isActive = enrollment.activeSubjectId === subject.id
          const isArchived =
            Boolean(enrollment.archivedAt[subject.id]) &&
            subjectsWithHistory.has(subject.id)
          const itemMastery = mastery.get(subject.id)

          return (
            <div
              key={subject.id}
              className={`my-subject-row${isActive ? ' active' : ''}`}
            >
              <div className="my-subject-info">
                <div className="my-subject-title-row">
                  <strong>{subject.name}</strong>
                  {isActive && (
                    <span className="subject-badge active">使用中</span>
                  )}
                  {!isActive && isEnrolled && (
                    <span className="subject-badge">已加入</span>
                  )}
                  {!isEnrolled && isArchived && (
                    <span className="subject-badge archived">已封存</span>
                  )}
                </div>
                <span className="my-subject-meta">
                  {subject.questions.length} 題
                  {subject.baseQuestionType === 'vocabulary'
                    ? ' · PVQC 單字'
                    : ''}
                </span>
                {itemMastery && (
                  <div className="my-subject-mastery">
                    <MasteryBar percent={masteryPercent(itemMastery)} />
                    <MasteryPercent percent={masteryPercent(itemMastery)} />
                  </div>
                )}
              </div>

              <div className="my-subject-actions">
                {isEnrolled ? (
                  <button
                    type="button"
                    className="my-subject-btn"
                    onClick={() => handleSwitch(subject.id)}
                  >
                    {isActive ? '前往' : '切換'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="my-subject-btn primary"
                    onClick={() => handleEnroll(subject.id)}
                  >
                    {isArchived ? '解除封存' : '加入'}
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </section>
    )
  }

  return (
    <div className="page my-subjects-page">
      <div className="page-container">
        <h1>
          <SlideLink direction="pop" className="pre-path no-style" to={backTo}>
            {backLabel}
          </SlideLink>{' '}
          我的題庫
        </h1>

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
                    const subject = subjects[id]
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
                            {isActive && (
                              <span className="subject-badge active">
                                使用中
                              </span>
                            )}
                          </div>
                          <span className="my-subject-meta">
                            {subject.questions.length} 題
                          </span>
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
                          {subjectsWithHistory.has(id) ? (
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
            {renderCatalogGroup('課程與證照', standardSubjects)}
            {renderCatalogGroup('PVQC 專業英文詞彙', pvqcSubjects)}
          </div>
        )}
      </div>
    </div>
  )
}

export default MySubjects
