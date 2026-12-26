import React, { useMemo, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import SlideLink from '@/components/SlideLink/SlideLink'
import { usePageMeta } from '@/hooks/usePageMeta'
import { useHistoryReady, useHistoryStore } from '@/data/historyStore'
import { findSubject } from '@/data/subjects'
import { analyzeSubject } from '@/data/insight'
import { useSpellingPrefs } from '@/data/spelling'
import { useEnrollment } from '@/data/enrollmentStore'
import { StuckEntry } from './SubjectInsight'
import { stuckKey, useInsightPath, useStuckPractice } from './stuckPractice'
import './SubjectInsight.scss'

/** 一進來先勾好最卡的幾題：一輪做得完，練到記住的下次就換下一批 */
const DEFAULT_PICK = 10

/**
 * [page] SubjectStuck
 * 單一題庫所有卡住的題目：勾選要練的，一次練一批。
 */
function SubjectStuck(): React.ReactElement {
  const { subjectId = '' } = useParams()
  const subject = findSubject(subjectId)
  const isVocabulary = subject?.baseQuestionType === 'vocabulary'
  const unit = isVocabulary ? '個' : '題'
  const noun = isVocabulary ? '單字' : '題目'
  usePageMeta(
    `${subject?.name ?? '題庫'}｜常錯${noun}｜Practions`,
    '經常答錯且尚未掌握的題目，可選擇題目集中練習。',
  )
  const insightPath = useInsightPath(subjectId)
  const history = useHistoryStore()
  const ready = useHistoryReady()
  const spellingPrefs = useSpellingPrefs()
  const enrollment = useEnrollment()
  const canonicalId = subject?.id ?? subjectId
  const isArchived = !enrollment.enrolled.includes(canonicalId)
  const archivedAtMs = enrollment.archivedAt[canonicalId]

  const items = useMemo(() => {
    const insight = analyzeSubject(
      history,
      subjectId,
      isArchived && archivedAtMs ? new Date(archivedAtMs) : undefined,
      spellingPrefs,
      { archived: isArchived },
    )
    return insight?.gate.unlocked ? insight.stuck : []
  }, [history, subjectId, isArchived, archivedAtMs, spellingPrefs])

  // 還沒動過勾選時跟著清單走，練完回來預設就是新的前幾題
  const [chosen, setChosen] = useState<Set<string> | null>(null)
  const selected = chosen ?? new Set(items.slice(0, DEFAULT_PICK).map(stuckKey))
  const picked = items.filter((item) => selected.has(stuckKey(item)))
  const { count, practice } = useStuckPractice(subjectId, picked)

  if (!subject) return <Navigate to="/me" replace />
  if (ready && !items.length) return <Navigate to={insightPath} replace />

  const toggle = (key: string): void => {
    const next = new Set(selected)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setChosen(next)
  }

  return (
    <div className="page">
      <div className="page-container insight-page">
        <h1>
          <SlideLink
            direction="pop"
            className="pre-path no-style"
            to={insightPath}
          >
            {subject.name} /
          </SlideLink>{' '}
          常錯{noun}
        </h1>

        {!ready ? (
          <p className="insight-empty">正在載入…</p>
        ) : isArchived ? (
          <>
            <p className="insight-stuck-intro">
              此題庫目前已封存，僅供檢視過去常錯的{noun}
              。如需重新練習，請先於「我的題庫」或分析頁底部解除封存。
            </p>
            <div className="insight-stuck">
              <ol>
                {items.map((item) => (
                  <li key={stuckKey(item)}>
                    <StuckEntry item={item} />
                  </li>
                ))}
              </ol>
            </div>
          </>
        ) : (
          <>
            <p className="insight-stuck-intro">
              列出作答 2 次以上、曾經答錯且尚未掌握的{noun}，依答錯次數排序。
              {items.length > DEFAULT_PICK
                ? `已預先勾選前 ${DEFAULT_PICK} ${unit}。`
                : ''}
              掌握後將不再列於此處。
            </p>

            <div className="insight-stuck insight-stuck-pick">
              <div className="insight-pick-bar">
                <span>
                  已選 {picked.length} / {items.length} {unit}
                </span>
                <button
                  type="button"
                  className="insight-text-btn"
                  onClick={() => setChosen(new Set(items.map(stuckKey)))}
                >
                  全選
                </button>
                <button
                  type="button"
                  className="insight-text-btn"
                  onClick={() => setChosen(new Set())}
                >
                  清除
                </button>
              </div>
              <ol>
                {items.map((item) => {
                  const key = stuckKey(item)
                  const on = selected.has(key)
                  return (
                    <li key={key} className={on ? 'on' : undefined}>
                      <label>
                        <input
                          type="checkbox"
                          className="visually-hidden"
                          checked={on}
                          onChange={() => toggle(key)}
                        />
                        <span
                          className="material-symbols-rounded insight-check"
                          aria-hidden
                        >
                          {on ? 'check_box' : 'check_box_outline_blank'}
                        </span>
                        <div className="insight-stuck-body">
                          <StuckEntry item={item} />
                        </div>
                      </label>
                    </li>
                  )
                })}
              </ol>
              <button
                type="button"
                className="insight-action insight-pick-start"
                disabled={!count}
                onClick={practice}
              >
                {count ? `練習這 ${count} ${unit}` : `請勾選要練習的${noun}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default SubjectStuck
