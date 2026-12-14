import {
  clearSpelling,
  countsSpelling,
  getSpellingPrefs,
  parseSpelling,
  receiveSpelling,
  setSpelling,
} from '@/data/spelling'

describe('報考 Spelling 選考', () => {
  beforeEach(() => clearSpelling())

  it('沒手動切過時看有沒有練過「寫」，切過就照手動的', () => {
    expect(countsSpelling('pvqc_ai', false)).toBe(false)
    expect(countsSpelling('pvqc_ai', true)).toBe(true)
    setSpelling('pvqc_ai', false)
    expect(countsSpelling('pvqc_ai', true)).toBe(false)
  })

  it('登入時同一個題庫以雲端為準，雲端沒有的補上傳', () => {
    setSpelling('pvqc_ai', true)
    setSpelling('pvqc_healthcare', true)
    const save = vi.fn()
    receiveSpelling(JSON.stringify({ pvqc_ai: false }), save)
    expect(getSpellingPrefs()).toEqual({
      pvqc_ai: false,
      pvqc_healthcare: true,
    })
    expect(JSON.parse(save.mock.calls[0][0])).toEqual({
      pvqc_ai: false,
      pvqc_healthcare: true,
    })
  })

  it('雲端已經有全部的設定時不再上傳；之後手動切換會寫回雲端', () => {
    const save = vi.fn()
    receiveSpelling(JSON.stringify({ pvqc_ai: true }), save)
    expect(save).not.toHaveBeenCalled()
    setSpelling('pvqc_ai', false)
    expect(JSON.parse(save.mock.calls[0][0])).toEqual({ pvqc_ai: false })
  })

  it('寫入被拒絕、快照退回時不會一直重送', () => {
    setSpelling('pvqc_ai', true)
    const save = vi.fn()
    receiveSpelling(undefined, save)
    receiveSpelling(undefined, save)
    expect(save).toHaveBeenCalledTimes(1)
    expect(getSpellingPrefs()).toEqual({ pvqc_ai: true })
  })

  it('雲端資料壞掉時當成沒有設定', () => {
    expect(parseSpelling('{bad')).toEqual({})
    expect(parseSpelling(JSON.stringify({ pvqc_ai: 'yes' }))).toEqual({})
    expect(parseSpelling(undefined)).toEqual({})
  })
})
