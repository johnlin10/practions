import { beforeEach, describe, expect, it, vi } from 'vitest'

describe('tourStore', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
  })

  it('帳號看過就記到本機；這台看過、帳號還沒記，只補寫一次', async () => {
    const store = await import('../tourStore')
    const save = vi.fn()
    store.receiveTourSeen(undefined, save)
    expect(save).not.toHaveBeenCalled()

    store.finishTour()
    expect(save).toHaveBeenCalledTimes(1)
    // 規則還沒部署時寫入被退回，快照又回到沒有欄位：不能一直重寫
    store.receiveTourSeen(undefined, save)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('雲端已看過時，本機也標記看過', async () => {
    const store = await import('../tourStore')
    store.receiveTourSeen(true, vi.fn())
    expect(localStorage.getItem('tour-v4-seen')).not.toBeNull()
  })
})
