import { VocabularyQuestion } from '../../../types/questions'
import { useState, useEffect, useRef } from 'react'
import { isSpelledRight } from '../../../utils/scoring'
import './PVQCWriteQuestion.scss'

interface Props {
  question: VocabularyQuestion
  currentAnswer?: string
  // 即時回饋：已檢查，鎖定輸入並標出對錯
  reveal?: boolean
  passive?: boolean
  onSubmit: (questionId: string, answer: string) => void
  onNext?: () => void
}

/**
 * [component] PVQCWriteQuestion component
 * PVQC 拼寫題目元件
 * @param {Props} props - 元件屬性
 * @param {VocabularyQuestion} props.question - 題目
 * @param {string} props.currentAnswer - 當前答案
 * @param {() => void} props.onSubmit - 提交答案的回調函數
 * @param {() => void} props.onNext - 下一題的回調函數
 * @returns {React.ReactElement} - PVQC 拼寫題目元件
 */
function PVQCWriteQuestion({
  question,
  currentAnswer,
  reveal = false,
  passive = false,
  onSubmit,
  onNext,
}: Props) {
  // 輸入框的值
  const [input, setInput] = useState(currentAnswer || '')
  const inputRef = useRef<HTMLInputElement>(null)

  // 當題目切換時，更新輸入框內容
  useEffect(() => {
    // 設置輸入框的值
    setInput(currentAnswer || '')
  }, [question.id, currentAnswer])

  // 以 preventScroll 聚焦，避免題目從右側滑入途中觸發瀏覽器橫向捲動偏移
  useEffect(() => {
    if (passive || reveal) return
    const timer = setTimeout(() => {
      inputRef.current?.focus({ preventScroll: true })
    }, 360)
    return () => clearTimeout(timer)
  }, [question.id, reveal, passive])

  /**
   * [function] handleNext
   * 處理下一題
   * @returns {void}
   */
  const handleNext = () => {
    if (onNext) {
      onNext()
    }
  }

  return (
    <div className="question-block pvqc-write-question">
      <h3>請拼寫英文單字</h3>
      <div className="question-content">
        <div className="word-card">{question.chinese}</div>
        <input
          ref={inputRef}
          type="text"
          aria-label="輸入英文單字"
          // 不讓手機自動大寫、修正或提示拼法
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          className={
            reveal
              ? isSpelledRight(input, question)
                ? 'correct'
                : 'wrong'
              : undefined
          }
          readOnly={reveal}
          value={input}
          onChange={(e) => {
            // 只擋沒切換輸入法時的中文與注音；自訂單字可能有撇號、數字或重音字母
            const value = e.target.value.replace(
              /[\p{Script=Han}\p{Script=Bopomofo}]/gu,
              '',
            )
            setInput(value)
            onSubmit(question.id, value.trim())
          }}
          onKeyDown={(e) => e.key === 'Enter' && handleNext()}
          placeholder="輸入英文單字"
        />
      </div>
    </div>
  )
}

export default PVQCWriteQuestion
