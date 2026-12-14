import React, { useMemo } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import SlideLink from '@/components/SlideLink/SlideLink'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { usePageMeta } from '@/hooks/usePageMeta'
import { useHistoryReady, useHistoryStore } from '@/data/historyStore'
import { useSettingsStore } from '@/data/settingsStore'
import { findSubject } from '@/data/subjects'
import {
  MIN_ANSWERED,
  MIN_DAYS,
  analyzeSubject,
  chooseShown,
  type InsightGate,
  type InsightLine,
} from '@/data/insight'
import {
  buildReviewFlow,
  dueToday,
  useWrongQuestions,
} from '@/data/wrongQuestions'
import { buildPracticeFlow } from '@/data/practice'
import { prepareQuizAudio } from '@/utils/quiz-audio'
import './SubjectInsight.scss'

/**
 * [page] SubjectInsight
 * 單一題庫的分析：概覽洞察（一句話總結、三格數字、強項、待加強與下一步）。
 */
function SubjectInsight(): React.ReactElement {
  const { subjectId = '' } = useParams()
  const subject = findSubject(subjectId)
  usePageMeta(
    `${subject?.name ?? '題庫'}｜題庫分析｜Practions`,
    '這個題庫的學習概覽、強項與待加強的地方。',
  )
  const history = useHistoryStore()
  const ready = useHistoryReady()
  const insight = useMemo(
    () => analyzeSubject(history, subjectId),
    [history, subjectId],
  )
  // 同一天重開維持同一句，所以只在紀錄變動時重選
  const shown = useMemo(
    () => (insight?.gate.unlocked ? chooseShown(insight) : null),
    [insight],
  )

  if (!subject) return <Navigate to="/me" replace />

  const isVocabulary = subject.baseQuestionType === 'vocabulary'

  return (
    <div className="page">
      <div className="page-container insight-page">
        <h1>
          <SlideLink direction="pop" className="pre-path no-style" to="/me">
            個人中心 /
          </SlideLink>{' '}
          {subject.name}
        </h1>
        <p className="insight-subtitle">
          題庫分析 · 共 {subject.questions.length}{' '}
          {isVocabulary ? '個單字' : '題'}
        </p>

        {!ready ? (
          <p className="insight-empty">正在載入…</p>
        ) : !insight ? (
          <p className="insight-empty">
            還沒有這個題庫的作答紀錄，做幾題之後再來看看。
          </p>
        ) : !insight.gate.unlocked || !shown ? (
          <GateCard gate={insight.gate} />
        ) : (
          <section className="insight-overview" aria-labelledby="insight-head">
            <div className="insight-headline">
              <span className="insight-eyebrow">概覽</span>
              <p id="insight-head" className="insight-title">
                {shown.headline?.title}
              </p>
              {shown.headline?.detail && (
                <p className="insight-detail">{shown.headline.detail}</p>
              )}
            </div>

            <div className="insight-kpis">
              <div className="insight-kpi">
                <span>掌握度</span>
                <strong>{insight.mastery.percent}%</strong>
                <small className={insight.mastery.weekGain ? 'up' : undefined}>
                  {insight.mastery.weekGain
                    ? `本週 +${insight.mastery.weekGain} ${insight.mastery.unit}`
                    : '本週持平'}
                </small>
              </div>
              <div className="insight-kpi">
                <span>正確率</span>
                <strong>
                  {insight.accuracy.recent === null
                    ? '—'
                    : `${insight.accuracy.recent}%`}
                </strong>
                <small>
                  {insight.accuracy.previous === null
                    ? '測驗和隨手練'
                    : `之前 ${insight.accuracy.previous}%`}
                </small>
              </div>
              <div className="insight-kpi">
                <span>{isVocabulary ? '練過' : '做過'}</span>
                <strong>
                  {insight.done}
                  <small> {insight.unit}</small>
                </strong>
                <small>
                  {insight.bankSize > insight.done
                    ? `剩 ${insight.bankSize - insight.done} ${insight.unit}${isVocabulary ? '沒練' : '沒做'}`
                    : '全部做過了'}
                </small>
              </div>
            </div>

            {(shown.strength || shown.weakness) && (
              <div className="insight-rows">
                {shown.strength && (
                  <div className="insight-row strength">
                    <span className="insight-tag">強項</span>
                    <span>{shown.strength.title}</span>
                  </div>
                )}
                {shown.weakness && (
                  <WeaknessRow line={shown.weakness} subjectId={subjectId} />
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}

/** 待加強：問題、建議與下一步按鈕 */
function WeaknessRow({
  line,
  subjectId,
}: {
  line: InsightLine
  subjectId: string
}): React.ReactElement {
  const slideTo = useSlideNavigate()
  const wrongGroups = useWrongQuestions()
  const { reviewLimit, practiceLimit, practiceSpelling } = useSettingsStore()
  const subject = findSubject(subjectId)!

  const act = (): void => {
    if (line.action === 'pvqc') return slideTo('/pvqc', 'push')
    const group =
      line.action === 'review' &&
      dueToday(wrongGroups).find((g) => g.subject.id === subjectId)
    const customFlowConfig = group
      ? buildReviewFlow(group, reviewLimit)
      : buildPracticeFlow(subject, practiceLimit, practiceSpelling)
    prepareQuizAudio(subject, customFlowConfig)
    slideTo(`/quiz/${subjectId}`, 'jump', { state: { customFlowConfig } })
  }

  return (
    <div className="insight-row weakness">
      <div className="insight-row-head">
        <span className="insight-tag">待加強</span>
        <span>{line.title}</span>
      </div>
      {line.advice && <p className="insight-advice">建議：{line.advice}</p>}
      {line.action && (
        <button type="button" className="insight-action" onClick={act}>
          {line.actionLabel}
        </button>
      )}
    </div>
  )
}

/** 還沒達到門檻：說明還差多少，不鎖起來 */
export function GateCard({ gate }: { gate: InsightGate }): React.ReactElement {
  const needAnswers = Math.max(0, MIN_ANSWERED - gate.answered)
  const progress = Math.min(1, gate.answered / MIN_ANSWERED)
  return (
    <div className="insight-gate">
      <p className="insight-gate-title">
        <span className="material-symbols-rounded" aria-hidden="true">
          bar_chart
        </span>
        {needAnswers > 0
          ? `再作答 ${needAnswers} 題，就能看到這個題庫的分析`
          : '明天再練一次，就能看到這個題庫的分析'}
      </p>
      {needAnswers > 0 && (
        <div
          className="insight-gate-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={MIN_ANSWERED}
          aria-valuenow={gate.answered}
          aria-label="已作答題數"
        >
          <span style={{ width: `${progress * 100}%` }} />
        </div>
      )}
      <p className="insight-gate-note">
        {needAnswers > 0
          ? `已作答 ${gate.answered} / ${MIN_ANSWERED} 題。多做幾題、分幾天練，分析才能看出你真正的強項和弱點。`
          : `分 ${MIN_DAYS} 天以上練，分析才能看出哪些題目你真的記住了。`}
      </p>
    </div>
  )
}

export default SubjectInsight
