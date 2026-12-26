import React from 'react'
import type { WordKind, WordResult } from '@/types'
import { isTyped } from '@/data/wordPractice'
import { speakEnglish } from '@/utils/tts'
import '@/pages/WordPractice/WordPractice.scss'

const KIND_LABELS: Record<WordKind, string> = {
  read: '英文選中文',
  listen: '聽力選中文',
  recall: '中文選英文',
  fill: '字母填空',
  build: '字母重組',
  spell: '拼寫',
  dict: '聽發音拼寫',
}

const resultOf = (word: WordResult): [label: string, tone: string] =>
  word.isCorrect
    ? word.hinted
      ? [isTyped(word) ? '修正後答對' : '使用提示', 'steady']
      : ['一次答對', 'up']
    : word.retryCorrect
      ? ['再練後答對', 'weak']
      : ['待加強', 'weak']

/** 單字練習紀錄的逐字結果：點一下播放發音。 */
function WordResults({
  words,
  weakOnly,
}: {
  words: WordResult[]
  weakOnly: boolean
}): React.ReactElement {
  const shown = weakOnly
    ? words.filter((word) => !word.isCorrect && !word.retryCorrect)
    : words
  if (shown.length === 0)
    return <p className="word-list-empty">這次沒有待加強的單字。</p>
  return (
    <div className="word-list">
      {shown.map((word) => {
        const [label, tone] = resultOf(word)
        return (
          <button
            key={word.questionId}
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
            <span className={`word-list-state ${tone}`}>
              {label}
              <small>{KIND_LABELS[word.kind]}</small>
            </span>
          </button>
        )
      })}
    </div>
  )
}

export default WordResults
