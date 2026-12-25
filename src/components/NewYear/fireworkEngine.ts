import type {
  FireworkIntensity,
  FireworkSize,
  FireworkStyle,
} from '@/types/settings'
import type { FireworkPaletteColors } from './fireworkThemes'

export interface SizeProfile {
  scale: number
  density: number
}

export interface IntensityProfile {
  clickCount: [number, number]
  autoIntervalMs: [number, number]
  pairChance: number
  maxRockets: number
}

// 單朵煙火的大小：每檔直徑差約 1.4 倍，相鄰兩檔一眼看得出差別
// （手機上直徑約 85／125／170／240／340px，特大接近畫面寬）
export const SIZE_PROFILES: Record<FireworkSize, SizeProfile> = {
  mini: { scale: 0.5, density: 0.7 },
  small: { scale: 0.72, density: 0.85 },
  default: { scale: 1.0, density: 1.0 },
  grand: { scale: 1.4, density: 1.2 },
  huge: { scale: 1.95, density: 1.4 },
}

// 煙火的數量：點一下 Logo 的發數（clickCount）與自動施放的間隔一起變
export const INTENSITY_PROFILES: Record<FireworkIntensity, IntensityProfile> = {
  single: {
    clickCount: [1, 1],
    autoIntervalMs: [1900, 2800],
    pairChance: 0,
    maxRockets: 8,
  },
  light: {
    clickCount: [1, 2],
    autoIntervalMs: [1350, 2100],
    pairChance: 0.16,
    maxRockets: 10,
  },
  default: {
    clickCount: [2, 2],
    autoIntervalMs: [950, 1650],
    pairChance: 0.32,
    maxRockets: 12,
  },
  lively: {
    clickCount: [3, 3],
    autoIntervalMs: [650, 1150],
    pairChance: 0.52,
    maxRockets: 16,
  },
  festival: {
    clickCount: [5, 5],
    autoIntervalMs: [420, 800],
    pairChance: 0.72,
    maxRockets: 20,
  },
}

export function pickColorPair(
  palette: FireworkPaletteColors,
): [string, string] {
  const pairs: [number, number][] = [
    [0, 1],
    [0, 2],
    [3, 0],
    [2, 1],
    [1, 3],
  ]
  const [a, b] = pairs[Math.floor(Math.random() * pairs.length)]
  return [palette[a], palette[b]]
}

export interface Rocket {
  startX: number
  startY: number
  targetX: number
  targetY: number
  elapsed: number
  duration: number
  primary: string
  secondary: string
  scale: number
  density: number
  style: FireworkStyle
}

export interface DashParticle {
  angle: number
  speed: number
  length: number
  thickness: number
  color: string
  gravity: number
}

export interface DotParticle {
  angle: number
  speed: number
  radius: number
  color: string
  shape: 'circle' | 'diamond' | 'hollow'
  gravity: number
}

export interface StarParticle {
  angle: number
  speed: number
  size: number
  rotation: number
  spin: number
  color: string
  gravity: number
}

export interface RingSpec {
  color: string
  maxRadius: number
  delayFrac: number
  durationFrac: number
  lineWidth: number
}

export interface Burst {
  x: number
  y: number
  elapsed: number
  duration: number
  rings: RingSpec[]
  dashes: DashParticle[]
  dots: DotParticle[]
  stars: StarParticle[]
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) * (1 - t) * (1 - t)
}

function easeOutQuart(t: number): number {
  const u = 1 - t
  return 1 - u * u * u * u
}

/** 繪製純平面四角星（✦） */
function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  rotation: number,
): void {
  if (radius <= 0.4) return
  const inner = radius * 0.28
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rotation)
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    const a0 = (i * Math.PI) / 2
    const aMid = a0 + Math.PI / 4
    const ox = Math.cos(a0) * radius
    const oy = Math.sin(a0) * radius
    const ix = Math.cos(aMid) * inner
    const iy = Math.sin(aMid) * inner
    if (i === 0) ctx.moveTo(ox, oy)
    else ctx.lineTo(ox, oy)
    ctx.lineTo(ix, iy)
  }
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

export function createBurst(
  x: number,
  y: number,
  primary: string,
  secondary: string,
  scale: number,
  density: number,
  style: FireworkStyle,
): Burst {
  const baseAngle = Math.random() * Math.PI * 2
  const dashes: DashParticle[] = []
  const dots: DotParticle[] = []
  const stars: StarParticle[] = []
  const rings: RingSpec[] = []

  if (style === 'bloom') {
    rings.push({
      color: primary,
      maxRadius: (48 + Math.random() * 16) * scale,
      delayFrac: 0,
      durationFrac: 0.3,
      lineWidth: 1.8 * scale,
    })
    const outerCount = Math.round((16 + Math.floor(Math.random() * 6)) * density)
    for (let i = 0; i < outerCount; i++) {
      const angle =
        baseAngle + (i / outerCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.06
      dashes.push({
        angle,
        speed: (78 + Math.random() * 34) * scale,
        length: (18 + Math.random() * 8) * scale,
        thickness: (2.1 + Math.random() * 0.7) * scale,
        color: i % 2 === 0 ? primary : secondary,
        gravity: 34 * scale,
      })
    }
    const innerCount = Math.round((10 + Math.floor(Math.random() * 4)) * density)
    for (let i = 0; i < innerCount; i++) {
      const angle =
        baseAngle +
        ((i + 0.5) / innerCount) * Math.PI * 2 +
        (Math.random() - 0.5) * 0.1
      dashes.push({
        angle,
        speed: (44 + Math.random() * 18) * scale,
        length: (10 + Math.random() * 5) * scale,
        thickness: (1.8 + Math.random() * 0.5) * scale,
        color: i % 2 === 0 ? secondary : primary,
        gravity: 22 * scale,
      })
    }
  } else if (style === 'starburst') {
    rings.push({
      color: primary,
      maxRadius: (44 + Math.random() * 16) * scale,
      delayFrac: 0,
      durationFrac: 0.36,
      lineWidth: 2 * scale,
    })
    const outerStars = Math.round((8 + Math.floor(Math.random() * 3)) * density)
    for (let i = 0; i < outerStars; i++) {
      const angle =
        baseAngle + (i / outerStars) * Math.PI * 2 + (Math.random() - 0.5) * 0.16
      stars.push({
        angle,
        speed: (66 + Math.random() * 28) * scale,
        size: (6.4 + Math.random() * 2.8) * scale,
        rotation: Math.random() * Math.PI,
        spin: (Math.random() > 0.5 ? 1 : -1) * (1.3 + Math.random() * 1.4),
        color: i % 2 === 0 ? primary : secondary,
        gravity: 16 * scale,
      })
    }
    const innerStars = Math.round((6 + Math.floor(Math.random() * 3)) * density)
    for (let i = 0; i < innerStars; i++) {
      const angle =
        baseAngle +
        ((i + 0.5) / innerStars) * Math.PI * 2 +
        (Math.random() - 0.5) * 0.2
      stars.push({
        angle,
        speed: (36 + Math.random() * 18) * scale,
        size: (4.0 + Math.random() * 1.8) * scale,
        rotation: Math.random() * Math.PI,
        spin: (Math.random() > 0.5 ? 1 : -1) * (1.8 + Math.random() * 1.2),
        color: i % 2 === 0 ? secondary : primary,
        gravity: 12 * scale,
      })
    }
    const dotCount = Math.round(6 * density)
    for (let i = 0; i < dotCount; i++) {
      const angle = baseAngle + (i / dotCount) * Math.PI * 2 + 0.25
      dots.push({
        angle,
        speed: (52 + Math.random() * 24) * scale,
        radius: (2.0 + Math.random() * 1.0) * scale,
        color: i % 2 === 0 ? primary : secondary,
        shape: 'circle',
        gravity: 14 * scale,
      })
    }
  } else if (style === 'geometric') {
    rings.push(
      {
        color: primary,
        maxRadius: (50 + Math.random() * 16) * scale,
        delayFrac: 0,
        durationFrac: 0.38,
        lineWidth: 2.2 * scale,
      },
      {
        color: secondary,
        maxRadius: (30 + Math.random() * 12) * scale,
        delayFrac: 0.08,
        durationFrac: 0.36,
        lineWidth: 1.8 * scale,
      },
    )
    const outerCount = Math.round((12 + Math.floor(Math.random() * 4)) * density)
    for (let i = 0; i < outerCount; i++) {
      const angle =
        baseAngle + (i / outerCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.08
      const shapes: DotParticle['shape'][] = ['diamond', 'circle', 'hollow']
      dots.push({
        angle,
        speed: (68 + Math.random() * 26) * scale,
        radius: (3.2 + Math.random() * 1.6) * scale,
        color: i % 2 === 0 ? primary : secondary,
        shape: shapes[i % shapes.length],
        gravity: 18 * scale,
      })
    }
    const innerCount = Math.round((8 + Math.floor(Math.random() * 3)) * density)
    for (let i = 0; i < innerCount; i++) {
      const angle =
        baseAngle +
        ((i + 0.5) / innerCount) * Math.PI * 2 +
        (Math.random() - 0.5) * 0.12
      dots.push({
        angle,
        speed: (38 + Math.random() * 18) * scale,
        radius: (2.4 + Math.random() * 1.2) * scale,
        color: i % 2 === 0 ? secondary : primary,
        shape: i % 2 === 0 ? 'circle' : 'diamond',
        gravity: 14 * scale,
      })
    }
  } else {
    rings.push({
      color: primary,
      maxRadius: (42 + Math.random() * 16) * scale,
      delayFrac: 0,
      durationFrac: 0.34,
      lineWidth: 2 * scale,
    })
    const dashCount = Math.round((10 + Math.floor(Math.random() * 5)) * density)
    for (let i = 0; i < dashCount; i++) {
      const angle =
        baseAngle + (i / dashCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.1
      dashes.push({
        angle,
        speed: (68 + Math.random() * 34) * scale,
        length: (12 + Math.random() * 7) * scale,
        thickness: (2.4 + Math.random() * 0.9) * scale,
        color: i % 2 === 0 ? primary : secondary,
        gravity: 26 * scale,
      })
    }
    const dotCount = Math.round((8 + Math.floor(Math.random() * 3)) * density)
    for (let i = 0; i < dotCount; i++) {
      const angle =
        baseAngle +
        ((i + 0.5) / dotCount) * Math.PI * 2 +
        (Math.random() - 0.5) * 0.14
      dots.push({
        angle,
        speed: (40 + Math.random() * 22) * scale,
        radius: (2.2 + Math.random() * 1.4) * scale,
        color: i % 2 === 0 ? secondary : primary,
        shape: i % 3 === 0 ? 'diamond' : 'circle',
        gravity: 18 * scale,
      })
    }
    const starCount = Math.round((4 + Math.floor(Math.random() * 3)) * density)
    for (let i = 0; i < starCount; i++) {
      const angle =
        baseAngle + (i / starCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.3
      stars.push({
        angle,
        speed: (54 + Math.random() * 28) * scale,
        size: (5.2 + Math.random() * 2.4) * scale,
        rotation: Math.random() * Math.PI,
        spin: (Math.random() > 0.5 ? 1 : -1) * (1.2 + Math.random() * 1.2),
        color: i % 2 === 0 ? primary : secondary,
        gravity: 14 * scale,
      })
    }
  }

  return {
    x,
    y,
    elapsed: 0,
    duration: (1.05 + Math.random() * 0.25) * (scale > 1.2 ? 1.1 : 1),
    rings,
    dashes,
    dots,
    stars,
  }
}

/** 推進並繪製單幀所有升空煙火彈與爆開粒子 */
export function stepAndRenderFireworks(
  ctx: CanvasRenderingContext2D,
  rockets: Rocket[],
  bursts: Burst[],
  dt: number,
): { rockets: Rocket[]; bursts: Burst[] } {
  const nextRockets: Rocket[] = []
  for (const r of rockets) {
    r.elapsed += dt
    const progress = Math.min(1, r.elapsed / r.duration)
    const eased = easeOutCubic(progress)
    const prevEased = easeOutCubic(Math.max(0, progress - 0.14))

    const x = r.startX + (r.targetX - r.startX) * eased
    const y = r.startY + (r.targetY - r.startY) * eased
    const tailX = r.startX + (r.targetX - r.startX) * prevEased
    const tailY = r.startY + (r.targetY - r.startY) * prevEased

    ctx.save()
    ctx.globalAlpha = 0.85 * (1 - progress * 0.25)
    ctx.strokeStyle = r.primary
    ctx.lineWidth = Math.min(3.8, 2.5 * r.scale)
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(tailX, tailY)
    ctx.lineTo(x, y)
    ctx.stroke()

    ctx.fillStyle = r.secondary
    ctx.beginPath()
    ctx.arc(x, y, Math.min(3.4, 2.2 * r.scale), 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    if (progress >= 1) {
      bursts.push(
        createBurst(
          r.targetX,
          r.targetY,
          r.primary,
          r.secondary,
          r.scale,
          r.density,
          r.style,
        ),
      )
    } else {
      nextRockets.push(r)
    }
  }

  const nextBursts: Burst[] = []
  for (const b of bursts) {
    b.elapsed += dt
    const t = Math.min(1, b.elapsed / b.duration)
    if (t >= 1) continue
    nextBursts.push(b)

    const spread = easeOutQuart(t)
    const fade = t < 0.62 ? 1 : 1 - (t - 0.62) / 0.38

    for (const ring of b.rings) {
      if (t < ring.delayFrac || t >= ring.delayFrac + ring.durationFrac) {
        continue
      }
      const ringT = (t - ring.delayFrac) / ring.durationFrac
      const ringR = ring.maxRadius * easeOutCubic(ringT)
      ctx.save()
      ctx.globalAlpha = (1 - ringT) * 0.68
      ctx.strokeStyle = ring.color
      ctx.lineWidth = ring.lineWidth * (1 - ringT * 0.5)
      ctx.beginPath()
      ctx.arc(b.x, b.y, ringR, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    for (const d of b.dashes) {
      const dist = d.speed * spread
      const drop = 0.5 * d.gravity * b.elapsed * b.elapsed
      const headX = b.x + Math.cos(d.angle) * dist
      const headY = b.y + Math.sin(d.angle) * dist + drop
      const lenFactor =
        t < 0.25 ? t / 0.25 : Math.max(0.15, 1 - (t - 0.25) / 0.75)
      const len = d.length * lenFactor
      const tailX = headX - Math.cos(d.angle) * len
      const tailY = headY - Math.sin(d.angle) * len

      ctx.save()
      ctx.globalAlpha = fade * 0.92
      ctx.strokeStyle = d.color
      ctx.lineWidth = d.thickness * (0.65 + 0.35 * fade)
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(tailX, tailY)
      ctx.lineTo(headX, headY)
      ctx.stroke()
      ctx.restore()
    }

    for (const dot of b.dots) {
      const dist = dot.speed * spread
      const drop = 0.5 * dot.gravity * b.elapsed * b.elapsed
      const dx = b.x + Math.cos(dot.angle) * dist
      const dy = b.y + Math.sin(dot.angle) * dist + drop
      const r = dot.radius * (0.45 + 0.55 * fade)

      ctx.save()
      ctx.globalAlpha = fade * 0.88
      if (dot.shape === 'diamond') {
        ctx.fillStyle = dot.color
        ctx.translate(dx, dy)
        ctx.rotate(Math.PI / 4)
        ctx.fillRect(-r, -r, r * 2, r * 2)
      } else if (dot.shape === 'hollow') {
        ctx.strokeStyle = dot.color
        ctx.lineWidth = Math.max(1.4, r * 0.45)
        ctx.beginPath()
        ctx.arc(dx, dy, r, 0, Math.PI * 2)
        ctx.stroke()
      } else {
        ctx.fillStyle = dot.color
        ctx.beginPath()
        ctx.arc(dx, dy, r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }

    for (const s of b.stars) {
      const dist = s.speed * spread
      const drop = 0.5 * s.gravity * b.elapsed * b.elapsed
      const sx = b.x + Math.cos(s.angle) * dist
      const sy = b.y + Math.sin(s.angle) * dist + drop
      const starSize = s.size * (t < 0.2 ? t / 0.2 : fade)

      ctx.save()
      ctx.globalAlpha = fade * 0.95
      ctx.fillStyle = s.color
      drawFourPointStar(ctx, sx, sy, starSize, s.rotation + s.spin * b.elapsed)
      ctx.restore()
    }
  }

  return { rockets: nextRockets, bursts: nextBursts }
}
