/**
 * 互動音效：用 Web Audio 即時合成 6 類物理造型互動音＋A1 溫潤木琴作答回饋，不需要音檔
 *
 * - 依元件實際視覺造型、尺寸與 CSS 按壓動畫分成 6 種物理音效家族：
 *   1. cta（立體實心大按鈕，3–4px 下壓）：厚實低中頻按壓＋微亮彈回
 *   2. medium（立體中小按鈕，3px 彈回，含步進器）：清脆不悶的中等鍵帽聲
 *   3. latch（鎖定式立體鈕／題目選項卡）：選中卡位＋微高定位音／取消柔和退開
 *   4. tab（連體凸起切換器：導覽列、SegmentedControl）：依左右方向微調音高的琴鍵換檔聲
 *   5. switch（iOS 滑動撥桿開關）：極短乾脆的高／低滑桿到位聲
 *   6. flat / fold（平面無框操作與摺疊展開收合）：極輕氣音輕觸／翻頁氣流聲
 * - 按下即響機制（enableUiSound）：
 *   - 滑鼠／觸控筆：pointerdown 0ms 立即發聲（hover 不會觸發），放開 click 不重複。
 *   - 手機觸控：pointerdown 後等待 55ms 判定期，若手指移動超過 6px（捲動頁面）或被取消則不發聲；
 *     未滑動則在按下期間直接出聲，極快點擊則在 click 補播唯一一次，絕不兩段發聲。
 *   - 鍵盤（Enter / Space）：於 click（detail === 0）發聲一次。
 * - iOS 上 Web Audio 預設走 ambient 通道，跟著靜音鍵走，也不會打斷系統背景播放的音樂。
 */
import { getSettings } from '@/data/settingsStore'

let ctx: AudioContext | null = null
let noiseBuffer: AudioBuffer | null = null
// 所有音效的總音量：各音效原本的音量偏小，跟系統語音（PVQC 聽力、朗讀題目）放在一起時小了一截；
// 整體放大後經過限制器，多個音疊在一起時才不會爆音
const MASTER_GAIN = 2
let master: GainNode | null = null

// 連對循環音階（大調五聲音階＋高八度：Do Re Mi Sol La Do↑，達最高後下一題從最低循環重來）
const COMBO_SEMITONES = [0, 2, 4, 7, 9, 12]
const semitone = (n: number): number => Math.pow(2, n / 12)

// 觸控滑動防誤觸參數：按下 55ms 內移動超過 6px 視為捲動頁面，取消播放
const TOUCH_HOLD_MS = 55
const TOUCH_SCROLL_SLOP_PX = 6

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return null
  if (!ctx) {
    ctx = new AudioContext()
    noiseBuffer = null
    master = null
  }
  return ctx
}

/** 音效的輸出端：總音量 → 限制器 → 喇叭（每個 AudioContext 建一次）。 */
function output(c: AudioContext): AudioNode {
  if (!master || master.context !== c) {
    const limiter = c.createDynamicsCompressor()
    limiter.threshold.value = -1
    limiter.knee.value = 0
    limiter.ratio.value = 20
    limiter.attack.value = 0.002
    limiter.release.value = 0.1
    limiter.connect(c.destination)
    master = c.createGain()
    master.gain.value = MASTER_GAIN
    master.connect(limiter)
  }
  return master
}

function getNoiseBuffer(c: AudioContext): AudioBuffer {
  if (!noiseBuffer || noiseBuffer.sampleRate !== c.sampleRate) {
    const len = Math.floor(c.sampleRate * 0.08)
    noiseBuffer = c.createBuffer(1, len, c.sampleRate)
    const data = noiseBuffer.getChannelData(0)
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1
  }
  return noiseBuffer
}

/** 僅在開啟互動音效時建立或恢復 AudioContext，避免平時瀏覽與切頁初始化音訊裝置。 */
export function unlockSound(): void {
  if (!getSettings().sound) return
  const c = getAudioContext()
  if (c && c.state !== 'running') void c.resume()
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
    noiseBuffer = null
    master = null
  })
}

/** 在設定開啟音效的前提下取得可用的 AudioContext 並執行排程。 */
function withAudio(play: (c: AudioContext) => void): void {
  if (!getSettings().sound) return
  const c = getAudioContext()
  if (!c) return
  if (c.state === 'running') {
    play(c)
    return
  }
  void c.resume().then(() => {
    if (ctx === c && c.state === 'running') play(c)
  })
}

/** 短促帶通雜訊：模擬木槌或實體按鍵的起音瞬態。 */
function noiseBurst(
  c: AudioContext,
  start: number,
  duration: number,
  freq: number,
  q: number,
  volume: number,
): void {
  const t = c.currentTime + start
  const src = c.createBufferSource()
  src.buffer = getNoiseBuffer(c)
  const filter = c.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.setValueAtTime(freq, t)
  filter.Q.setValueAtTime(q, t)
  const gain = c.createGain()
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(volume, t + 0.0015)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  src.connect(filter).connect(gain).connect(output(c))
  src.start(t)
  src.stop(t + duration + 0.01)
}

/** 短促低通主體音：供各物理按鈕家族組合不同重量與清晰度。 */
function bodyTone(
  c: AudioContext,
  start: number,
  fromHz: number,
  toHz: number,
  duration: number,
  cutoff: number,
  volume: number,
  type: OscillatorType = 'sine',
): void {
  const t = c.currentTime + start
  const osc = c.createOscillator()
  const filter = c.createBiquadFilter()
  const gain = c.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(fromHz, t)
  osc.frequency.exponentialRampToValueAtTime(toHz, t + duration * 0.72)
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(cutoff, t)
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(volume, t + 0.002)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  osc.connect(filter).connect(gain).connect(output(c))
  osc.start(t)
  osc.stop(t + duration + 0.015)
}

/** A1 溫潤木琴音色：低通濾波包絡＋木琴四次泛音＋木槌瞬態。 */
function marimbaNote(
  c: AudioContext,
  freq: number,
  start: number,
  duration: number,
  volume = 0.24,
  brightness = 1,
): void {
  const t = c.currentTime + start

  const body = c.createOscillator()
  const bodyFilter = c.createBiquadFilter()
  const bodyGain = c.createGain()
  body.type = 'triangle'
  body.frequency.setValueAtTime(freq * 1.008, t)
  body.frequency.exponentialRampToValueAtTime(freq, t + 0.014)

  bodyFilter.type = 'lowpass'
  bodyFilter.frequency.setValueAtTime(
    Math.min(4200, freq * 4.5 * brightness),
    t,
  )
  bodyFilter.frequency.exponentialRampToValueAtTime(
    Math.max(320, freq * 1.35),
    t + Math.min(0.12, duration * 0.45),
  )

  bodyGain.gain.setValueAtTime(0.0001, t)
  bodyGain.gain.linearRampToValueAtTime(volume, t + 0.004)
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, t + duration)

  body.connect(bodyFilter).connect(bodyGain).connect(output(c))
  body.start(t)
  body.stop(t + duration + 0.03)

  // 木琴木條特有的短促高泛音（約 3.98 倍基頻），收得極快以增加彈性
  const overtone = c.createOscillator()
  const overGain = c.createGain()
  overtone.type = 'sine'
  overtone.frequency.setValueAtTime(freq * 3.98, t)
  overGain.gain.setValueAtTime(0.0001, t)
  overGain.gain.linearRampToValueAtTime(volume * 0.16 * brightness, t + 0.002)
  overGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.035)
  overtone.connect(overGain).connect(output(c))
  overtone.start(t)
  overtone.stop(t + 0.05)

  noiseBurst(c, start, 0.014, Math.min(2400, freq * 2.2), 2.2, volume * 0.16)
}

/** 輕透高音玻璃泛音：用於完美作答尾聲點綴。 */
function glassNote(
  c: AudioContext,
  freq: number,
  start: number,
  duration: number,
  volume = 0.09,
): void {
  const t = c.currentTime + start
  const osc1 = c.createOscillator()
  const g1 = c.createGain()
  osc1.type = 'sine'
  osc1.frequency.setValueAtTime(freq, t)
  g1.gain.setValueAtTime(0.0001, t)
  g1.gain.linearRampToValueAtTime(volume, t + 0.005)
  g1.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  osc1.connect(g1).connect(output(c))
  osc1.start(t)
  osc1.stop(t + duration + 0.03)

  const osc2 = c.createOscillator()
  const g2 = c.createGain()
  osc2.type = 'sine'
  osc2.frequency.setValueAtTime(freq * 2, t)
  g2.gain.setValueAtTime(0.0001, t)
  g2.gain.linearRampToValueAtTime(volume * 0.18, t + 0.004)
  g2.gain.exponentialRampToValueAtTime(0.0001, t + duration * 0.45)
  osc2.connect(g2).connect(output(c))
  osc2.start(t)
  osc2.stop(t + duration * 0.5 + 0.02)
}

// --- 6 類物理互動音效 ---

/** 1. 立體實心大按鈕（3–4px 下壓厚度）：紮實按壓＋微亮彈回。 */
export function playCtaSound(): void {
  withAudio((c) => {
    bodyTone(c, 0, 320, 175, 0.042, 1150, 0.14, 'triangle')
    bodyTone(c, 0.01, 520, 620, 0.045, 1900, 0.06, 'sine')
    noiseBurst(c, 0, 0.012, 1600, 1.8, 0.045)
  })
}

/** 2. 立體中小按鈕（3px 彈回，含步進器）：清脆中等鍵帽聲，dir 可依加減微調高低。 */
export function playMediumSound(dir: -1 | 0 | 1 = 0): void {
  withAudio((c) => {
    const mul = dir > 0 ? 1.12 : dir < 0 ? 0.88 : 1
    bodyTone(c, 0, 560 * mul, 330 * mul, 0.024, 1800, 0.085, 'sine')
    noiseBurst(c, 0, 0.009, 2300 * mul, 2.2, 0.036)
  })
}

/** 3. 鎖定式立體鈕／題目選項卡：選中卡入＋微高定位音；取消柔和退開。 */
export function playLatchSound(on = true): void {
  withAudio((c) => {
    if (on) {
      bodyTone(c, 0, 420, 250, 0.028, 1300, 0.11, 'sine')
      bodyTone(c, 0.016, 620, 660, 0.036, 2000, 0.05, 'sine')
      noiseBurst(c, 0, 0.01, 2000, 2.3, 0.035)
    } else {
      bodyTone(c, 0, 340, 210, 0.026, 1100, 0.085, 'sine')
      noiseBurst(c, 0, 0.008, 1500, 2.2, 0.025)
    }
  })
}

/** 4. 連體凸起切換器（導覽列、SegmentedControl）：依左右方向微調音高的琴鍵換檔聲。 */
export function playTabSound(forward = true): void {
  withAudio((c) => {
    if (forward) {
      bodyTone(c, 0, 440, 520, 0.028, 1600, 0.075, 'sine')
      noiseBurst(c, 0, 0.008, 2100, 2.5, 0.024)
    } else {
      bodyTone(c, 0, 480, 390, 0.028, 1500, 0.075, 'sine')
      noiseBurst(c, 0, 0.008, 1850, 2.5, 0.024)
    }
  })
}

/** 5. 滑動撥桿開關（iOS switch）：極短乾脆的高／低滑桿到位聲。 */
export function playSwitchSound(on = true): void {
  withAudio((c) => {
    if (on) {
      bodyTone(c, 0, 740, 920, 0.018, 2400, 0.055, 'sine')
      noiseBurst(c, 0, 0.006, 3000, 2.8, 0.026)
    } else {
      bodyTone(c, 0, 620, 460, 0.018, 2000, 0.05, 'sine')
      noiseBurst(c, 0, 0.006, 2300, 2.8, 0.022)
    }
  })
}

/** 5b. 檔位拉桿（Slider）：依檔位位置（0..1）微調音高的清脆磁吸卡位聲。 */
export function playDetentSound(ratio = 0.5): void {
  withAudio((c) => {
    const r = Math.min(1, Math.max(0, ratio))
    const base = 540 + r * 300
    bodyTone(c, 0, base, base * 1.18, 0.016, 2300, 0.048, 'sine')
    noiseBurst(c, 0, 0.005, 2200 + r * 900, 2.8, 0.022)
  })
}

/**
 * 6a. 平面無框操作（設定列表列、無框關閉鈕、掌握度圓環、調整鈕、遮罩揭開）：極輕氣音輕觸。
 * 傳入 ratio（0..1）時依位置微調音高，用於滑動切換圖表節點，同拉桿卡位聲的高低變化
 */
export function playFlatSound(ratio?: number): void {
  withAudio((c) => {
    const mul =
      ratio === undefined ? 1 : 0.8 + Math.min(1, Math.max(0, ratio)) * 0.45
    bodyTone(c, 0, 860 * mul, 680 * mul, 0.013, 2600, 0.032, 'sine')
    noiseBurst(c, 0, 0.005, 3200 * mul, 2.4, 0.018)
  })
}

/** 6b. 展開／收合摺疊區塊（details / summary、更新紀錄歷史條目）：輕柔翻頁掃氣聲。 */
export function playFoldSound(opening = true): void {
  withAudio((c) => {
    const t = c.currentTime
    const src = c.createBufferSource()
    src.buffer = getNoiseBuffer(c)
    const filter = c.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.setValueAtTime(2.0, t)
    filter.frequency.setValueAtTime(opening ? 1200 : 2200, t)
    filter.frequency.exponentialRampToValueAtTime(
      opening ? 2400 : 1100,
      t + 0.04,
    )
    const gain = c.createGain()
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.linearRampToValueAtTime(0.026, t + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.045)
    src.connect(filter).connect(gain).connect(output(c))
    src.start(t)
    src.stop(t + 0.055)
  })
}

// --- 全站統一「按下即響＋觸控防滑動誤觸」互動音引擎 ---

const CTA_SELECTOR = [
  '.practice-start-btn',
  '.review-start-btn',
  '.pvqc-start-button',
  '.quiz-feedback-btn',
  '.quiz-retry-intro-btn:not(.quiz-retry-intro-exit)',
  '.finish-button',
  '.next-stage-button',
  '.dialog-confirm',
  '.install-button',
  '.transfer-button.primary',
  '.settings-action-button.primary',
  '.stats-primary-btn',
  '.nickname-save-btn',
].join(', ')

const FLAT_SELECTOR = [
  '.settings-list-group-item',
  '.single-bank > .close-btn',
  '.single-bank > .mastery-btn',
  '.single-bank .masked',
  '.practice-adjust-btn',
  '.quiz-skip-listening',
  '.delete-btn',
  '.stats-edit-btn',
  '.subject-picker-list > button',
].join(', ')

const LATCH_TOGGLE_SELECTOR = [
  '.spelling-toggle',
  '.mode-card',
  '.filter-switch',
].join(', ')

const INTERACTIVE_SELECTOR = [
  'button',
  'summary',
  '.navigate-links > a',
  'label.settings-list-group-item',
  'label.practice-option',
  '[data-sound]',
].join(', ')

function isDisabledControl(el: Element): boolean {
  if (
    el.getAttribute('aria-disabled') === 'true' ||
    el.classList.contains('disabled')
  ) {
    return true
  }
  if (el instanceof HTMLButtonElement && el.disabled) return true
  const input = el.querySelector<HTMLInputElement>('input')
  if (input?.disabled) return true
  return false
}

/** 依元件實際 DOM 造型與當前狀態，決定對應的物理音效（不需要發聲時回傳 null）。 */
function resolveControlSound(
  target: EventTarget | null,
): { control: Element; play: () => void } | null {
  if (!(target instanceof Element)) return null
  // 可拖動的 Switch / Slider 由元件本身在實際切換或跨檔位時精準發聲（點外層 label 文字仍走下方邏輯）
  if (target.closest('.switch-control, .slider-control')) return null
  const control = target.closest(INTERACTIVE_SELECTOR)
  if (!control) return null

  if (
    control.getAttribute('data-sound') === 'none' ||
    control.closest('[data-sound="none"]') ||
    isDisabledControl(control)
  ) {
    return null
  }

  // 4a. 底部導覽列分頁切換（依方向微調音高，點目前分頁不發聲）
  if (control.matches('.navigate-links > a')) {
    if (control.getAttribute('data-active') === 'true') return null
    const siblings = Array.from(
      control.parentElement?.querySelectorAll<Element>(':scope > a') ?? [],
    )
    const activeIndex = siblings.findIndex(
      (a) => a.getAttribute('data-active') === 'true',
    )
    const targetIndex = siblings.indexOf(control)
    const forward = activeIndex < 0 || targetIndex > activeIndex
    return { control, play: () => playTabSound(forward) }
  }

  // 4b. 連體選擇器／篩選器（SegmentedControl：依左右方向微調音高，點目前項不發聲）
  if (control.matches('.segmented-control > button')) {
    if (control.classList.contains('active')) return null
    const siblings = Array.from(
      control.parentElement?.querySelectorAll<Element>(':scope > button') ?? [],
    )
    const activeIndex = siblings.findIndex((b) =>
      b.classList.contains('active'),
    )
    const targetIndex = siblings.indexOf(control)
    const forward = activeIndex < 0 || targetIndex > activeIndex
    return { control, play: () => playTabSound(forward) }
  }

  // 5. 滑動撥桿開關（含點擊其外層 label）
  const switchInput = control.matches('input[role="switch"]')
    ? (control as HTMLInputElement)
    : control.querySelector<HTMLInputElement>('input[role="switch"]')
  if (switchInput) {
    const nextOn = !switchInput.checked
    return { control, play: () => playSwitchSound(nextOn) }
  }

  // 6b. 摺疊展開／收合（<details><summary> 或標記 data-sound="fold" 的元件如更新紀錄）
  if (control.tagName === 'SUMMARY') {
    const details = control.closest('details')
    const opening = !(details?.open ?? false)
    return { control, play: () => playFoldSound(opening) }
  }
  if (control.getAttribute('data-sound') === 'fold') {
    const opening = control.getAttribute('aria-expanded') !== 'true'
    return { control, play: () => playFoldSound(opening) }
  }

  // 設定頁深淺主題單選列（已選中的不再重複發聲）
  if (control.matches('label.settings-list-group-item')) {
    const radio = control.querySelector<HTMLInputElement>('input[type="radio"]')
    if (!radio || radio.checked) return null
    return { control, play: playFlatSound }
  }

  // 3a. 題目大選項卡（已揭曉鎖定不發聲；單選重按已選項不發聲；多選依勾選／取消切換高低）
  if (control.matches('.options button.option')) {
    const optionsEl = control.closest('.options')
    if (optionsEl?.classList.contains('revealed')) return null
    const isSelected =
      control.classList.contains('selected') ||
      control.getAttribute('aria-pressed') === 'true'
    const isMulti = optionsEl?.classList.contains('multiple-choice-options')
    if (isSelected && !isMulti) return null
    return { control, play: () => playLatchSound(!isSelected) }
  }

  // 3b. 鎖定式切換立體鈕（包含 Spelling、PVQC 類型卡、歷史篩選鈕）
  if (control.matches(LATCH_TOGGLE_SELECTOR)) {
    const isOn =
      control.classList.contains('selected') ||
      control.classList.contains('active') ||
      control.getAttribute('aria-pressed') === 'true'
    return { control, play: () => playLatchSound(!isOn) }
  }

  // 6a. 單字模糊遮罩（已顯示中重按不再發聲）
  if (control.matches('.single-bank .masked')) {
    if (control.classList.contains('revealed')) return null
    return { control, play: playFlatSound }
  }

  // 6a. 平面無框操作按鈕
  if (control.matches(FLAT_SELECTOR)) {
    return { control, play: playFlatSound }
  }

  // 1. 立體實心大按鈕
  if (control.matches(CTA_SELECTOR)) {
    return { control, play: playCtaSound }
  }

  // 2. 其餘標準立體中小按鈕
  if (control.tagName === 'BUTTON') {
    return { control, play: () => playMediumSound(0) }
  }

  return null
}

/**
 * 掛載全站物理互動音效（於 App 根層呼叫一次）：
 * - 滑鼠／觸控筆：pointerdown 立即發聲（0ms），放開 click 不重複。
 * - 手機觸控：pointerdown 後等待 55ms 滑動判定期，拖曳捲動即取消；未滑動則在按住當下發聲，
 *   快點放開則由 click 補播唯一一次。
 * - 鍵盤操作（Enter / Space）：於 click 發聲一次。
 */
export function enableUiSound(): () => void {
  if (typeof document === 'undefined') return () => {}

  interface PendingPress {
    pointerId: number
    control: Element
    play: () => void
    startX: number
    startY: number
    timer: ReturnType<typeof setTimeout> | null
    played: boolean
    cancelled: boolean
    timestamp: number
    clickHandledAt: number | null
  }

  let pending: PendingPress | null = null

  const clearPendingTimer = (): void => {
    if (pending?.timer !== null && pending?.timer !== undefined) {
      clearTimeout(pending.timer)
      pending.timer = null
    }
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (!getSettings().sound) return
    if (event.pointerType !== 'touch' && event.button !== 0) return

    clearPendingTimer()
    pending = null

    const resolved = resolveControlSound(event.target)
    if (!resolved) return

    const press: PendingPress = {
      pointerId: event.pointerId,
      control: resolved.control,
      play: resolved.play,
      startX: event.clientX,
      startY: event.clientY,
      timer: null,
      played: false,
      cancelled: false,
      timestamp: performance.now(),
      clickHandledAt: null,
    }
    pending = press

    if (event.pointerType !== 'touch') {
      // 滑鼠／觸控筆：hover 不會進 pointerdown，按下瞬間 0ms 立即發聲
      press.played = true
      press.play()
      return
    }

    // 手機觸控：等 55ms 確認不是滑動捲頁，且 AudioContext 已處於 running 時立即在按住當下發聲；
    // 若 AudioContext 尚未解鎖（首次操作），保留給隨後的 click 手勢完成解鎖並播放唯一一次
    press.timer = setTimeout(() => {
      if (pending !== press || press.cancelled) return
      press.timer = null
      if (ctx && ctx.state === 'running') {
        press.played = true
        press.play()
      }
    }, TOUCH_HOLD_MS)
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (!pending || event.pointerId !== pending.pointerId) return
    if (pending.played || pending.cancelled) return
    const dx = event.clientX - pending.startX
    const dy = event.clientY - pending.startY
    if (Math.hypot(dx, dy) > TOUCH_SCROLL_SLOP_PX) {
      clearPendingTimer()
      pending.cancelled = true
    }
  }

  const onPointerUpOrCancel = (event: PointerEvent): void => {
    if (!pending || event.pointerId !== pending.pointerId) return
    clearPendingTimer()
    if (event.type === 'pointercancel') {
      pending.cancelled = true
    }
  }

  const onClick = (event: MouseEvent): void => {
    if (!getSettings().sound) {
      clearPendingTimer()
      pending = null
      return
    }

    const current = pending
    const isSamePress =
      current !== null &&
      performance.now() - current.timestamp < 1500 &&
      event.target instanceof Node &&
      (current.control === event.target ||
        current.control.contains(event.target))

    if (isSamePress && current) {
      clearPendingTimer()
      const now = performance.now()
      // 點擊 <label> 時瀏覽器會同幀補發一個指向內部 <input> 的合成 click，短時間內直接略過
      if (
        current.clickHandledAt !== null &&
        now - current.clickHandledAt < 50
      ) {
        return
      }
      current.clickHandledAt = now
      // 已在 pointerdown／按住期間發過聲，或已被捲動取消 → 不重複播
      if (current.played || current.cancelled) return
      // 極快觸控點擊（< 55ms）或首次觸控解鎖 → 於此播放唯一一次
      current.played = true
      current.play()
      return
    }

    pending = null
    // 鍵盤操作（Enter / Space）或非成對 click：直接依元件造型發聲一次
    const resolved = resolveControlSound(event.target)
    if (resolved) resolved.play()
  }

  document.addEventListener('pointerdown', onPointerDown, { capture: true })
  document.addEventListener('pointermove', onPointerMove, {
    capture: true,
    passive: true,
  })
  document.addEventListener('pointerup', onPointerUpOrCancel, { capture: true })
  document.addEventListener('pointercancel', onPointerUpOrCancel, {
    capture: true,
  })
  document.addEventListener('click', onClick, { capture: true })

  return () => {
    clearPendingTimer()
    pending = null
    document.removeEventListener('pointerdown', onPointerDown, {
      capture: true,
    })
    document.removeEventListener('pointermove', onPointerMove, {
      capture: true,
    })
    document.removeEventListener('pointerup', onPointerUpOrCancel, {
      capture: true,
    })
    document.removeEventListener('pointercancel', onPointerUpOrCancel, {
      capture: true,
    })
    document.removeEventListener('click', onClick, { capture: true })
  }
}

// --- 作答語意回饋（A1 溫潤木琴） ---

/**
 * 答對／答錯回饋音（A1 溫潤木琴）：
 * - 答對：依連對次數 streak（1 起算）沿五聲音階上移至高八度，下一題從最低重新循環；
 *   每輪第 3 階起補第三個清亮和聲。
 * - 答錯：柔和木質雙悶響，清楚提示但不刺耳。
 */
export function playFeedbackSound(correct: boolean, streak = 1): void {
  withAudio((c) => {
    if (correct) {
      const step = Math.max(0, streak - 1) % COMBO_SEMITONES.length
      const shift = semitone(COMBO_SEMITONES[step])
      marimbaNote(c, 523.25 * shift, 0, 0.26, 0.22, 0.95)
      marimbaNote(c, 659.25 * shift, 0.065, 0.36, 0.25, 1.05)
      if (step >= 2) {
        marimbaNote(c, 783.99 * shift, 0.13, 0.38, 0.18, 1.1)
      }
    } else {
      bodyTone(c, 0, 250, 145, 0.032, 1000, 0.22, 'sine')
      noiseBurst(c, 0, 0.011, 1700, 2.4, 0.075)
      bodyTone(c, 0.085, 205, 118, 0.032, 950, 0.22, 'sine')
      noiseBurst(c, 0.085, 0.011, 1500, 2.4, 0.07)
      marimbaNote(c, 220, 0.085, 0.19, 0.11, 0.4)
    }
  })
}

/** 進入「再練一次」錯題階段：輕快三音上行過渡。 */
export function playRetryIntroSound(): void {
  withAudio((c) => {
    marimbaNote(c, 440, 0, 0.2, 0.18, 0.8)
    marimbaNote(c, 523.25, 0.08, 0.24, 0.2, 0.9)
    marimbaNote(c, 587.33, 0.16, 0.34, 0.22, 1.0)
  })
}

/** 多階段測驗進入下一階段（如 PVQC 切段）：清脆兩音上行提示。 */
export function playStageNextSound(): void {
  withAudio((c) => {
    marimbaNote(c, 493.88, 0, 0.2, 0.17, 0.85)
    marimbaNote(c, 659.25, 0.075, 0.3, 0.2, 1.0)
  })
}

/**
 * 結算概況雙色進度條分段推進點綴音（溫潤低音量木琴單音）：
 * - kind === 'first'（藍色第一次答對推進）：柔和 D5 起音
 * - kind === 'retry'（橘色再練答對接力推進）：往上跳至 F#5，呼應「補回來了」的上行感
 */
export function playSummaryStepSound(kind: 'first' | 'retry'): void {
  withAudio((c) => {
    if (kind === 'first') {
      marimbaNote(c, 440, 0, 0.22, 0.12, 0.85)
    } else {
      marimbaNote(c, 523.25, 0, 0.24, 0.14, 0.95)
    }
  })
}

/**
 * 測驗／練習結算完成音：
 * - passed 為 true（及格或達 70% 以上）：正向 G 大調木琴四音收尾。
 * - passed 為 false：柔和中性的兩音結束，代表告一段落。
 */
export function playCompleteSound(passed: boolean): void {
  withAudio((c) => {
    if (passed) {
      marimbaNote(c, 392, 0, 0.35, 0.2, 0.9)
      marimbaNote(c, 493.88, 0.08, 0.35, 0.2, 0.95)
      marimbaNote(c, 587.33, 0.16, 0.45, 0.22, 1.0)
      marimbaNote(c, 783.99, 0.25, 0.65, 0.24, 1.1)
    } else {
      marimbaNote(c, 440, 0, 0.32, 0.16, 0.7)
      marimbaNote(c, 392, 0.11, 0.45, 0.17, 0.65)
    }
  })
}

/**
 * 完美作答（全對）：跟畫面上圖示動畫對齊（Quiz.scss 的 quiz-perfect-charge）
 * 0.35 秒起木琴階梯蓄力 → 1.18 秒 D 大預備和弦 → 1.4 秒放到最大時 G 大木琴綻放＋高音玻璃點綴。
 */
export function playPerfectSound(): void {
  withAudio((c) => {
    ;[392, 440, 493.88, 523.25, 587.33, 659.25].forEach((f, i) => {
      marimbaNote(c, f, 0.35 + i * 0.12, 0.24, 0.11 + i * 0.015, 0.8 + i * 0.05)
    })
    ;[440, 587.33, 739.99].forEach((f, i) => {
      marimbaNote(c, f, 1.18 + i * 0.02, 0.22, 0.16, 1.0)
    })
    ;[392, 493.88, 587.33, 783.99].forEach((f, i) => {
      marimbaNote(c, f, 1.4 + i * 0.025, 0.95, 0.18, 1.15)
    })
    glassNote(c, 1174.66, 1.48, 0.75, 0.09)
    glassNote(c, 1567.98, 1.56, 0.85, 0.08)
  })
}

/** 溫潤低頻托底（低通三角波＋次八度正弦波），替掌握度提升音效提供厚度與體積感。 */
function bassPad(
  c: AudioContext,
  freq: number,
  start: number,
  duration: number,
  volume = 0.22,
): void {
  const t = c.currentTime + start
  const osc = c.createOscillator()
  const sub = c.createOscillator()
  const filter = c.createBiquadFilter()
  const gain = c.createGain()

  osc.type = 'triangle'
  osc.frequency.setValueAtTime(freq, t)
  sub.type = 'sine'
  sub.frequency.setValueAtTime(freq * 0.5, t)

  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(freq * 3.2, t)
  filter.frequency.exponentialRampToValueAtTime(
    Math.max(140, freq * 1.4),
    t + duration,
  )

  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(volume, t + 0.045)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)

  osc.connect(filter)
  sub.connect(filter)
  filter.connect(gain).connect(output(c))

  osc.start(t)
  sub.start(t)
  osc.stop(t + duration + 0.05)
  sub.stop(t + duration + 0.05)
}

/** 蓄力低頻推升（用於大節點與 100% 蓄力前導）。 */
function riserSwell(
  c: AudioContext,
  fromHz: number,
  toHz: number,
  start: number,
  duration: number,
  volume = 0.11,
): void {
  const t = c.currentTime + start
  const osc = c.createOscillator()
  const filter = c.createBiquadFilter()
  const gain = c.createGain()

  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(fromHz, t)
  osc.frequency.exponentialRampToValueAtTime(toHz, t + duration)

  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(260, t)
  filter.frequency.exponentialRampToValueAtTime(1600, t + duration)

  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(volume, t + duration * 0.85)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration + 0.08)

  osc.connect(filter).connect(gain).connect(output(c))
  osc.start(t)
  osc.stop(t + duration + 0.1)
}

/**
 * 掌握度提升音效（提案 A・能量匯聚多層次音景）：
 * - 'small'（小幅提升）：G3 低頻托底＋溫潤 G 大調三音上行與輕透高音尾韻。
 * - 'milestone'（跨越 10%/20%/30%…大節點）：三拍蓄力上行＋低頻推升 → 0.6s 衝擊落點飽滿和弦＋雙鐘聲尾韻。
 * - 'complete'（100% 完全掌握）：六音蓄力推進 → 0.8s 預備屬和弦 → 1.05s C 大調雙八度終章大綻放。
 */
export function playMasteryUpSound(
  tier: 'small' | 'milestone' | 'complete' = 'small',
): void {
  withAudio((c) => {
    if (tier === 'small') {
      bassPad(c, 196.0, 0, 0.85, 0.18)
      marimbaNote(c, 392.0, 0, 0.42, 0.18, 0.92)
      marimbaNote(c, 493.88, 0.11, 0.46, 0.2, 1.0)
      marimbaNote(c, 587.33, 0.22, 0.68, 0.22, 1.08)
      glassNote(c, 1174.66, 0.24, 0.72, 0.065)
      return
    }

    if (tier === 'milestone') {
      marimbaNote(c, 392.0, 0, 0.25, 0.15, 0.88)
      marimbaNote(c, 440.0, 0.16, 0.25, 0.17, 0.94)
      marimbaNote(c, 493.88, 0.32, 0.28, 0.19, 1.0)
      riserSwell(c, 196.0, 392.0, 0.06, 0.52, 0.11)

      bassPad(c, 196.0, 0.6, 1.45, 0.26)
      ;[392.0, 493.88, 587.33, 783.99].forEach((f, i) => {
        marimbaNote(c, f, 0.62 + i * 0.03, 0.95, 0.2, 1.1)
      })
      glassNote(c, 1174.66, 0.68, 1.1, 0.09)
      glassNote(c, 1567.98, 0.78, 1.2, 0.08)
      return
    }

    // complete（100% 完全掌握）
    riserSwell(c, 130.81, 261.63, 0, 0.62, 0.12)
    ;[392.0, 440.0, 493.88, 523.25, 587.33, 659.25].forEach((f, i) => {
      marimbaNote(c, f, 0.08 + i * 0.11, 0.32, 0.15 + i * 0.014, 0.85 + i * 0.04)
    })
    bassPad(c, 196.0, 0.78, 0.4, 0.2)
    ;[493.88, 587.33, 783.99].forEach((f, i) => {
      marimbaNote(c, f, 0.8 + i * 0.02, 0.32, 0.18, 1.0)
    })
    bassPad(c, 130.81, 1.02, 1.95, 0.3)
    bassPad(c, 261.63, 1.04, 1.8, 0.2)
    ;[523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      marimbaNote(c, f, 1.05 + i * 0.035, 1.25, 0.22, 1.15)
    })
    glassNote(c, 1318.51, 1.16, 1.45, 0.1)
    glassNote(c, 1567.98, 1.26, 1.55, 0.095)
    glassNote(c, 2093.0, 1.38, 1.6, 0.075)
  })
}
