import React, { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useSettingsStore } from '@/data/settingsStore'
import { useResolvedTheme } from '@/utils/theme'
import { isChristmasSnowActive, useReducedMotion } from '@/utils/snow'
import {
  MAX_ACTIVE_CHUNKS,
  SNOW_WIND_PROFILES,
  createFlakes,
  easeWindProfile,
  shakeSnowFromTabMotion,
  spawnEdgeFlake,
  stepChunks,
  stepFlakes,
  syncIslandLiveLifts,
  syncSnowIslands,
  targetFlakeCount,
  type IslandLayout,
  type IslandTabLift,
  type NavCollisionBounds,
  type SnowChunk,
  type SnowCollisionTarget,
  type Snowflake,
  type SnowIsland,
  type TabKinematics,
  type WindProfile,
} from './snowPhysics'
import {
  clearAllExtraSnowSurfaces,
  drainSnowBursts,
  drawIslandCaps,
  getSnowSurfaces,
  markAllSnowSurfacesDirty,
  type ExtraSnowSurface,
  type SnowColors,
} from './snowSurfaces'
import type { SnowAmount, SnowWind } from '@/types/settings'
import './ChristmasSnow.scss'

// 積雪層畫布內距（須與 ChristmasSnow.scss 的 left: -6px; top: -24px; height: 44px 對應）
const CAP_PAD_X = 6
const CAP_PAD_TOP = 24
const CAP_HEIGHT = 44
const CAP_MAX_DRAPE = 3.4
// 單一 6 瓣雪花的 3 條直徑角度（0°、60°、120°）
const CRYSTAL_ANGLES = [0, Math.PI / 3, (2 * Math.PI) / 3] as const

interface TrackedTab {
  el: HTMLElement
  left: number
  right: number
}

interface SnowSparkle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  life: number
  maxLife: number
  angle: number
  spin: number
}

// 導覽列按鈕 CSS transition 為 0.35s，互動後持續追蹤 450ms 確保貼齊終點
const LIFT_TRACK_DURATION_MS = 450

// 跨頁面保留本次工作階段的積雪，進出作答頁再回來時積雪不會瞬間歸零；使用者主動關閉設定時清空
let persistedIslands: SnowIsland[] = []

function readSnowColors(): SnowColors {
  const styles = getComputedStyle(document.documentElement)
  const fill = styles.getPropertyValue('--snow-fill').trim() || '#bce8fa'
  const stroke = styles.getPropertyValue('--snow-stroke').trim() || 'transparent'
  const hasStroke =
    stroke !== '' &&
    stroke !== 'transparent' &&
    stroke !== 'none' &&
    stroke !== 'rgba(0, 0, 0, 0)'
  return { fill, stroke, hasStroke }
}

/** 讀取 .navigate 目前 CSS transform 的 translateY，扣掉後即可取得靜止時的頂部位置。 */
function getTranslateY(el: HTMLElement): number {
  const transform = getComputedStyle(el).transform
  if (!transform || transform === 'none') return 0
  if (typeof DOMMatrix !== 'undefined') {
    return new DOMMatrix(transform).m42
  }
  const match = transform.match(/matrix\([^,]+,[^,]+,[^,]+,[^,]+,[^,]+,\s*([^)]+)\)/)
  return match ? Number.parseFloat(match[1]) || 0 : 0
}

/** 量測三座 .nav-group 浮島與內部各分頁按鈕的相對位置與即時抬升狀態。 */
function measureNavIslands(
  navEl: HTMLElement,
  linksEl: HTMLElement,
): {
  bounds: NavCollisionBounds
  width: number
  layouts: IslandLayout[]
  trackedTabs: TrackedTab[][]
} {
  const navRect = navEl.getBoundingClientRect()
  const translateY = getTranslateY(navEl)
  const groups = linksEl.querySelectorAll<HTMLElement>(':scope > .nav-group')
  const layouts: IslandLayout[] = []
  const trackedTabs: TrackedTab[][] = []

  groups.forEach((group) => {
    const groupRect = group.getBoundingClientRect()
    const anchors = group.querySelectorAll<HTMLElement>(':scope > a')
    const tabs: IslandTabLift[] = []
    const groupTracked: TrackedTab[] = []
    anchors.forEach((anchor) => {
      const aRect = anchor.getBoundingClientRect()
      const left = aRect.left - groupRect.left
      const right = aRect.right - groupRect.left
      tabs.push({
        left,
        right,
        liftY: getTranslateY(anchor),
      })
      groupTracked.push({ el: anchor, left, right })
    })
    layouts.push({
      left: groupRect.left - navRect.left,
      width: groupRect.width,
      tabs,
    })
    trackedTabs.push(groupTracked)
  })

  return {
    bounds: {
      left: navRect.left,
      top: navRect.top - translateY,
    },
    width: navRect.width,
    layouts,
    trackedTabs,
  }
}

/** 繪製點擊 Logo 時飄出的純平面四角星芒（隨生命週期平滑縮小消散）。 */
function drawSparkle(
  ctx: CanvasRenderingContext2D,
  sparkle: SnowSparkle,
  colors: SnowColors,
): void {
  const progress = sparkle.life / sparkle.maxLife
  const scale = progress < 0.2 ? progress / 0.2 : 1 - (progress - 0.2) / 0.8
  const r = sparkle.size * Math.max(0, scale)
  if (r <= 0.3) return
  const inner = r * 0.32

  ctx.save()
  ctx.translate(sparkle.x, sparkle.y)
  ctx.rotate(sparkle.angle)
  ctx.beginPath()
  ctx.moveTo(0, -r)
  ctx.lineTo(inner, -inner)
  ctx.lineTo(r, 0)
  ctx.lineTo(inner, inner)
  ctx.lineTo(0, r)
  ctx.lineTo(-inner, inner)
  ctx.lineTo(-r, 0)
  ctx.lineTo(-inner, -inner)
  ctx.closePath()
  ctx.fillStyle = colors.fill
  ctx.fill()
  ctx.restore()
}

/** 繪製雪崩滑落的單顆純平面碎雪塊。 */
function drawChunk(
  ctx: CanvasRenderingContext2D,
  chunk: SnowChunk,
  colors: SnowColors,
): void {
  ctx.beginPath()
  ctx.arc(chunk.x, chunk.y, chunk.radius, 0, Math.PI * 2)
  ctx.fillStyle = colors.fill
  ctx.fill()
  if (colors.hasStroke) {
    ctx.strokeStyle = colors.stroke
    ctx.lineWidth = 1.2
    ctx.stroke()
  }
}

/** 繪製單顆純平面雪花（圓點或圓角六瓣，淺色模式只畫外輪廓不穿線）。 */
function drawFlake(
  ctx: CanvasRenderingContext2D,
  flake: Snowflake,
  colors: SnowColors,
): void {
  if (flake.kind === 'dot') {
    ctx.beginPath()
    ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2)
    ctx.fillStyle = colors.fill
    ctx.fill()
    if (colors.hasStroke) {
      ctx.strokeStyle = colors.stroke
      ctx.lineWidth = 1.2
      ctx.stroke()
    }
    return
  }

  const r = flake.radius
  const spokeWidth = Math.max(2.1, r * 0.42)
  ctx.save()
  ctx.translate(flake.x, flake.y)
  ctx.rotate(flake.angle)
  ctx.lineCap = 'round'

  const strokeSpokes = (): void => {
    ctx.beginPath()
    for (let i = 0; i < CRYSTAL_ANGLES.length; i++) {
      const a = CRYSTAL_ANGLES[i]
      const cos = Math.cos(a) * r
      const sin = Math.sin(a) * r
      ctx.moveTo(-cos, -sin)
      ctx.lineTo(cos, sin)
    }
    ctx.stroke()
  }

  // 淺色模式先畫寬一層的描邊、再疊內層填色，得到乾淨無內部交叉線的純平面外框
  if (colors.hasStroke) {
    ctx.strokeStyle = colors.stroke
    ctx.lineWidth = spokeWidth + 2.4
    strokeSpokes()
  }
  ctx.strokeStyle = colors.fill
  ctx.lineWidth = spokeWidth
  strokeSpokes()
  ctx.restore()
}

export interface ChristmasSnowProps {
  navRef: React.RefObject<HTMLElement>
  linksRef: React.RefObject<HTMLDivElement>
  /** 目前頁面是否屬於有底部導覽列的頁面（作答／詳情頁為 false，整組停用）。 */
  showNavigate: boolean
  /** 導覽列目前是否在畫面內（例如題庫頁往下滑收起時為 false，雪花直接飄出底部）。 */
  visible: boolean
  /** 導覽列內容或選中分頁變動時觸發重新量測浮島與抬升狀態。 */
  layoutKey: string
}

/**
 * 十二月聖誕下雪與三浮島積雪彩蛋
 *
 * - 積雪畫布掛在 BottomNav 內部，自然跟隨導覽列滑動與頁面轉場。
 * - 飄雪畫布透過 Portal 疊於畫面最上方（低於彈窗與導覽暗層），落於浮島空隙與兩側的雪花直接飄出螢幕下緣。
 */
function ChristmasSnow({
  navRef,
  linksRef,
  showNavigate,
  visible,
  layoutKey,
}: ChristmasSnowProps): React.ReactElement | null {
  const settings = useSettingsStore()
  const reducedMotion = useReducedMotion()
  const resolvedTheme = useResolvedTheme()

  const active =
    showNavigate && isChristmasSnowActive(settings.christmasSnow, reducedMotion)

  const fallCanvasRef = useRef<HTMLCanvasElement>(null)
  const capsCanvasRef = useRef<HTMLCanvasElement>(null)
  const visibleRef = useRef<boolean>(visible)

  useEffect(() => {
    visibleRef.current = visible
  }, [visible])

  const colorsRef = useRef<SnowColors>({
    fill: '#bce8fa',
    stroke: 'transparent',
    hasStroke: false,
  })
  const navBoundsRef = useRef<NavCollisionBounds | null>(null)
  const capSizeRef = useRef<{ width: number; height: number }>({
    width: 0,
    height: CAP_HEIGHT,
  })
  const islandsRef = useRef<SnowIsland[]>(persistedIslands)
  const trackedTabsRef = useRef<TrackedTab[][]>([])
  const tabKinematicsRef = useRef<WeakMap<HTMLElement, TabKinematics>>(
    new WeakMap(),
  )
  const trackLiftsUntilRef = useRef<number>(0)
  const pointerDownOnNavRef = useRef<boolean>(false)
  const capsDirtyRef = useRef<boolean>(true)
  const flakesRef = useRef<Snowflake[]>([])
  const chunksRef = useRef<SnowChunk[]>([])
  const sparklesRef = useRef<SnowSparkle[]>([])
  const snowAmountRef = useRef<SnowAmount>(settings.snowAmount)
  const snowWindRef = useRef<SnowWind>(settings.snowWind)
  const currentWindRef = useRef<WindProfile>({
    ...SNOW_WIND_PROFILES[settings.snowWind],
  })

  useEffect(() => {
    snowAmountRef.current = settings.snowAmount
  }, [settings.snowAmount])

  useEffect(() => {
    snowWindRef.current = settings.snowWind
  }, [settings.snowWind])

  // 使用者在設定關閉下雪時清空累積的積雪，重新打開能再次欣賞慢慢堆起來
  useEffect(() => {
    if (!settings.christmasSnow) {
      persistedIslands = []
      islandsRef.current = []
      chunksRef.current = []
      sparklesRef.current = []
      clearAllExtraSnowSurfaces()
    }
  }, [settings.christmasSnow])

  // 主題切換時即時更新雪色並重繪積雪層（含首頁 Logo 等額外接雪面）
  useEffect(() => {
    if (!active) return
    colorsRef.current = readSnowColors()
    capsDirtyRef.current = true
    markAllSnowSurfacesDirty()
  }, [active, resolvedTheme])

  // 重新量測三座浮島與目前選中分頁的抬升狀態
  const syncLayout = (): void => {
    const navEl = navRef.current
    const linksEl = linksRef.current
    const capsCanvas = capsCanvasRef.current
    if (!navEl || !linksEl || !capsCanvas) return

    const { bounds, width, layouts, trackedTabs } = measureNavIslands(
      navEl,
      linksEl,
    )
    if (width <= 0 || layouts.length === 0) return

    navBoundsRef.current = bounds
    trackedTabsRef.current = trackedTabs
    // 首次見到的按鈕以當下位移初始化運動學狀態，避免剛掛載時誤判為劇烈移動
    const kinMap = tabKinematicsRef.current
    for (let i = 0; i < trackedTabs.length; i++) {
      const groupTabs = trackedTabs[i]
      const layoutTabs = layouts[i]?.tabs
      for (let t = 0; t < groupTabs.length; t++) {
        const el = groupTabs[t].el
        if (!kinMap.has(el)) {
          kinMap.set(el, {
            prevY: layoutTabs?.[t]?.liftY ?? 0,
            prevVy: 0,
            cooldown: 0.15,
          })
        }
      }
    }
    const nextIslands = syncSnowIslands(islandsRef.current, layouts)
    for (let i = 0; i < nextIslands.length; i++) {
      syncIslandLiveLifts(nextIslands[i], layouts[i].tabs)
    }
    islandsRef.current = nextIslands
    persistedIslands = nextIslands
    // 分頁剛切換時按鈕正進行 0.35s 過渡，持續追蹤至動畫結束
    trackLiftsUntilRef.current = performance.now() + LIFT_TRACK_DURATION_MS

    const capCssW = Math.ceil(width + CAP_PAD_X * 2)
    const capCssH = CAP_HEIGHT
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const targetW = Math.round(capCssW * dpr)
    const targetH = Math.round(capCssH * dpr)
    if (capsCanvas.width !== targetW || capsCanvas.height !== targetH) {
      capsCanvas.width = targetW
      capsCanvas.height = targetH
    }
    capSizeRef.current = { width: capCssW, height: capCssH }
    capsDirtyRef.current = true
  }

  // 切換分頁、加入題庫狀態改變時立即同步浮島與分頁抬升
  useEffect(() => {
    if (!active) return
    syncLayout()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, layoutKey])

  // 主動畫迴圈：低粒子數純平面 2D 繪製，背景分頁自動暫停
  useEffect(() => {
    if (!active) return

    const fallCanvas = fallCanvasRef.current
    const capsCanvas = capsCanvasRef.current
    const navEl = navRef.current
    const linksEl = linksRef.current
    if (!fallCanvas || !capsCanvas || !navEl || !linksEl) return

    const fallCtx = fallCanvas.getContext('2d')
    const capsCtx = capsCanvas.getContext('2d')
    if (!fallCtx || !capsCtx) return

    colorsRef.current = readSnowColors()

    let viewportW = window.innerWidth
    let viewportH = window.innerHeight
    let dpr = Math.min(window.devicePixelRatio || 1, 2)

    const resizeFallCanvas = (): void => {
      viewportW = window.innerWidth
      viewportH = window.innerHeight
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      fallCanvas.width = Math.round(viewportW * dpr)
      fallCanvas.height = Math.round(viewportH * dpr)

      const desired = targetFlakeCount(viewportW, snowAmountRef.current)
      if (flakesRef.current.length === 0) {
        flakesRef.current = createFlakes(
          viewportW,
          viewportH,
          snowAmountRef.current,
        )
      } else if (flakesRef.current.length > desired) {
        flakesRef.current.length = desired
      } else if (flakesRef.current.length < desired) {
        const extra = createFlakes(
          viewportW,
          viewportH,
          snowAmountRef.current,
        ).slice(0, desired - flakesRef.current.length)
        flakesRef.current.push(...extra)
      }
      syncLayout()
    }

    resizeFallCanvas()

    const bumpLiftTracking = (): void => {
      trackLiftsUntilRef.current = performance.now() + LIFT_TRACK_DURATION_MS
    }
    const onPointerDown = (): void => {
      pointerDownOnNavRef.current = true
      bumpLiftTracking()
    }
    const onPointerUp = (): void => {
      if (!pointerDownOnNavRef.current) return
      pointerDownOnNavRef.current = false
      bumpLiftTracking()
    }

    linksEl.addEventListener('pointerover', bumpLiftTracking, { passive: true })
    linksEl.addEventListener('pointerout', bumpLiftTracking, { passive: true })
    linksEl.addEventListener('pointerdown', onPointerDown, { passive: true })
    linksEl.addEventListener('transitionrun', bumpLiftTracking, {
      passive: true,
    })
    linksEl.addEventListener('transitionstart', bumpLiftTracking, {
      passive: true,
    })
    linksEl.addEventListener('transitionend', bumpLiftTracking, {
      passive: true,
    })
    linksEl.addEventListener('transitioncancel', bumpLiftTracking, {
      passive: true,
    })
    window.addEventListener('pointerup', onPointerUp, { passive: true })
    window.addEventListener('pointercancel', onPointerUp, { passive: true })

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => syncLayout())
        : null
    resizeObserver?.observe(navEl)
    window.addEventListener('resize', resizeFallCanvas)

    let rafId = 0
    let lastTime = performance.now()
    let elapsed = 0
    let spawnCooldown = 0

    const renderFrame = (now: number): void => {
      rafId = 0
      if (document.hidden) return

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
      lastTime = now
      elapsed += dt

      // 平滑過渡風勢與雪量，設定調整當下即自然起風／補雪而不突兀閃現
      const windProfile = currentWindRef.current
      easeWindProfile(windProfile, SNOW_WIND_PROFILES[snowWindRef.current], dt)

      const desiredCount = targetFlakeCount(viewportW, snowAmountRef.current)
      const deficit = desiredCount - flakesRef.current.length
      if (deficit > 0) {
        spawnCooldown -= dt
        if (spawnCooldown <= 0) {
          spawnCooldown = 0.08
          // 差額較大（例如切到暴雪）時加快邊緣補雪節奏，1～2 秒內自然起勢而不憑空彈出
          const toAdd = Math.min(6, Math.max(2, Math.ceil(deficit / 12)))
          for (let a = 0; a < toAdd && flakesRef.current.length < desiredCount; a++) {
            flakesRef.current.push(
              spawnEdgeFlake(viewportW, viewportH, windProfile.wind),
            )
          }
        }
      } else {
        spawnCooldown = 0
      }

      const islands = islandsRef.current
      let capChanged = false

      // 僅在 hover／按下／分頁切換過渡期間讀取各按鈕實際 translateY，同步積雪位移並依慣性震落表雪
      if (pointerDownOnNavRef.current || now <= trackLiftsUntilRef.current) {
        const tracked = trackedTabsRef.current
        const kinMap = tabKinematicsRef.current
        const bounds = navBoundsRef.current
        for (let i = 0; i < islands.length; i++) {
          const groupTabs = tracked[i]
          if (!groupTabs || groupTabs.length === 0) continue
          const liveTabs: IslandTabLift[] = groupTabs.map((tab) => ({
            left: tab.left,
            right: tab.right,
            liftY: getTranslateY(tab.el),
          }))
          if (syncIslandLiveLifts(islands[i], liveTabs)) {
            capChanged = true
          }
          if (visibleRef.current && bounds) {
            for (let t = 0; t < groupTabs.length; t++) {
              const el = groupTabs[t].el
              let kin = kinMap.get(el)
              if (!kin) {
                kin = { prevY: liveTabs[t].liftY, prevVy: 0, cooldown: 0.15 }
                kinMap.set(el, kin)
              }
              const shaken = shakeSnowFromTabMotion(
                islands[i],
                liveTabs[t],
                kin,
                dt,
                bounds,
              )
              if (shaken.length > 0) {
                capChanged = true
                chunksRef.current.push(...shaken)
                if (chunksRef.current.length > MAX_ACTIVE_CHUNKS) {
                  chunksRef.current.splice(
                    0,
                    chunksRef.current.length - MAX_ACTIVE_CHUNKS,
                  )
                }
              }
            }
          }
        }
      }

      // 收集目前在畫面內的額外接雪表面（例如首頁 Logo）
      const extraSurfaces = getSnowSurfaces()
      const activeExtras: ExtraSnowSurface[] = []
      const extraTargets: SnowCollisionTarget[] = []
      for (let s = 0; s < extraSurfaces.length; s++) {
        const surface = extraSurfaces[s]
        const bounds = surface.getBounds()
        if (bounds && surface.islands.length > 0) {
          activeExtras.push(surface)
          extraTargets.push({ bounds, islands: surface.islands })
        }
      }

      if (
        stepFlakes(
          flakesRef.current,
          dt,
          elapsed,
          viewportW,
          viewportH,
          navBoundsRef.current,
          islands,
          visibleRef.current,
          chunksRef.current,
          Math.random,
          windProfile,
          desiredCount,
          extraTargets.length > 0 ? extraTargets : undefined,
          (idx) => {
            activeExtras[idx].dirty = true
          },
        )
      ) {
        capChanged = true
      }

      // 處理點擊首頁 Logo 觸發的星芒與小撮碎雪噴發
      const bursts = drainSnowBursts()
      for (let b = 0; b < bursts.length; b++) {
        const { x, y } = bursts[b]
        for (let c = 0; c < 6; c++) {
          const angle = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7
          const speed = 35 + Math.random() * 55
          chunksRef.current.push({
            x: x + (Math.random() - 0.5) * 34,
            y: y + (Math.random() - 0.5) * 8,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 18,
            radius: 2 + Math.random() * 2.2,
          })
        }
        if (chunksRef.current.length > MAX_ACTIVE_CHUNKS) {
          chunksRef.current.splice(
            0,
            chunksRef.current.length - MAX_ACTIVE_CHUNKS,
          )
        }
        for (let sp = 0; sp < 6; sp++) {
          const angle = -Math.PI * 0.08 - Math.random() * Math.PI * 0.84
          const speed = 28 + Math.random() * 44
          sparklesRef.current.push({
            x: x + (Math.random() - 0.5) * 42,
            y: y + (Math.random() - 0.5) * 14,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 12,
            size: 4.5 + Math.random() * 3.5,
            life: 0,
            maxLife: 0.55 + Math.random() * 0.35,
            angle: Math.random() * Math.PI,
            spin: (Math.random() < 0.5 ? -1 : 1) * (1.2 + Math.random() * 1.4),
          })
        }
        if (sparklesRef.current.length > 36) {
          sparklesRef.current.splice(0, sparklesRef.current.length - 36)
        }
      }

      if (chunksRef.current.length > 0) {
        stepChunks(chunksRef.current, dt, viewportH, windProfile.wind)
      }

      const sparkles = sparklesRef.current
      for (let i = sparkles.length - 1; i >= 0; i--) {
        const sp = sparkles[i]
        sp.life += dt
        if (sp.life >= sp.maxLife) {
          sparkles.splice(i, 1)
          continue
        }
        sp.vy += 45 * dt
        sp.x += sp.vx * dt
        sp.y += sp.vy * dt
        sp.angle += sp.spin * dt
      }

      // 繪製飄雪、碎雪塊與星芒畫布
      fallCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
      fallCtx.clearRect(0, 0, viewportW, viewportH)
      const colors = colorsRef.current
      const flakes = flakesRef.current
      for (let i = 0; i < flakes.length; i++) {
        drawFlake(fallCtx, flakes[i], colors)
      }
      const chunks = chunksRef.current
      for (let i = 0; i < chunks.length; i++) {
        drawChunk(fallCtx, chunks[i], colors)
      }
      for (let i = 0; i < sparkles.length; i++) {
        drawSparkle(fallCtx, sparkles[i], colors)
      }

      // 導覽列積雪層僅在高度或抬升有變動時重繪，穩態時零額外繪製開銷
      if (capChanged || capsDirtyRef.current) {
        capsDirtyRef.current = false
        const { width, height } = capSizeRef.current
        if (width > 0) {
          capsCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
          drawIslandCaps(
            capsCtx,
            width,
            height,
            CAP_PAD_X,
            CAP_PAD_TOP,
            CAP_MAX_DRAPE,
            islands,
            colors,
          )
        }
      }

      // 額外接雪表面（如首頁 Logo）只在高度或主題有變動時重繪
      for (let s = 0; s < extraSurfaces.length; s++) {
        const surface = extraSurfaces[s]
        if (!surface.dirty || !surface.canvas || surface.width <= 0) continue
        surface.dirty = false
        const sCtx = surface.canvas.getContext('2d')
        if (!sCtx) continue
        sCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
        drawIslandCaps(
          sCtx,
          surface.width,
          surface.height,
          surface.padX,
          surface.padTop,
          surface.maxDrape,
          surface.islands,
          colors,
        )
      }

      rafId = window.requestAnimationFrame(renderFrame)
    }

    const startLoop = (): void => {
      if (rafId !== 0 || document.hidden) return
      lastTime = performance.now()
      rafId = window.requestAnimationFrame(renderFrame)
    }

    const onVisibilityChange = (): void => {
      if (document.hidden) {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId)
          rafId = 0
        }
      } else {
        startLoop()
      }
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    startLoop()

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('resize', resizeFallCanvas)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
      linksEl.removeEventListener('pointerover', bumpLiftTracking)
      linksEl.removeEventListener('pointerout', bumpLiftTracking)
      linksEl.removeEventListener('pointerdown', onPointerDown)
      linksEl.removeEventListener('transitionrun', bumpLiftTracking)
      linksEl.removeEventListener('transitionstart', bumpLiftTracking)
      linksEl.removeEventListener('transitionend', bumpLiftTracking)
      linksEl.removeEventListener('transitioncancel', bumpLiftTracking)
      resizeObserver?.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  if (!active) return null

  return (
    <>
      <canvas
        ref={capsCanvasRef}
        className="christmas-snow-caps"
        aria-hidden="true"
      />
      {typeof document !== 'undefined' &&
        createPortal(
          <canvas
            ref={fallCanvasRef}
            className="christmas-snow-fall"
            aria-hidden="true"
          />,
          document.body,
        )}
    </>
  )
}

export default ChristmasSnow
