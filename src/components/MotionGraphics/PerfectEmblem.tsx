import React from 'react'
import './MotionGraphics.scss'

/** 產生俐落導角的平面幾何多芒星（與全站圓角按鈕一致的克制圓角） */
function buildRoundedStarPolygon(
  cx: number,
  cy: number,
  points: number,
  rOuter: number,
  rInner: number,
  roundness = 0.2,
): string {
  const total = points * 2
  const verts = Array.from({ length: total }, (_, i) => {
    const angle = (i * Math.PI) / points - Math.PI / 2
    const r = i % 2 === 0 ? rOuter : rInner
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
    }
  })

  const lerp = (
    a: { x: number; y: number },
    b: { x: number; y: number },
    t: number,
  ) => ({
    x: Number((a.x + (b.x - a.x) * t).toFixed(2)),
    y: Number((a.y + (b.y - a.y) * t).toFixed(2)),
  })

  const cmds: string[] = []
  for (let i = 0; i < total; i++) {
    const prev = verts[(i - 1 + total) % total]
    const curr = verts[i]
    const next = verts[(i + 1) % total]
    const pIn = lerp(curr, prev, roundness)
    const pOut = lerp(curr, next, roundness)
    if (i === 0) cmds.push(`M ${pIn.x} ${pIn.y}`)
    else cmds.push(`L ${pIn.x} ${pIn.y}`)
    cmds.push(`Q ${curr.x.toFixed(2)} ${curr.y.toFixed(2)} ${pOut.x} ${pOut.y}`)
  }
  cmds.push('Z')
  return cmds.join(' ')
}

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

const CROWN_FACE = buildRoundedStarPolygon(66, 60, 8, 43, 34.5, 0.22)
const CROWN_RIM = buildRoundedStarPolygon(66, 64, 8, 43, 34.5, 0.22)
// 五芒星幾何上頂點較長、下兩腳較短，圓心微往下 +0.8 讓視覺重心正對圓盤頂面 (66, 60)
const INNER_STAR = buildRoundedStarPolygon(66, 60.8, 5, 17, 8.6, 0.18)

// 6 顆木琴上行音階蓄力純平面圓點（環繞整體視覺中心 66, 62）
const CHARGE_NODES = Array.from({ length: 6 }, (_, i) => {
  const rad = ((-90 + i * 60) * Math.PI) / 180
  return {
    cx: Number((66 + 47 * Math.cos(rad)).toFixed(1)),
    cy: Number((62 + 47 * Math.sin(rad)).toFixed(1)),
  }
})

// 8 道 1.40s 綻放放射幾何線段
const BURST_RAYS = Array.from({ length: 8 }, (_, i) => {
  const rad = ((i * 45 - 90) * Math.PI) / 180
  return {
    x1: Number((66 + 46 * Math.cos(rad)).toFixed(1)),
    y1: Number((62 + 46 * Math.sin(rad)).toFixed(1)),
    x2: Number((66 + 61 * Math.cos(rad)).toFixed(1)),
    y2: Number((62 + 61 * Math.sin(rad)).toFixed(1)),
  }
})

export interface PerfectEmblemProps {
  variant?: 'practice' | 'review'
  size?: number
  className?: string
}

/**
 * [component] PerfectEmblem
 * 「完美作答」2D 向量星冕獎章（純半立體平面幾何風，保留與 playPerfectSound 逐拍同步動效）
 */
function PerfectEmblem({
  variant = 'practice',
  size = 116,
  className,
}: PerfectEmblemProps): React.ReactElement {
  return (
    <svg
      className={`mg-svg mg-perfect-emblem ${variant}${
        className ? ` ${className}` : ''
      }`}
      width={size}
      height={size}
      viewBox="0 0 132 132"
      aria-hidden="true"
    >
      {/* 底部懸浮投影 */}
      <ellipse className="mg-ground-shadow" cx="66" cy="122" rx="29" ry="4.2" />

      {/* 1.40s 雙層綻放震波環（綻放前完全隱藏 opacity: 0，不殘留圓框） */}
      <circle className="mg-perfect-shockwave-1" cx="66" cy="62" r="40" />
      <circle className="mg-perfect-shockwave-2" cx="66" cy="62" r="40" />

      {/* 1.40s 8 道放射幾何線段 */}
      <g>
        {BURST_RAYS.map((ray, idx) => (
          <line key={idx} className="mg-perfect-ray" {...ray} />
        ))}
      </g>

      {/* 0.35s ~ 1.38s 六階木琴音符能量純色圓點軌道 */}
      <g className="mg-perfect-charge-orbit">
        {CHARGE_NODES.map((pt, idx) => (
          <circle
            key={idx}
            className={`mg-perfect-charge-node n${idx}`}
            cx={pt.cx}
            cy={pt.cy}
            r="4"
          />
        ))}
      </g>

      <g className="mg-perfect-float">
        {/* 主星冕獎章骨架（蓄力微顫 → 壓縮 → 綻放） */}
        <g className="mg-perfect-core-rig">
          {/* 1.40s 展開的外層純平面半立體八芒星冠（實色底邊 + 霧面頂面） */}
          <g className="mg-perfect-crown">
            <path className="mg-perfect-crown-dark" d={CROWN_RIM} />
            <path className="mg-perfect-crown-face" d={CROWN_FACE} />
          </g>

          {/* 中心主題色純平面半立體圓盤（頂面 cy=60 + 底邊 cy=64，整體中點 62） */}
          <circle className="mg-perfect-medal-rim" cx="66" cy="64" r="26" />
          <circle className="mg-perfect-medal-face" cx="66" cy="60" r="26" />

          {/* 中央純白平面五芒星（蓄力期間維持端正朝上，綻放時彈出放大） */}
          <path className="mg-perfect-inner-star" d={INNER_STAR} />
        </g>

        {/* 1.48s & 1.56s 對拍高音玻璃泛音的平面四角星芒 */}
        <path className="mg-perfect-sparkle sp1" d={sparklePath(18, 34, 7.5)} />
        <path className="mg-perfect-sparkle sp2" d={sparklePath(114, 30, 7)} />
        <path className="mg-perfect-sparkle sp3" d={sparklePath(110, 92, 5.8)} />
        <path className="mg-perfect-sparkle sp4" d={sparklePath(22, 90, 5.4)} />
      </g>
    </svg>
  )
}

export default PerfectEmblem
