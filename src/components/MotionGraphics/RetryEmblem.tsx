import React from 'react'
import './MotionGraphics.scss'

/** 四角圓弧幾何星芒路徑（中心為 cx, cy，半徑 r） */
function sparklePath(cx: number, cy: number, r: number): string {
  const c = r * 0.24
  return [
    `M ${cx} ${cy - r}`,
    `C ${cx + c} ${cy - c}, ${cx + c} ${cy - c}, ${cx + r} ${cy}`,
    `C ${cx + c} ${cy + c}, ${cx + c} ${cy + c}, ${cx} ${cy + r}`,
    `C ${cx - c} ${cy + c}, ${cx - c} ${cy + c}, ${cx - r} ${cy}`,
    `C ${cx - c} ${cy - c}, ${cx - c} ${cy - c}, ${cx} ${cy - r}`,
    'Z',
  ].join(' ')
}

export interface RetryEmblemProps {
  size?: number
  className?: string
}

/**
 * [component] RetryEmblem
 * 「再練一次」2D 向量圖章：
 * - 中央立體迷你題卡翻面扶正並點亮重點列（象徵把剛剛答錯的題目翻回來重練）
 * - 外圍立體回旋箭頭軌道逆時針快速繪製一圈並帶彈性過衝卡位，伴隨波紋與星點呼吸
 */
function RetryEmblem({
  size = 100,
  className,
}: RetryEmblemProps): React.ReactElement {
  return (
    <svg
      className={`mg-svg mg-retry-emblem${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      aria-hidden="true"
    >
      {/* 底部懸浮投影 */}
      <ellipse className="mg-ground-shadow" cx="60" cy="108" rx="27" ry="4.2" />

      {/* 擴散波紋 */}
      <circle className="mg-retry-ripple" cx="60" cy="56" r="36" />

      <g className="mg-retry-float">
        {/* 柔和暖橘圓形光暈底襯（軌道與星點破出邊緣，脫離方塊底板感） */}
        <circle className="mg-retry-halo" cx="60" cy="56" r="38" />

        {/* 中央翻轉回正的立體小題卡 */}
        <g className="mg-retry-card-wrap">
          <rect
            className="mg-retry-card-lip"
            x="43"
            y="40.5"
            width="34"
            height="37"
            rx="7.5"
          />
          <rect
            className="mg-retry-card-face"
            x="43"
            y="37"
            width="34"
            height="37"
            rx="7.5"
          />
          <circle className="mg-retry-card-dot" cx="51" cy="49" r="2.8" />
          <line
            className="mg-retry-card-line accent"
            x1="57.5"
            y1="49"
            x2="70"
            y2="49"
            pathLength={100}
          />
          <line
            className="mg-retry-card-line"
            x1="49.5"
            y1="57.5"
            x2="70"
            y2="57.5"
          />
          <line
            className="mg-retry-card-line"
            x1="49.5"
            y1="65"
            x2="64"
            y2="65"
          />
        </g>

        {/* 外層立體回旋箭頭軌道（含 2px 立體深橘底邊） */}
        <g className="mg-retry-orbit">
          <path
            className="mg-retry-arc-shadow"
            d="M 25.2 67.3 A 36 36 0 1 0 32.4 34.9"
            pathLength={100}
          />
          <path
            className="mg-retry-arc"
            d="M 25.2 65.3 A 36 36 0 1 0 32.4 32.9"
            pathLength={100}
          />
          {/* 3D 箭頭底唇與頂面（精準切線對齊左上端點朝左下指） */}
          <path
            className="mg-retry-arrow-lip"
            d="M 23.2 44.5 L 24.5 27.2 Q 24.8 24.8 27 26.2 L 40.8 36 Q 42.8 37.5 40.4 38.6 L 25.8 45.6 Q 23.1 46.8 23.2 44.5 Z"
          />
          <path
            className="mg-retry-arrow"
            d="M 23.2 42.5 L 24.5 25.2 Q 24.8 22.8 27 24.2 L 40.8 34 Q 42.8 35.5 40.4 36.6 L 25.8 43.6 Q 23.1 44.8 23.2 42.5 Z"
          />
        </g>

        {/* 動能粒子與右上閃爍四角星 */}
        <circle className="mg-retry-spark d1" cx="89" cy="24" r="2.8" />
        <circle className="mg-retry-spark d2" cx="20" cy="76" r="2.5" />
        <path className="mg-retry-spark d3" d={sparklePath(96, 30, 6.5)} />
      </g>
    </svg>
  )
}

export default RetryEmblem
