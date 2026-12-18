/**
 * 額外接雪表面註冊表與共用純平面積雪繪製
 *
 * 讓首頁 Logo 等頁面元素可直接接入 ChristmasSnow 的單一動畫迴圈，
 * 不多開 requestAnimationFrame，積雪畫布貼在元素自身容器內跟著捲動零延遲。
 */
import {
  surfaceDropAtBin,
  type NavCollisionBounds,
  type SnowIsland,
} from './snowPhysics'

export interface SnowColors {
  fill: string
  stroke: string
  hasStroke: boolean
}

export interface ExtraSnowSurface {
  id: string
  /** 回傳目前視窗內頂部與左側座標；不在畫面內時回傳 null 跳過碰撞。 */
  getBounds: () => NavCollisionBounds | null
  islands: SnowIsland[]
  canvas: HTMLCanvasElement | null
  width: number
  height: number
  padX: number
  padTop: number
  maxDrape: number
  dirty: boolean
}

const surfaces = new Map<string, ExtraSnowSurface>()
const persistedSurfaceIslands = new Map<string, SnowIsland[]>()

export interface SnowBurstRequest {
  x: number
  y: number
}

const pendingBursts: SnowBurstRequest[] = []

/** 觸發一次小撮星芒與碎雪噴發（例如點擊首頁 Logo）；若附帶 surfaceId 會順便輕微震落該表面積雪。 */
export function emitSnowBurst(
  x: number,
  y: number,
  surfaceId?: string,
): void {
  pendingBursts.push({ x, y })
  if (surfaceId) {
    const surface = surfaces.get(surfaceId)
    if (surface) {
      let changed = false
      for (let i = 0; i < surface.islands.length; i++) {
        const heights = surface.islands[i].heights
        for (let k = 0; k < heights.length; k++) {
          if (heights[k] > 0.3) {
            heights[k] *= 0.72
            changed = true
          }
        }
        surface.islands[i].overload *= 0.5
      }
      if (changed) surface.dirty = true
    }
  }
}

export function drainSnowBursts(): SnowBurstRequest[] {
  if (pendingBursts.length === 0) return []
  return pendingBursts.splice(0, pendingBursts.length)
}

export function registerSnowSurface(surface: ExtraSnowSurface): void {
  surfaces.set(surface.id, surface)
}

export function unregisterSnowSurface(id: string): void {
  surfaces.delete(id)
}

export function getSnowSurfaces(): ExtraSnowSurface[] {
  return [...surfaces.values()]
}

export function getPersistedSurfaceIslands(id: string): SnowIsland[] {
  return persistedSurfaceIslands.get(id) ?? []
}

export function setPersistedSurfaceIslands(
  id: string,
  islands: SnowIsland[],
): void {
  persistedSurfaceIslands.set(id, islands)
}

export function markAllSnowSurfacesDirty(): void {
  surfaces.forEach((surface) => {
    surface.dirty = true
  })
}

export function clearAllExtraSnowSurfaces(): void {
  persistedSurfaceIslands.clear()
  surfaces.forEach((surface) => {
    for (let i = 0; i < surface.islands.length; i++) {
      surface.islands[i].heights.fill(0)
      surface.islands[i].overload = 0
    }
    surface.dirty = true
  })
}

/** 將一組接雪區段的高度場畫成平滑的純平面雪丘，自然貼合左右圓角與位移。 */
export function drawIslandCaps(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  padX: number,
  padTop: number,
  maxDrape: number,
  islands: SnowIsland[],
  colors: SnowColors,
): void {
  ctx.clearRect(0, 0, width, height)

  for (let idx = 0; idx < islands.length; idx++) {
    const island = islands[idx]
    const n = island.heights.length
    const ox = padX + island.left

    let i = 0
    while (i < n) {
      while (i < n && island.heights[i] <= 0.25) i++
      if (i >= n) break
      const segStart = i
      while (i < n && island.heights[i] > 0.25) i++
      const segEnd = i - 1

      // 兩端各向外多取一格（高度近 0），讓雪丘邊緣柔順貼回上緣
      const pStart = Math.max(0, segStart - 1)
      const pEnd = Math.min(n - 1, segEnd + 1)
      if (pEnd - pStart < 1) continue

      const pts: { x: number; topY: number; botY: number }[] = []
      for (let k = pStart; k <= pEnd; k++) {
        const localX = k * island.binWidth
        const h = island.heights[k]
        const surface = padTop + island.baseY[k] + surfaceDropAtBin(island, k)
        // 積雪微微垂覆在字形／外框上緣；精準字形輪廓額外貼入 0.7px 消除細微反鋸齒白縫
        const edgeSeal = island.contourY ? 0.7 : 0
        const drape =
          h > 0.05 ? Math.min(maxDrape, h * 0.36 + edgeSeal) : edgeSeal
        pts.push({
          x: ox + localX,
          topY: surface - h + edgeSeal * 0.5,
          botY: surface + drape,
        })
      }

      const last = pts.length - 1
      ctx.beginPath()
      ctx.moveTo(pts[0].x, pts[0].botY)

      // 上緣曲線：二次貝茲中點平滑
      for (let p = 0; p < last; p++) {
        const curr = pts[p]
        const next = pts[p + 1]
        const midX = (curr.x + next.x) * 0.5
        const midY = (curr.topY + next.topY) * 0.5
        ctx.quadraticCurveTo(curr.x, curr.topY, midX, midY)
      }
      ctx.quadraticCurveTo(
        pts[last].x,
        pts[last].topY,
        pts[last].x,
        pts[last].botY,
      )

      // 下緣貼合曲線：反向二次貝茲平滑回到起點
      for (let p = last; p > 0; p--) {
        const curr = pts[p]
        const prev = pts[p - 1]
        const midX = (curr.x + prev.x) * 0.5
        const midY = (curr.botY + prev.botY) * 0.5
        ctx.quadraticCurveTo(curr.x, curr.botY, midX, midY)
      }
      ctx.quadraticCurveTo(pts[0].x, pts[0].botY, pts[0].x, pts[0].botY)
      ctx.closePath()

      ctx.fillStyle = colors.fill
      ctx.fill()

      if (colors.hasStroke) {
        ctx.strokeStyle = colors.stroke
        ctx.lineWidth = 1.5
        ctx.lineJoin = 'round'
        ctx.lineCap = 'round'
        ctx.stroke()
      }
    }
  }
}
