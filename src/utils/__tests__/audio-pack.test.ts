import { describe, expect, it, vi } from 'vitest'
import {
  formatBytes,
  inferPackVersion,
  parseAudioPackBuffer,
  resolvePackClipSequence,
} from '../audio-pack'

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

  it('正確保留 v2 語音包版本號', () => {
    const buffer = createPackBuffer(
      {
        version: 2,
        mime: 'audio/mp4',
        entries: {
          '__letter:0': [0, 2],
          '1:q': [2, 3],
        },
      },
      new Uint8Array([1, 2, 3, 4, 5]),
    )
    const { header } = parseAudioPackBuffer(buffer)
    expect(header.version).toBe(2)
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

describe('resolvePackClipSequence', () => {
  const v2Entries: Record<string, [number, number]> = {
    '__letter:0': [0, 10],
    '__letter:1': [10, 10],
    '__letter:2': [20, 10],
    '__letter:3': [30, 10],
    '1:q': [40, 20],
    '1:o0': [60, 10],
    '1:o2': [70, 10],
    '1:o3': [80, 10],
    // 1:o1 故意省略（模擬圖片選項）
    '2:q': [90, 20], // 是非題（無選項）
  }

  it('v2 分段語音包依 optionOrder 動態串接題幹、畫面字母與對應選項，並略過圖片選項', () => {
    // 畫面順序：A=o2, B=o0, C=o1(略過), D=o3
    const seq = resolvePackClipSequence(v2Entries, '1', [2, 0, 1, 3])
    expect(seq?.map((s) => s.key)).toEqual([
      '1:q',
      '__letter:0',
      '1:o2',
      '__letter:1',
      '1:o0',
      '__letter:3',
      '1:o3',
    ])
    expect(seq?.[0].pauseBeforeMs).toBe(0)
    expect(seq?.[1].pauseBeforeMs).toBeGreaterThan(0)
  })

  it('v2 是非題只播放題幹片段', () => {
    const seq = resolvePackClipSequence(v2Entries, '2')
    expect(seq).toEqual([{ key: '2:q', pauseBeforeMs: 0 }])
  })

  it('舊版 v1 語音包未洗牌時照常播放，已洗牌時回傳 null 退回瀏覽器語音', () => {
    const v1Entries: Record<string, [number, number]> = { '1': [0, 50] }
    expect(resolvePackClipSequence(v1Entries, '1')).toEqual([
      { key: '1', pauseBeforeMs: 0 },
    ])
    expect(resolvePackClipSequence(v1Entries, '1', [0, 1, 2, 3])).toEqual([
      { key: '1', pauseBeforeMs: 0 },
    ])
    expect(resolvePackClipSequence(v1Entries, '1', [2, 0, 3, 1])).toBeNull()
  })
})

describe('inferPackVersion', () => {
  it('未存 version 欄位時能依 entries 鍵名分辨 v1 與 v2，避免跨版重複下載', () => {
    expect(inferPackVersion({ entries: { '1': [0, 10] } })).toBe(1)
    expect(inferPackVersion({ entries: { '1:q': [0, 10] } })).toBe(2)
    expect(inferPackVersion({ entries: { '__letter:0': [0, 10] } })).toBe(2)
    expect(inferPackVersion({ version: 2, entries: {} })).toBe(2)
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
