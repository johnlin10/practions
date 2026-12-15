import React, { useEffect, useRef, useState } from 'react'
import { playSwitchSound } from '@/utils/sound'
import './Switch.scss'

export interface SwitchProps {
  /** 是否開啟 */
  checked: boolean
  /** 狀態改變時回調 */
  onChange: (checked: boolean) => void
  /** 是否停用 */
  disabled?: boolean
  /** 無障礙標籤（未包在 <label> 內時使用） */
  'aria-label'?: string
  /** 額外 className */
  className?: string
  /** 是否播放切換音效（外層若有 data-sound="none" 也會自動靜音） */
  sound?: boolean
}

// 水平位移超過此門檻視為拖動，否則視為點擊切換
const DRAG_THRESHOLD_PX = 4
// 撥桿寬度（Switch.scss 的 $thumb-width）
const THUMB_WIDTH_PX = 20
// 軌道左右外框與內距（各 2 + 2px）加上撥桿寬度
const TRACK_NON_TRAVEL_PX = 8 + THUMB_WIDTH_PX

interface DragState {
  pointerId: number
  startX: number
  startProgress: number
  travelWidth: number
  maxMove: number
  initialChecked: boolean
  previewChecked: boolean
  playedDuringDrag: boolean
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))

/**
 * [component] Switch component
 * 可點擊也可左右拖動的撥桿開關：手指按下時圓鈕放大並呈現半透明狀態，拖動可即時跟隨手指切換開關狀態。
 */
function Switch({
  checked,
  onChange,
  disabled = false,
  'aria-label': ariaLabel,
  className,
  sound = true,
}: SwitchProps): React.ReactElement {
  const controlRef = useRef<HTMLSpanElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const clickCleanupRef = useRef<(() => void) | null>(null)

  const [dragging, setDragging] = useState(false)
  const [dragProgress, setDragProgress] = useState(checked ? 1 : 0)

  const clearClickBlocker = (): void => {
    clickCleanupRef.current?.()
    clickCleanupRef.current = null
  }

  useEffect(() => clearClickBlocker, [])

  // 拖動或點擊開關本體後，阻擋瀏覽器緊接送給外層 <label> 的合成 click，避免重複切換
  const suppressNextSyntheticClick = (): void => {
    clearClickBlocker()
    const block = (ev: MouseEvent): void => {
      const target = ev.target
      const parentLabel = controlRef.current?.closest('label')
      const isRelated =
        target instanceof Node &&
        (controlRef.current?.contains(target) ||
          (parentLabel != null && parentLabel.contains(target)))
      clearClickBlocker()
      if (isRelated) {
        ev.preventDefault()
        ev.stopPropagation()
      }
    }
    const timer = window.setTimeout(clearClickBlocker, 120)
    window.addEventListener('click', block, { capture: true })
    clickCleanupRef.current = () => {
      window.clearTimeout(timer)
      window.removeEventListener('click', block, { capture: true })
    }
  }

  const maybePlaySound = (nextOn: boolean): void => {
    if (!sound) return
    if (controlRef.current?.closest('[data-sound="none"]')) return
    playSwitchSound(nextOn)
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLSpanElement>): void => {
    if (disabled) return
    if (e.pointerType !== 'touch' && e.button !== 0) return

    const el = controlRef.current
    if (!el) return

    const rect = el.getBoundingClientRect()
    const travelWidth = Math.max(1, rect.width - TRACK_NON_TRAVEL_PX)
    const startProgress = checked ? 1 : 0

    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startProgress,
      travelWidth,
      maxMove: 0,
      initialChecked: checked,
      previewChecked: checked,
      playedDuringDrag: false,
    }

    el.setPointerCapture?.(e.pointerId)
    setDragProgress(startProgress)
    setDragging(true)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLSpanElement>): void => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return

    const dx = e.clientX - drag.startX
    drag.maxMove = Math.max(drag.maxMove, Math.abs(dx))

    const nextProgress = clamp01(drag.startProgress + dx / drag.travelWidth)
    const nextPreview = nextProgress >= 0.5

    if (nextPreview !== drag.previewChecked) {
      drag.previewChecked = nextPreview
      drag.playedDuringDrag = true
      maybePlaySound(nextPreview)
    }

    setDragProgress(nextProgress)
  }

  const finishDrag = (
    e: React.PointerEvent<HTMLSpanElement>,
    cancelled: boolean,
  ): void => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    dragRef.current = null

    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    setDragging(false)

    if (cancelled) return

    // 阻止隨後觸發在外層 <label> 的原生 click，避免雙重切換或把拖動結果反轉
    suppressNextSyntheticClick()

    const isTap = drag.maxMove < DRAG_THRESHOLD_PX
    const nextChecked = isTap ? !drag.initialChecked : drag.previewChecked

    if (nextChecked !== drag.initialChecked) {
      if (!drag.playedDuringDrag) {
        maybePlaySound(nextChecked)
      }
      onChange(nextChecked)
    }
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    if (disabled) return
    onChange(e.target.checked)
  }

  const handleInputClick = (e: React.MouseEvent<HTMLInputElement>): void => {
    // 鍵盤（Space / Enter）觸發的 click 沒有指標事件，detail === 0
    if (e.detail === 0 && !disabled) {
      maybePlaySound(e.currentTarget.checked)
    }
  }

  const visualProgress = dragging ? dragProgress : checked ? 1 : 0
  const visualChecked = dragging ? dragProgress >= 0.5 : checked

  const classes = [
    'switch-control',
    visualChecked ? 'is-checked' : '',
    dragging ? 'is-dragging' : '',
    disabled ? 'is-disabled' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <span
      ref={controlRef}
      className={classes}
      style={{ '--pill-progress': visualProgress } as React.CSSProperties}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishDrag(e, false)}
      onPointerCancel={(e) => finishDrag(e, true)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <input
        type="checkbox"
        role="switch"
        className="switch-input visually-hidden"
        aria-label={ariaLabel}
        checked={checked}
        disabled={disabled}
        onChange={handleInputChange}
        onClick={handleInputClick}
      />
      <span className="switch-thumb-rail" aria-hidden="true">
        <span className="switch-thumb-carrier">
          <span className="switch-thumb" />
        </span>
      </span>
    </span>
  )
}

export default Switch
