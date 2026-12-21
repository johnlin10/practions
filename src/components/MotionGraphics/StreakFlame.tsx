import React, { useId } from 'react'
import './MotionGraphics.scss'

export interface StreakFlameProps {
  /** 目前連對題數（2~4 藍色火苗、5~9 火熱橘焰、10+ 旺盛橘焰） */
  streak: number
  /** 每次連對推進時變動此鍵值，觸發點燃竄升（Squash & Stretch）與火星噴發 */
  surgeKey?: number | string
  /** 尺寸（預設 18px 嵌入連對膠囊；展示櫃可放大檢視） */
  size?: number
  className?: string
}

/**
 * [component] StreakFlame
 * 純平面幾何 2D 連對火焰：
 * - 單一俐落剪影＋單一負空間（鏤空）內芯錯相跳動，在小尺寸（18px）下依然乾淨不瑣碎
 * - 點燃時向上拉伸回彈並噴出同色系平面圓點火星
 */
function StreakFlame({
  streak,
  surgeKey = 0,
  size = 18,
  className,
}: StreakFlameProps): React.ReactElement {
  const tier = streak >= 10 ? 'blazing' : streak >= 5 ? 'hot' : 'warm'
  const width = Math.round((size * 28) / 32)
  const maskId = `mg-flame-mask-${useId().replace(/:/g, '')}`

  return (
    <svg
      className={`mg-svg mg-flame ${tier}${className ? ` ${className}` : ''}`}
      width={width}
      height={size}
      viewBox="0 0 28 32"
      aria-hidden="true"
    >
      <defs>
        {/* 負空間鏤空遮罩：白色保留外焰，黑色挖出錯相跳動的火芯鏤空，小尺寸下乾淨俐落無多色雜訊 */}
        <mask id={maskId}>
          <rect x="-8" y="-8" width="44" height="48" fill="white" />
          <path
            className="mg-flame-cutout"
            fill="black"
            d="M14 16.6 C15.8 19.1 17.3 21.1 17.3 23.6 C17.3 25.8 15.8 27.3 14 27.3 C12.2 27.3 10.7 25.8 10.7 23.6 C10.7 21.1 12.2 19.1 14 16.6 Z"
          />
        </mask>
      </defs>

      {/* 點燃瞬間的平面波紋與兩顆俐落圓點火星 */}
      <g key={`burst-${surgeKey}`}>
        {streak >= 5 && (
          <circle className="mg-flame-ring" cx="14" cy="19" r="9" />
        )}
        <circle className="mg-flame-burst-spark s1" cx="10" cy="14" r="1.8" />
        <circle className="mg-flame-burst-spark s2" cx="18" cy="14" r="1.7" />
      </g>

      {/* 火熱狀態（5+）持續輕柔上飄的平面圓點火星 */}
      {streak >= 5 && (
        <g>
          <circle className="mg-flame-ember e1" cx="8.5" cy="15.5" r="1.5" />
          <circle className="mg-flame-ember e2" cx="19.5" cy="14.5" r="1.4" />
        </g>
      )}

      {/* 單色主火焰骨架（套用負空間內芯遮罩） */}
      <g key={`surge-${surgeKey}`} className="mg-flame-surge">
        <g mask={`url(#${maskId})`}>
          <path
            className="mg-flame-outer"
            d="M14.2 3.2 C17.1 8.2 23 13.4 23 20.4 C23 25.4 19.1 28.8 14 28.8 C8.9 28.8 5 25.4 5 20.4 C5 14.9 8.9 10.5 11.2 7.4 C11.7 9.7 12.6 11 13.4 11.6 C13.1 8.5 13.3 5.6 14.2 3.2 Z"
          />
        </g>
      </g>
    </svg>
  )
}

export default StreakFlame
