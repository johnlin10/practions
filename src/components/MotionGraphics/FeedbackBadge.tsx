import React from 'react'
import './MotionGraphics.scss'

export interface FeedbackBadgeProps {
  correct: boolean
  size?: number
  className?: string
}

/**
 * [component] FeedbackBadge
 * 底部結果列的 2D 動態圓章：答對時圓盤彈出＋漣漪擴散＋筆畫刷出勾勾；答錯時沉穩落定＋雙筆畫叉叉
 */
function FeedbackBadge({
  correct,
  size = 32,
  className,
}: FeedbackBadgeProps): React.ReactElement {
  return (
    <svg
      className={`mg-svg mg-feedback-badge ${correct ? 'correct' : 'wrong'}${
        className ? ` ${className}` : ''
      }`}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
    >
      {correct && <circle className="mg-fb-ripple" cx="16" cy="16" r="14" />}
      <circle className="mg-fb-disc" cx="16" cy="16" r="15" />
      {correct ? (
        <path
          className="mg-fb-check"
          d="M9.6 16.4 L14.1 20.9 L22.6 11.6"
          pathLength={100}
        />
      ) : (
        <>
          <path
            className="mg-fb-cross-1"
            d="M11.2 11.2 L20.8 20.8"
            pathLength={100}
          />
          <path
            className="mg-fb-cross-2"
            d="M20.8 11.2 L11.2 20.8"
            pathLength={100}
          />
        </>
      )}
    </svg>
  )
}

export default FeedbackBadge
