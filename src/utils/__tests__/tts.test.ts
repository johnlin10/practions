import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildQuestionSpeechSegments,
  cancelSpeech,
  pickChineseVoice,
  pickEnglishVoice,
  speakChineseSequence,
} from '../tts'
import type { Question } from '@/types/questions'

const voice = (name: string, localService: boolean, lang = 'en-US') =>
  ({ name, lang, localService }) as SpeechSynthesisVoice

describe('pickEnglishVoice', () => {
  // Windows 的 Chrome：偏好清單裡 Google US English（線上）排在 Microsoft Zira（內建）前面
  const voices = [
    voice('Microsoft Zira', true),
    voice('Google US English', false),
  ]

  it('有網路時依偏好清單挑選', () => {
    expect(pickEnglishVoice(voices)?.name).toBe('Google US English')
  })

  it('localOnly 時只挑裝置內建語音', () => {
    expect(pickEnglishVoice(voices, true)?.name).toBe('Microsoft Zira')
  })

  it('沒有內建語音時回傳 null', () => {
    expect(
      pickEnglishVoice([voice('Google US English', false)], true),
    ).toBeNull()
  })
})

describe('pickChineseVoice', () => {
  const voices = [
    voice('Tingting', true, 'zh-CN'),
    voice('Sinji', true, 'zh-HK'),
    voice('Microsoft Yating', true, 'zh-TW'),
    voice('Google 國語（臺灣）', false, 'zh-TW'),
  ]

  it('優先從 zh-TW 依偏好清單挑選，不混用 zh-CN 或 zh-HK', () => {
    expect(pickChineseVoice(voices)?.name).toBe('Google 國語（臺灣）')
  })

  it('localOnly 時只從裝置內建 zh-TW 語音挑選', () => {
    expect(pickChineseVoice(voices, true)?.name).toBe('Microsoft Yating')
  })

  it('支援 zh_TW 底線格式與 Apple 美佳語音', () => {
    const macVoices = [
      voice('Google 國語（臺灣）', false, 'zh-TW'),
      voice('Meijia', true, 'zh_TW'),
    ]
    expect(pickChineseVoice(macVoices)?.name).toBe('Meijia')
  })

  it('完全沒有 zh-TW 時退回其他中文語音；全無中文語音時回傳 null', () => {
    expect(pickChineseVoice([voice('Tingting', true, 'zh-CN')])?.name).toBe(
      'Tingting',
    )
    expect(pickChineseVoice([voice('Samantha', true, 'en-US')])).toBeNull()
  })
})

describe('buildQuestionSpeechSegments', () => {
  it('單選題依序組合題幹與選項代號和內容', () => {
    const q: Question = {
      type: 'single_choice',
      id: '1',
      question: '編碼原則設定作業選擇編碼類別的第 1 項是？',
      options: ['客戶編碼', '品號編碼', '廠商編碼', '批號編碼'],
      correctIndex: 1,
    }
    expect(buildQuestionSpeechSegments(q)).toEqual([
      '編碼原則設定作業選擇編碼類別的第 1 項是？',
      'A，客戶編碼',
      'B，品號編碼',
      'C，廠商編碼',
      'D，批號編碼',
    ])
  })

  it('多行題幹依換行分段且保留原文，多選題照常念出選項', () => {
    const q: Question = {
      type: 'multiple_choice',
      id: '2',
      question: '下列敘述何者正確？\na. 選項一\nb. 選項二',
      options: ['甲', '乙'],
      correctIndexes: [0, 1],
    }
    expect(buildQuestionSpeechSegments(q)).toEqual([
      '下列敘述何者正確？',
      'a. 選項一',
      'b. 選項二',
      'A，甲',
      'B，乙',
    ])
  })

  it('圖片選項略過不念，即使文字欄位非空（例如「鈕」）也不念', () => {
    const q: Question = {
      type: 'single_choice',
      id: '284',
      question: '在變更資料後可以按下哪一個按鈕查看歷史變更資料？',
      options: ['鈕', '鈕', '鈕', '鈕'],
      optionImages: [
        'erp-284-a.png',
        'erp-284-b.png',
        'erp-284-c.png',
        'erp-284-d.png',
      ],
      correctIndex: 3,
    }
    expect(buildQuestionSpeechSegments(q)).toEqual([
      '在變更資料後可以按下哪一個按鈕查看歷史變更資料？',
    ])
  })

  it('是非題只念題目文字，單字題不套用朗讀', () => {
    const tf: Question = {
      type: 'true_false',
      id: '10',
      question: '人工智慧屬於資訊科學領域。',
      correctAnswer: true,
    }
    const vocab: Question = {
      type: 'vocabulary',
      id: 'v1',
      english: 'algorithm',
      chinese: '演算法',
    }
    expect(buildQuestionSpeechSegments(tf)).toEqual([
      '人工智慧屬於資訊科學領域。',
    ])
    expect(buildQuestionSpeechSegments(vocab)).toEqual([])
  })
})

describe('speakChineseSequence', () => {
  const originalSynth = window.speechSynthesis
  const originalUtterance = globalThis.SpeechSynthesisUtterance

  afterEach(() => {
    cancelSpeech()
    vi.useRealTimers()
    Object.defineProperty(window, 'speechSynthesis', {
      value: originalSynth,
      configurable: true,
    })
    globalThis.SpeechSynthesisUtterance = originalUtterance
  })

  function installMockSynth() {
    const spoken: Array<{
      text: string
      lang: string
      onstart: (() => void) | null
      onend: (() => void) | null
      onerror: ((ev: { error: string }) => void) | null
    }> = []

    class MockUtterance {
      text: string
      lang = ''
      rate = 1
      pitch = 1
      volume = 1
      voice: SpeechSynthesisVoice | null = null
      onstart: (() => void) | null = null
      onend: (() => void) | null = null
      onerror: ((ev: { error: string }) => void) | null = null
      constructor(text: string) {
        this.text = text
      }
    }

    const synth = {
      paused: false,
      getVoices: () => [voice('Meijia', true, 'zh-TW')],
      cancel: vi.fn(),
      resume: vi.fn(),
      speak: vi.fn((u: MockUtterance) => {
        spoken.push(u)
      }),
    }

    globalThis.SpeechSynthesisUtterance =
      MockUtterance as unknown as typeof SpeechSynthesisUtterance
    Object.defineProperty(window, 'speechSynthesis', {
      value: synth,
      configurable: true,
    })

    return { spoken, synth }
  }

  it('依序播完所有片段後呼叫 onEnd', () => {
    vi.useFakeTimers()
    const { spoken } = installMockSynth()
    const onStart = vi.fn()
    const onEnd = vi.fn()

    speakChineseSequence(['題目', 'A，甲', 'B，乙'], { onStart, onEnd })

    expect(spoken).toHaveLength(1)
    expect(spoken[0].text).toBe('題目')
    expect(spoken[0].lang).toBe('zh-TW')
    spoken[0].onstart?.()
    expect(onStart).toHaveBeenCalledTimes(1)

    spoken[0].onend?.()
    vi.advanceTimersByTime(150)
    expect(spoken).toHaveLength(2)
    expect(spoken[1].text).toBe('A，甲')

    spoken[1].onend?.()
    vi.advanceTimersByTime(150)
    expect(spoken).toHaveLength(3)
    expect(spoken[2].text).toBe('B，乙')

    spoken[2].onend?.()
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it('中途呼叫 cancelSpeech 時立即停止，不再續播後續片段', () => {
    vi.useFakeTimers()
    const { spoken, synth } = installMockSynth()
    const onEnd = vi.fn()

    speakChineseSequence(['題目', 'A，甲', 'B，乙'], { onEnd })
    expect(spoken).toHaveLength(1)

    cancelSpeech()
    expect(synth.cancel).toHaveBeenCalled()
    spoken[0].onerror?.({ error: 'canceled' })
    vi.advanceTimersByTime(500)

    expect(spoken).toHaveLength(1)
  })
})

describe('buildQuestionSpeechSegments 支援隨機選項順序', () => {
  it('傳入 optionOrder 時依畫面順序標示 A/B/C/D 並保留圖片選項略過邏輯', async () => {
    const { buildQuestionSpeechSegments } = await import('../tts')
    const q = {
      type: 'single_choice' as const,
      id: '1',
      question: '請問下列何者正確？',
      options: ['第一項', '第二項', '第三項', '以上皆非'],
      optionImages: ['', 'img.png', '', ''],
      correctIndex: 0,
    }
    // 畫面順序：A=第三項(2)、B=第一項(0)、C=第二項(1, 有圖略過)、D=以上皆非(3)
    expect(buildQuestionSpeechSegments(q, [2, 0, 1, 3])).toEqual([
      '請問下列何者正確？',
      'A，第三項',
      'B，第一項',
      'D，以上皆非',
    ])
  })
})
