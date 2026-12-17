import React, { useState } from 'react'
import { Navigate } from 'react-router-dom'
import './Practice.scss'

// components
import Stepper from '@/components/Stepper/Stepper'
import SubjectSwitcher from '@/components/SubjectSwitcher/SubjectSwitcher'
import RecentRecords from '@/pages/History/ui/RecentRecords'
import Modal from '@/components/Modal/Modal'
import Switch from '@/components/Switch/Switch'

// data
import {
  buildReviewFlow,
  countByKind,
  dueToday,
  useWrongQuestions,
} from '@/data/wrongQuestions'
import { useHistoryReady } from '@/data/historyStore'
import { updateSettings, useSettingsStore } from '@/data/settingsStore'
import { buildPracticeFlow } from '@/data/practice'
import {
  useActiveSubject,
  useEnrollment,
  useEnrollmentReady,
} from '@/data/enrollmentStore'
import { isSubjectLocked } from '@/pages/Bank/utils/bankHelpers'
import { PRACTICE_LIMITS, REVIEW_LIMITS } from '@/types/settings'
import SlideLink from '@/components/SlideLink/SlideLink'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { prepareQuizAudio } from '@/utils/quiz-audio'

/**
 * [page] Practice page
 * 練習：聚焦當前題庫的隨手練與錯題複習
 */
function Practice(): React.ReactElement {
  const slideTo = useSlideNavigate()
  const enrollmentReady = useEnrollmentReady()
  const enrollment = useEnrollment()
  const subject = useActiveSubject()

  const allWrongGroups = useWrongQuestions()
  const ready = useHistoryReady()
  const { reviewLimit, practiceLimit, practiceSpelling } = useSettingsStore()

  const [settingsOpen, setSettingsOpen] = useState<
    'practice' | 'review' | null
  >(null)
  const closeSettings = (): void => setSettingsOpen(null)

  if (!enrollmentReady) {
    return (
      <div className="page">
        <div className="page-container">
          <h1>練習</h1>
        </div>
      </div>
    )
  }

  if (!subject) {
    return (
      <Navigate
        to={
          enrollment.onboardingCompleted
            ? '/onboarding?mode=pick'
            : '/onboarding'
        }
        replace
      />
    )
  }

  // 僅顯示當前題庫的錯題與待複習項目
  const wrongGroups = allWrongGroups.filter((g) => g.subject.id === subject.id)
  const dueGroups = dueToday(wrongGroups)
  const dueGroup = dueGroups[0]
  const isVocabulary = subject.baseQuestionType === 'vocabulary'
  const locked = isSubjectLocked(subject)

  const start = (): void => {
    if (locked) return
    const customFlowConfig = buildPracticeFlow(
      subject,
      practiceLimit,
      practiceSpelling,
    )
    prepareQuizAudio(subject, customFlowConfig)
    slideTo(`/quiz/${subject.id}`, 'jump', {
      state: { customFlowConfig },
    })
  }

  return (
    <div className="page">
      <div className="page-container">
        <SubjectSwitcher />
        <h1 className="quiz-to-history">
          練習
          <SlideLink to="/practice/history" className="no-style">
            <p>紀錄</p>
            <span className="material-symbols-rounded">chevron_right</span>
          </SlideLink>
        </h1>

        {/* 只有當前題庫：隨手練與錯題複習各自一個區塊，下方是最近練習 */}
        <section className="practice-home">
          {locked ? (
            <div className="practice-section">
              <p className="practice-section-title">
                <span className="practice-icon material-symbols-rounded fill">
                  lock
                </span>
                目前考試鎖定中
              </p>
              <p className="practice-locked-note">
                為維護考試公平性，正式考試期間暫時無法練習「{subject.name}
                」。可點擊左上角的題庫名稱切換其他題庫。
              </p>
            </div>
          ) : (
            <>
              {/* 隨手練 */}
              <div className="practice-section">
                <p className="practice-section-title">
                  <span className="practice-icon material-symbols-rounded fill">
                    exercise
                  </span>
                  隨手練
                </p>
                <div className="practice-summary">
                  <p>
                    {practiceLimit} 題
                    {isVocabulary &&
                      (practiceSpelling ? '・含 Spelling' : '・不含 Spelling')}
                  </p>
                  <button
                    className="practice-adjust-btn"
                    onClick={() => setSettingsOpen('practice')}
                  >
                    <span className="material-symbols-rounded">tune</span>
                    調整
                  </button>
                </div>
                <button className="practice-start-btn" onClick={start}>
                  開始練習
                </button>
              </div>

              {/* 錯題複習：當前題庫的待複習錯題 */}
              <div className="practice-section review">
                <p className="practice-section-title">
                  <span className="practice-icon material-symbols-rounded fill">
                    replay
                  </span>
                  錯題複習
                  {dueGroup && (
                    <span className="practice-section-count">
                      <strong>{dueGroup.items.length}</strong> 題待複習
                    </span>
                  )}
                </p>
                {!ready ? null : dueGroup ? (
                  <>
                    <div className="practice-summary">
                      <p>
                        {[
                          ...countByKind(dueGroup.items).map(
                            ([label, n]) => `${label} ${n}`,
                          ),
                          `每次最多 ${reviewLimit} 題`,
                        ].join('・')}
                      </p>
                      <button
                        className="practice-adjust-btn"
                        onClick={() => setSettingsOpen('review')}
                      >
                        <span className="material-symbols-rounded">tune</span>
                        調整
                      </button>
                    </div>
                    <button
                      className="review-start-btn"
                      onClick={() => {
                        const customFlowConfig = buildReviewFlow(
                          dueGroup,
                          reviewLimit,
                        )
                        prepareQuizAudio(dueGroup.subject, customFlowConfig)
                        slideTo(`/quiz/${dueGroup.subject.id}`, 'jump', {
                          state: { customFlowConfig },
                        })
                      }}
                    >
                      開始複習
                    </button>
                  </>
                ) : (
                  <p className="review-empty">
                    <span className="material-symbols-rounded fill">
                      check_circle
                    </span>
                    {wrongGroups.length > 0
                      ? '今日錯題複習已完成'
                      : '目前沒有錯題'}
                  </p>
                )}
              </div>
            </>
          )}
          <RecentRecords subjectId={subject.id} scope="practice" />
        </section>

        <Modal
          open={settingsOpen === 'practice'}
          onClose={closeSettings}
          title="隨手練設定"
          actions={<button onClick={closeSettings}>完成</button>}
        >
          <div className="practice-settings">
            <div className="practice-option">
              <p>題數</p>
              <Stepper
                label="隨手練題數"
                value={practiceLimit}
                onChange={(v) => updateSettings({ practiceLimit: v })}
                {...PRACTICE_LIMITS}
                unit="題"
              />
            </div>
            {isVocabulary && (
              <label className="practice-option">
                <p>
                  包含 Spelling
                  <small>看中拼英</small>
                </p>
                <Switch
                  checked={practiceSpelling}
                  onChange={(practiceSpelling) =>
                    updateSettings({ practiceSpelling })
                  }
                />
              </label>
            )}
          </div>
        </Modal>
        <Modal
          open={settingsOpen === 'review'}
          onClose={closeSettings}
          title="錯題複習設定"
          actions={<button onClick={closeSettings}>完成</button>}
        >
          <div className="practice-settings">
            <div className="practice-option">
              <p>每次題數</p>
              <Stepper
                label="每次複習題數"
                value={reviewLimit}
                onChange={(v) => updateSettings({ reviewLimit: v })}
                {...REVIEW_LIMITS}
                unit="題"
              />
            </div>
          </div>
        </Modal>
      </div>
    </div>
  )
}

export default Practice
