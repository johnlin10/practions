import React from 'react'
import { useSettingsStore } from '@/data/settingsStore'
import { isSnowSeason } from '@/utils/snow'
import './ChristmasLights.scss'

type Point = [number, number]
type CubicCurve = [Point, Point, Point, Point]

interface BulbConfig {
  t: number
  color: string
  scale: number
  jitterDeg: number
  durationSec: number
  delaySec: number
}

interface BulbSpec extends BulbConfig {
  id: string
  x: number
  y: number
  tiltDeg: number
}

interface StrandSpec {
  id: 'back' | 'front'
  curve: CubicCurve
  bulbs: BulbSpec[]
}

/** 在三次貝茲懸鏈線上取 t 處的精準座標與重力自然垂掛角。 */
function sampleCatenaryPoint(
  [p0, p1, p2, p3]: CubicCurve,
  t: number,
  jitterDeg: number,
): { x: number; y: number; tiltDeg: number } {
  const u = 1 - t
  const x =
    u * u * u * p0[0] +
    3 * u * u * t * p1[0] +
    3 * u * t * t * p2[0] +
    t * t * t * p3[0]
  const y =
    u * u * u * p0[1] +
    3 * u * u * t * p1[1] +
    3 * u * t * t * p2[1] +
    t * t * t * p3[1]
  const dx =
    3 * u * u * (p1[0] - p0[0]) +
    6 * u * t * (p2[0] - p1[0]) +
    3 * t * t * (p3[0] - p2[0])
  const dy =
    3 * u * u * (p1[1] - p0[1]) +
    6 * u * t * (p2[1] - p1[1]) +
    3 * t * t * (p3[1] - p2[1])
  const wireTilt = ((Math.atan2(dy, dx) * 180) / Math.PI) * 0.3
  return {
    x: Number(x.toFixed(1)),
    y: Number(y.toFixed(1)),
    tiltDeg: Number((wireTilt + jitterDeg).toFixed(1)),
  }
}

function buildStrand(
  id: 'back' | 'front',
  curve: CubicCurve,
  configs: BulbConfig[],
): StrandSpec {
  return {
    id,
    curve,
    bulbs: configs.map((cfg, idx) => ({
      id: `${id}-${idx}`,
      ...cfg,
      ...sampleCatenaryPoint(curve, cfg.t, cfg.jitterDeg),
    })),
  }
}

// 後條（先繪製）：從左偏中上緣 (145, 0) 斜向右下方長垂，再拉回右上緣 (600, 0)
const BACK_STRAND = buildStrand(
  'back',
  [
    [145, 0],
    [315, 58],
    [485, 74],
    [600, 0],
  ],
  [
    {
      t: 0.16,
      color: 'var(--orange-400)',
      scale: 0.88,
      jitterDeg: 3,
      durationSec: 4.5,
      delaySec: -1.9,
    },
    {
      t: 0.4,
      color: 'var(--red-400)',
      scale: 0.9,
      jitterDeg: -4,
      durationSec: 3.7,
      delaySec: -0.7,
    },
    {
      t: 0.57,
      color: 'var(--blue-400)',
      scale: 0.86,
      jitterDeg: 4.5,
      durationSec: 4.2,
      delaySec: -3.1,
    },
    {
      t: 0.74,
      color: 'var(--green-500)',
      scale: 0.92,
      jitterDeg: -2.5,
      durationSec: 3.5,
      delaySec: -1.4,
    },
    {
      t: 0.89,
      color: 'var(--orange-400)',
      scale: 0.85,
      jitterDeg: 3.5,
      durationSec: 4.6,
      delaySec: -2.5,
    },
  ],
)

// 前條（疊在上方）：從左上緣 (0, 0) 較快垂落至左側，再拉長斜線回到右偏中上緣 (475, 0)
const FRONT_STRAND = buildStrand(
  'front',
  [
    [0, 0],
    [110, 62],
    [285, 48],
    [475, 0],
  ],
  [
    {
      t: 0.12,
      color: 'var(--red-400)',
      scale: 0.96,
      jitterDeg: -4.5,
      durationSec: 3.4,
      delaySec: -0.4,
    },
    {
      t: 0.29,
      color: 'var(--green-500)',
      scale: 1.04,
      jitterDeg: 3,
      durationSec: 4.3,
      delaySec: -2.2,
    },
    {
      t: 0.47,
      color: 'var(--orange-400)',
      scale: 0.95,
      jitterDeg: -3,
      durationSec: 3.9,
      delaySec: -1.1,
    },
    {
      t: 0.64,
      color: 'var(--blue-400)',
      scale: 1.05,
      jitterDeg: 4,
      durationSec: 4.7,
      delaySec: -3.4,
    },
    {
      t: 0.83,
      color: 'var(--red-400)',
      scale: 0.94,
      jitterDeg: -3.5,
      durationSec: 3.6,
      delaySec: -1.7,
    },
  ],
)

const STRANDS: StrandSpec[] = [BACK_STRAND, FRONT_STRAND]

/**
 * 首頁頂端的純平面聖誕燈串（僅 12 月彩蛋開啟時顯示）
 * 兩條不同斜度與垂度的重力懸鏈線自然交叉，四個端點皆貼齊螢幕上緣不懸空，零 JS 動畫開銷。
 */
function ChristmasLights(): React.ReactElement | null {
  const { christmasSnow } = useSettingsStore()
  if (!christmasSnow || !isSnowSeason()) return null

  return (
    <div className="christmas-lights" aria-hidden="true">
      <svg viewBox="0 0 600 76" fill="none">
        {STRANDS.map((strand) => {
          const [p0, p1, p2, p3] = strand.curve
          return (
            <g key={strand.id} className={`christmas-lights-strand ${strand.id}`}>
              <path
                className="christmas-lights-wire"
                d={`M${p0[0]} ${p0[1]} C ${p1[0]} ${p1[1]}, ${p2[0]} ${p2[1]}, ${p3[0]} ${p3[1]}`}
                strokeWidth={strand.id === 'back' ? 1.6 : 2}
                strokeLinecap="round"
              />
              {strand.bulbs.map((bulb) => (
                <g
                  key={bulb.id}
                  transform={`translate(${bulb.x} ${bulb.y}) rotate(${bulb.tiltDeg}) scale(${bulb.scale})`}
                >
                  <rect
                    className="christmas-lights-cap"
                    x="-3.4"
                    y="-1"
                    width="6.8"
                    height="4.8"
                    rx="1.5"
                  />
                  <g
                    className="christmas-lights-bulb"
                    style={{
                      animationDuration: `${bulb.durationSec}s`,
                      animationDelay: `${bulb.delaySec}s`,
                    }}
                  >
                    <path
                      d="M-5.2 9.4 C-5.2 5.5 -2.9 3.5 0 3.5 C2.9 3.5 5.2 5.5 5.2 9.4 C5.2 13.7 2.9 17.4 0 17.4 C-2.9 17.4 -5.2 13.7 -5.2 9.4 Z"
                      fill={bulb.color}
                    />
                    <rect
                      x="-2.4"
                      y="6.3"
                      width="1.8"
                      height="4.4"
                      rx="0.9"
                      fill="#ffffff"
                      opacity="0.45"
                    />
                  </g>
                </g>
              ))}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

export default ChristmasLights
