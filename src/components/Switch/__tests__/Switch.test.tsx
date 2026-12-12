import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import Switch from '../Switch'

vi.mock('@/utils/sound', () => ({
  playSwitchSound: vi.fn(),
}))

import { playSwitchSound } from '@/utils/sound'

function mockRect(el: Element, width = 48, left = 0): void {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    x: left,
    y: 0,
    left,
    top: 0,
    right: left + width,
    bottom: 26,
    width,
    height: 26,
    toJSON: () => ({}),
  } as DOMRect)
}

describe('Switch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('呈現正確的開關角色與狀態', () => {
    const { container, rerender } = render(
      <Switch checked={false} onChange={() => {}} aria-label="測試開關" />,
    )
    const input = screen.getByRole('switch', {
      name: '測試開關',
    }) as HTMLInputElement
    const control = container.querySelector('.switch-control')!
    expect(input.checked).toBe(false)
    expect(control.classList.contains('is-checked')).toBe(false)

    rerender(
      <Switch checked={true} onChange={() => {}} aria-label="測試開關" />,
    )
    expect(input.checked).toBe(true)
    expect(control.classList.contains('is-checked')).toBe(true)
  })

  it('包在 label 內點擊開關本體只會切換一次，不會因合成 click 重複反轉', () => {
    const onChange = vi.fn()
    const { container } = render(
      <label>
        <span>自動模式</span>
        <Switch checked={false} onChange={onChange} />
      </label>,
    )
    const control = container.querySelector('.switch-control')!
    mockRect(control, 48, 100)

    fireEvent.pointerDown(control, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 112,
    })
    expect(control.classList.contains('is-dragging')).toBe(true)

    fireEvent.pointerUp(control, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 113,
    })
    // 模擬瀏覽器在 pointerup 後緊接送出的合成 click
    fireEvent.click(control)

    expect(control.classList.contains('is-dragging')).toBe(false)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith(true)
    expect(playSwitchSound).toHaveBeenCalledTimes(1)
    expect(playSwitchSound).toHaveBeenCalledWith(true)
  })

  it('左右拖動可即時切換視覺狀態，放開後提交最終狀態', () => {
    const onChange = vi.fn()
    const { container } = render(
      <Switch checked={false} onChange={onChange} aria-label="朗讀題目" />,
    )
    const control = container.querySelector('.switch-control')!
    // width=48 -> travelWidth = 48 - 26 = 22
    mockRect(control, 48, 0)

    fireEvent.pointerDown(control, {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 10,
    })
    expect(control.classList.contains('is-dragging')).toBe(true)
    expect(control.classList.contains('is-checked')).toBe(false)

    // 向右拖動 16px（超過一半）-> 視覺狀態即時亮起並播放音效
    fireEvent.pointerMove(control, {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 26,
    })
    expect(control.classList.contains('is-checked')).toBe(true)
    expect(playSwitchSound).toHaveBeenCalledTimes(1)
    expect(playSwitchSound).toHaveBeenCalledWith(true)
    expect(onChange).not.toHaveBeenCalled()

    // 放開 -> 提交 true，不重複播放音效
    fireEvent.pointerUp(control, {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 26,
    })
    expect(control.classList.contains('is-dragging')).toBe(false)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith(true)
    expect(playSwitchSound).toHaveBeenCalledTimes(1)
  })

  it('拖過中點後又拉回原位放開，不會觸發 onChange', () => {
    const onChange = vi.fn()
    const { container } = render(
      <Switch checked={false} onChange={onChange} aria-label="自動朗讀" />,
    )
    const control = container.querySelector('.switch-control')!
    mockRect(control, 48, 0)

    fireEvent.pointerDown(control, {
      pointerId: 3,
      pointerType: 'mouse',
      button: 0,
      clientX: 10,
    })
    fireEvent.pointerMove(control, {
      pointerId: 3,
      pointerType: 'mouse',
      clientX: 30,
    })
    expect(control.classList.contains('is-checked')).toBe(true)

    fireEvent.pointerMove(control, {
      pointerId: 3,
      pointerType: 'mouse',
      clientX: 12,
    })
    expect(control.classList.contains('is-checked')).toBe(false)

    fireEvent.pointerUp(control, {
      pointerId: 3,
      pointerType: 'mouse',
      clientX: 12,
    })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('外層標記 data-sound="none" 時不主動播放切換音效', () => {
    const onChange = vi.fn()
    const { container } = render(
      <label data-sound="none">
        <span>互動音效</span>
        <Switch checked={false} onChange={onChange} />
      </label>,
    )
    const control = container.querySelector('.switch-control')!
    mockRect(control, 48, 0)

    fireEvent.pointerDown(control, {
      pointerId: 4,
      pointerType: 'mouse',
      button: 0,
      clientX: 10,
    })
    fireEvent.pointerUp(control, {
      pointerId: 4,
      pointerType: 'mouse',
      clientX: 10,
    })

    expect(onChange).toHaveBeenCalledWith(true)
    expect(playSwitchSound).not.toHaveBeenCalled()
  })

  it('停用狀態不回應拖動或點擊', () => {
    const onChange = vi.fn()
    const { container } = render(
      <Switch
        checked={false}
        disabled
        onChange={onChange}
        aria-label="停用開關"
      />,
    )
    const control = container.querySelector('.switch-control')!
    mockRect(control, 48, 0)

    fireEvent.pointerDown(control, {
      pointerId: 5,
      pointerType: 'mouse',
      button: 0,
      clientX: 10,
    })
    expect(control.classList.contains('is-dragging')).toBe(false)
    fireEvent.pointerUp(control, {
      pointerId: 5,
      pointerType: 'mouse',
      clientX: 30,
    })
    expect(onChange).not.toHaveBeenCalled()
  })
})
