import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mockGetSettings = vi.fn()

vi.mock('@/data/settingsStore', () => ({
  getSettings: () => mockGetSettings(),
}))

import {
  enableUiSound,
  playCompleteSound,
  playCtaSound,
  playFeedbackSound,
  playFlatSound,
  playFoldSound,
  playLatchSound,
  playMediumSound,
  playPerfectSound,
  playRetryIntroSound,
  playStageNextSound,
  playSummaryStepSound,
  playSwitchSound,
  playTabSound,
  unlockSound,
} from '../sound'

function createMockAudioContext(initialState: AudioContextState = 'running') {
  const oscillators: Array<{ type: string; started: boolean }> = []
  const noiseSources: Array<{ started: boolean }> = []

  const makeParam = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  })

  const makeNode = () => {
    const node = {
      connect: vi.fn(() => node),
    }
    return node
  }

  const instance = {
    state: initialState,
    sampleRate: 44100,
    currentTime: 0,
    destination: {},
    resume: vi.fn(async () => {
      instance.state = 'running'
    }),
    close: vi.fn(async () => {
      instance.state = 'closed'
    }),
    createBuffer: vi.fn((_ch: number, len: number, sampleRate: number) => ({
      sampleRate,
      getChannelData: () => new Float32Array(len),
    })),
    createBufferSource: vi.fn(() => {
      const record = { started: false }
      noiseSources.push(record)
      const base = makeNode()
      return {
        ...base,
        buffer: null,
        start: vi.fn(() => {
          record.started = true
        }),
        stop: vi.fn(),
      }
    }),
    createOscillator: vi.fn(() => {
      const record = { type: 'sine', started: false }
      oscillators.push(record)
      const base = makeNode()
      return {
        ...base,
        get type() {
          return record.type
        },
        set type(v: string) {
          record.type = v
        },
        frequency: makeParam(),
        start: vi.fn(() => {
          record.started = true
        }),
        stop: vi.fn(),
      }
    }),
    createBiquadFilter: vi.fn(() => ({
      ...makeNode(),
      type: 'lowpass',
      frequency: makeParam(),
      Q: makeParam(),
    })),
    createGain: vi.fn(() => ({
      ...makeNode(),
      gain: makeParam(),
      context: instance,
    })),
    createDynamicsCompressor: vi.fn(() => ({
      ...makeNode(),
      threshold: makeParam(),
      knee: makeParam(),
      ratio: makeParam(),
      attack: makeParam(),
      release: makeParam(),
    })),
  }

  return { instance, oscillators, noiseSources }
}

function makePointerEvent(
  type: string,
  init: {
    pointerType?: string
    pointerId?: number
    button?: number
    clientX?: number
    clientY?: number
  } = {},
): Event {
  const ev = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperties(ev, {
    pointerType: { value: init.pointerType ?? 'mouse' },
    pointerId: { value: init.pointerId ?? 1 },
    button: { value: init.button ?? 0 },
    clientX: { value: init.clientX ?? 10 },
    clientY: { value: init.clientY ?? 10 },
  })
  return ev
}

describe('sound', () => {
  const originalAudioContext = globalThis.AudioContext

  beforeEach(() => {
    mockGetSettings.mockReturnValue({ sound: true })
  })

  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(document, 'hidden', {
      value: true,
      configurable: true,
    })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'hidden', {
      value: false,
      configurable: true,
    })
    globalThis.AudioContext = originalAudioContext
    vi.clearAllMocks()
  })

  it('關閉音效設定時不建立 AudioContext 也不播放任何聲音', () => {
    mockGetSettings.mockReturnValue({ sound: false })
    const ctor = vi.fn()
    globalThis.AudioContext = ctor as unknown as typeof AudioContext

    playCtaSound()
    playMediumSound(1)
    playLatchSound(true)
    playTabSound(true)
    playSwitchSound(true)
    playFlatSound()
    playFoldSound(true)
    playFeedbackSound(true, 3)
    playRetryIntroSound()
    playStageNextSound()
    playSummaryStepSound('first')
    playSummaryStepSound('retry')
    playCompleteSound(true)
    playPerfectSound()

    expect(ctor).not.toHaveBeenCalled()
  })

  it('6 類物理音色與循環連對木琴均可正常發聲，且第 7 連對回到最低音循環', () => {
    const { instance, oscillators, noiseSources } = createMockAudioContext()
    globalThis.AudioContext = vi.fn(function () {
      return instance
    }) as unknown as typeof AudioContext

    playFeedbackSound(true, 1)
    expect(oscillators.length).toBe(4)
    expect(noiseSources.length).toBe(2)

    oscillators.length = 0
    noiseSources.length = 0

    playFeedbackSound(true, 3)
    expect(oscillators.length).toBe(6)
    expect(noiseSources.length).toBe(3)

    oscillators.length = 0
    noiseSources.length = 0

    playFeedbackSound(true, 7)
    expect(oscillators.length).toBe(4)
    expect(noiseSources.length).toBe(2)

    expect(() => {
      playCtaSound()
      playMediumSound(-1)
      playMediumSound(0)
      playMediumSound(1)
      playLatchSound(true)
      playLatchSound(false)
      playTabSound(true)
      playTabSound(false)
      playSwitchSound(true)
      playSwitchSound(false)
      playFlatSound()
      playFoldSound(true)
      playFoldSound(false)
      playFeedbackSound(false)
      playRetryIntroSound()
      playStageNextSound()
      playSummaryStepSound('first')
      playSummaryStepSound('retry')
      playCompleteSound(true)
      playCompleteSound(false)
      playPerfectSound()
    }).not.toThrow()
    expect(oscillators.every((o) => o.started)).toBe(true)
  })

  it('AudioContext 處於 suspended 時會先 resume 再播放', async () => {
    const { instance, oscillators } = createMockAudioContext('suspended')
    globalThis.AudioContext = vi.fn(function () {
      return instance
    }) as unknown as typeof AudioContext

    playSwitchSound(true)
    expect(instance.resume).toHaveBeenCalledTimes(1)

    await Promise.resolve()
    expect(oscillators.length).toBeGreaterThan(0)
  })

  it('enableUiSound：滑鼠按下 0ms 即響且放開不重複，並依元件造型自動分類', () => {
    const { instance, oscillators, noiseSources } = createMockAudioContext()
    globalThis.AudioContext = vi.fn(function () {
      return instance
    }) as unknown as typeof AudioContext

    const cleanup = enableUiSound()
    const ctaBtn = document.createElement('button')
    ctaBtn.className = 'practice-start-btn'
    const silentBtn = document.createElement('button')
    silentBtn.setAttribute('data-sound', 'none')
    const disabledBtn = document.createElement('button')
    disabledBtn.disabled = true
    const details = document.createElement('details')
    const summary = document.createElement('summary')
    details.append(summary)
    const switchLabel = document.createElement('label')
    switchLabel.className = 'settings-list-group-item action'
    const switchInput = document.createElement('input')
    switchInput.type = 'checkbox'
    switchInput.setAttribute('role', 'switch')
    switchLabel.append(switchInput)

    document.body.append(ctaBtn, silentBtn, disabledBtn, details, switchLabel)

    try {
      // 1. 立體大按鈕：pointerdown 立刻播放（2 顆振盪器），隨後的 click 不重複播
      ctaBtn.dispatchEvent(makePointerEvent('pointerdown'))
      expect(oscillators.length).toBe(2)
      ctaBtn.dispatchEvent(makePointerEvent('pointerup'))
      ctaBtn.click()
      expect(oscillators.length).toBe(2)

      // 2. 排除與停用按鈕均不發聲
      oscillators.length = 0
      noiseSources.length = 0
      silentBtn.dispatchEvent(makePointerEvent('pointerdown'))
      silentBtn.click()
      disabledBtn.dispatchEvent(makePointerEvent('pointerdown'))
      disabledBtn.click()
      expect(oscillators.length).toBe(0)
      expect(noiseSources.length).toBe(0)

      // 3. 摺疊 summary：播放掃氣音（無振盪器，1 顆雜訊源）
      summary.dispatchEvent(makePointerEvent('pointerdown'))
      summary.click()
      expect(oscillators.length).toBe(0)
      expect(noiseSources.length).toBe(1)

      // 4. 點擊外層 label 帶出內部 input 的合成 click 時不重複發聲
      oscillators.length = 0
      switchLabel.dispatchEvent(makePointerEvent('pointerdown'))
      expect(oscillators.length).toBe(1)
      switchLabel.click()
      switchInput.click()
      expect(oscillators.length).toBe(1)
    } finally {
      cleanup()
      ctaBtn.remove()
      silentBtn.remove()
      disabledBtn.remove()
      details.remove()
      switchLabel.remove()
    }
  })

  it('enableUiSound：觸控滑動捲頁時取消發聲，按住不動 55ms 則於按下期間直接發聲且放開不重複', () => {
    vi.useFakeTimers()
    const { instance, oscillators } = createMockAudioContext()
    globalThis.AudioContext = vi.fn(function () {
      return instance
    }) as unknown as typeof AudioContext

    // 先讓 AudioContext 進入 running 狀態（模擬使用者已開始互動）
    unlockSound()

    const cleanup = enableUiSound()
    const btn = document.createElement('button')
    document.body.append(btn)

    try {
      // 情境 A：觸控按下後滑動超過 6px（捲動頁面）→ 不發聲
      btn.dispatchEvent(
        makePointerEvent('pointerdown', {
          pointerType: 'touch',
          clientX: 100,
          clientY: 100,
        }),
      )
      btn.dispatchEvent(
        makePointerEvent('pointermove', {
          pointerType: 'touch',
          clientX: 100,
          clientY: 120,
        }),
      )
      vi.advanceTimersByTime(100)
      btn.dispatchEvent(
        makePointerEvent('pointerup', {
          pointerType: 'touch',
          clientX: 100,
          clientY: 120,
        }),
      )
      expect(oscillators.length).toBe(0)

      // 情境 B：觸控按住不動超過 55ms → 還沒放開就發聲，放開觸發 click 不重複播
      btn.dispatchEvent(
        makePointerEvent('pointerdown', {
          pointerType: 'touch',
          pointerId: 2,
          clientX: 100,
          clientY: 100,
        }),
      )
      expect(oscillators.length).toBe(0)
      vi.advanceTimersByTime(60)
      expect(oscillators.length).toBe(1)
      btn.dispatchEvent(
        makePointerEvent('pointerup', {
          pointerType: 'touch',
          pointerId: 2,
          clientX: 100,
          clientY: 100,
        }),
      )
      btn.click()
      expect(oscillators.length).toBe(1)
    } finally {
      cleanup()
      btn.remove()
    }
  })
})
