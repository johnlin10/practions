import React from 'react'
import './MotionGraphics.scss'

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
 * 「練習完成／複習完成」2D 向量獎章（純半立體平面幾何風）：
 * - 外環中心 (60, 56)；內層半立體圓柱由頂面 (cy=54, r=32) 與底邊厚度 (cy=58, r=32) 組成，
 *   整體上下總高 (22..90) 的幾何中心精準落在 cy=56，與外環上下間距完全等寬對稱
 * - 純白勾勾以頂面圓心 (60, 54) 對稱置中（左右端點距圓心皆為 13.5，轉折點帶 +0.5 視覺重心補償）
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
      <ellipse className="mg-ground-shadow" cx="60" cy="110" rx="26" ry="4" />

      {/* 完成閉合波紋 */}
      <circle className="mg-complete-ripple" cx="60" cy="56" r="38" />

      <g className="mg-complete-float">
        {/* 外圈 360° 閉合軌道環（圓心 60, 56） */}
        <circle className="mg-complete-ring-track" cx="60" cy="56" r="43" />
        <circle
          className="mg-complete-ring-progress"
          cx="60"
          cy="56"
          r="43"
          pathLength={100}
        />

        {/* 純半立體平面圓章：頂面 cy=54 + 底邊 cy=58（整體上下中點正好 = 56，與外環完全同心） */}
        <g className="mg-complete-medal">
          <circle className="mg-complete-rim" cx="60" cy="58" r="32" />
          <circle className="mg-complete-face" cx="60" cy="54" r="32" />

          {/* 純白大勾勾：左右端點 x=46.5..73.5（中點 60.0），在頂面 (60, 54) 上視覺置中 */}
          <g className="mg-complete-check-group">
            <path
              className="mg-complete-check"
              d="M 46.5 54.5 L 55.8 63.8 L 73.5 45.2"
              pathLength={100}
            />
          </g>
        </g>

        {/* 周圍平面幾何星芒與圓點 */}
        <path className="mg-complete-star gold s1" d={sparklePath(17, 30, 6.8)} />
        <path className="mg-complete-star s2" d={sparklePath(103, 27, 6)} />
        <path
          className="mg-complete-star gold s3"
          d={sparklePath(99, 83, 5)}
        />
        <circle className="mg-complete-star d1" cx="20" cy="80" r="2.6" />
        <circle className="mg-complete-star d2" cx="92" cy="17" r="2.4" />
      </g>
    </svg>
  )
}

export default CompleteEmblem
