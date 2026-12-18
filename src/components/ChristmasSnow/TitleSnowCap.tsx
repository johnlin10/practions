import React, { useEffect, useRef } from 'react'
import { useSettingsStore } from '@/data/settingsStore'
import { isChristmasSnowActive, useReducedMotion } from '@/utils/snow'
import {
  WORDMARK_LETTERS,
  WORDMARK_VIEWBOX_WIDTH,
} from '@/components/Logo/wordmarkData'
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

const SURFACE_ID = 'home-title'
// 須與 ChristmasSnow.scss .christmas-snow-title-cap 的 left / top 對應
const TITLE_PAD_X = 6
const TITLE_PAD_TOP = 14
const TITLE_MAX_DRAPE = 2.6

/**
 * 直接依 Wordmark SVG 的精準字形上緣輪廓建立 9 個字母的接雪區段，
 * 跨系統與字體大小設定都與畫面上的向量字形像素級貼合，完全零誤差。
 */
function buildWordmarkLayouts(renderedWidth: number): IslandLayout[] {
  const scale = renderedWidth / WORDMARK_VIEWBOX_WIDTH
  return WORDMARK_LETTERS.map((letter) => {
    const width = letter.width * scale
    const maxHeight = Math.max(3.6, Math.min(6.2, width * 0.32))
    return {
      left: letter.left * scale,
      width,
      tabs: [],
      leftRadius: 2,
      rightRadius: 2,
      maxHeight,
      contour: letter.contour.map((y) => y * scale),
    }
  })
}

export interface TitleSnowCapProps {
  headingRef: React.RefObject<HTMLHeadingElement>
}

/**
 * 首頁「Practions」SVG 標題字的逐字積雪畫布：
 * 直接使用與 Wordmark 相同的向量上緣輪廓，貼合每個字母的真實曲線，捲動與轉場完全跟隨。
 */
function TitleSnowCap({
  headingRef,
}: TitleSnowCapProps): React.ReactElement | null {
  const settings = useSettingsStore()
  const reducedMotion = useReducedMotion()
  const active = isChristmasSnowActive(settings.christmasSnow, reducedMotion)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!active) return
    const headingEl = headingRef.current
    const canvas = canvasRef.current
    if (!headingEl || !canvas) return

    let cachedBounds: NavCollisionBounds | null = null
    let rectDirty = true

    const measureRect = (): NavCollisionBounds | null => {
      const rect = headingEl.getBoundingClientRect()
      if (
        rect.width <= 0 ||
        rect.bottom <= 0 ||
        rect.top >= window.innerHeight ||
        rect.top < -28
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
      height: 0,
      padX: TITLE_PAD_X,
      padTop: TITLE_PAD_TOP,
      maxDrape: TITLE_MAX_DRAPE,
      dirty: true,
    }

    const syncSize = (): void => {
      const rect = headingEl.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return

      const layouts = buildWordmarkLayouts(rect.width)
      surface.islands = syncSnowIslands(surface.islands, layouts)
      setPersistedSurfaceIslands(SURFACE_ID, surface.islands)

      const capCssW = Math.ceil(rect.width + TITLE_PAD_X * 2)
      const capCssH = Math.ceil(rect.height + TITLE_PAD_TOP)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const targetW = Math.round(capCssW * dpr)
      const targetH = Math.round(capCssH * dpr)
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW
        canvas.height = targetH
      }
      surface.width = capCssW
      surface.height = capCssH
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
    resizeObserver?.observe(headingEl)
    window.addEventListener('scroll', markRectDirty, { passive: true })
    window.addEventListener('resize', syncSize)

    return () => {
      unregisterSnowSurface(SURFACE_ID)
      resizeObserver?.disconnect()
      window.removeEventListener('scroll', markRectDirty)
      window.removeEventListener('resize', syncSize)
    }
  }, [active, headingRef, settings.fontSize])

  if (!active) return null

  return (
    <canvas
      ref={canvasRef}
      className="christmas-snow-title-cap"
      aria-hidden="true"
    />
  )
}

export default TitleSnowCap
