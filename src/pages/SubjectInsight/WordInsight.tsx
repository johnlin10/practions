import React, { useMemo, useState } from 'react'
import type { HistoryRecord } from '@/types'
import type { VocabularyQuestion } from '@/types/questions'
import type { SubjectConfig } from '@/types/quiz-flows'
import {
  NEW_WORD,
  WORD_STAGES,
  collectWordStates,
  countStages,
  isWordDue,
  wordsOf,
  type WordState,
} from '@/data/wordPractice'
import { speakEnglish } from '@/utils/tts'
import MapGrid from './MapGrid'
import WordProgress from '@/pages/WordPractice/WordProgress'
import '@/pages/WordPractice/WordPractice.scss'

/** 單字地圖的顏色：未學習是底色，辨識到拼寫逐級加深，已掌握最亮（沿用題目地圖的配色）。 */
const stageColor = (
  stage: number,
): { className: string; style?: React.CSSProperties } =>
  stage === 0 || stage === 4
    ? { className: stage ? 's3' : 's0' }
    : {
        className: 's2',
        style: { '--mastered': (stage - 1) / 3 } as React.CSSProperties,
      }

/** 一個單字：英文、中文、目前階段與進度，點擊播放發音。 */
function WordRow({
  word,
  state,
}: {
  word: VocabularyQuestion
  state: WordState
}): React.ReactElement {
  return (
    <>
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
    </>
  )
}

/** 自訂單字題庫的分析：掌握度、單字地圖，與每個單字目前的進度。 */
function WordInsight({
  subject,
  history,
}: {
  subject: SubjectConfig
  history: readonly HistoryRecord[]
}): React.ReactElement {
  const [filter, setFilter] = useState<number | null>(null)
  const [chosen, setChosen] = useState<number | null>(null)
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
  const visible = (index: number): boolean =>
    filter === null || stageOf(words[index].id) === filter
  // 還沒點過或被篩選掉時，選第一個學習中的單字，沒有的話選第一個
  const learning = words.findIndex((w) => [1, 2, 3].includes(stageOf(w.id)))
  const picked =
    chosen !== null && chosen < words.length && visible(chosen)
      ? chosen
      : filter === null
        ? Math.max(0, learning)
        : Math.max(
            0,
            words.findIndex((_, index) => visible(index)),
          )
  const word = words[picked]
  const state = states.get(word.id) ?? NEW_WORD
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
      <section className="insight-map-section" aria-labelledby="insight-map">
        <h2 id="insight-map">單字地圖</h2>
        <div className="insight-map">
          <div className="insight-map-list">
            <MapGrid
              cells={words.map((w) => {
                const stage = stageOf(w.id)
                const { className, style } = stageColor(stage)
                return {
                  id: w.id,
                  label: `${w.english}，${WORD_STAGES[stage]}`,
                  className: className === 's2' ? 's2 graded' : className,
                  style,
                }
              })}
              picked={picked}
              onPick={setChosen}
              visible={visible}
              label="每個單字的階段，按住滑動可以切換"
            />
            <div className="word-list">
              <button
                type="button"
                data-sound="none"
                aria-label={`${word.english}，${word.chinese}，${WORD_STAGES[state.stage]}，播放發音`}
                onClick={() => speakEnglish(word.english, { rate: 0.85 })}
              >
                <WordRow word={word} state={state} />
              </button>
            </div>
          </div>
          <div className="word-stage-filter" role="group" aria-label="篩選階段">
            {WORD_STAGES.map((name, stage) => {
              const { className, style } = stageColor(stage)
              return (
                <button
                  key={name}
                  type="button"
                  className={filter === stage ? 'active' : undefined}
                  aria-pressed={filter === stage}
                  disabled={!stages[stage]}
                  onClick={() => setFilter(filter === stage ? null : stage)}
                >
                  <i
                    className={`insight-swatch ${className} stage`}
                    style={style}
                    aria-hidden="true"
                  />
                  <strong>{stages[stage]}</strong>
                  {name}
                </button>
              )
            })}
          </div>
        </div>
      </section>
      <section className="insight-map-section" aria-labelledby="insight-words">
        <h2 id="insight-words">
          {filter === null ? '全部單字' : `${WORD_STAGES[filter]}的單字`}
        </h2>
        {shown.length === 0 ? (
          <p className="word-list-empty">
            目前沒有「{WORD_STAGES[filter ?? 0]}」的單字。
          </p>
        ) : (
          <div className="word-list">
            {shown.map((w) => (
              <button
                key={w.id}
                type="button"
                data-sound="none"
                aria-label={`播放 ${w.english} 的發音`}
                onClick={() => speakEnglish(w.english, { rate: 0.85 })}
              >
                <WordRow word={w} state={states.get(w.id) ?? NEW_WORD} />
              </button>
            ))}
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
