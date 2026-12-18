/**
 * 聖誕下雪與導覽列三浮島積雪的輕量 2D 物理模擬
 *
 * - 每座導覽浮島各自維護一條 1D 高度場（每 ~4px 一格），模擬真實堆積與安息角滑落。
 * - 圓角端點依導覽列 border-radius (12px) 自然收斂，雪不會懸空或長出尖刺。
 * - 落在浮島縫隙或兩側之外的雪花不碰撞，直接飄出螢幕下緣。
 */

import type { SnowAmount, SnowWind } from '@/types/settings'

export const BIN_WIDTH = 4
export const MAX_SNOW_HEIGHT = 12
export const ISLAND_CORNER_RADIUS = 12
export const ISLAND_EDGE_INSET = 2.5
// 每 4px 水平距離允許的最大高度差（約 19° 安息角），讓寬浮島的積雪也呈柔和圓丘而非細碎波紋
const MAX_SLOPE_PER_BIN = 1.35
// 積雪超載門檻與雪崩碎塊重力參數
export const AVALANCHE_OVERLOAD_THRESHOLD = 3.6
const CHUNK_GRAVITY = 380
export const MAX_ACTIVE_CHUNKS = 72
// 按鈕慣性震落參數：薄～中雪（< 5px）附著力足夠不震落，冷卻 280ms 避免按下與放開連震兩次
const SHAKE_MIN_SNOW_HEIGHT = 5
const SHAKE_COOLDOWN_SEC = 0.28

export interface WindProfile {
  /** 基礎水平風速（px/s），決定斜吹角度。 */
  wind: number
  /** 下落速度倍率（雪很輕，強風下也只略快，主要由風吹斜）。 */
  vyScale: number
  /** 水平陣風擺盪倍率。 */
  swayScale: number
  /** 六瓣雪花旋轉倍率。 */
  spinScale: number
}

export const SNOW_WIND_PROFILES: Record<SnowWind, WindProfile> = {
  still: { wind: 0, vyScale: 0.95, swayScale: 0.9, spinScale: 0.9 },
  calm: { wind: 38, vyScale: 1.1, swayScale: 1.25, spinScale: 1.4 },
  breeze: { wind: 105, vyScale: 1.28, swayScale: 1.75, spinScale: 2.3 },
  strong: { wind: 220, vyScale: 1.5, swayScale: 2.4, spinScale: 3.6 },
  gale: { wind: 420, vyScale: 1.85, swayScale: 3.4, spinScale: 5.5 },
}

const SNOW_AMOUNT_SCALES: Record<SnowAmount, number> = {
  sparse: 0.45,
  light: 0.72,
  default: 1,
  heavy: 1.8,
  blizzard: 3.1,
}

export type FlakeKind = 'dot' | 'crystal'

export interface Snowflake {
  x: number
  y: number
  kind: FlakeKind
  radius: number
  vy: number
  swayAmp: number
  swayFreq: number
  swayPhase: number
  angle: number
  spin: number
}

export interface SnowChunk {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
}

export interface TabKinematics {
  prevY: number
  prevVy: number
  cooldown: number
}

export interface IslandTabLift {
  left: number
  right: number
  liftY: number
}

export interface IslandLayout {
  left: number
  width: number
  tabs: IslandTabLift[]
  /** 左上圓角半徑（預設 12px，對應導覽列；Logo 可設非對稱圓角貼合真實缺口）。 */
  leftRadius?: number
  /** 右上圓角半徑（預設 12px）。 */
  rightRadius?: number
  /** 該區段最大可積雪高度（預設 MAX_SNOW_HEIGHT）。 */
  maxHeight?: number
  /** 沿 left..left+width 均勻取樣的精準上緣 Y 輪廓（CSS px）；提供時取代圓角公式。 */
  contour?: readonly number[]
}

export interface SnowIsland {
  left: number
  width: number
  binWidth: number
  leftRadius: number
  rightRadius: number
  maxHeight: number
  /** 精準上緣 Y 輪廓（長度同 heights），供 SVG 字形逐點貼合；未提供時退回圓角公式。 */
  contourY: Float32Array | null
  heights: Float32Array
  baseY: Float32Array
  targetBaseY: Float32Array
  /** 接近上限後持續承接的溢出雪量，超過門檻即觸發該區自然雪崩。 */
  overload: number
}

export interface NavCollisionBounds {
  left: number
  top: number
}

export interface SnowCollisionTarget {
  bounds: NavCollisionBounds
  islands: SnowIsland[]
}

/** 浮島頂部圓角在局部 x 座標的下彎量（px，支援左右不同圓角半徑）。 */
export function cornerDropAt(
  localX: number,
  width: number,
  leftRadius: number = ISLAND_CORNER_RADIUS,
  rightRadius: number = ISLAND_CORNER_RADIUS,
): number {
  const distLeft = localX
  const distRight = width - localX
  let drop = 0
  if (leftRadius > 0 && distLeft < leftRadius) {
    if (distLeft <= 0) drop = Math.max(drop, leftRadius)
    else {
      const dx = leftRadius - distLeft
      drop = Math.max(
        drop,
        leftRadius - Math.sqrt(Math.max(0, leftRadius * leftRadius - dx * dx)),
      )
    }
  }
  if (rightRadius > 0 && distRight < rightRadius) {
    if (distRight <= 0) drop = Math.max(drop, rightRadius)
    else {
      const dx = rightRadius - distRight
      drop = Math.max(
        drop,
        rightRadius -
          Math.sqrt(Math.max(0, rightRadius * rightRadius - dx * dx)),
      )
    }
  }
  return drop
}

/** 浮島在局部 x 座標的最大可積雪高度（邊緣圓角處平滑歸零，符合重力滑落）。 */
export function maxSnowHeightAt(
  localX: number,
  width: number,
  maxHeight: number = MAX_SNOW_HEIGHT,
  leftRadius: number = ISLAND_CORNER_RADIUS,
  rightRadius: number = ISLAND_CORNER_RADIUS,
): number {
  const leftInset = Math.min(ISLAND_EDGE_INSET, leftRadius * 0.5)
  const rightInset = Math.min(ISLAND_EDGE_INSET, rightRadius * 0.5)
  const distLeft = localX - leftInset
  const distRight = width - rightInset - localX
  if (distLeft <= 0 || distRight <= 0) return 0

  const leftTaper = Math.min(
    Math.max(4, leftRadius * 1.1),
    Math.max(4, width * 0.35),
  )
  const rightTaper = Math.min(
    Math.max(4, rightRadius * 1.1),
    Math.max(4, width * 0.35),
  )
  const t = Math.min(1, distLeft / leftTaper, distRight / rightTaper)
  return maxHeight * Math.sin(t * Math.PI * 0.5)
}

function resampleContour(
  contour: readonly number[] | undefined,
  count: number,
): Float32Array | null {
  if (!contour || contour.length < 2) return null
  const out = new Float32Array(count)
  const srcLast = contour.length - 1
  const dstLast = count - 1
  for (let i = 0; i < count; i++) {
    const u = (i / dstLast) * srcLast
    const lo = Math.floor(u)
    const hi = Math.min(srcLast, lo + 1)
    const frac = u - lo
    out[i] = contour[lo] * (1 - frac) + contour[hi] * frac
  }
  return out
}

/** 取得某格的上緣 Y 輪廓位移（優先使用精準字形輪廓，否則使用圓角公式）。 */
export function surfaceDropAtBin(island: SnowIsland, index: number): number {
  if (island.contourY) return island.contourY[index]
  return cornerDropAt(
    index * island.binWidth,
    island.width,
    island.leftRadius,
    island.rightRadius,
  )
}

/** 取得局部 x 座標的上緣 Y 輪廓位移（優先使用精準字形輪廓，否則使用圓角公式）。 */
export function surfaceDropAt(island: SnowIsland, localX: number): number {
  if (island.contourY) {
    const pos = localX / island.binWidth
    const maxIdx = island.contourY.length - 1
    const lo = Math.max(0, Math.min(maxIdx, Math.floor(pos)))
    const hi = Math.min(maxIdx, lo + 1)
    const frac = Math.max(0, Math.min(1, pos - lo))
    return island.contourY[lo] * (1 - frac) + island.contourY[hi] * frac
  }
  return cornerDropAt(
    localX,
    island.width,
    island.leftRadius,
    island.rightRadius,
  )
}

/** 建立單座浮島的高度場狀態。 */
export function createSnowIsland(layout: IslandLayout): SnowIsland {
  const step = layout.contour ? 2 : BIN_WIDTH
  const count = Math.max(
    layout.contour ? 5 : 4,
    Math.round(layout.width / step) + 1,
  )
  const binWidth = layout.width / (count - 1)
  const island: SnowIsland = {
    left: layout.left,
    width: layout.width,
    binWidth,
    leftRadius: layout.leftRadius ?? ISLAND_CORNER_RADIUS,
    rightRadius: layout.rightRadius ?? ISLAND_CORNER_RADIUS,
    maxHeight: layout.maxHeight ?? MAX_SNOW_HEIGHT,
    contourY: resampleContour(layout.contour, count),
    heights: new Float32Array(count),
    baseY: new Float32Array(count),
    targetBaseY: new Float32Array(count),
    overload: 0,
  }
  applyTabLifts(island, layout.tabs, true)
  return island
}

/** 依浮島內各分頁按鈕的抬升狀態更新目標基準高度。 */
export function applyTabLifts(
  island: SnowIsland,
  tabs: IslandTabLift[],
  immediate: boolean,
): void {
  const count = island.targetBaseY.length
  for (let i = 0; i < count; i++) {
    const x = i * island.binWidth
    let lift = 0
    for (let t = 0; t < tabs.length; t++) {
      const tab = tabs[t]
      if (x >= tab.left - 1 && x <= tab.right + 1) {
        lift = tab.liftY
        break
      }
    }
    island.targetBaseY[i] = lift
    if (immediate) island.baseY[i] = lift
  }
}

/** 版面縮放或狀態切換時同步浮島幾何，同時以線性重取樣保留既有積雪。 */
export function syncSnowIslands(
  prev: SnowIsland[],
  layouts: IslandLayout[],
): SnowIsland[] {
  return layouts.map((layout, idx) => {
    const existing = prev[idx]
    if (!existing) return createSnowIsland(layout)

    const step = layout.contour ? 2 : BIN_WIDTH
    const count = Math.max(
      layout.contour ? 5 : 4,
      Math.round(layout.width / step) + 1,
    )
    const binWidth = layout.width / (count - 1)
    if (
      existing.heights.length === count &&
      Math.abs(existing.width - layout.width) < 1
    ) {
      existing.left = layout.left
      existing.width = layout.width
      existing.binWidth = binWidth
      existing.leftRadius = layout.leftRadius ?? ISLAND_CORNER_RADIUS
      existing.rightRadius = layout.rightRadius ?? ISLAND_CORNER_RADIUS
      existing.maxHeight = layout.maxHeight ?? MAX_SNOW_HEIGHT
      existing.contourY = resampleContour(layout.contour, count)
      applyTabLifts(existing, layout.tabs, false)
      return existing
    }

    const next = createSnowIsland(layout)
    next.overload = existing.overload
    const oldLast = existing.heights.length - 1
    const newLast = count - 1
    for (let i = 0; i < count; i++) {
      const u = (i / newLast) * oldLast
      const lo = Math.floor(u)
      const hi = Math.min(oldLast, lo + 1)
      const frac = u - lo
      const h = existing.heights[lo] * (1 - frac) + existing.heights[hi] * frac
      const x = i * binWidth
      next.heights[i] = Math.min(
        h,
        maxSnowHeightAt(
          x,
          layout.width,
          next.maxHeight,
          next.leftRadius,
          next.rightRadius,
        ),
      )
      next.baseY[i] =
        existing.baseY[lo] * (1 - frac) + existing.baseY[hi] * frac
    }
    applyTabLifts(next, layout.tabs, false)
    return next
  })
}

/** 線性取樣浮島某處的積雪高度。 */
export function sampleHeight(island: SnowIsland, localX: number): number {
  const pos = localX / island.binWidth
  const maxIdx = island.heights.length - 1
  const lo = Math.max(0, Math.min(maxIdx, Math.floor(pos)))
  const hi = Math.min(maxIdx, lo + 1)
  const frac = Math.max(0, Math.min(1, pos - lo))
  return island.heights[lo] * (1 - frac) + island.heights[hi] * frac
}

/** 線性取樣浮島某處的基準抬升位移（-3px 或 0px）。 */
export function sampleBaseY(island: SnowIsland, localX: number): number {
  const pos = localX / island.binWidth
  const maxIdx = island.baseY.length - 1
  const lo = Math.max(0, Math.min(maxIdx, Math.floor(pos)))
  const hi = Math.min(maxIdx, lo + 1)
  const frac = Math.max(0, Math.min(1, pos - lo))
  return island.baseY[lo] * (1 - frac) + island.baseY[hi] * frac
}

/**
 * 雪花落於浮島局部座標 localX 時堆積積雪，並以安息角鬆弛讓輪廓平滑自然。
 * 回傳高度場是否有明顯變化（用於決定是否重繪積雪層）。
 */
export function depositSnow(
  island: SnowIsland,
  localX: number,
  amount: number,
): boolean {
  const count = island.heights.length
  const center = localX / island.binWidth
  const spreadBins = 3.4
  const start = Math.max(0, Math.floor(center - spreadBins))
  const end = Math.min(count - 1, Math.ceil(center + spreadBins))

  let changed = false
  let blockedSum = 0
  for (let i = start; i <= end; i++) {
    const dist = Math.abs(i - center) / spreadBins
    if (dist >= 1) continue
    // Raised-cosine 核：中心最高、邊緣斜率平滑歸零
    const weight = 0.5 * (1 + Math.cos(dist * Math.PI))
    const x = i * island.binWidth
    const cap = maxSnowHeightAt(
      x,
      island.width,
      island.maxHeight,
      island.leftRadius,
      island.rightRadius,
    )
    if (cap <= 0) continue
    const prev = island.heights[i]
    const desired = prev + amount * weight
    const next = Math.min(cap, desired)
    if (desired > cap) {
      blockedSum += desired - cap
    }
    if (next - prev > 0.01) {
      island.heights[i] = next
      changed = true
    }
  }

  // 落點接近高度上限時累積超載重量，為自然雪崩蓄勢
  const centerIdx = Math.max(0, Math.min(count - 1, Math.round(center)))
  const centerCap = maxSnowHeightAt(
    centerIdx * island.binWidth,
    island.width,
    island.maxHeight,
    island.leftRadius,
    island.rightRadius,
  )
  if (
    centerCap >= island.maxHeight * 0.65 &&
    island.heights[centerIdx] >= centerCap * 0.88
  ) {
    island.overload += Math.max(amount * 0.55, blockedSum * 0.25)
  }

  if (!changed) return false

  relaxIslandHeights(island, 3)

  return true
}

function relaxIslandHeights(island: SnowIsland, passes: number): void {
  const count = island.heights.length
  // 安息角鬆弛（雙向掃描）：過陡的雪峰往鄰格自然滑落，不出現尖刺
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < count - 1; i++) {
      relaxPair(island, i, i + 1)
    }
    for (let i = count - 2; i >= 0; i--) {
      relaxPair(island, i + 1, i)
    }
  }

  // 邊緣兩端始終貼齊圓角上限
  for (let i = 0; i < count; i++) {
    const cap = maxSnowHeightAt(
      i * island.binWidth,
      island.width,
      island.maxHeight,
      island.leftRadius,
      island.rightRadius,
    )
    if (island.heights[i] > cap) island.heights[i] = cap
  }
}

/**
 * 檢查浮島是否因堆太滿而觸發自然雪崩：
 * 超過承載門檻時，將落點周圍一段積雪平滑削低，並產生往外滑落墜下的純平面碎雪塊。
 */
export function triggerAvalancheIfOverloaded(
  island: SnowIsland,
  localX: number,
  navBounds: NavCollisionBounds,
  rng: () => number = Math.random,
): SnowChunk[] {
  if (island.overload < AVALANCHE_OVERLOAD_THRESHOLD) return []

  const count = island.heights.length
  const centerIdx = Math.max(
    0,
    Math.min(count - 1, Math.round(localX / island.binWidth)),
  )
  if (island.heights[centerIdx] < island.maxHeight * 0.78) return []

  island.overload = 0

  // 小浮島（首頁／個人／Logo）崩落大半段；寬浮島（中間群組）崩落局部一段，較接近真實屋簷積雪
  const zoneHalfPx = Math.min(island.width * 0.48, 48)
  const startIdx = Math.max(
    0,
    Math.floor((localX - zoneHalfPx) / island.binWidth),
  )
  const endIdx = Math.min(
    count - 1,
    Math.ceil((localX + zoneHalfPx) / island.binWidth),
  )

  const carvedSpots: { x: number; y: number; removed: number }[] = []
  let totalRemoved = 0

  for (let i = startIdx; i <= endIdx; i++) {
    const x = i * island.binWidth
    const dist = Math.abs(x - localX) / zoneHalfPx
    if (dist >= 1) continue
    const prevH = island.heights[i]
    if (prevH <= 0.5) continue
    // 中央削掉約 75%，兩側平滑收斂回原雪丘，不出現生硬斷層
    const ratio = 0.75 * 0.5 * (1 + Math.cos(dist * Math.PI))
    const removed = prevH * ratio
    island.heights[i] = Math.max(0, prevH - removed)
    totalRemoved += removed
    carvedSpots.push({
      x: navBounds.left + island.left + x,
      y:
        navBounds.top +
        island.baseY[i] +
        surfaceDropAtBin(island, i) -
        prevH * 0.55,
      removed,
    })
  }

  if (carvedSpots.length === 0 || totalRemoved <= 1) return []

  relaxIslandHeights(island, 2)

  // 依崩落雪量產生純平面碎雪塊（小面積如 Logo 產生較少、大浮島最多 14 顆）
  const chunkCount = Math.max(
    4,
    Math.min(14, Math.round(3 + totalRemoved * 0.14)),
  )
  const chunks: SnowChunk[] = []
  for (let c = 0; c < chunkCount; c++) {
    const spot = carvedSpots[Math.floor(rng() * carvedSpots.length)]
    // 稍微往離崩落中心外側散開，帶一點滑出屋簷的手感
    const offsetFromCenter = spot.x - (navBounds.left + island.left + localX)
    const outwardBias =
      offsetFromCenter === 0 ? (rng() - 0.5) * 16 : Math.sign(offsetFromCenter) * 10
    chunks.push({
      x: spot.x + (rng() - 0.5) * 6,
      y: spot.y + (rng() - 0.5) * 3,
      vx: outwardBias + (rng() - 0.5) * 38,
      vy: -22 + rng() * 34,
      radius: 2.3 + rng() * 2.7,
    })
  }

  return chunks
}

/**
 * 依單顆按鈕的實際位移速度與加速度（慣性衝擊）自然震落表層積雪：
 * - 速度／加速度越高、雪堆越厚，震落越多；薄雪附著力足夠不會掉。
 * - 往上回彈急停時碎雪會帶微幅向上慣性拋起再墜落；往下急壓時則順勢滑落。
 * - 只作用在該顆按鈕 [tab.left, tab.right] 範圍內，鄰近未移動按鈕不受影響。
 */
export function shakeSnowFromTabMotion(
  island: SnowIsland,
  tab: IslandTabLift,
  kin: TabKinematics,
  dt: number,
  navBounds: NavCollisionBounds,
  rng: () => number = Math.random,
): SnowChunk[] {
  const safeDt = Math.max(0.008, Math.min(0.05, dt))
  const vy = (tab.liftY - kin.prevY) / safeDt
  const ay = (vy - kin.prevVy) / safeDt
  const prevVy = kin.prevVy
  kin.prevY = tab.liftY
  kin.prevVy = vy
  kin.cooldown = Math.max(0, kin.cooldown - safeDt)

  if (kin.cooldown > 0) return []

  const count = island.heights.length
  const startIdx = Math.max(0, Math.floor(tab.left / island.binWidth))
  const endIdx = Math.min(count - 1, Math.ceil(tab.right / island.binWidth))
  if (endIdx < startIdx) return []

  let peakH = 0
  for (let i = startIdx; i <= endIdx; i++) {
    if (island.heights[i] > peakH) peakH = island.heights[i]
  }
  if (peakH < SHAKE_MIN_SNOW_HEIGHT) return []

  // 慣性驅動力：以實際速率為主，加速度只給小幅上限加成（避免起步第一幀 Δv/dt 尖峰暴衝）
  const decelBonus = Math.min(12, Math.max(0, ay) * 0.008)
  const rawImpulse = Math.abs(vy) + decelBonus
  // 附著門檻隨雪厚遞減：5px 雪門檻 42（幾乎不動），滿載 12px 雪門檻 28（hover 1.5px 不易誤觸，3px 按壓／切換自然抖落）
  const thickNorm = Math.min(
    1,
    Math.max(
      0,
      (peakH - SHAKE_MIN_SNOW_HEIGHT) /
        (MAX_SNOW_HEIGHT - SHAKE_MIN_SNOW_HEIGHT),
    ),
  )
  const adhesion = 42 - thickNorm * 14
  const excess = rawImpulse - adhesion
  if (excess <= 0) return []

  kin.cooldown = SHAKE_COOLDOWN_SEC
  const strength = Math.min(1, excess / 34)
  const tabCenterX = (tab.left + tab.right) * 0.5

  const shedSpots: { x: number; y: number; localX: number }[] = []
  let totalRemoved = 0

  for (let i = startIdx; i <= endIdx; i++) {
    const h = island.heights[i]
    if (h <= 2.5) continue
    const x = i * island.binWidth
    // 溫和削落表層：滿載按鈕按一次大約只抖掉 6%～12% 表雪，不會整片清光
    const shedRatio = strength * (0.04 + 0.1 * (h / MAX_SNOW_HEIGHT))
    const removed = h * shedRatio
    if (removed <= 0.05) continue
    island.heights[i] = Math.max(0, h - removed)
    totalRemoved += removed
    shedSpots.push({
      x: navBounds.left + island.left + x,
      y:
        navBounds.top +
        island.baseY[i] +
        cornerDropAt(x, island.width) -
        h * 0.85,
      localX: x,
    })
  }

  if (shedSpots.length === 0 || totalRemoved <= 0.25) return []

  // 震落表雪同時釋放部分超載重量，並維持輪廓柔和
  island.overload = Math.max(0, island.overload - totalRemoved * 0.12)
  relaxIslandHeights(island, 2)

  // 碎塊數量克制自然（1～4 顆），依震動強度與實際抖落量縮放
  const chunkCount = Math.max(
    1,
    Math.min(4, Math.round(1 + strength * 3.2 * Math.min(1, totalRemoved / 10))),
  )
  // 上彈或上彈急停時給碎雪微幅向上的慣性拋起；下壓則順勢滑落
  const upwardPop = vy < -4 || (prevVy < -8 && ay > 0)
  const chunks: SnowChunk[] = []

  for (let c = 0; c < chunkCount; c++) {
    const spot = shedSpots[Math.floor(rng() * shedSpots.length)]
    const dir =
      spot.localX === tabCenterX
        ? rng() < 0.5
          ? -1
          : 1
        : Math.sign(spot.localX - tabCenterX)
    const spreadVx = 10 + strength * 20
    chunks.push({
      x: spot.x + (rng() - 0.5) * 5,
      y: spot.y + (rng() - 0.5) * 2,
      vx: dir * (5 + rng() * spreadVx) + (rng() - 0.5) * 12,
      vy: upwardPop
        ? -20 - strength * 26 + rng() * 14
        : -4 + rng() * (14 + strength * 12),
      radius: 1.6 + rng() * (1.1 + strength * 1.2),
    })
  }

  return chunks
}

/** 推進雪崩與震落碎雪塊的重力墜落（順風微偏），飄出螢幕底部即移除。 */
export function stepChunks(
  chunks: SnowChunk[],
  dt: number,
  viewportHeight: number,
  windSpeed = 0,
): void {
  const dragAlpha = Math.min(1, dt * 1.4)
  for (let i = chunks.length - 1; i >= 0; i--) {
    const chunk = chunks[i]
    chunk.vy += CHUNK_GRAVITY * dt
    if (windSpeed !== 0) {
      // 碎雪塊較重，只受部分風勢牽引略微斜飄
      chunk.vx += (windSpeed * 0.42 - chunk.vx) * dragAlpha
    }
    chunk.x += chunk.vx * dt
    chunk.y += chunk.vy * dt
    if (chunk.y - chunk.radius > viewportHeight + 16) {
      chunks.splice(i, 1)
    }
  }
}

function relaxPair(island: SnowIsland, from: number, to: number): void {
  const diff = island.heights[from] - island.heights[to]
  if (diff <= MAX_SLOPE_PER_BIN) return
  const transfer = (diff - MAX_SLOPE_PER_BIN) * 0.45
  island.heights[from] -= transfer
  const cap = maxSnowHeightAt(
    to * island.binWidth,
    island.width,
    island.maxHeight,
    island.leftRadius,
    island.rightRadius,
  )
  // 超出邊緣上限的雪視同從浮島邊緣滑落
  island.heights[to] = Math.min(cap, island.heights[to] + transfer)
}

/** 即時同步浮島各分頁按鈕目前的實際 CSS translateY，回傳是否有位移動化。 */
export function syncIslandLiveLifts(
  island: SnowIsland,
  tabs: IslandTabLift[],
): boolean {
  const count = island.baseY.length
  let moved = false
  for (let i = 0; i < count; i++) {
    const x = i * island.binWidth
    let lift = 0
    for (let t = 0; t < tabs.length; t++) {
      const tab = tabs[t]
      if (x >= tab.left - 1 && x <= tab.right + 1) {
        lift = tab.liftY
        break
      }
    }
    island.targetBaseY[i] = lift
    if (Math.abs(island.baseY[i] - lift) > 0.01) {
      island.baseY[i] = lift
      moved = true
    }
  }
  return moved
}

/** 平滑更新浮島分頁切換時的 -3px 抬升位移，回傳是否仍在動畫中。 */
export function updateIslandBaseY(island: SnowIsland, dt: number): boolean {
  const alpha = 1 - Math.exp(-16 * dt)
  let moved = false
  for (let i = 0; i < island.baseY.length; i++) {
    const diff = island.targetBaseY[i] - island.baseY[i]
    if (Math.abs(diff) < 0.02) {
      if (island.baseY[i] !== island.targetBaseY[i]) {
        island.baseY[i] = island.targetBaseY[i]
        moved = true
      }
    } else {
      island.baseY[i] += diff * alpha
      moved = true
    }
  }
  return moved
}

/** 依視窗寬度與雪量設定決定雪花數量（暴雪上限 120 顆，純 2D 幾何仍維持流暢）。 */
export function targetFlakeCount(
  viewportWidth: number,
  amount: SnowAmount = 'default',
): number {
  const base = Math.min(38, Math.max(22, Math.round(viewportWidth / 24)))
  const scaled = Math.round(base * SNOW_AMOUNT_SCALES[amount])
  return Math.min(120, Math.max(10, scaled))
}

/** 產生單顆自邊緣進入的雪花（依水平風速與下落速度比例動態分配左側與上緣入雪，高風速也不會左空右密）。 */
export function spawnEdgeFlake(
  viewportWidth: number,
  viewportHeight: number,
  windSpeed = 0,
  rng: () => number = Math.random,
): Snowflake {
  if (windSpeed > 12) {
    const sideFlux = windSpeed * viewportHeight
    const topFlux = 55 * viewportWidth
    const sideRatio = Math.min(0.82, sideFlux / (sideFlux + topFlux))
    if (rng() < sideRatio) {
      const flake = spawnFlake(viewportWidth, rng() * viewportHeight * 0.92, rng)
      flake.x = -14 - rng() * 16
      return flake
    }
  }
  return spawnFlake(viewportWidth, -14 - rng() * 44, rng)
}

/** 將即時風速參數平滑過渡至目標風勢檔位，切換設定時風會自然起風或轉弱。 */
export function easeWindProfile(
  current: WindProfile,
  target: WindProfile,
  dt: number,
): void {
  const alpha = 1 - Math.exp(-3.5 * dt)
  current.wind += (target.wind - current.wind) * alpha
  current.vyScale += (target.vyScale - current.vyScale) * alpha
  current.swayScale += (target.swayScale - current.swayScale) * alpha
  current.spinScale += (target.spinScale - current.spinScale) * alpha
}

function spawnFlake(
  viewportWidth: number,
  y: number,
  rng: () => number = Math.random,
): Snowflake {
  const isCrystal = rng() < 0.38
  const radius = isCrystal ? 4.8 + rng() * 2.7 : 2.3 + rng() * 2.0
  // 較大的雪花下落略快，在純平面裡帶出輕微遠近層次
  const sizeFactor = isCrystal ? (radius - 4.8) / 2.7 : (radius - 2.3) / 2.0
  return {
    x: rng() * viewportWidth,
    y,
    kind: isCrystal ? 'crystal' : 'dot',
    radius,
    vy: 28 + sizeFactor * 22 + rng() * 8,
    swayAmp: 8 + rng() * 13,
    swayFreq: 0.55 + rng() * 0.75,
    swayPhase: rng() * Math.PI * 2,
    angle: rng() * Math.PI * 2,
    spin: (rng() < 0.5 ? -1 : 1) * (0.35 + rng() * 0.55),
  }
}

/** 初始化畫面上的雪花群（均勻分布在畫面上半至中段，進入頁面即見柔和飄雪）。 */
export function createFlakes(
  viewportWidth: number,
  viewportHeight: number,
  amount: SnowAmount = 'default',
  rng: () => number = Math.random,
): Snowflake[] {
  const count = targetFlakeCount(viewportWidth, amount)
  const flakes: Snowflake[] = []
  for (let i = 0; i < count; i++) {
    const initialY = -20 + rng() * (viewportHeight * 0.78)
    flakes.push(spawnFlake(viewportWidth, initialY, rng))
  }
  return flakes
}

/**
 * 嘗試讓單顆雪花與一組接雪表面碰撞並堆積；命中時回傳是否產生積雪變化。
 */
function collideFlakeWithTarget(
  flake: Snowflake,
  prevY: number,
  target: SnowCollisionTarget,
  chunks: SnowChunk[] | undefined,
  rng: () => number,
): { landed: boolean; changed: boolean } {
  const { bounds, islands } = target
  if (
    flake.y + flake.radius < bounds.top - MAX_SNOW_HEIGHT - 6 ||
    prevY > bounds.top + 48
  ) {
    return { landed: false, changed: false }
  }

  for (let j = 0; j < islands.length; j++) {
    const island = islands[j]
    const localX = flake.x - (bounds.left + island.left)
    const leftInset = Math.min(ISLAND_EDGE_INSET, island.leftRadius * 0.5)
    const rightInset = Math.min(ISLAND_EDGE_INSET, island.rightRadius * 0.5)
    if (localX < leftInset || localX > island.width - rightInset) {
      continue
    }
    const surfaceY =
      bounds.top +
      sampleBaseY(island, localX) +
      surfaceDropAt(island, localX) -
      sampleHeight(island, localX)
    // 只接住由上方落下的雪花，已經飄進縫隙下方側邊的不回吸
    if (prevY <= surfaceY + 5 && flake.y + flake.radius * 0.4 >= surfaceY) {
      let changed = false
      const amount =
        flake.kind === 'crystal' ? flake.radius * 0.34 : flake.radius * 0.45
      if (depositSnow(island, localX, amount)) {
        changed = true
      }
      if (chunks) {
        const spawned = triggerAvalancheIfOverloaded(
          island,
          localX,
          bounds,
          rng,
        )
        if (spawned.length > 0) {
          changed = true
          chunks.push(...spawned)
          if (chunks.length > MAX_ACTIVE_CHUNKS) {
            chunks.splice(0, chunks.length - MAX_ACTIVE_CHUNKS)
          }
        }
      }
      return { landed: true, changed }
    }
  }

  return { landed: false, changed: false }
}

/**
 * 推進一幀飄雪與三浮島（及可選額外接雪面，例如首頁 Logo）的碰撞堆積。
 * 回傳導覽列浮島是否有積雪高度變化；額外接雪面的變化透過 onExtraChanged 通知。
 */
export function stepFlakes(
  flakes: Snowflake[],
  dt: number,
  elapsed: number,
  viewportWidth: number,
  viewportHeight: number,
  navBounds: NavCollisionBounds | null,
  islands: SnowIsland[],
  canAccumulate: boolean,
  chunks?: SnowChunk[],
  rng: () => number = Math.random,
  windProfile: WindProfile = SNOW_WIND_PROFILES.still,
  desiredCount?: number,
  extraTargets?: SnowCollisionTarget[],
  onExtraChanged?: (targetIndex: number) => void,
): boolean {
  let snowChanged = false
  // 陣風呼吸感：風越強時自然帶出明顯陣風起伏（暴風可達約 ±24%）
  const gust =
    windProfile.wind > 10
      ? (Math.sin(elapsed * 0.7) * 0.16 + Math.sin(elapsed * 1.65) * 0.09) *
        windProfile.wind
      : 0
  const effectiveWind = windProfile.wind + gust
  const navTarget: SnowCollisionTarget | null =
    canAccumulate && navBounds !== null ? { bounds: navBounds, islands } : null

  for (let i = flakes.length - 1; i >= 0; i--) {
    const flake = flakes[i]
    const prevY = flake.y
    // 較大雪花（近景）受風視覺位移略快，保留自然遠近層次
    const depthScale = flake.kind === 'crystal' ? 1.08 : 0.9

    flake.x +=
      (Math.sin(elapsed * flake.swayFreq + flake.swayPhase) *
        flake.swayAmp *
        windProfile.swayScale +
        effectiveWind * depthScale) *
      dt
    flake.y += flake.vy * windProfile.vyScale * dt
    if (flake.kind === 'crystal') {
      flake.angle += flake.spin * windProfile.spinScale * dt
    }

    // 水平輕微超出視窗時從另一側無縫接回（斜風下畫面左右邊緣仍均勻）
    if (flake.x > viewportWidth + 18) flake.x = -16
    else if (flake.x < -18) flake.x = viewportWidth + 16

    let landed = false

    // 1. 先檢查額外接雪面（例如首頁上方 Logo），沒撞到再繼續飄往下方導覽列
    if (extraTargets) {
      for (let t = 0; t < extraTargets.length; t++) {
        const res = collideFlakeWithTarget(
          flake,
          prevY,
          extraTargets[t],
          chunks,
          rng,
        )
        if (res.landed) {
          landed = true
          if (res.changed) onExtraChanged?.(t)
          break
        }
      }
    }

    // 2. 檢查是否落到導覽列三座浮島之一的上緣
    if (!landed && navTarget) {
      const res = collideFlakeWithTarget(flake, prevY, navTarget, chunks, rng)
      if (res.landed) {
        landed = true
        if (res.changed) snowChanged = true
      }
    }

    if (landed || flake.y - flake.radius > viewportHeight + 14) {
      // 調小雪量時讓多餘雪花自然落地／飄出後再退場，不憑空消失
      if (desiredCount !== undefined && flakes.length > desiredCount) {
        flakes.splice(i, 1)
      } else {
        flakes[i] = spawnEdgeFlake(
          viewportWidth,
          viewportHeight,
          effectiveWind,
          rng,
        )
      }
    }
  }

  return snowChanged
}
