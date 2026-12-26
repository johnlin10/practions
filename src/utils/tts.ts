/**
 * TTS（語音合成）工具
 *
 * 使用瀏覽器內建 Web Speech API 播放英文單字與中文題目朗讀。
 * - PVQC 聽力題與單字題庫使用英文語音（speakEnglish）：優先播放預先錄好的單字語音檔（word-audio.ts），
 *   沒有語音檔的單字才用系統語音，手機內建語音的部分單字很難聽清楚。
 * - 輔助功能「朗讀題目」使用臺灣繁體中文語音分段依序朗讀題目與選項（speakChineseSequence）。
 *
 * 部分語音是線上語音（localService 為 false，例如 Chrome 的 Google US English / Google 國語（臺灣）、
 * Edge 的 Online (Natural)），離線時無法播放：離線時只用裝置內建語音，線上語音播放失敗時也改用內建語音重播。
 */

import type { Question } from '@/types/questions'
import { getSettings } from '@/data/settingsStore'
import { normalizeOptionOrder } from '@/utils/option-order'
import {
  cancelAudioPackPlayback,
  playAudioClip,
  primeAudioPackPlayback,
} from '@/utils/audio-pack'
import { cachedWordAudio, loadWordAudio } from '@/utils/word-audio'

let cachedVoices: SpeechSynthesisVoice[] = []
let cachedPickedVoice: SpeechSynthesisVoice | null = null
let cachedPickedChineseVoice: SpeechSynthesisVoice | null = null
let activeUtterance: SpeechSynthesisUtterance | null = null
let speechGeneration = 0
// 正在讀取或播放單字語音檔時，被中斷要做的事
let stopClip: (() => void) | null = null
let sequenceTimer: ReturnType<typeof setTimeout> | null = null

// 多段朗讀時，每段（題目與各選項）之間的停頓毫秒數
const SEGMENT_GAP_MS = 120

const PREFERRED_VOICE_NAMES = [
  'Samantha',
  'Alex',
  'Allison',
  'Ava',
  'Susan',
  'Google US English',
  'Microsoft Aria Online (Natural)',
  'Microsoft Jenny Online (Natural)',
  'Microsoft Guy Online (Natural)',
  'Microsoft Aria',
  'Microsoft Zira',
  'Microsoft David',
]

const PREFERRED_CHINESE_VOICE_NAMES = [
  'Meijia',
  '美佳',
  'Li-mu',
  'Yu-shu',
  'Google 國語（臺灣）',
  'Microsoft HsiaoChen Online (Natural)',
  'Microsoft YunJhe Online (Natural)',
  'Microsoft HsiaoYu Online (Natural)',
  'Microsoft Yating',
  'Microsoft Hanhan',
  'Microsoft Zhiwei',
]

function normalizeLang(lang?: string): string {
  return (lang ?? '').replace(/_/g, '-').toLowerCase()
}

/** 挑選英文語音；localOnly 時只從裝置內建語音挑。 */
export function pickEnglishVoice(
  voices: SpeechSynthesisVoice[],
  localOnly = false,
): SpeechSynthesisVoice | null {
  if (localOnly) voices = voices.filter((v) => v.localService)
  if (!voices || voices.length === 0) return null

  const enVoices = voices.filter((v) => v.lang && v.lang.startsWith('en'))
  const pool = enVoices.length > 0 ? enVoices : voices

  for (const name of PREFERRED_VOICE_NAMES) {
    const match = pool.find((v) => v.name && v.name.includes(name))
    if (match) return match
  }

  return (
    pool.find((v) => v.lang === 'en-US') ??
    pool.find((v) => v.lang === 'en-GB') ??
    pool[0] ??
    null
  )
}

/** 挑選繁體中文（臺灣）語音；localOnly 時只從裝置內建語音挑。 */
export function pickChineseVoice(
  voices: SpeechSynthesisVoice[],
  localOnly = false,
): SpeechSynthesisVoice | null {
  if (localOnly) voices = voices.filter((v) => v.localService)
  if (!voices || voices.length === 0) return null

  // 優先只從 zh-TW / zh-Hant 挑選，避免混到中國大陸或粵語語音
  const twVoices = voices.filter((v) => {
    const lang = normalizeLang(v.lang)
    return lang === 'zh-tw' || lang.startsWith('zh-hant')
  })
  const zhVoices =
    twVoices.length > 0
      ? twVoices
      : voices.filter((v) => normalizeLang(v.lang).startsWith('zh'))

  if (zhVoices.length === 0) return null

  for (const name of PREFERRED_CHINESE_VOICE_NAMES) {
    const match = zhVoices.find((v) => v.name && v.name.includes(name))
    if (match) return match
  }

  return zhVoices[0] ?? null
}

function refreshVoices(): void {
  if (!('speechSynthesis' in window)) return

  const voices = window.speechSynthesis.getVoices() || []
  if (voices.length > 0) {
    cachedVoices = voices
    cachedPickedVoice = pickEnglishVoice(voices)
    cachedPickedChineseVoice = pickChineseVoice(voices)
  }
}

/**
 * iOS 要先在使用者操作時說過一次話，之後不是點擊觸發的播放（例如「正在準備」畫面結束後自動播第一題）
 * 才會出聲；否則會卡住到 watchdog 逾時。只在實際需要自動朗讀（聽力題／自動朗讀題目）時由呼叫端於
 * 使用者互動中觸發，不再於全站全域監聽點擊，避免進入 App 或切換頁面時中斷系統正在播放的媒體。
 */
let primed = false

export function primeSpeech(): void {
  // 單字語音檔用 <audio> 播放，要另外解鎖
  primeAudioPackPlayback()
  if (primed) return
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
  primed = true
  const utterance = new SpeechSynthesisUtterance(' ')
  utterance.volume = 0
  window.speechSynthesis.speak(utterance)
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  refreshVoices()
  window.speechSynthesis.addEventListener('voiceschanged', refreshVoices)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) primed = false
  })
}

export interface SpeakOptions {
  rate?: number
  pitch?: number
  volume?: number
  onStart?: () => void
  onEnd?: () => void
  onError?: (errorCode?: string) => void
  // 只用裝置內建語音（線上語音播放失敗後重播時使用）
  localOnly?: boolean
}

type SpeechLang = 'en' | 'zh'

interface InternalSpeakOptions extends SpeakOptions {
  lang: SpeechLang
  generation: number
  cancelFirst: boolean
  onInterrupted?: () => void
  onLocalFallback?: () => void
}

function clearSequenceTimer(): void {
  if (sequenceTimer !== null) {
    clearTimeout(sequenceTimer)
    sequenceTimer = null
  }
}

function resolveVoice(
  lang: SpeechLang,
  localOnly: boolean,
): SpeechSynthesisVoice | null {
  if (lang === 'zh') {
    return localOnly
      ? (pickChineseVoice(cachedVoices, true) ?? cachedPickedChineseVoice)
      : cachedPickedChineseVoice
  }
  return localOnly
    ? (pickEnglishVoice(cachedVoices, true) ?? cachedPickedVoice)
    : cachedPickedVoice
}

function speakUtterance(text: string, opts: InternalSpeakOptions): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    opts.onError?.('synthesis-unavailable')
    return
  }

  const synth = window.speechSynthesis

  if (cachedVoices.length === 0) refreshVoices()
  if (synth.paused) synth.resume()

  const utterance = new SpeechSynthesisUtterance(text)
  const localOnly = opts.localOnly || !navigator.onLine
  const voice = resolveVoice(opts.lang, localOnly)
  const defaultRate = opts.lang === 'zh' ? 1 : 0.9
  // 各處原本的語速再乘上設定的朗讀語速倍率
  const rate = (opts.rate ?? defaultRate) * getSettings().speechRate

  utterance.lang = voice?.lang || (opts.lang === 'zh' ? 'zh-TW' : 'en-US')
  utterance.rate = rate
  utterance.pitch = opts.pitch ?? 1
  utterance.volume = opts.volume ?? 1
  if (voice) utterance.voice = voice

  let finished = false
  let watchdog: ReturnType<typeof setTimeout> | null = null

  const finish = (
    kind: 'end' | 'interrupted' | 'error',
    errorCode?: string,
  ) => {
    if (finished) return
    finished = true
    if (activeUtterance === utterance) activeUtterance = null
    if (watchdog) {
      clearTimeout(watchdog)
      watchdog = null
    }

    if (kind === 'end') opts.onEnd?.()
    else if (kind === 'interrupted') (opts.onInterrupted ?? opts.onEnd)?.()
    else opts.onError?.(errorCode)
  }

  utterance.onstart = () => {
    if (opts.generation === speechGeneration) opts.onStart?.()
  }
  utterance.onend = () => finish('end')
  utterance.onerror = (ev: SpeechSynthesisErrorEvent) => {
    const code = ev?.error
    if (code === 'canceled' || code === 'interrupted') {
      finish('interrupted')
      return
    }

    // 線上語音連不上：改用裝置內建語音重播一次
    if (
      !localOnly &&
      voice &&
      !voice.localService &&
      opts.generation === speechGeneration
    ) {
      finished = true
      if (watchdog) clearTimeout(watchdog)
      if (activeUtterance === utterance) activeUtterance = null
      opts.onLocalFallback?.()
      speakUtterance(text, { ...opts, localOnly: true, cancelFirst: true })
      return
    }

    console.warn('[tts] speak error:', code, 'text=', text)
    finish('error', code)
  }

  // 中文每字約 1 個音節，需要比英文單字更長的逾時緩衝，避免長題幹被提前中斷
  const msPerChar = opts.lang === 'zh' ? 450 : 120
  const baseBuffer = opts.lang === 'zh' ? 3500 : 2500
  const expectedMs =
    Math.max(2500, (text.length * msPerChar) / rate) + baseBuffer
  watchdog = setTimeout(() => {
    if (!finished) {
      synth.cancel()
      finish('end')
    }
  }, expectedMs)

  activeUtterance = utterance
  if (opts.cancelFirst) synth.cancel()
  synth.speak(utterance)
}

/** 停止單字語音檔。跟系統語音被中斷時一樣，會通知原本的呼叫端結束。 */
function cancelClip(): void {
  const stop = stopClip
  stopClip = null
  stop?.()
}

export function speakEnglish(text: string, opts: SpeakOptions = {}): void {
  clearSequenceTimer()
  cancelClip()
  const generation = ++speechGeneration
  const synthesize = (): void =>
    speakUtterance(text, { ...opts, lang: 'en', generation, cancelFirst: true })

  const ready = cachedWordAudio(text)
  if (ready === null) {
    synthesize()
    return
  }

  if ('speechSynthesis' in window) window.speechSynthesis.cancel()
  const settle = (next?: () => void) => (): void => {
    if (generation !== speechGeneration) return
    stopClip = null
    next?.()
  }
  const play = (clip: Blob): void => {
    stopClip = () => {
      cancelAudioPackPlayback()
      opts.onEnd?.()
    }
    playAudioClip(clip, {
      onStart: opts.onStart,
      onEnd: settle(opts.onEnd),
      onError: settle(synthesize),
    })
  }
  if (ready) {
    play(ready)
    return
  }
  // 還沒下載：下載完才播放時已經不在點擊當下，要先解鎖
  primeSpeech()
  stopClip = () => opts.onEnd?.()
  void loadWordAudio(text).then((clip) => {
    if (generation !== speechGeneration) return
    if (clip) play(clip)
    else settle(synthesize)()
  })
}

export function speakChinese(text: string, opts: SpeakOptions = {}): void {
  clearSequenceTimer()
  cancelClip()
  const generation = ++speechGeneration
  speakUtterance(text, {
    ...opts,
    lang: 'zh',
    generation,
    cancelFirst: true,
  })
}

/**
 * 依序以繁體中文朗讀多段文字（例如題幹與各選項）。
 * 分段送出可避免 Chrome 線上語音超過 ~15 秒無聲截斷，也在題幹與選項間提供自然停頓。
 */
export function speakChineseSequence(
  segments: string[],
  opts: SpeakOptions = {},
): void {
  clearSequenceTimer()
  cancelClip()
  const generation = ++speechGeneration
  const cleaned = segments.map((s) => s.trim()).filter(Boolean)

  if (cleaned.length === 0) {
    opts.onEnd?.()
    return
  }

  let started = false
  let useLocalOnly = Boolean(opts.localOnly)

  const playNext = (index: number): void => {
    if (generation !== speechGeneration) return

    speakUtterance(cleaned[index], {
      ...opts,
      lang: 'zh',
      generation,
      localOnly: useLocalOnly,
      cancelFirst: index === 0,
      onLocalFallback: () => {
        useLocalOnly = true
      },
      onStart: () => {
        if (!started && generation === speechGeneration) {
          started = true
          opts.onStart?.()
        }
      },
      onEnd: () => {
        if (generation !== speechGeneration) return
        if (index + 1 < cleaned.length) {
          sequenceTimer = setTimeout(() => {
            sequenceTimer = null
            playNext(index + 1)
          }, SEGMENT_GAP_MS)
        } else {
          opts.onEnd?.()
        }
      },
      onInterrupted: () => {
        // 被手動停止、換題或外部中斷時，結束整段朗讀而不繼續念下一段
        if (generation === speechGeneration) {
          clearSequenceTimer()
          opts.onEnd?.()
        }
      },
      onError: (code) => {
        if (generation === speechGeneration) {
          clearSequenceTimer()
          opts.onError?.(code)
        }
      },
    })
  }

  playNext(0)
}

/**
 * 組合標準題型（單選、多選、是非）的朗讀片段：
 * - 題目照念（依換行分段，保留原文並避免單次送出過長）
 * - 單選／多選依序念出「A，選項內容」；圖片選項（有 optionImages）與空白選項略過
 * - 單字題（PVQC）不套用，回傳空陣列
 */
export function buildQuestionSpeechSegments(
  question: Question,
  optionOrder?: readonly number[],
): string[] {
  if (question.type === 'vocabulary') return []

  const segments = question.question
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

  if (
    question.type === 'single_choice' ||
    question.type === 'multiple_choice'
  ) {
    const order = normalizeOptionOrder(question.options.length, optionOrder)
    order.forEach((origIndex, displayIndex) => {
      if (question.optionImages?.[origIndex]) return
      const text = question.options[origIndex]?.trim()
      if (!text) return
      const letter = String.fromCharCode(65 + displayIndex)
      segments.push(`${letter}，${text}`)
    })
  }

  return segments
}

export function cancelSpeech(): void {
  clearSequenceTimer()
  speechGeneration++
  cancelClip()
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel()
  }
  activeUtterance = null
}

export function getCachedVoices(): SpeechSynthesisVoice[] {
  return cachedVoices
}
