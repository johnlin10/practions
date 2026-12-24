import React from 'react'
import './MotionGraphics.scss'

export interface CompleteEmblemProps {
  /** 隨手練（藍）或錯題複習（橘）配色 */
  variant?: 'practice' | 'review'
  /** 保留與結算畫面一致的語意屬性 */
  full?: boolean
  size?: number
  className?: string
}

/**
 * [component] CompleteEmblem
 * 「練習完成／複習完成」2D 向量獎章（純半立體平面圓章，無外圍多餘圓環與星星）：
 * - 純半立體圓柱（頂面 cy=54 + 底邊厚度 cy=59）搭配純白大勾勾
 */
function CompleteEmblem({
  variant = 'practice',
  size = 104,
  className,
}: CompleteEmblemProps): React.ReactElement {
  return (
    <svg
      className={`mg-svg mg-complete-emblem ${variant}${
        className ? ` ${className}` : ''
      }`}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      aria-hidden="true"
    >
      {/* 底部懸浮投影 */}
      <ellipse className="mg-ground-shadow" cx="60" cy="104" rx="28" ry="4.5" />

      <g className="mg-complete-float">
        {/* 純半立體平面圓章：頂面 cy=54 + 底邊 cy=59 */}
        <g className="mg-complete-medal">
          <circle className="mg-complete-rim" cx="60" cy="59" r="36" />
          <circle className="mg-complete-face" cx="60" cy="54" r="36" />

          {/* 純白大勾勾 */}
          <g className="mg-complete-check-group">
            <path
              className="mg-complete-check"
              d="M 45.5 54.5 L 55.5 64.5 L 74.5 44.5"
              pathLength={100}
            />
          </g>
        </g>
      </g>
    </svg>
  )
}

export default CompleteEmblem
