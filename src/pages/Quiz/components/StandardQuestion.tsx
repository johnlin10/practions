import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import './quiz-global.scss'
import './standard.scss'

// types
import { Question } from '../../../types/questions'
import { OptionMark, revealClass } from './option-mark'
import {
  OptionImage,
  QuestionImages,
} from '../../../components/QuestionImage/QuestionImage'
import { useSettingsStore } from '@/data/settingsStore'
import {
  buildQuestionSpeechSegments,
  cancelSpeech,
  primeSpeech,
  speakChineseSequence,
} from '@/utils/tts'
import {
  cancelAudioPackPlayback,
  hasCachedAudioPack,
  playQuestionFromAudioPack,
  primeAudioPackPlayback,
} from '@/utils/audio-pack'
import { isShuffledOrder, normalizeOptionOrder } from '@/utils/option-order'

interface Props {
  subjectId?: string
  question: Question
  currentAnswer?: string | number | number[] | boolean
  // 單選／多選題的顯示排列（元素為原 options 索引）；未傳時照題庫原順序
  optionOrder?: number[]
  // 混合題型的測驗顯示這題的題型，取代「請回答以下問題」
  typeLabel?: string
  // 即時回饋：已檢查，鎖定作答並標出對錯
  reveal?: boolean
  passive?: boolean
  onSubmit: (
    questionId: string,
    answer: string | number | number[] | boolean,
  ) => void
}

/**
 * [component] StandardQuestion component
 * 標準題目元件
 * @param {Props} props - 元件屬性
 * @param {Question} props.question - 題目
 * @param {string | number | number[] | boolean} props.currentAnswer - 當前答案
 * @param {() => void} props.onSubmit - 提交答案的回調函數
 * @returns {React.ReactElement} - 標準題目元件
 */
function StandardQuestion({
  subjectId,
  question,
  currentAnswer,
  optionOrder,
  typeLabel,
  reveal = false,
  passive = false,
  onSubmit,
}: Props) {
  // 選擇的答案
  const [selectedAnswer, setSelectedAnswer] = useState<
    string | number | number[] | boolean | null
  >(currentAnswer !== undefined ? currentAnswer : null)

  // 選項顯示順序（僅單選／多選題使用）；有實際洗牌時略過靜態語音包，改由瀏覽器語音依畫面順序朗讀
  const displayOrder = useMemo(
    () =>
      question.type === 'single_choice' || question.type === 'multiple_choice'
        ? normalizeOptionOrder(question.options.length, optionOrder)
        : undefined,
    [question, optionOrder],
  )
  const useStaticAudioPack = Boolean(subjectId) && !isShuffledOrder(displayOrder)

  // 輔助功能：朗讀題目（僅套用標準題型；開啟時顯示按鈕，開啟自動朗讀時換題自動念）
  const { readAloud, autoReadAloud } = useSettingsStore()
  const speechSegments = useMemo(
    () => buildQuestionSpeechSegments(question, displayOrder),
    [question, displayOrder],
  )
  const showReadAloud = readAloud && speechSegments.length > 0
  const [isSpeaking, setIsSpeaking] = useState(false)
  const speakToken = useRef(0)
  const speakingActive = useRef(false)

  const stopReading = useCallback(() => {
    speakToken.current++
    if (speakingActive.current) {
      speakingActive.current = false
      cancelAudioPackPlayback()
      cancelSpeech()
    }
    setIsSpeaking(false)
  }, [])

  const startReading = useCallback(() => {
    if (speechSegments.length === 0) return
    const token = ++speakToken.current
    const done = () => {
      if (speakToken.current === token) {
        speakingActive.current = false
        setIsSpeaking(false)
      }
    }
    speakingActive.current = true
    setIsSpeaking(true)

    void (async () => {
      // 優先播放本機已下載的高品質語音包；若已隨機洗牌選項、尚未下載或缺少該題才退回瀏覽器內建語音
      if (useStaticAudioPack && subjectId) {
        const played = await playQuestionFromAudioPack(subjectId, question.id, {
          onEnd: done,
          onError: done,
        })
        if (played || speakToken.current !== token) return
      }

      speakChineseSequence(speechSegments, {
        onEnd: done,
        onError: done,
      })
    })()
  }, [useStaticAudioPack, subjectId, question.id, speechSegments])

  const handleReadAloudClick = () => {
    if (isSpeaking) stopReading()
    else {
      // 在點擊手勢當下同步解鎖音訊管道，避免後續 await IndexedDB 後被 iOS 擋下
      if (useStaticAudioPack && subjectId) {
        primeAudioPackPlayback()
        if (!hasCachedAudioPack(subjectId)) primeSpeech()
      } else {
        primeSpeech()
      }
      startReading()
    }
  }

  // 開啟自動朗讀時，若作答途中切到背景再回來，趁使用者互動重新解鎖對應音訊管道
  useEffect(() => {
    if (passive || !showReadAloud || !autoReadAloud) return
    const prime = () => {
      if (useStaticAudioPack && subjectId && hasCachedAudioPack(subjectId)) {
        primeAudioPackPlayback()
      } else {
        primeSpeech()
      }
    }
    const events = ['pointerup', 'touchend', 'keydown'] as const
    for (const type of events) {
      window.addEventListener(type, prime, { capture: true })
    }
    return () => {
      for (const type of events) {
        window.removeEventListener(type, prime, { capture: true })
      }
    }
  }, [passive, showReadAloud, autoReadAloud, useStaticAudioPack, subjectId])

  // 當題目切換或已存在的答案改變時，更新 selectedAnswer
  useEffect(() => {
    // 設置選擇的答案
    setSelectedAnswer(currentAnswer !== undefined ? currentAnswer : null)
  }, [question.id, currentAnswer])

  // 換題或進入題目時，若開啟自動朗讀則延遲片刻後自動開始；切換或關閉設定時停止朗讀
  useEffect(() => {
    if (passive || !showReadAloud || !autoReadAloud || reveal) return

    const timer = setTimeout(() => {
      startReading()
    }, 250)

    return () => {
      clearTimeout(timer)
      stopReading()
    }
  }, [
    question.id,
    showReadAloud,
    autoReadAloud,
    reveal,
    passive,
    startReading,
    stopReading,
  ])

  // 即時回饋顯示對錯結果時停止進行中的朗讀，避免蓋過答題回饋音效（之後仍可手動重聽）
  useEffect(() => {
    if (!passive && reveal) stopReading()
  }, [reveal, passive, stopReading])

  // 元件卸載（換題、離開測驗、進入結算或再練一次畫面）時清理語音合成（離場快照不干擾新題）
  useEffect(() => {
    if (passive) return
    return () => {
      stopReading()
    }
  }, [passive, stopReading])

  /**
   * [function] renderSingleChoice
   * 單選題渲染
   * @returns {React.ReactElement} - 單選題渲染
   */
  const renderSingleChoice = () => {
    if (question.type !== 'single_choice') return null

    /**
     * [function] handleSingleSelect
     * 單選題選擇處理
     * @param index - 選擇的選項索引
     */
    const handleSingleSelect = (index: number) => {
      setSelectedAnswer(index)
      onSubmit(question.id, index)
    }

    // 渲染單選題（依 displayOrder 呈現，送出與對錯判斷皆用原選項索引）
    const order = displayOrder ?? normalizeOptionOrder(question.options.length)
    return (
      <div
        className={`options single-choice-options${reveal ? ' revealed' : ''}`}
      >
        {order.map((origIndex, displayIndex) => {
          const option = question.options[origIndex]
          const mark = reveal
            ? revealClass(
                origIndex === question.correctIndex,
                selectedAnswer === origIndex,
              )
            : ''
          return (
            <button
              key={origIndex}
              type="button"
              className={`option ${
                reveal ? mark : selectedAnswer === origIndex ? 'selected' : ''
              }`}
              aria-pressed={selectedAnswer === origIndex}
              onClick={reveal ? undefined : () => handleSingleSelect(origIndex)}
            >
              <span className="option-letter">
                {String.fromCharCode(65 + displayIndex)}
              </span>
              <OptionImage name={question.optionImages?.[origIndex]} />
              {option}
              <OptionMark mark={mark} />
            </button>
          )
        })}
      </div>
    )
  }

  /**
   * [function] renderMultipleChoice
   * 多選題渲染
   * @returns {React.ReactElement} - 多選題渲染
   */
  const renderMultipleChoice = () => {
    // 如果題型不是多選題，則返回 null
    if (question.type !== 'multiple_choice') return null

    /**
     * [function] handleMultiSelect
     * 多選題選擇處理
     * @param index - 選擇的選項索引
     */
    const handleMultiSelect = (index: number) => {
      // 如果當前答案是數組，則獲取當前選擇
      const currentSelection = Array.isArray(selectedAnswer)
        ? selectedAnswer
        : []

      // 新的選擇
      let newSelection: number[]
      // 如果當前選擇包含選擇的選項索引，則取消選擇
      if (currentSelection.includes(index)) {
        // 取消選擇
        newSelection = currentSelection.filter((i) => i !== index)
      } else {
        // 新增選擇
        newSelection = [...currentSelection, index]
      }

      // 設置選擇的答案
      setSelectedAnswer(newSelection)
      // 提交答案
      onSubmit(question.id, newSelection)
    }

    // 渲染多選題（依 displayOrder 呈現，送出與對錯判斷皆用原選項索引）
    const order = displayOrder ?? normalizeOptionOrder(question.options.length)
    return (
      <div
        className={`options multiple-choice-options${
          reveal ? ' revealed' : ''
        }`}
      >
        {order.map((origIndex, displayIndex) => {
          const option = question.options[origIndex]
          // 檢查是否已選擇
          // 如果當前答案是數組，並且包含選擇的選項索引，則已選擇
          const isSelected =
            Array.isArray(selectedAnswer) && selectedAnswer.includes(origIndex)
          const mark = reveal
            ? revealClass(
                question.correctIndexes.includes(origIndex),
                isSelected,
                true,
              )
            : ''

          // 渲染多選題選項
          return (
            <button
              key={origIndex}
              type="button"
              className={`option ${
                reveal ? mark : isSelected ? 'selected' : ''
              }`}
              aria-pressed={isSelected}
              onClick={reveal ? undefined : () => handleMultiSelect(origIndex)}
            >
              <span className="option-letter">
                {String.fromCharCode(65 + displayIndex)}
              </span>
              <OptionImage name={question.optionImages?.[origIndex]} />
              {option}
              <OptionMark mark={mark} />
            </button>
          )
        })}
      </div>
    )
  }

  /**
   * [function] renderTrueFalse
   * 是非題渲染
   * @returns {React.ReactElement} - 是非題渲染
   */
  const renderTrueFalse = () => {
    // 如果題型不是是非題，則返回 null
    if (question.type !== 'true_false') return null

    /**
     * [function] handleTrueFalseSelect
     * 是非題選擇處理
     * @param answer - 選擇的答案
     */
    const handleTrueFalseSelect = (answer: boolean) => {
      setSelectedAnswer(answer)
      onSubmit(question.id, answer)
    }

    // 渲染是非題
    const tfClass = (value: boolean): string =>
      reveal
        ? revealClass(
            question.correctAnswer === value,
            selectedAnswer === value,
          )
        : selectedAnswer === value
          ? 'selected'
          : ''

    return (
      <div className={`options true-false-options${reveal ? ' revealed' : ''}`}>
        <button
          type="button"
          className={`option ${tfClass(true)}`}
          aria-label="是（正確）"
          aria-pressed={selectedAnswer === true}
          onClick={reveal ? undefined : () => handleTrueFalseSelect(true)}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            circle
          </span>
        </button>
        <button
          type="button"
          className={`option ${tfClass(false)}`}
          aria-label="否（錯誤）"
          aria-pressed={selectedAnswer === false}
          onClick={reveal ? undefined : () => handleTrueFalseSelect(false)}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            close
          </span>
        </button>
      </div>
    )
  }

  /**
   * [function] renderQuestionText
   * 渲染題目文字
   * @returns {React.ReactElement} - 渲染題目文字
   */
  const renderQuestionText = () => {
    const readAloudButton = showReadAloud ? (
      <button
        type="button"
        className={`question-speak-btn${isSpeaking ? ' playing' : ''}`}
        data-sound="none"
        aria-label={isSpeaking ? '停止朗讀題目' : '朗讀題目'}
        aria-pressed={isSpeaking}
        title={isSpeaking ? '停止朗讀' : '朗讀題目'}
        onClick={handleReadAloudClick}
      >
        <span className="material-symbols-rounded" aria-hidden="true">
          volume_up
        </span>
      </button>
    ) : null

    // 根據題型渲染題目文字
    switch (question.type) {
      case 'single_choice':
      case 'multiple_choice':
        return (
          <div className="question-prompt-container">
            <p className="question-prompt">
              {readAloudButton}
              {question.question}
            </p>
            <QuestionImages images={question.images} />
          </div>
        )

      case 'true_false':
        return (
          <div className="question-prompt-container">
            <p className="question-prompt">
              {readAloudButton}
              {question.question}
            </p>
          </div>
        )

      case 'vocabulary':
        return (
          <div className="question-prompt-container">
            <p className="question-prompt">
              {question.chinese} ({question.english})
            </p>
          </div>
        )

      default:
        return (
          <div className="question-prompt-container">
            <p className="question-prompt">未知題型</p>
          </div>
        )
    }
  }
  return (
    <div className="question-block standard-question">
      <h3>{typeLabel ?? '請回答以下問題'}</h3>

      <div
        className={`question-content${
          'images' in question && question.images?.length ? ' has-images' : ''
        }`}
      >
        {/* 題目顯示 */}
        {renderQuestionText()}

        {/* 答案選擇介面 */}
        {renderSingleChoice()}
        {renderMultipleChoice()}
        {renderTrueFalse()}
      </div>
    </div>
  )
}

export default StandardQuestion
