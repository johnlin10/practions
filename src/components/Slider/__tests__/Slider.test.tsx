import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import Slider from '../Slider'
import {
  applyMagneticSnap,
  getNearestStopIndex,
  stopIndexToProgress,
} from '../sliderMath'

vi.mock('@/utils/sound', () => ({
  playDetentSound: vi.fn(),
}))

import { playDetentSound } from '@/utils/sound'

const FONT_STOPS = [
  { value: 'small', label: '較小' },
  { value: 'default', label: '預設' },
  { value: 'large', label: '較大' },
] as const

function mockTrackRect(el: Element, width = 166, left = 0): void {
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

describe('sliderMath', () => {
  it('applyMagneticSnap 在各檔位中心與相鄰檔位中點精確對齊且全程單調遞增', () => {
    // 3 檔位：0, 0.5, 1；中點為 0.25, 0.75
    expect(applyMagneticSnap(0, 3)).toBe(0)
    expect(applyMagneticSnap(0.25, 3)).toBeCloseTo(0.25, 6)
    expect(applyMagneticSnap(0.5, 3)).toBeCloseTo(0.5, 6)
    expect(applyMagneticSnap(0.75, 3)).toBeCloseTo(0.75, 6)
    expect(applyMagneticSnap(1, 3)).toBe(1)

    // 靠近檔位 0（0.1）時應被吸向 0，視覺位置小於線性值 0.1
    expect(applyMagneticSnap(0.1, 3)).toBeLessThan(0.1)
    expect(applyMagneticSnap(0.1, 3)).toBeGreaterThan(0)

    // 靠近檔位 1（0.4）時應被吸向 0.5，視覺位置大於線性值 0.4
    expect(applyMagneticSnap(0.4, 3)).toBeGreaterThan(0.4)
    expect(applyMagneticSnap(0.4, 3)).toBeLessThan(0.5)

    // 全區間嚴格單調遞增（無回跳）
    let prev = -1
    for (let i = 0; i <= 100; i++) {
      const next = applyMagneticSnap(i / 100, 3)
      expect(next).toBeGreaterThanOrEqual(prev)
      prev = next
    }
  })

  it('無檔位或強度為 0 時維持線性自由拖動', () => {
    expect(applyMagneticSnap(0.37, 0)).toBeCloseTo(0.37, 6)
    expect(applyMagneticSnap(0.37, 3, 0)).toBeCloseTo(0.37, 6)
    expect(getNearestStopIndex(0.74, 3)).toBe(1)
    expect(getNearestStopIndex(0.76, 3)).toBe(2)
    expect(stopIndexToProgress(1, 3)).toBe(0.5)
  })
})

describe('Slider', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('三檔拉桿呈現正確的無障礙屬性與標籤', () => {
    render(
      <Slider
        label="字體大小"
        options={FONT_STOPS}
        value="default"
        onChange={() => {}}
      />,
    )
    const slider = screen.getByRole('slider', { name: '字體大小' })
    expect(slider.getAttribute('aria-valuemin')).toBe('0')
    expect(slider.getAttribute('aria-valuemax')).toBe('2')
    expect(slider.getAttribute('aria-valuenow')).toBe('1')
    expect(slider.getAttribute('aria-valuetext')).toBe('預設')
    expect(screen.getByText('較小')).toBeTruthy()
    expect(screen.getByText('預設')).toBeTruthy()
    expect(screen.getByText('較大')).toBeTruthy()
  })

  it('可透過 showFill 控制是否顯示軌道填滿色', () => {
    const { container, rerender } = render(
      <Slider
        label="字體大小"
        options={FONT_STOPS}
        value="default"
        onChange={() => {}}
      />,
    )
    expect(container.querySelector('.slider-fill')).toBeTruthy()

    rerender(
      <Slider
        label="字體大小"
        options={FONT_STOPS}
        value="default"
        showFill={false}
        onChange={() => {}}
      />,
    )
    expect(container.querySelector('.slider-fill')).toBeNull()
    expect(container.querySelector('.slider-detent.is-filled')).toBeNull()
  })

  it('拖動圓鈕進入拖動狀態並自然吸附，commitOnRelease 於放開時提交檔位', () => {
    const onChange = vi.fn()
    render(
      <Slider
        label="字體大小"
        options={FONT_STOPS}
        value="default"
        onChange={onChange}
        commitOnRelease
      />,
    )
    const track = screen.getByRole('slider', { name: '字體大小' })
    // width=166 -> center inset=18 -> travelWidth = 130，中間檔位中心在 x = 18 + 65 = 83
    mockTrackRect(track, 166, 0)

    // 抓住中間圓鈕（x=83）
    fireEvent.pointerDown(track, {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 83,
    })
    // 觸控要等手指往橫向移動才開始拖動（直向交給頁面捲動）
    expect(track.classList.contains('is-dragging')).toBe(false)

    // 往右拖動 56px（原始進度 = 0.5 + 56/130 ≈ 0.93，跨入「較大」檔位）
    fireEvent.pointerMove(track, {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 139,
    })
    expect(track.classList.contains('is-dragging')).toBe(true)
    expect(track.getAttribute('aria-valuetext')).toBe('較大')
    expect(playDetentSound).toHaveBeenCalledTimes(1)
    expect(onChange).not.toHaveBeenCalled()

    // 放開後提交「較大」
    fireEvent.pointerUp(track, {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 139,
    })
    expect(track.classList.contains('is-dragging')).toBe(false)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith('large')
  })

  it('觸控直向滑動不改值，交給頁面捲動', () => {
    const onChange = vi.fn()
    render(
      <Slider
        label="字體大小"
        options={FONT_STOPS}
        value="default"
        onChange={onChange}
      />,
    )
    const track = screen.getByRole('slider', { name: '字體大小' })
    mockTrackRect(track, 166, 0)

    // 按在「較大」那一側，往上滑
    fireEvent.pointerDown(track, {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 150,
      clientY: 100,
    })
    fireEvent.pointerMove(track, {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 152,
      clientY: 60,
    })
    fireEvent.pointerCancel(track, { pointerId: 1, pointerType: 'touch' })
    expect(track.classList.contains('is-dragging')).toBe(false)
    expect(onChange).not.toHaveBeenCalled()

    // 點一下沒有移動：切到該處的檔位
    fireEvent.pointerDown(track, {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 150,
      clientY: 100,
    })
    fireEvent.pointerUp(track, {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 150,
      clientY: 100,
    })
    expect(onChange).toHaveBeenCalledWith('large')
  })

  it('點擊軌道空白處或檔位標籤皆可切換檔位', () => {
    const onChange = vi.fn()
    render(
      <Slider
        label="字體大小"
        options={FONT_STOPS}
        value="default"
        onChange={onChange}
      />,
    )
    const track = screen.getByRole('slider', { name: '字體大小' })
    mockTrackRect(track, 166, 0)

    // 點擊軌道最左端 -> 立即跳至「較小」
    fireEvent.pointerDown(track, {
      pointerId: 2,
      pointerType: 'mouse',
      button: 0,
      clientX: 15,
    })
    expect(track.classList.contains('is-jumping')).toBe(true)
    fireEvent.pointerUp(track, {
      pointerId: 2,
      pointerType: 'mouse',
      clientX: 15,
    })
    expect(onChange).toHaveBeenCalledWith('small')

    // 點擊「較大」標籤
    fireEvent.click(screen.getByText('較大'))
    expect(onChange).toHaveBeenCalledWith('large')
  })

  it('支援鍵盤方向鍵、Home 與 End 切換檔位', () => {
    const onChange = vi.fn()
    render(
      <Slider
        label="字體大小"
        options={FONT_STOPS}
        value="default"
        onChange={onChange}
      />,
    )
    const track = screen.getByRole('slider', { name: '字體大小' })

    fireEvent.keyDown(track, { key: 'ArrowRight' })
    expect(onChange).toHaveBeenLastCalledWith('large')

    fireEvent.keyDown(track, { key: 'ArrowLeft' })
    expect(onChange).toHaveBeenLastCalledWith('small')

    fireEvent.keyDown(track, { key: 'End' })
    expect(onChange).toHaveBeenLastCalledWith('large')

    fireEvent.keyDown(track, { key: 'Home' })
    expect(onChange).toHaveBeenLastCalledWith('small')
  })

  it('未設定檔位時支援連續自由拖動', () => {
    const onChange = vi.fn()
    render(
      <Slider label="音量" min={0} max={100} value={50} onChange={onChange} />,
    )
    const track = screen.getByRole('slider', { name: '音量' })
    // width=176 -> center inset=18 -> travelWidth = 140
    mockTrackRect(track, 176, 0)

    // 抓住 50% 的滑塊（x=88）往右拉 28px（+20%）
    fireEvent.pointerDown(track, {
      pointerId: 3,
      pointerType: 'mouse',
      button: 0,
      clientX: 88,
    })
    fireEvent.pointerMove(track, {
      pointerId: 3,
      pointerType: 'mouse',
      clientX: 116,
    })
    expect(onChange).toHaveBeenLastCalledWith(70)
  })
})
