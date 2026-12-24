import React, { useCallback, useEffect, useRef } from 'react'
import { useResolvedTheme } from '@/utils/theme'
import {
  FIREWORK_THEME_PALETTES,
  resolveFireworkPalette,
  type FireworkPaletteColors,
} from '@/components/NewYear/fireworkThemes'
import {
  INTENSITY_PROFILES,
  SIZE_PROFILES,
  pickColorPair,
  stepAndRenderFireworks,
  type Burst,
  type Rocket,
} from '@/components/NewYear/fireworkEngine'
import type {
  FireworkIntensity,
  FireworkSize,
  FireworkStyle,
  FireworkTheme,
} from '@/types/settings'

export interface FireworkPreviewStageProps {
  open: boolean
  size: FireworkSize
  intensity: FireworkIntensity
  colorTheme: FireworkTheme
  style: FireworkStyle
}

// 縮圖舞台的基礎縮放倍率，讓迷你～滿屏在 124px 高的視窗內都能清楚呈現差異
const STAGE_BASE_SCALE = 0.56

/**
 * 置頂即時煙火預覽舞台：
 * 共用與首頁完全相同的 Canvas 煙火引擎，即時示範規模、施放量、配色與造型。
 */
function FireworkPreviewStage({
  open,
  size,
  intensity,
  colorTheme,
  style,
}: FireworkPreviewStageProps): React.ReactElement {
  const resolvedTheme = useResolvedTheme()
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const paletteRef = useRef<FireworkPaletteColors>(
    FIREWORK_THEME_PALETTES.champagne.light,
  )
  const rocketsRef = useRef<Rocket[]>([])
  const burstsRef = useRef<Burst[]>([])
  const rafIdRef = useRef<number | null>(null)
  const lastFrameRef = useRef<number>(0)
  const openRef = useRef<boolean>(open)
  const sizeRef = useRef<FireworkSize>(size)
  const styleRef = useRef<FireworkStyle>(style)

  useEffect(() => {
    openRef.current = open
    sizeRef.current = size
    styleRef.current = style
    paletteRef.current = resolveFireworkPalette(colorTheme, resolvedTheme)
  }, [open, size, style, colorTheme, resolvedTheme])

  const syncCanvas = useCallback((): { width: number; height: number } => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return { width: 0, height: 0 }
    const rect = wrap.getBoundingClientRect()
    const width = Math.max(1, Math.round(rect.width))
    const height = Math.max(1, Math.round(rect.height))
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const targetW = Math.round(width * dpr)
    const targetH = Math.round(height * dpr)
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW
      canvas.height = targetH
    }
    return { width, height }
  }, [])

  const startLoop = useCallback(() => {
    if (rafIdRef.current !== null) return
    lastFrameRef.current = performance.now()

    const tick = (now: number): void => {
      const dt = Math.min(
        0.05,
        Math.max(0.001, (now - lastFrameRef.current) / 1000),
      )
      lastFrameRef.current = now

      const canvas = canvasRef.current
      if (!canvas || !openRef.current) {
        rafIdRef.current = null
        return
      }
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        rafIdRef.current = null
        return
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr)

      const next = stepAndRenderFireworks(
        ctx,
        rocketsRef.current,
        burstsRef.current,
        dt,
      )
      rocketsRef.current = next.rockets
      burstsRef.current = next.bursts

      if (rocketsRef.current.length > 0 || burstsRef.current.length > 0) {
        rafIdRef.current = window.requestAnimationFrame(tick)
      } else {
        rafIdRef.current = null
      }
    }

    rafIdRef.current = window.requestAnimationFrame(tick)
  }, [])

  const spawnInStage = useCallback(
    (targetX?: number, targetY?: number) => {
      if (!openRef.current) return
      const { width, height } = syncCanvas()
      if (width <= 1 || height <= 1) return

      const sizeProfile = SIZE_PROFILES[sizeRef.current]
      const [primary, secondary] = pickColorPair(paletteRef.current)
      const tx =
        targetX ?? width * (0.2 + Math.random() * 0.6)
      const ty =
        targetY ?? height * (0.28 + Math.random() * 0.34)
      const sx = tx + (Math.random() - 0.5) * 24
      const sy = height + 6

      rocketsRef.current.push({
        startX: sx,
        startY: sy,
        targetX: tx,
        targetY: ty,
        elapsed: 0,
        duration: 0.24 + Math.random() * 0.08,
        primary,
        secondary,
        scale: STAGE_BASE_SCALE * sizeProfile.scale,
        density: sizeProfile.density,
        style: styleRef.current,
      })
      if (rocketsRef.current.length > 12) {
        rocketsRef.current.shift()
      }
      startLoop()
    },
    [startLoop, syncCanvas],
  )

  // 開啟彈窗或調整任一參數時：立即示範一輪並依施放量節奏持續施放
  useEffect(() => {
    if (!open) {
      rocketsRef.current = []
      burstsRef.current = []
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
      return
    }

    paletteRef.current = resolveFireworkPalette(colorTheme, resolvedTheme)
    syncCanvas()

    let cancelled = false
    const subTimers: number[] = []
    let loopTimer: number | null = null

    const launchVolley = (): void => {
      if (cancelled || document.hidden) return
      const profile = INTENSITY_PROFILES[intensity]
      const [minClick, maxClick] = profile.clickCount
      const count =
        minClick + Math.floor(Math.random() * (maxClick - minClick + 1))

      for (let i = 0; i < count; i++) {
        if (i === 0) {
          spawnInStage()
        } else {
          subTimers.push(
            window.setTimeout(() => {
              if (!cancelled && !document.hidden) spawnInStage()
            }, i * 110),
          )
        }
      }
      if (count === 1 && Math.random() < profile.pairChance) {
        subTimers.push(
          window.setTimeout(() => {
            if (!cancelled && !document.hidden) spawnInStage()
          }, 220),
        )
      }
    }

    const scheduleNext = (delayMs: number): void => {
      loopTimer = window.setTimeout(() => {
        if (cancelled) return
        launchVolley()
        const [minMs, maxMs] = INTENSITY_PROFILES[intensity].autoIntervalMs
        scheduleNext(minMs + Math.random() * (maxMs - minMs))
      }, delayMs)
    }

    // 切換參數後立即施放示範
    scheduleNext(80)

    const onResize = (): void => {
      syncCanvas()
    }
    window.addEventListener('resize', onResize)

    return () => {
      cancelled = true
      if (loopTimer !== null) window.clearTimeout(loopTimer)
      subTimers.forEach((id) => window.clearTimeout(id))
      window.removeEventListener('resize', onResize)
    }
  }, [open, size, intensity, colorTheme, style, resolvedTheme, spawnInStage, syncCanvas])

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>): void => {
    const rect = wrapRef.current?.getBoundingClientRect()
    if (!rect) return
    spawnInStage(e.clientX - rect.left, e.clientY - rect.top)
  }

  return (
    <div className="holiday-firework-stage-wrap">
      <div
        ref={wrapRef}
        className="holiday-firework-stage"
        onClick={handleStageClick}
        aria-hidden="true"
      >
        <canvas ref={canvasRef} className="holiday-firework-stage-canvas" />
      </div>
    </div>
  )
}

export default FireworkPreviewStage
