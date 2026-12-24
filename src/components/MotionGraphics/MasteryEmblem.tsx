import React from 'react'
import './MotionGraphics.scss'

export interface MasteryEmblemProps {
  /** 保留與既有用處相容的屬性 */
  beforeRatio?: number
  afterRatio?: number
  /** 是否進入掌握度推進階段（控制獎章與向上箭頭彈升） */
  surging?: boolean
  /** 是否達成 100% 完全掌握（切換綠色慶祝配色） */
  complete?: boolean
  size?: number
  className?: string
}

/**
 * [component] MasteryEmblem
 * 「掌握度提升」2D 向量獎章（純半立體平面圓章，無外圍多餘圓環與星星）：
 * - 純半立體圓柱（頂面 cy=54 + 底邊厚度 cy=58）搭配純白上升箭頭
 * - 推進時微幅蓄力彈升，達成 100% 時切換為翠綠配色
 */
function MasteryEmblem({
  surging = false,
  complete = false,
  size = 104,
  className,
}: MasteryEmblemProps): React.ReactElement {
  return (
    <svg
      className={`mg-svg mg-mastery-emblem${complete ? ' complete' : ''}${
        surging ? ' surging' : ''
      }${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      aria-hidden="true"
    >
      {/* 底部懸浮投影 */}
      <ellipse className="mg-ground-shadow" cx="60" cy="104" rx="28" ry="4.5" />

      <g className="mg-mastery-float">
        {/* 純半立體平面圓章：頂面 cy=54 + 底邊 cy=59 */}
        <g className="mg-mastery-medal">
          <circle className="mg-mastery-rim" cx="60" cy="59" r="36" />
          <circle className="mg-mastery-face" cx="60" cy="54" r="36" />

          {/* 純白向上箭頭（100% 時改為純白大勾勾） */}
          <g className="mg-mastery-arrow-group">
            {complete ? (
              <path
                className="mg-mastery-arrow"
                d="M 45.5 54.5 L 55.5 64.5 L 74.5 44.5"
              />
            ) : (
              <path
                className="mg-mastery-arrow"
                d="M 60 67.5 L 60 40.5 M 47.5 52.5 L 60 40 L 72.5 52.5"
              />
            )}
          </g>
        </g>
      </g>
    </svg>
  )
}

export default MasteryEmblem
