import React, { useMemo, useState } from 'react'
import type { HistoryRecord } from '@/types'
import type { SubjectConfig } from '@/types/quiz-flows'
import {
  NEW_WORD,
  WORD_STAGES,
  collectWordStates,
  countStages,
  isWordDue,
  wordsOf,
} from '@/data/wordPractice'
import { speakEnglish } from '@/utils/tts'
import WordProgress from '@/pages/WordPractice/WordProgress'
import '@/pages/WordPractice/WordPractice.scss'

/** 自訂單字題庫的分析：掌握度、各階段的單字數，與每個單字目前的進度。 */
function WordInsight({
  subject,
  history,
}: {
  subject: SubjectConfig
  history: readonly HistoryRecord[]
}): React.ReactElement {
  const [filter, setFilter] = useState<number | null>(null)
  const { words, states, stages, due } = useMemo(() => {
    const now = new Date()
    const words = wordsOf(subject)
    const states = collectWordStates(history, subject.id)
    return {
      words,
      states,
      stages: countStages(words, states),
      due: words.filter((word) => {
        const state = states.get(word.id)
        return !!state?.stage && isWordDue(state, now)
      }).length,
    }
  }, [subject, history])

  if (words.length === 0)
    return <p className="insight-empty">題庫中還沒有單字。</p>

  const stageOf = (id: string): number => states.get(id)?.stage ?? 0
  const learned = words.length - stages[0]
  const shown =
    filter === null ? words : words.filter((w) => stageOf(w.id) === filter)

  return (
    <>
      <section className="insight-overview" aria-label="概覽">
        <div className="insight-stats">
          <div className="insight-kpis">
            <div className="insight-kpi">
              <span>掌握度</span>
              <strong>{Math.round((stages[4] / words.length) * 100)}%</strong>
              <small>已掌握 {stages[4]} 個</small>
            </div>
            <div className="insight-kpi">
              <span>已學習</span>
              <strong>
                {learned}
                <small> 個</small>
              </strong>
              <small>共 {words.length} 個單字</small>
            </div>
            <div className="insight-kpi">
              <span>可複習</span>
              <strong>
                {due}
                <small> 個</small>
              </strong>
              <small>{due ? '今天可以練習' : '今天沒有'}</small>
            </div>
          </div>
        </div>
      </section>
      <section className="insight-map-section" aria-labelledby="insight-words">
        <h2 id="insight-words">單字進度</h2>
        <div className="word-stage-filter" role="group" aria-label="篩選階段">
          {WORD_STAGES.map((name, stage) => (
            <button
              key={name}
              type="button"
              className={filter === stage ? 'active' : undefined}
              aria-pressed={filter === stage}
              onClick={() => setFilter(filter === stage ? null : stage)}
            >
              <strong>{stages[stage]}</strong>
              {name}
            </button>
          ))}
        </div>
        {shown.length === 0 ? (
          <p className="word-list-empty">
            目前沒有「{WORD_STAGES[filter ?? 0]}」的單字。
          </p>
        ) : (
          <div className="word-list">
            {shown.map((word) => {
              const state = states.get(word.id) ?? NEW_WORD
              return (
                <button
                  key={word.id}
                  type="button"
                  data-sound="none"
                  aria-label={`播放 ${word.english} 的發音`}
                  onClick={() => speakEnglish(word.english, { rate: 0.85 })}
                >
                  <span className="material-symbols-rounded" aria-hidden="true">
                    volume_up
                  </span>
                  <span className="word-list-text">
                    <strong>{word.english}</strong>
                    <span>{word.chinese}</span>
                  </span>
                  <span
                    className={`word-list-state ${
                      state.stage === 4 ? 'up' : state.stage ? 'steady' : 'none'
                    }`}
                  >
                    {WORD_STAGES[state.stage]}
                    <WordProgress state={state} />
                  </span>
                </button>
              )
            })}
          </div>
        )}
        <p className="insight-words-note">
          進度依單字練習計算，測驗成績不影響單字的階段，答錯的單字會優先安排練習。
        </p>
      </section>
    </>
  )
}

export default WordInsight
