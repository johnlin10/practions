import { describe, expect, it, vi } from 'vitest'
import { formatBytes, parseAudioPackBuffer } from '../audio-pack'

function createPackBuffer(
  header: Record<string, unknown>,
  payload: Uint8Array,
): ArrayBuffer {
  const headerBytes = new TextEncoder().encode(JSON.stringify(header))
  const total = new Uint8Array(4 + headerBytes.byteLength + payload.byteLength)
  const view = new DataView(total.buffer)
  view.setUint32(0, headerBytes.byteLength, false)
  total.set(headerBytes, 4)
  total.set(payload, 4 + headerBytes.byteLength)
  return total.buffer
}

describe('parseAudioPackBuffer', () => {
  it('正確解析檔頭索引與音訊資料區塊', async () => {
    const clipA = new Uint8Array([1, 2, 3, 4])
    const clipB = new Uint8Array([5, 6, 7])
    const payload = new Uint8Array([...clipA, ...clipB])
    const buffer = createPackBuffer(
      {
        mime: 'audio/mp4',
        entries: {
          '1': [0, 4],
          '2': [4, 3],
        },
      },
      payload,
    )

    const { header, payloadBlob } = parseAudioPackBuffer(buffer)
    expect(header.mime).toBe('audio/mp4')
    expect(header.entries).toEqual({
      '1': [0, 4],
      '2': [4, 3],
    })
    expect(payloadBlob.size).toBe(7)
    expect(payloadBlob.type).toBe('audio/mp4')

    const sliceB = payloadBlob.slice(4, 7, header.mime)
    expect(sliceB.size).toBe(3)
  })

  it('檔頭長度異常或資料毀損時拋出錯誤', () => {
    expect(() => parseAudioPackBuffer(new ArrayBuffer(2))).toThrow()

    const badLen = new ArrayBuffer(8)
    new DataView(badLen).setUint32(0, 999, false)
    expect(() => parseAudioPackBuffer(badLen)).toThrow()
  })
})

describe('formatBytes', () => {
  it('依大小格式化為 B / KB / MB', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(32 * 1024)).toBe('32 KB')
    expect(formatBytes(4.5 * 1024 * 1024)).toBe('4.5 MB')
  })
})

describe('全域互動不自動觸發音訊播放', () => {
  it('在頁面上點擊或按鍵時不會主動建立 <audio> 並呼叫 play()', () => {
    const playSpy = vi.fn(() => Promise.resolve())
    const originalAudio = globalThis.Audio
    globalThis.Audio = vi.fn(() => ({
      preload: '',
      src: '',
      volume: 1,
      paused: true,
      play: playSpy,
      pause: vi.fn(),
    })) as unknown as typeof Audio

    try {
      window.dispatchEvent(new Event('pointerup'))
      window.dispatchEvent(new Event('touchend'))
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
      expect(playSpy).not.toHaveBeenCalled()
    } finally {
      globalThis.Audio = originalAudio
    }
  })
})
