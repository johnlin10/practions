import React, { useEffect, useMemo, useState } from 'react'
import type { WordResult } from '@/types'
import type { SubjectConfig } from '@/types/quiz-flows'
import { getSettings } from '@/data/settingsStore'
import {
  NEW_WORD,
  WORD_STAGES,
  chooseWords,
  wordsOf,
  type WordState,
} from '@/data/wordPractice'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { playCompleteSound, playPerfectSound } from '@/utils/sound'
import CompleteEmblem from '@/components/MotionGraphics/CompleteEmblem'
import PerfectEmblem from '@/components/MotionGraphics/PerfectEmblem'
import { speakEnglish } from '@/utils/tts'
import WordProgress from './WordProgress'

/** 一輪單字練習的結算：答對情況、階段變化與每個單字目前的進度。 */
function WordSummary({
  subject,
  results,
  before,
  after,
  newWords,
  onNextRound,
}: {
  subject: SubjectConfig
  results: WordResult[]
  before: ReadonlyMap<string, WordState>
  after: ReadonlyMap<string, WordState>
  newWords: number
  onNextRound: () => void
}): React.ReactElement {
  const slideTo = useSlideNavigate()
  const total = results.length
  const count = (test: (r: WordResult) => boolean): number =>
    results.filter(test).length
  const first = count((r) => r.isCorrect && !r.hinted)
  const hinted = count((r) => r.isCorrect && !!r.hinted)
  const retried = count((r) => !r.isCorrect && !!r.retryCorrect)
  const left = total - first - hinted - retried
  const perfect = first === total

  // 進度條進場後才推進
  const [grown, setGrown] = useState(false)
  useEffect(() => {
    if (perfect) playPerfectSound()
    else playCompleteSound(first + hinted >= total * 0.7)
    const timer = setTimeout(() => setGrown(true), 260)
    return () => clearTimeout(timer)
    // 只在進場時播放一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const stateOf = (r: WordResult): WordState =>
    after.get(r.questionId) ?? NEW_WORD
  // 這一輪往前進的單字；新單字進入辨識不算
  const isUp = (r: WordResult): boolean => {
    const from = before.get(r.questionId)?.stage || 1
    return stateOf(r).stage > from
  }
  const news = [
    newWords > 0 && `學習 ${newWords} 個新單字`,
    ...[2, 3, 4].map((stage) => {
      const n = count((r) => isUp(r) && stateOf(r).stage === stage)
      if (!n) return false
      return stage === 4 ? `新掌握 ${n} 個` : `${n} 個進入${WORD_STAGES[stage]}`
    }),
  ].filter(Boolean)

  const hasNext = useMemo(() => {
    const { wordLimit, wordNewLimit } = getSettings()
    const { review, fresh } = chooseWords(wordsOf(subject), after, {
      limit: wordLimit,
      newLimit: wordNewLimit,
    })
    return review.length + fresh.length > 0
  }, [subject, after])

  const leave = (): void => slideTo('/practice', 'jump', { replace: true })
  const pct = (n: number): string => (grown ? `${(n / total) * 100}%` : '0%')

  return (
    <div className="page quiz-page word-page">
      <div className="page-container quiz-container word-summary">
        <div className="word-summary-scroll">
          <div className="word-summary-head" role="status">
            {perfect ? (
              <PerfectEmblem variant="practice" size={104} />
            ) : (
              <CompleteEmblem variant="practice" size={92} />
            )}
            <h1>{perfect ? '完美作答' : '練習完成'}</h1>
            <div className="word-summary-bar" aria-hidden="true">
              <div style={{ width: pct(first) }} />
              <div className="hinted" style={{ width: pct(hinted) }} />
              <div className="retry" style={{ width: pct(retried) }} />
            </div>
            <p>
              {perfect
                ? `${total} 個單字全部一次答對`
                : [
                    `${first} 個一次答對`,
                    hinted > 0 && `${hinted} 個使用提示`,
                    retried > 0 && `${retried} 個再練後答對`,
                    left > 0 && `${left} 個待加強`,
                  ]
                    .filter(Boolean)
                    .join('・')}
            </p>
            {news.length > 0 && (
              <p className="word-summary-news">{news.join('・')}</p>
            )}
          </div>
          <div className="word-list">
            {results.map((r) => {
              const state = stateOf(r)
              const tone = !r.isCorrect
                ? 'weak'
                : isUp(r) || state.stage === 4
                  ? 'up'
                  : 'steady'
              return (
                <button
                  key={r.questionId}
                  type="button"
                  data-sound="none"
                  aria-label={`播放 ${r.english} 的發音`}
                  onClick={() => speakEnglish(r.english, { rate: 0.85 })}
                >
                  <span className="material-symbols-rounded" aria-hidden="true">
                    volume_up
                  </span>
                  <span className="word-list-text">
                    <strong>{r.english}</strong>
                    <span>{r.chinese}</span>
                  </span>
                  <span className={`word-list-state ${tone}`}>
                    {!r.isCorrect
                      ? '待加強'
                      : isUp(r) && state.stage < 4
                        ? `進入${WORD_STAGES[state.stage]}`
                        : WORD_STAGES[state.stage]}
                    <WordProgress state={state} />
                  </span>
                </button>
              )
            })}
          </div>
          <p className="word-summary-note">
            三段進度依序為辨識、重組與拼寫，每個階段答對 2
            次就進入下一階段；連續兩輪答錯，則換成較簡單的題目。在兩個不同日子拼寫正確，才算已掌握。
          </p>
        </div>
        <div className="word-summary-actions">
          {hasNext ? (
            <button className="quiz-check-btn" onClick={onNextRound}>
              繼續下一輪
            </button>
          ) : (
            <p>今天需要練習的單字都完成了。</p>
          )}
          <button className="word-back-btn" onClick={leave}>
            返回練習
          </button>
        </div>
      </div>
    </div>
  )
}

export default WordSummary
