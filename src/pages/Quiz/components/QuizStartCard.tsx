import React from 'react'
import Stepper from '@/components/Stepper/Stepper'
import Switch from '@/components/Switch/Switch'
import { updateSettings, useSettingsStore } from '@/data/settingsStore'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import BankNotReady from '@/components/BankNotReady/BankNotReady'
import { usesWordPractice } from '@/data/wordPractice'
import { isSubjectLocked } from '@/pages/Bank/utils/bankHelpers'
import { QUESTION_TYPE_LABELS } from '@/types/questions'
import type { SubjectConfig } from '@/types/quiz-flows'
import type { QuizPlan } from '@/types/settings'
import { prepareQuizAudio } from '@/utils/quiz-audio'
import {
  buildQuizFlow,
  buildWordQuizFlow,
  maxQuizCount,
  QUIZ_COUNT,
  QUIZ_MINUTES,
  scaleComposition,
  suggestMinutes,
} from '@/utils/quiz-plan'

/**
 * [component] QuizStartCard
 * 測驗頁（一般題庫）最上方：題數與測驗時間的設定列表，下方是開始按鈕。
 * 自動建議開著時，時間跟著題數算；手動調時間就關掉自動建議。各題庫分開記住。
 */
function QuizStartCard({
  subject,
}: {
  subject: SubjectConfig
}): React.ReactElement {
  const slideTo = useSlideNavigate()
  const { quizPlans } = useSettingsStore()
  const stage = subject.flowConfig.stages[0]
  const maxCount = maxQuizCount(subject)

  const saved = quizPlans[subject.id]
  const count = Math.min(maxCount, saved?.count ?? stage.questionCount)
  const autoTime = saved?.autoTime ?? true
  const minutes = autoTime
    ? suggestMinutes(subject, count)
    : (saved?.minutes ?? subject.flowConfig.totalTimeLimit)

  // 自訂單字題庫：混合各種作答方式，可以不出聽力題或拼寫題
  const words = usesWordPractice(subject)
  const unit = words ? '個單字' : '題'
  const listening = saved?.listening ?? true
  const spelling = saved?.spelling ?? true

  const save = (next: Partial<QuizPlan>): void => {
    updateSettings({
      quizPlans: {
        ...quizPlans,
        [subject.id]: { ...saved, count, autoTime, minutes, ...next },
      },
    })
  }

  const composition =
    stage.composition && scaleComposition(stage.composition, count)
  const isDefault =
    count === stage.questionCount && autoTime && listening && spelling
  // 恢復成題庫的預設題數與時間（即官方規格）
  const reset = (): void => {
    const { [subject.id]: _removed, ...rest } = quizPlans
    updateSettings({ quizPlans: rest })
  }

  if (isSubjectLocked(subject)) {
    return (
      <div className="quiz-plan-list">
        <p className="single-quiz-locked">
          這個題庫目前處於正式考試鎖定期間，暫時無法進行測驗。可點擊左上角的題庫名稱切換其他題庫。
        </p>
      </div>
    )
  }

  // 單字太少也還不能測驗
  if (subject.questions.length === 0 || (words && !subject.quizOpen))
    return <BankNotReady subject={subject} />

  return (
    <>
      <div className="quiz-plan-list">
        <div className="quiz-plan-option">
          <p>
            題數
            <small>
              題庫共 {subject.questions.length} {unit}
            </small>
          </p>
          <Stepper
            label="測驗題數"
            value={count}
            // 題目較少的自訂題庫：最少題數就是全部題目
            min={Math.min(QUIZ_COUNT.min, maxCount)}
            max={maxCount}
            step={QUIZ_COUNT.step}
            onChange={(value) => save({ count: value })}
            unit="題"
          />
        </div>
        <div className="quiz-plan-option">
          <p>
            測驗時間
            <small>{autoTime ? '依題數自動估計' : '手動設定'}</small>
          </p>
          <Stepper
            label="測驗時間"
            value={minutes}
            {...QUIZ_MINUTES}
            // 手動調時間：關掉自動建議，之後題數再變也不會改掉
            onChange={(value) => save({ autoTime: false, minutes: value })}
            unit="分鐘"
          />
        </div>
        <label className="quiz-plan-option">
          <p>
            自動建議時間
            <small>依題數估計</small>
          </p>
          <Switch
            checked={autoTime}
            onChange={(value) => save({ autoTime: value })}
          />
        </label>
        {words && (
          <>
            <label className="quiz-plan-option">
              <p>
                聽力題
                <small>聽發音，選出中文或英文</small>
              </p>
              <Switch
                checked={listening}
                onChange={(value) => save({ listening: value })}
              />
            </label>
            <label className="quiz-plan-option">
              <p>
                拼寫題
                <small>看中文，拼寫英文單字</small>
              </p>
              <Switch
                checked={spelling}
                onChange={(value) => save({ spelling: value })}
              />
            </label>
          </>
        )}
        <div className="quiz-plan-option">
          <p>
            重置設定
            <small>
              預設 {stage.questionCount} 題 ·{' '}
              {subject.flowConfig.totalTimeLimit} 分鐘
            </small>
          </p>
          <button type="button" onClick={reset} disabled={isDefault}>
            恢復預設
          </button>
        </div>
      </div>

      {words && (
        <p className="single-quiz-composition">
          各題型混合出題，每個單字只出現一次。
        </p>
      )}
      {composition && (
        <p className="single-quiz-composition">
          出題組成：
          {Object.entries(composition)
            .map(
              ([type, n]) =>
                `${QUESTION_TYPE_LABELS[type as keyof typeof QUESTION_TYPE_LABELS] ?? type} ${n} 題`,
            )
            .join('、')}
        </p>
      )}
      <button
        type="button"
        className="single-quiz-start-btn"
        onClick={() => {
          const customFlowConfig = words
            ? buildWordQuizFlow(subject, count, minutes, {
                listening,
                spelling,
              })
            : buildQuizFlow(subject, count, minutes)
          prepareQuizAudio(subject, customFlowConfig)
          slideTo(`/quiz/${subject.id}`, 'jump', {
            state: { customFlowConfig },
          })
        }}
      >
        <span className="material-symbols-rounded fill" aria-hidden="true">
          play_arrow
        </span>
        開始測驗
      </button>
    </>
  )
}

export default QuizStartCard
