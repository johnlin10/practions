import React, { useEffect, useRef } from 'react'
import { useSettingsStore } from '@/data/settingsStore'
import { isChristmasSnowActive, useReducedMotion } from '@/utils/snow'
import {
  syncSnowIslands,
  type IslandLayout,
  type NavCollisionBounds,
} from './snowPhysics'
import {
  getPersistedSurfaceIslands,
  registerSnowSurface,
  setPersistedSurfaceIslands,
  unregisterSnowSurface,
  type ExtraSnowSurface,
} from './snowSurfaces'

const SURFACE_ID = 'home-logo'
// 須與 ChristmasSnow.scss .christmas-snow-logo-cap 的 left / top / height 對應
const LOGO_PAD_X = 6
const LOGO_PAD_TOP = 18
const LOGO_CAP_HEIGHT = 36
const LOGO_MAX_DRAPE = 2.6

/**
 * 依 Practions Logo（viewBox 1024×1024）的真實幾何切出兩段獨立接雪上緣：
 * - 左側主體：0～674（左上大圓角、右側缺口直邊）
 * - 中間縫隙：674～784（讓雪花直接穿過）
 * - 右上方塊：784～1024（左側缺口直邊、右上大圓角）
 */
function buildLogoLayouts(width: number): IslandLayout[] {
  const s = width / 1024
  return [
    {
      left: 0,
      width: 674 * s,
      tabs: [],
      leftRadius: 256 * s,
      rightRadius: 24 * s,
      maxHeight: 9,
    },
    {
      left: 784 * s,
      width: 240 * s,
      tabs: [],
      leftRadius: 24 * s,
      rightRadius: 228 * s,
      maxHeight: 6.5,
    },
  ]
}

export interface LogoSnowCapProps {
  wrapRef: React.RefObject<HTMLDivElement>
}

/**
 * 首頁 Logo 上緣的積雪畫布：直接掛在 Logo 容器內，捲動與轉場完全零延遲，
 * 透過 snowSurfaces 註冊表共用 ChristmasSnow 的單一動畫迴圈。
 */
function LogoSnowCap({ wrapRef }: LogoSnowCapProps): React.ReactElement | null {
  const settings = useSettingsStore()
  const reducedMotion = useReducedMotion()
  const active = isChristmasSnowActive(settings.christmasSnow, reducedMotion)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!active) return
    const wrapEl = wrapRef.current
    const canvas = canvasRef.current
    if (!wrapEl || !canvas) return

    let cachedBounds: NavCollisionBounds | null = null
    let rectDirty = true

    const measureRect = (): NavCollisionBounds | null => {
      const rect = wrapEl.getBoundingClientRect()
      if (
        rect.width <= 0 ||
        rect.bottom <= 0 ||
        rect.top >= window.innerHeight ||
        rect.top < -24
      ) {
        return null
      }
      return { left: rect.left, top: rect.top }
    }

    const surface: ExtraSnowSurface = {
      id: SURFACE_ID,
      getBounds: () => {
        if (rectDirty) {
          rectDirty = false
          cachedBounds = measureRect()
        }
        return cachedBounds
      },
      islands: getPersistedSurfaceIslands(SURFACE_ID),
      canvas,
      width: 0,
      height: LOGO_CAP_HEIGHT,
      padX: LOGO_PAD_X,
      padTop: LOGO_PAD_TOP,
      maxDrape: LOGO_MAX_DRAPE,
      dirty: true,
    }

    const syncSize = (): void => {
      const rect = wrapEl.getBoundingClientRect()
      if (rect.width <= 0) return
      const layouts = buildLogoLayouts(rect.width)
      surface.islands = syncSnowIslands(surface.islands, layouts)
      setPersistedSurfaceIslands(SURFACE_ID, surface.islands)

      const capCssW = Math.ceil(rect.width + LOGO_PAD_X * 2)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const targetW = Math.round(capCssW * dpr)
      const targetH = Math.round(LOGO_CAP_HEIGHT * dpr)
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW
        canvas.height = targetH
      }
      surface.width = capCssW
      surface.dirty = true
      rectDirty = true
    }

    const markRectDirty = (): void => {
      rectDirty = true
    }

    syncSize()
    registerSnowSurface(surface)

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(syncSize)
        : null
    resizeObserver?.observe(wrapEl)
    window.addEventListener('scroll', markRectDirty, { passive: true })
    window.addEventListener('resize', syncSize)

    return () => {
      unregisterSnowSurface(SURFACE_ID)
      resizeObserver?.disconnect()
      window.removeEventListener('scroll', markRectDirty)
      window.removeEventListener('resize', syncSize)
    }
  }, [active, wrapRef])

  if (!active) return null

  return (
    <canvas
      ref={canvasRef}
      className="christmas-snow-logo-cap"
      aria-hidden="true"
    />
  )
}

export default LogoSnowCap
