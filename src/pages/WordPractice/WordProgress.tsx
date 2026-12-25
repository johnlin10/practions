import React from 'react'
import { WORD_STAGES, type WordState } from '@/data/wordPractice'

/** 三段進度：辨識、重組、拼寫各兩格。 */
function WordProgress({ state }: { state: WordState }): React.ReactElement {
  const done =
    state.stage === 4 ? 6 : Math.max(0, state.stage - 1) * 2 + state.count
  return (
    <span
      className="word-progress"
      role="img"
      aria-label={`${WORD_STAGES[state.stage]}，學習進度 ${done}／6`}
    >
      {[0, 2, 4].map((from) => (
        <i key={from}>
          <b
            style={{ width: `${Math.min(Math.max(done - from, 0), 2) * 50}%` }}
          />
        </i>
      ))}
    </span>
  )
}

export default WordProgress
