import React from 'react'

export type SummaryPhase = 'idle' | 'buildup' | 'climax' | 'settle' | 'ready'

// 完美作答的彩帶：位置、延遲、落下速度隨機（顏色由 CSS 依序輪替）
const confetti: React.CSSProperties[] = Array.from({ length: 36 }, (_, i) => ({
  left: `${Math.random() * 100}%`,
  animationDelay: `${(i % 7) * 0.06}s`,
  animationDuration: `${1.6 + Math.random() * 1.2}s`,
}))

export function Confetti(): React.ReactElement {
  return (
    <div className="quiz-perfect-confetti">
      {confetti.map((style, i) => (
        <span key={i} style={style} />
      ))}
    </div>
  )
}

/** 結算的全螢幕過場：橫向焦點光帶，完美作答再加上水印與彩帶；獎章歸位後淡出。作答頁與單字練習共用。 */
export function SummaryFx({
  phase,
  perfect,
  practice,
  leaving = false,
}: {
  phase: SummaryPhase
  perfect: boolean
  practice: boolean
  leaving?: boolean
}): React.ReactElement {
  const vanished = phase === 'settle' || phase === 'ready' || leaving
  return (
    <div
      className={`quiz-summary-fx phase-${phase}${practice ? ' practice' : ''}${
        perfect ? ' perfect' : ''
      }${vanished ? ' vanished' : ''}`}
      aria-hidden="true"
    >
      <div className="quiz-summary-fx-ribbon" />
      {perfect && <div className="quiz-summary-fx-watermark">PERFECT</div>}
      {perfect && phase === 'climax' && <Confetti />}
    </div>
  )
}
