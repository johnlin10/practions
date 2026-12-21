import React from 'react'
import './MotionGraphics.scss'

export interface PreparingEmblemProps {
  variant?: 'quiz' | 'practice' | 'review'
  size?: number
  className?: string
}

/**
 * [component] PreparingEmblem
 * 「正在準備題目」2D 向量洗牌題卡：三張立體迷你題卡交替展開、主卡輕盈浮起抽題
 */
function PreparingEmblem({
  variant = 'practice',
  size = 92,
  className,
}: PreparingEmblemProps): React.ReactElement {
  return (
    <svg
      className={`mg-svg mg-preparing-emblem ${
        variant === 'review' ? 'review' : 'practice'
      }${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 112 112"
      aria-hidden="true"
    >
      {/* 呼吸光暈底座 */}
      <circle className="mg-prep-halo" cx="56" cy="56" r="38" />

      {/* 左後側題卡 */}
      <g className="mg-prep-card-back">
        <rect
          className="mg-prep-surface-back"
          x="35"
          y="30"
          width="42"
          height="50"
          rx="9"
        />
      </g>

      {/* 右後側題卡 */}
      <g className="mg-prep-card-mid">
        <rect
          className="mg-prep-surface-back"
          x="35"
          y="30"
          width="42"
          height="50"
          rx="9"
        />
      </g>

      {/* 正面主題卡（含 3D 立體底邊與選項橫條） */}
      <g className="mg-prep-card-front">
        <rect
          className="mg-prep-lip"
          x="34"
          y="33"
          width="44"
          height="51"
          rx="9.5"
        />
        <rect
          className="mg-prep-surface-front"
          x="34"
          y="29"
          width="44"
          height="51"
          rx="9.5"
        />
        <rect
          className="mg-prep-badge"
          x="42"
          y="38"
          width="14"
          height="5.5"
          rx="2.75"
        />
        <line
          className="mg-prep-line active"
          x1="43"
          y1="51.5"
          x2="69"
          y2="51.5"
        />
        <line className="mg-prep-line" x1="43" y1="60.5" x2="69" y2="60.5" />
        <line className="mg-prep-line" x1="43" y1="69.5" x2="61" y2="69.5" />
      </g>
    </svg>
  )
}

export default PreparingEmblem
