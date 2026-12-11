/**
 * 答對／答錯音效：用 Web Audio 即時合成，不需要音檔
 *
 * 每個音由兩層組成：三角波主音＋低八度的正弦波撐厚度。
 * iOS 上 Web Audio 預設跟著靜音鍵、也不會打斷正在播的音樂。
 * iOS 只允許在使用者操作時啟動音訊，所以每次點擊都確認一次，切到背景被暫停也能恢復。
 * 觸控時 pointerdown 不算「使用者操作」（規範只認 pointerup、touchend），只聽它的話能不能啟動要看 iOS
 * 的心情，主畫面 App 上會時好時壞，所以按下與放開都確認。
 * 主畫面 App 從背景回來後，舊的 AudioContext 可能顯示 running 卻沒有聲音，切到背景時就關掉，回來後點擊再建新的。
 */
import { getSettings } from '@/data/settingsStore'

let ctx: AudioContext | null = null

/** 僅在開啟作答音效時建立或恢復 AudioContext，避免平時瀏覽與切頁初始化音訊裝置。 */
export function unlockSound(): void {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return
  if (!getSettings().sound) return
  ctx ??= new AudioContext()
  if (ctx.state !== 'running') void ctx.resume()
}

/** 作答頁面掛載期間監聽互動以維持 AudioContext 處於 running 狀態，離開作答即解除。 */
export function enableSoundUnlock(): () => void {
  if (typeof window === 'undefined' || !('AudioContext' in window)) {
    return () => {}
  }
  const events = ['pointerdown', 'pointerup', 'touchend', 'keydown'] as const
  for (const type of events) {
    window.addEventListener(type, unlockSound, { capture: true })
  }
  return () => {
    for (const type of events) {
      window.removeEventListener(type, unlockSound, { capture: true })
    }
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || !ctx) return
    void ctx.close()
    ctx = null
  })
}

/** 一個音：start 秒後開始，duration 秒內淡出。 */
function tone(
  frequency: number,
  start: number,
  duration: number,
  type: OscillatorType,
  volume: number,
): void {
  if (!ctx) return
  const oscillator = ctx.createOscillator()
  const gain = ctx.createGain()
  const t = ctx.currentTime + start
  oscillator.type = type
  oscillator.frequency.value = frequency
  gain.gain.setValueAtTime(0, t)
  gain.gain.linearRampToValueAtTime(volume, t + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  oscillator.connect(gain).connect(ctx.destination)
  oscillator.start(t)
  oscillator.stop(t + duration + 0.05)
}

/** 答對：G 大三和弦（Sol Si Re）快速上行；答錯：Sol → Mi 下行。設定關閉音效時不播。 */
export function playFeedbackSound(correct: boolean): void {
  if (!ctx || ctx.state !== 'running' || !getSettings().sound) return
  if (correct) {
    ;[392, 493.88, 587.33].forEach((f, i) => {
      tone(f, i * 0.07, 0.42, 'triangle', 0.22)
      tone(f / 2, i * 0.07, 0.55, 'sine', 0.24)
    })
  } else {
    tone(392, 0, 0.2, 'triangle', 0.22)
    tone(329.6, 0.1, 0.4, 'triangle', 0.22)
    tone(164.8, 0.1, 0.4, 'sine', 0.12)
  }
}

/** 蓄力長音：start 秒後開始，duration 秒內音高從 from 微微滑到 to、音量漸強，最後迅速收掉。 */
function riser(
  from: number,
  to: number,
  start: number,
  duration: number,
): void {
  if (!ctx) return
  const t = ctx.currentTime + start
  for (const [type, ratio, volume] of [
    ['triangle', 1, 0.1],
    ['sine', 0.5, 0.12],
  ] as const) {
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(from * ratio, t)
    oscillator.frequency.exponentialRampToValueAtTime(to * ratio, t + duration)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(volume, t + duration - 0.05)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration + 0.03)
    oscillator.connect(gain).connect(ctx.destination)
    oscillator.start(t)
    oscillator.stop(t + duration + 0.08)
  }
}

/**
 * 完美作答：跟畫面上圖示的動畫對齊（Quiz.scss 的 quiz-perfect-charge）
 * 0.4 秒起圖示抖動、蓄力長音微微上滑 → 1.2 秒開始放大，D 大短和弦 → 1.4 秒放到最大，G 大長和弦＋彩帶。
 * 設定關閉音效時不播。
 */
export function playPerfectSound(): void {
  if (!ctx || ctx.state !== 'running' || !getSettings().sound) return
  const chord = (notes: number[], start: number, duration: number): void =>
    notes.forEach((f) => {
      tone(f, start, duration, 'triangle', 0.14)
      tone(f / 2, start, duration * 1.2, 'sine', 0.15)
    })
  riser(293.66, 392, 0.4, 0.8)
  chord([440, 587.33, 739.99], 1.2, 0.16)
  chord([392, 493.88, 587.33, 783.99], 1.4, 1.2)
}
