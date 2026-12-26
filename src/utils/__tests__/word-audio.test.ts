import { beforeEach, describe, expect, it, vi } from 'vitest'
import { wordAudioPath } from '../word-audio-path'

const playAudioClip = vi.fn()
const cancelAudioPackPlayback = vi.fn()
vi.mock('../audio-pack', () => ({
  playAudioClip: (...args: unknown[]) => playAudioClip(...args),
  cancelAudioPackPlayback: () => cancelAudioPackPlayback(),
  primeAudioPackPlayback: vi.fn(),
}))

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
const reply = (type: string) =>
  new Response('x', { headers: { 'content-type': type } })

describe('wordAudioPath', () => {
  it('大小寫與空白不同仍是同一個檔案，縮寫另外存放', () => {
    expect(wordAudioPath(' Treaty ')).toBe('/audio/words-v1/treaty.m4a')
    expect(wordAudioPath('k-means clustering')).toBe(
      '/audio/words-v1/k-means-clustering.m4a',
    )
    expect(wordAudioPath('it')).toBe('/audio/words-v1/it.m4a')
    expect(wordAudioPath('IT')).toBe('/audio/words-v1/it_caps.m4a')
  })
  it('檔名無法代表原本內容時不使用語音檔', () => {
    for (const text of ['C++', 'C#', '條約', 'café', '', '../x'])
      expect(wordAudioPath(text)).toBeNull()
  })
})

describe('speakEnglish', () => {
  const speak = vi.fn()
  let speakEnglish: typeof import('../tts').speakEnglish
  let cancelSpeech: typeof import('../tts').cancelSpeech

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      function (this: { text: string }, text: string) {
        this.text = text
      },
    )
    vi.stubGlobal('speechSynthesis', {
      speak,
      cancel: vi.fn(),
      getVoices: () => [],
      addEventListener: vi.fn(),
    })
    ;({ speakEnglish, cancelSpeech } = await import('../tts'))
  })
  const spoken = () =>
    speak.mock.calls.map(([u]) => u.text.trim()).filter(Boolean)

  it('有語音檔時播放語音檔，第二次不再下載', async () => {
    const fetch = vi.fn(async () => reply('audio/mp4'))
    vi.stubGlobal('fetch', fetch)
    speakEnglish('treaty')
    await vi.waitFor(() => expect(playAudioClip).toHaveBeenCalledTimes(1))
    speakEnglish('treaty')
    expect(playAudioClip).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(spoken()).toEqual([])
  })

  it('沒有語音檔（回傳首頁）或離線時改用系統語音', async () => {
    vi.stubGlobal('fetch', async () => reply('text/html'))
    speakEnglish('zyzzyva')
    await vi.waitFor(() => expect(spoken()).toEqual(['zyzzyva']))
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline')
    })
    speakEnglish('treaty')
    await vi.waitFor(() => expect(spoken()).toEqual(['zyzzyva', 'treaty']))
    expect(playAudioClip).not.toHaveBeenCalled()
  })

  it('下載途中被取消就不播放，並通知結束', async () => {
    vi.stubGlobal('fetch', async () => reply('audio/mp4'))
    const onEnd = vi.fn()
    speakEnglish('treaty', { onEnd })
    cancelSpeech()
    await flush()
    await flush()
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(playAudioClip).not.toHaveBeenCalled()
  })
})
