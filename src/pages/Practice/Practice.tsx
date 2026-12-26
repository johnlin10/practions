import React, { useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import './Practice.scss'

// components
import Stepper from '@/components/Stepper/Stepper'
import SubjectSwitcher from '@/components/SubjectSwitcher/SubjectSwitcher'
import RecentRecords from '@/pages/History/ui/RecentRecords'
import Modal from '@/components/Modal/Modal'
import BankNotReady from '@/components/BankNotReady/BankNotReady'
import { isCustomBankId } from '@/schemas/custom-bank'
import Switch from '@/components/Switch/Switch'

// data
import {
  buildReviewFlow,
  countByKind,
  dueToday,
  useWrongQuestions,
} from '@/data/wrongQuestions'
import { useHistoryReady, useHistoryStore } from '@/data/historyStore'
import { useMastery } from '@/data/mastery'
import { updateSettings, useSettingsStore } from '@/data/settingsStore'
import {
  chooseWords,
  collectWordStates,
  usesWordPractice,
  wordsOf,
} from '@/data/wordPractice'
import { primeSpeech } from '@/utils/tts'
import { unlockSound } from '@/utils/sound'
import SegmentedControl from '@/components/SegmentedControl/SegmentedControl'
import { buildPracticeFlow, recommendPracticeMode } from '@/data/practice'
import {
  useActiveSubject,
  useEnrollment,
  useEnrollmentReady,
} from '@/data/enrollmentStore'
import { isSubjectLocked } from '@/pages/Bank/utils/bankHelpers'
import {
  PRACTICE_LIMITS,
  REVIEW_LIMITS,
  WORD_LIMITS,
  WORD_NEW_LIMITS,
} from '@/types/settings'
import SlideLink from '@/components/SlideLink/SlideLink'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { LEARNING_PATH } from '@/pages/Learning/meta'
import { prepareQuizAudio } from '@/utils/quiz-audio'

// 說明彈窗的內容：[標題, 說明]，與學習原理頁（/learning）的說法一致
const PRACTICE_INFO: [string, string][] = [
  [
    '優先出還沒掌握的題目',
    '測驗跟正式考試一樣全隨機出題；隨手練會優先出還沒掌握的題目，偶爾穿插幾題已經會的，確認你還記得。',
  ],
  [
    '不計時，每題馬上看對錯',
    '每答一題就顯示對錯和正確答案，答錯的題目最後再練一次。',
  ],
  [
    '掌握度由練習累積',
    '隨手練與錯題複習的作答會算進掌握度，答錯的題目會自動收進錯題複習。測驗用來檢驗成果，答對只計算成績。',
  ],
  [
    '可調整題數',
    '按「調整」可以設定每次的題數；單字題庫還能選擇是否包含 Spelling（看中拼英）。',
  ],
]

const WORD_INFO: [string, string][] = [
  [
    '依序練習辨識、重組與拼寫',
    '先認得單字的意思與發音，再用字母拼出單字，最後自己拼寫。每個階段答對 2 次，就進入下一階段。',
  ],
  [
    '混合多種題型',
    '每輪混合配對、選擇、聽力、字母填空與拼寫，題型依每個單字的階段安排。答錯的單字會在最後再練一次。',
  ],
  [
    '在兩個不同日子拼寫正確，才算已掌握',
    '已掌握的單字會在 3 天、7 天與 14 天後再次確認；答錯時回到拼寫階段。',
  ],
  [
    '測驗答錯的單字優先練習',
    '測驗成績不影響單字的階段，答錯的單字會優先安排在接下來的練習，再次確認是否記得。',
  ],
  [
    '可調整每次單字數',
    '按「調整」可以設定每次的單字數，以及最多加入幾個新單字。',
  ],
]

const REVIEW_INFO: [string, string][] = [
  [
    '不用自己整理錯題',
    '測驗和隨手練答錯的題目會自動收進這裡，按「開始複習」就能練。',
  ],
  [
    '當天：答錯的最後再練一次',
    '每答一題就顯示對錯和正確答案，答錯的最後再練一次。答對的題目，今天不會再出現。',
  ],
  [
    '隔天再答對，就算掌握',
    '隔天再答對一次，而且距離上次答對至少 8 小時，就算掌握。之後會在幾天後、一週後、兩週後再出現，確認你還記得；中途答錯就重新練起。',
  ],
  [
    '已掌握的題目在測驗答錯，會再確認一次',
    '掌握度不會因為一次測驗下降。這些題目會優先出現在錯題複習，答對就維持已掌握，又答錯才重新練起。',
  ],
  [
    '可調整每次題數',
    '按「調整」可以設定每次最多複習幾題；錯題多的時候，可以調高題數。',
  ],
]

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
  const history = useHistoryStore()
  const masteryMap = useMastery()
  const ready = useHistoryReady()
  const {
    reviewLimit,
    practiceLimit,
    practiceSpelling,
    wordLimit,
    wordNewLimit,
  } = useSettingsStore()

  const [settingsOpen, setSettingsOpen] = useState<
    'practice' | 'review' | null
  >(null)
  const closeSettings = (): void => setSettingsOpen(null)

  const [infoOpen, setInfoOpen] = useState<'practice' | 'review' | null>(null)
  const closeInfo = (): void => setInfoOpen(null)

  const wrongGroups = useMemo(
    () =>
      subject ? allWrongGroups.filter((g) => g.subject.id === subject.id) : [],
    [allWrongGroups, subject],
  )
  const dueGroup = useMemo(() => dueToday(wrongGroups)[0], [wrongGroups])
  const recommendation = useMemo(
    () =>
      ready && subject && !usesWordPractice(subject)
        ? recommendPracticeMode({
            subject,
            history,
            dueItems: dueGroup?.items ?? [],
            reviewLimit,
            mastery: masteryMap.get(subject.id),
          })
        : null,
    [ready, subject, history, dueGroup, reviewLimit, masteryMap],
  )

  // 自訂單字題庫：以單字練習取代隨手練
  const wordPlan = useMemo(() => {
    if (!subject || !usesWordPractice(subject)) return null
    const words = wordsOf(subject)
    const states = collectWordStates(history, subject.id)
    const { review, fresh } = chooseWords(words, states, {
      limit: wordLimit,
      newLimit: wordNewLimit,
    })
    return { review: review.length, fresh: fresh.length }
  }, [subject, history, wordLimit, wordNewLimit])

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

  const isVocabulary = subject.baseQuestionType === 'vocabulary'
  const dueKinds = countByKind(dueGroup?.items ?? [])
  const locked = isSubjectLocked(subject)

  const practiceFlow = buildPracticeFlow(
    subject,
    practiceLimit,
    practiceSpelling,
  )
  // 題目較少的自訂題庫，實際題數會比設定的少
  const practiceCount = practiceFlow.stages.reduce(
    (sum, stage) =>
      sum + Math.min(stage.questionCount, subject.questions.length),
    0,
  )

  const start = (): void => {
    if (locked) return
    const customFlowConfig = practiceFlow
    prepareQuizAudio(subject, customFlowConfig)
    slideTo(`/quiz/${subject.id}`, 'jump', {
      state: { customFlowConfig },
    })
  }

  const startWords = (): void => {
    // 要在點擊當下解鎖，手機才能自動播放發音與音效
    primeSpeech()
    unlockSound()
    slideTo(`/practice/words/${subject.id}`, 'jump')
  }

  const infoContent: Record<
    'practice' | 'review',
    { title: string; lead: string; items: [string, string][] }
  > = {
    practice: wordPlan
      ? {
          title: '單字練習',
          lead: '從認得到拼得出來，依每個單字的進度安排題目。',
          items: WORD_INFO,
        }
      : {
          title: '隨手練',
          lead: '利用零碎時間練習，優先練還沒掌握的題目。',
          items: PRACTICE_INFO,
        },
    review: {
      title: '錯題複習',
      lead: '每天複習測驗和隨手練答錯的題目，直到真正記住。',
      items: REVIEW_INFO,
    },
  }
  const info = infoContent[infoOpen ?? 'practice']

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
          ) : isCustomBankId(subject.id) && !subject.quizOpen ? (
            <BankNotReady subject={subject} />
          ) : (
            <>
              {/* 隨手練 */}
              <div
                className={`practice-section${
                  recommendation === 'practice' ? ' recommended' : ''
                }`}
              >
                <div className="practice-section-title">
                  <span className="practice-icon material-symbols-rounded fill">
                    {wordPlan ? 'school' : 'exercise'}
                  </span>
                  <span>{wordPlan ? '單字練習' : '隨手練'}</span>
                  <button
                    type="button"
                    className="practice-info-btn"
                    onClick={() => setInfoOpen('practice')}
                    aria-label={wordPlan ? '了解單字練習' : '了解隨手練'}
                  >
                    <span
                      className="material-symbols-rounded"
                      aria-hidden="true"
                    >
                      info
                    </span>
                  </button>
                  {recommendation === 'practice' && (
                    <span className="practice-recommended-badge">建議</span>
                  )}
                </div>
                <div className="practice-summary">
                  <p>
                    {!wordPlan
                      ? `${practiceCount} 題${
                          !isVocabulary
                            ? ''
                            : practiceSpelling
                              ? '・含 Spelling'
                              : '・不含 Spelling'
                        }`
                      : !ready
                        ? '正在載入學習進度…'
                        : [
                            wordPlan.fresh > 0 &&
                              `認識 ${wordPlan.fresh} 個新單字`,
                            wordPlan.review > 0 &&
                              `複習 ${wordPlan.review} 個學過的單字`,
                          ]
                            .filter(Boolean)
                            .join('，') || '目前沒有需要練習的單字'}
                  </p>
                  <button
                    className="practice-adjust-btn"
                    onClick={() => setSettingsOpen('practice')}
                  >
                    <span className="material-symbols-rounded">tune</span>
                    調整
                  </button>
                </div>
                <button
                  className="practice-start-btn"
                  onClick={wordPlan ? startWords : start}
                  disabled={
                    !!wordPlan &&
                    (!ready || wordPlan.fresh + wordPlan.review === 0)
                  }
                >
                  開始練習
                </button>
              </div>

              {/* 錯題複習：當前題庫的待複習錯題。自訂單字題庫由單字練習安排，不顯示 */}
              {!wordPlan && (
                <div
                  className={`practice-section review${
                    recommendation === 'review' ? ' recommended' : ''
                  }`}
                >
                  <div className="practice-section-title">
                    <span className="practice-icon material-symbols-rounded fill">
                      replay
                    </span>
                    <span>錯題複習</span>
                    <button
                      type="button"
                      className="practice-info-btn"
                      onClick={() => setInfoOpen('review')}
                      aria-label="了解錯題複習"
                    >
                      <span
                        className="material-symbols-rounded"
                        aria-hidden="true"
                      >
                        info
                      </span>
                    </button>
                    {recommendation === 'review' && (
                      <span className="practice-recommended-badge">建議</span>
                    )}
                    {dueGroup && (
                      <span className="practice-section-count">
                        <strong>{dueGroup.items.length}</strong> 題待複習
                      </span>
                    )}
                  </div>
                  {!ready ? null : dueGroup ? (
                    <>
                      {/* 只有一種題型時，題數就是標題旁的總數，不重複顯示 */}
                      {dueKinds.length > 1 && (
                        <p className="practice-kinds">
                          {dueKinds.map(([label, n], index) => (
                            <span key={label}>
                              {label} {n}
                              {index < dueKinds.length - 1 && '・'}
                            </span>
                          ))}
                        </p>
                      )}
                      <div className="practice-summary">
                        <p>每次最多 {reviewLimit} 題</p>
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
              )}
            </>
          )}
          {/* 還不能練習的自訂題庫沒有可看的分析 */}
          {(!isCustomBankId(subject.id) || subject.quizOpen) && (
            <SlideLink
              to={`/practice/subject/${subject.id}`}
              className="practice-insight-link no-style"
            >
              <span>
                學習分析
                <small>
                  {wordPlan
                    ? '查看每個單字的學習進度'
                    : `查看掌握度與待加強的${isVocabulary ? '單字' : '題目'}`}
                </small>
              </span>
              <span className="material-symbols-rounded" aria-hidden="true">
                chevron_right
              </span>
            </SlideLink>
          )}
          <RecentRecords subjectId={subject.id} scope="practice" />
        </section>

        <Modal
          open={settingsOpen === 'practice'}
          onClose={closeSettings}
          title={wordPlan ? '單字練習設定' : '隨手練設定'}
          actions={<button onClick={closeSettings}>完成</button>}
        >
          {wordPlan ? (
            <>
              <div className="practice-settings">
                {(
                  [
                    ['每次單字數', 'wordLimit', wordLimit, WORD_LIMITS],
                    [
                      '最多新單字',
                      'wordNewLimit',
                      wordNewLimit,
                      WORD_NEW_LIMITS,
                    ],
                  ] as const
                ).map(([label, key, value, choices]) => (
                  <div className="practice-option" key={key}>
                    <p>{label}</p>
                    <SegmentedControl
                      label={label}
                      value={String(value)}
                      onChange={(v) => updateSettings({ [key]: Number(v) })}
                      options={choices.map((n) => ({
                        value: String(n),
                        label: String(n),
                      }))}
                    />
                  </div>
                ))}
              </div>
              <p className="practice-settings-note">
                先安排需要複習的單字，再依題庫順序加入新單字；測驗答錯的單字優先。最多新單字設為
                0 時，只複習學過的單字。
              </p>
            </>
          ) : (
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
          )}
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
        <Modal
          open={infoOpen !== null}
          onClose={closeInfo}
          title={info.title}
          actions={<button onClick={closeInfo}>知道了</button>}
        >
          <div className="practice-info">
            <p className="practice-info-lead">{info.lead}</p>
            <ul className="practice-info-list">
              {info.items.map(([title, text]) => (
                <li key={title}>
                  <strong>{title}</strong>
                  <span>{text}</span>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  className="practice-info-link"
                  onClick={() => {
                    closeInfo()
                    slideTo(LEARNING_PATH, 'jump')
                  }}
                >
                  了解 Practions 如何幫你記住
                  <span className="material-symbols-rounded" aria-hidden="true">
                    chevron_right
                  </span>
                </button>
              </li>
            </ul>
          </div>
        </Modal>
      </div>
    </div>
  )
}

export default Practice
