import React from 'react'
import { WORD_STAGES, familiarityOf, type WordState } from '@/data/wordPractice'

/** 三段進度條：通過的階段滿格，目前的階段顯示熟練度。 */
function WordProgress({ state }: { state: WordState }): React.ReactElement {
  const levels = familiarityOf(state).map((level) => Math.round(level * 100))
  return (
    <span
      className="word-progress"
      role="img"
      aria-label={`${WORD_STAGES[state.stage]}，熟練度：${levels
        .map((level, i) => `${WORD_STAGES[i + 1]} ${level}%`)
        .join('、')}`}
    >
      {levels.map((level, i) => (
        <i key={i}>
          <b style={{ width: `${level}%` }} />
        </i>
      ))}
    </span>
  )
}

export default WordProgress
