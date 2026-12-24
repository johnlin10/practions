import React, { useState } from 'react'
import './QuestionView.scss'
import { OptionImage, QuestionImages } from '../QuestionImage/QuestionImage'
import { OptionMark, revealClass } from '@/pages/Quiz/components/option-mark'
import {
  MultipleChoiceQuestion,
  SingleChoiceQuestion,
  TrueFalseQuestion,
} from '../../types/questions'
import { normalizeOptionOrder } from '@/utils/option-order'

type ViewQuestion =
  | SingleChoiceQuestion
  | MultipleChoiceQuestion
  | TrueFalseQuestion

const letter = (idx: number): string => String.fromCharCode(65 + idx)

/**
 * [component] QuestionView
 * 題庫與測驗紀錄共用的一題：題號列、題目、選項。
 * 不給 userAnswer 是題庫（只標正確答案）；給了是紀錄，跟作答的即時回饋一樣標出對錯與漏選。
 * compact（題庫「只看正確答案」）時只列正確答案，下方按鈕展開其他選項。
 * 外層列表負責外框與題目之間的分隔線。
 */
export default function QuestionView({
  question,
  userAnswer,
  optionOrder,
  status,
  action,
  compact = false,
}: {
  question: ViewQuestion
  userAnswer?: number | number[] | boolean | null
  /** 歷史紀錄還原作答當時的選項顯示順序；未傳時照原題庫順序 */
  optionOrder?: number[]
  /** 題號列右側：答對、答錯等狀態 */
  status?: React.ReactNode
  /** 題號列最右邊：回報按鈕 */
  action?: React.ReactNode
  /** 只列正確答案，其他選項收起來 */
  compact?: boolean
}): React.ReactElement {
  const [expanded, setExpanded] = useState(false)
  const isReview = userAnswer !== undefined
  const isTrueFalse = question.type === 'true_false'

  // 是非題當成 O、X 兩個選項，跟選擇題用同一種標示；選擇題支援 optionOrder 還原洗牌順序
  const options = isTrueFalse ? ['O', 'X'] : question.options
  const displayOrder = isTrueFalse
    ? [0, 1]
    : normalizeOptionOrder(options.length, optionOrder)
  const isCorrect = (idx: number): boolean =>
    question.type === 'true_false'
      ? idx === (question.correctAnswer ? 0 : 1)
      : question.type === 'single_choice'
        ? idx === question.correctIndex
        : question.correctIndexes.includes(idx)
  const isPicked = (idx: number): boolean =>
    typeof userAnswer === 'boolean'
      ? idx === (userAnswer ? 0 : 1)
      : Array.isArray(userAnswer)
        ? userAnswer.includes(idx)
        : idx === userAnswer

  return (
    <div id={question.id} className="question-view">
      <div className="question-view-meta">
        <span className="question-view-number">#{question.id}</span>
        {/* 題庫的是非題不列選項，答案直接放題號旁 */}
        {isTrueFalse && !isReview && (
          <span
            className={`question-view-tf ${question.correctAnswer ? 'true' : 'false'}`}
          >
            <span className="visually-hidden">答案</span>
            {question.correctAnswer ? 'O' : 'X'}
          </span>
        )}
        <span className="question-view-status">{status}</span>
        {action}
      </div>
      <p className="question-view-text">{question.question}</p>
      {!isTrueFalse && <QuestionImages images={question.images} />}
      {(!isTrueFalse || isReview) && (
        <ul className="question-view-options">
          {displayOrder.map((origIdx, displayIdx) => {
            const option = options[origIdx]
            const correct = isCorrect(origIdx)
            if (compact && !expanded && !correct) return null
            // 題庫沒有作答，正確答案都當成選對
            const mark = revealClass(
              correct,
              isReview ? isPicked(origIdx) : correct,
              question.type === 'multiple_choice',
            )
            return (
              <li key={origIdx} className={mark}>
                {!isTrueFalse && (
                  <span className="letter">{letter(displayIdx)}</span>
                )}
                <span className="text">
                  {!isTrueFalse && (
                    <OptionImage name={question.optionImages?.[origIdx]} />
                  )}
                  {option}
                </span>
                <OptionMark mark={mark} />
              </li>
            )
          })}
        </ul>
      )}
      {compact && !isTrueFalse && (
        <button
          type="button"
          className="question-view-more"
          data-sound="fold"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? '收合選項'
            : `其他 ${options.filter((_, idx) => !isCorrect(idx)).length} 個選項`}
          <span className="material-symbols-rounded" aria-hidden="true">
            {expanded ? 'expand_less' : 'expand_more'}
          </span>
        </button>
      )}
    </div>
  )
}
