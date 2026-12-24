import React, { useEffect, useMemo, useState } from 'react'
import {
  formatCountdown,
  getSecondsUntilNewYear,
  isNewYearEveDate,
  type NewYearState,
} from '@/utils/holiday'

// 香檳派對四色：香檳金、玫瑰粉、皇家靛、暖杏橘
const NEWYEAR_TONES = ['gold', 'rose', 'indigo', 'amber'] as const

// 非 12/31 以 ?newyear=countdown 預覽時的模擬初始剩餘秒數（02:14:35）
const PREVIEW_COUNTDOWN_SECONDS = 2 * 3600 + 14 * 60 + 35

export interface NewYearGreetingProps {
  state: NewYearState
  /** 12/31 倒數歸零跨越午夜時通知父層刷新階段 */
  onMidnightReached?: () => void
}

/** 將年份數字（如 2027）逐字套上跨年專屬四色 */
function renderColoredYear(year: number): React.ReactNode {
  return Array.from(String(year)).map((digit, idx) => (
    <span
      key={idx}
      className={`tone-${NEWYEAR_TONES[idx % NEWYEAR_TONES.length]}`}
    >
      {digit}
    </span>
  ))
}

/**
 * 首頁「Practice Questions」下方的跨年／新年副標：
 * - 12/27–12/30：`2026 → 2027`（2027 套用香檳派對四色）
 * - 12/31：`2026 → 2027` ＋ 即時倒數 `距離 2027 還有 HH:MM:SS`
 * - 1/1–1/3：`Happy New Year 2027`（專屬香檳派對四色）
 */
function NewYearGreeting({
  state,
  onMidnightReached,
}: NewYearGreetingProps): React.ReactElement {
  const { phase, targetYear, isPreview } = state

  const [remainingSeconds, setRemainingSeconds] = useState<number>(() => {
    if (phase !== 'countdown') return 0
    if (isPreview && !isNewYearEveDate()) return PREVIEW_COUNTDOWN_SECONDS
    return getSecondsUntilNewYear()
  })

  useEffect(() => {
    if (phase !== 'countdown') return

    const useSimulated = isPreview && !isNewYearEveDate()
    if (useSimulated) {
      setRemainingSeconds(PREVIEW_COUNTDOWN_SECONDS)
    } else {
      setRemainingSeconds(getSecondsUntilNewYear())
    }

    const timer = window.setInterval(() => {
      if (useSimulated) {
        setRemainingSeconds((prev) => (prev > 0 ? prev - 1 : 0))
        return
      }
      const next = getSecondsUntilNewYear()
      setRemainingSeconds(next)
      if (next <= 0) {
        onMidnightReached?.()
      }
    }, 1000)

    return () => window.clearInterval(timer)
  }, [phase, isPreview, onMidnightReached])

  const greetingChars = useMemo(() => {
    let colorIndex = 0
    return Array.from('Happy New Year').map((char) => {
      if (char === ' ') return { char, tone: null }
      const tone = NEWYEAR_TONES[colorIndex % NEWYEAR_TONES.length]
      colorIndex += 1
      return { char, tone }
    })
  }, [])

  if (phase === 'midnight' || phase === 'day') {
    return (
      <p className="home-newyear-greeting">
        {greetingChars.map(({ char, tone }, idx) =>
          tone ? (
            <span key={idx} className={`tone-${tone}`}>
              {char}
            </span>
          ) : (
            <React.Fragment key={idx}>{char}</React.Fragment>
          ),
        )}{' '}
        <span className="newyear-year">{renderColoredYear(targetYear)}</span>
      </p>
    )
  }

  return (
    <div className="home-newyear-eve">
      <p className="home-newyear-transition">
        <span>{targetYear - 1}</span>
        <span className="arrow" aria-hidden="true">
          →
        </span>
        <span className="target-year">{renderColoredYear(targetYear)}</span>
      </p>
      {phase === 'countdown' && (
        <p className="home-newyear-countdown" aria-live="off">
          距離 <span className="countdown-year">{targetYear}</span> 還有{' '}
          <span className="digits">{formatCountdown(remainingSeconds)}</span>
        </p>
      )}
    </div>
  )
}

export default NewYearGreeting
