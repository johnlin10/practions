import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react'
import { useResolvedTheme } from '@/utils/theme'
import {
  afterSplashRemoved,
  hasSeenNewYearDayBurst,
  markNewYearDayBurstSeen,
  type NewYearPhase,
} from '@/utils/holiday'
import {
  FIREWORK_THEME_PALETTES,
  resolveFireworkPalette,
  type FireworkPaletteColors,
} from './fireworkThemes'
import {
  INTENSITY_PROFILES,
  SIZE_PROFILES,
  pickColorPair,
  stepAndRenderFireworks,
  type Burst,
  type Rocket,
} from './fireworkEngine'
import type {
  FireworkIntensity,
  FireworkSize,
  FireworkStyle,
  FireworkTheme,
} from '@/types/settings'
import './NewYearFireworks.scss'

export interface NewYearFireworksHandle {
  /** 從指定視窗座標向上施放煙火（數量依施放量設定；singleOnly 可強制只放一發用於進場示範） */
  launchFrom: (originX: number, originY: number, singleOnly?: boolean) => void
}

export interface NewYearFireworksProps {
  /** 是否啟用動態煙火（已扣除設定開關與 reduced-motion） */
  active: boolean
  /** 目前跨年階段 */
  phase: NewYearPhase
  /** 目標新年年份（用於記錄 1/1 首次開啟是否已放過） */
  targetYear: number
  /** 是否為網址預覽模式（預覽 day 時不寫入 localStorage） */
  isPreview: boolean
  /** 煙火規模 */
  size: FireworkSize
  /** 施放量（同時影響點擊連發數與自動施放節奏） */
  intensity: FireworkIntensity
  /** 煙火配色主題 */
  colorTheme: FireworkTheme
  /** 煙火造型風格 */
  style: FireworkStyle
  /** 非午夜時段是否持續自動施放 */
  autoLaunch: boolean
  /** 調整面板開啟中：持續施放作為即時預覽 */
  previewing: boolean
}

/**
 * 首頁純平面幾何煙火畫布：
 * - 無粒子時自動停止 rAF 迴圈，零待機耗電
 * - 支援自訂規模、施放量、配色、造型與持續施放
 */
const NewYearFireworks = forwardRef<
  NewYearFireworksHandle,
  NewYearFireworksProps
>(function NewYearFireworks(
  {
    active,
    phase,
    targetYear,
    isPreview,
    size,
    intensity,
    colorTheme,
    style,
    autoLaunch,
    previewing,
  },
  ref,
) {
  const resolvedTheme = useResolvedTheme()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const paletteRef = useRef<FireworkPaletteColors>(
    FIREWORK_THEME_PALETTES.champagne.light,
  )
  const rocketsRef = useRef<Rocket[]>([])
  const burstsRef = useRef<Burst[]>([])
  const rafIdRef = useRef<number | null>(null)
  const lastFrameRef = useRef<number>(0)
  const activeRef = useRef<boolean>(active)
  const sizeRef = useRef<FireworkSize>(size)
  const intensityRef = useRef<FireworkIntensity>(intensity)
  const styleRef = useRef<FireworkStyle>(style)

  activeRef.current = active
  sizeRef.current = size
  intensityRef.current = intensity
  styleRef.current = style

  useEffect(() => {
    paletteRef.current = resolveFireworkPalette(colorTheme, resolvedTheme)
  }, [colorTheme, resolvedTheme])

  const syncCanvasSize = useCallback((): { width: number; height: number } => {
    const canvas = canvasRef.current
    const width = window.innerWidth
    const height = window.innerHeight
    if (!canvas) return { width, height }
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
      if (!canvas || !activeRef.current) {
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

  const launchRocket = useCallback(
    (
      startX: number,
      startY: number,
      targetX: number,
      targetY: number,
      baseScale = 1,
    ) => {
      if (!activeRef.current) return
      syncCanvasSize()
      const sizeProfile = SIZE_PROFILES[sizeRef.current]
      const intensityProfile = INTENSITY_PROFILES[intensityRef.current]
      const [primary, secondary] = pickColorPair(paletteRef.current)
      rocketsRef.current.push({
        startX,
        startY,
        targetX,
        targetY,
        elapsed: 0,
        duration: 0.34 + Math.random() * 0.14,
        primary,
        secondary,
        scale: baseScale * sizeProfile.scale,
        density: sizeProfile.density,
        style: styleRef.current,
      })
      if (rocketsRef.current.length > intensityProfile.maxRockets) {
        rocketsRef.current.shift()
      }
      startLoop()
    },
    [startLoop, syncCanvasSize],
  )

  const launchSkyFirework = useCallback(() => {
    const w = window.innerWidth
    const h = window.innerHeight
    const lane = Math.random()
    let targetX: number
    if (lane < 0.38) {
      targetX = w * (0.12 + Math.random() * 0.24)
    } else if (lane < 0.76) {
      targetX = w * (0.64 + Math.random() * 0.24)
    } else {
      targetX = w * (0.34 + Math.random() * 0.32)
    }
    const targetY =
      lane >= 0.76
        ? h * (0.1 + Math.random() * 0.14)
        : h * (0.14 + Math.random() * 0.24)
    const startX = targetX + (Math.random() - 0.5) * 48
    const startY = Math.min(h * 0.72, targetY + 140 + Math.random() * 90)
    const baseScale = w < 480 ? 0.88 : 1.02
    launchRocket(startX, startY, targetX, targetY, baseScale)
  }, [launchRocket])

  const launchSingleFrom = useCallback(
    (originX: number, originY: number, spreadFactor = 1) => {
      const w = window.innerWidth
      const h = window.innerHeight
      const spreadX = Math.min(200, w * 0.34) * spreadFactor
      const targetX = Math.max(
        48,
        Math.min(w - 48, originX + (Math.random() - 0.5) * spreadX * 2),
      )
      const rise = Math.max(96, Math.min(185, originY - h * 0.13))
      const targetY = Math.max(
        52,
        originY - rise * (0.72 + Math.random() * 0.36),
      )
      const baseScale = w < 480 ? 0.86 : 0.98
      launchRocket(originX, originY, targetX, targetY, baseScale)
    },
    [launchRocket],
  )

  useImperativeHandle(
    ref,
    () => ({
      launchFrom(originX: number, originY: number, singleOnly = false) {
        if (singleOnly) {
          launchSingleFrom(originX, originY, 0.85)
          return
        }
        const [minCount, maxCount] =
          INTENSITY_PROFILES[intensityRef.current].clickCount
        const count =
          minCount + Math.floor(Math.random() * (maxCount - minCount + 1))
        for (let i = 0; i < count; i++) {
          if (i === 0) {
            launchSingleFrom(originX, originY, count > 1 ? 1.15 : 1)
          } else {
            window.setTimeout(() => {
              if (activeRef.current) {
                launchSingleFrom(originX, originY, 1.2)
              }
            }, i * 95)
          }
        }
      },
    }),
    [launchSingleFrom],
  )

  useEffect(() => {
    if (!active) {
      rocketsRef.current = []
      burstsRef.current = []
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
      return
    }
    paletteRef.current = resolveFireworkPalette(colorTheme, resolvedTheme)
    syncCanvasSize()
    const onResize = (): void => {
      syncCanvasSize()
    }
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
    }
  }, [active, colorTheme, resolvedTheme, syncCanvasSize])

  useEffect(() => {
    const shouldAutoRun =
      active && (phase === 'midnight' || autoLaunch || previewing)
    if (!shouldAutoRun) return

    let timeoutId: number | null = null
    let cancelled = false

    const scheduleNext = (delayMs: number): void => {
      timeoutId = window.setTimeout(() => {
        if (cancelled) return
        const profile = INTENSITY_PROFILES[intensityRef.current]
        if (!document.hidden) {
          launchSkyFirework()
          if (Math.random() < profile.pairChance) {
            window.setTimeout(() => {
              if (!cancelled && !document.hidden) launchSkyFirework()
            }, 220)
          }
        }
        const [minMs, maxMs] = profile.autoIntervalMs
        scheduleNext(minMs + Math.random() * (maxMs - minMs))
      }, delayMs)
    }

    const cancelSplashWait = afterSplashRemoved(() => {
      scheduleNext(260)
    }, 120)

    return () => {
      cancelled = true
      cancelSplashWait()
      if (timeoutId !== null) window.clearTimeout(timeoutId)
    }
    // 規模、配色、造型列入相依：調整後重新排程，馬上放一發新設定的煙火
  }, [
    active,
    phase,
    autoLaunch,
    previewing,
    size,
    intensity,
    colorTheme,
    style,
    launchSkyFirework,
  ])

  useEffect(() => {
    if (!active || phase !== 'day' || autoLaunch) return
    if (!isPreview) {
      const now = new Date()
      if (now.getMonth() !== 0 || now.getDate() !== 1) return
      if (hasSeenNewYearDayBurst(targetYear)) return
      markNewYearDayBurstSeen(targetYear)
    }

    const timers: number[] = []
    const cancelSplashWait = afterSplashRemoved(() => {
      for (const delay of [0, 420, 920]) {
        timers.push(
          window.setTimeout(() => {
            if (!document.hidden) launchSkyFirework()
          }, delay),
        )
      }
    }, 320)

    return () => {
      cancelSplashWait()
      timers.forEach((id) => window.clearTimeout(id))
    }
  }, [active, phase, targetYear, isPreview, autoLaunch, launchSkyFirework])

  if (!active) return null

  return (
    <canvas
      ref={canvasRef}
      className="newyear-fireworks-canvas"
      aria-hidden="true"
    />
  )
})

export default NewYearFireworks
