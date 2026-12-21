import { VocabularyQuestion } from '../../../types/questions'
import { useState, useEffect, useCallback } from 'react'
import { speakEnglish, cancelSpeech, primeSpeech } from '../../../utils/tts'
import { OptionMark, revealClass } from './option-mark'

interface Props {
  question: VocabularyQuestion
  options: string[] // 從外部傳入的選項（已緩存）
  mode: 'pvqc_listen_chinese' | 'pvqc_listen_english'
  currentAnswer?: string
  // 即時回饋：已檢查，鎖定作答並標出對錯
  reveal?: boolean
  // 換題離場快照：純視覺呈現，不自動播放音訊、卸載時也不呼叫 cancelSpeech 以免中斷新題語音
  passive?: boolean
  onSubmit: (questionId: string, answer: string) => void
}

/**
 * [component] PVQCListenQuestion component
 * PVQC 聽英文題目元件
 * @param {Props} props - 元件屬性
 * @param {VocabularyQuestion} props.question - 題目
 * @param {string[]} props.options - 選項
 * @param {'pvqc_listen_chinese' | 'pvqc_listen_english'} props.mode - 模式
 * @param {string} props.currentAnswer - 當前答案
 * @param {() => void} props.onSubmit - 提交答案的回調函數
 * @returns {React.ReactElement} - PVQC 聽英文題目元件
 */
function PVQCListenQuestion({
  question,
  options,
  mode,
  currentAnswer,
  reveal = false,
  passive = false,
  onSubmit,
}: Props) {
  // 選擇的選項
  const [selectedOption, setSelectedOption] = useState<number | null>(null)
  // 是否正在播放
  const [isPlaying, setIsPlaying] = useState(false)
  // 是否已播放
  const [hasPlayed, setHasPlayed] = useState(false)

  /**
   * [function] playAudio
   * 播放瀏覽器內建語音
   */
  const playAudio = useCallback(() => {
    cancelSpeech()
    setIsPlaying(true)

    speakEnglish(question.english, {
      rate: 0.85,
      onEnd: () => {
        setIsPlaying(false)
        setHasPlayed(true)
      },
      onError: () => {
        setIsPlaying(false)
      },
    })
  }, [question.english])

  // 當題目切換時，重置狀態並自動播放（離場快照不觸發）。
  useEffect(() => {
    if (passive) return
    setHasPlayed(false)
    setIsPlaying(false)
    cancelSpeech()

    const t = setTimeout(() => {
      playAudio()
    }, 250)

    return () => clearTimeout(t)
  }, [question.id, playAudio, passive])

  // 元件卸載時清理語音合成；作答聽力題期間若切到背景再回來，趁互動重新解鎖語音合成
  useEffect(() => {
    if (passive) return
    const events = ['pointerup', 'touchend', 'keydown'] as const
    for (const type of events) {
      window.addEventListener(type, primeSpeech, { capture: true })
    }
    return () => {
      for (const type of events) {
        window.removeEventListener(type, primeSpeech, { capture: true })
      }
      cancelSpeech()
    }
  }, [passive])

  // 當題目或答案改變時，更新已選擇的選項
  useEffect(() => {
    // 如果當前答案存在
    if (currentAnswer) {
      // 獲取當前答案的索引
      const index = options.indexOf(currentAnswer)
      setSelectedOption(index >= 0 ? index : null)
    } else {
      setSelectedOption(null)
    }
  }, [question.id, currentAnswer, options])

  /**
   * [function] handleOptionClick
   * 處理選項點擊 - 直接提交答案
   * @param index - 選擇的選項索引
   * @returns {void}
   */
  const handleOptionClick = (index: number) => {
    // 如果沒有播放音訊，則返回
    if (!hasPlayed) return
    // 設置選擇的選項
    setSelectedOption(index)
    // 提交選項的實際內容，而不是索引
    const selectedAnswer = options[index]
    // 提交答案
    onSubmit(question.id, selectedAnswer)
  }

  return (
    <div className="question-block pvqc-listen-question">
      <h3>
        {mode === 'pvqc_listen_chinese'
          ? '請聽英文，選擇正確的中文翻譯'
          : '請聽英文，選擇正確的英文單字'}
      </h3>

      <div className="question-content">
        <div className="word-card no-border">
          <button
            type="button"
            data-sound="none"
            onClick={isPlaying ? undefined : playAudio}
            className={`audio-play${isPlaying ? ' playing' : ''}`}
          >
            <span className="material-symbols-rounded" aria-hidden="true">
              volume_up
            </span>
            {isPlaying ? '播放中...' : '播放音訊'}
          </button>
        </div>

        <div className={`options${reveal ? ' revealed' : ''}`}>
          {/* 用 visibility 隱藏而不是移除，提示消失時版面不會跳動 */}
          <span
            className={`hint-text${
              !hasPlayed && selectedOption === null ? '' : ' hidden'
            }`}
          >
            請先播放音訊後再選擇答案
          </span>
          {options.map((option, index) => {
            const correctText =
              mode === 'pvqc_listen_chinese'
                ? question.chinese
                : question.english
            const mark = reveal
              ? revealClass(option === correctText, selectedOption === index)
              : ''
            return (
              <button
                key={index}
                type="button"
                className={`option ${
                  reveal ? mark : selectedOption === index ? 'selected' : ''
                }`}
                aria-pressed={selectedOption === index}
                onClick={reveal ? undefined : () => handleOptionClick(index)}
                disabled={!reveal && !hasPlayed && selectedOption === null}
              >
                <span className="option-letter">
                  {String.fromCharCode(65 + index)}
                </span>
                {option}
                <OptionMark mark={mark} />
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export default PVQCListenQuestion
