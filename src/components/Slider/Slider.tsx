import React, { useRef, useState } from 'react'
import { playDetentSound } from '@/utils/sound'
import {
  applyMagneticSnap,
  clamp01,
  DEFAULT_MAGNETIC_STRENGTH,
  getNearestStopIndex,
  stopIndexToProgress,
} from './sliderMath'
import './Slider.scss'

export interface SliderStop<T extends string | number = string> {
  value: T
  label?: string
}

interface BaseSliderProps {
  /** 無障礙標籤（螢幕閱讀器用） */
  label: string
  /** 是否停用 */
  disabled?: boolean
  /** 額外 className */
  className?: string
  /** 檔位吸附強度（0 = 無吸附自由拖動，1 = 最強吸附，預設 0.88） */
  magneticStrength?: number
  /** 是否顯示左側主色填滿軌道（預設 true；字體大小等中性檔位可設為 false） */
  showFill?: boolean
  /** 是否只在放開時提交 onChange（字體大小等會改變整頁排版的設定建議設為 true） */
  commitOnRelease?: boolean
  /** 是否播放檔位切換音效 */
  sound?: boolean
}

export interface SteppedSliderProps<
  T extends string | number,
> extends BaseSliderProps {
  /** 檔位清單（依序由左到右，至少 2 檔） */
  options: readonly SliderStop<T>[]
  /** 目前選中的檔位值 */
  value: T
  /** 檔位改變時回調 */
  onChange: (value: T) => void
  min?: never
  max?: never
  step?: never
}

export interface ContinuousSliderProps extends BaseSliderProps {
  options?: undefined
  /** 最小值（預設 0） */
  min?: number
  /** 最大值（預設 100） */
  max?: number
  /** 鍵盤微調步距（預設範圍的 10%） */
  step?: number
  /** 目前數值 */
  value: number
  /** 數值改變時回調 */
  onChange: (value: number) => void
}

export type SliderProps<T extends string | number = string> =
  | SteppedSliderProps<T>
  | ContinuousSliderProps

// 滑塊寬度的一半（Slider.scss 的 $thumb-width: 28px）
const THUMB_HALF_PX = 14
// 軌道外框 2px ＋ 內距 2px ＋ 滑塊半寬：滑塊中心離軌道外緣的距離
const TRACK_CENTER_INSET_PX = 4 + THUMB_HALF_PX
// 點擊在圓鈕中心 ±18px 內視為抓住圓鈕（不跳位）
const THUMB_GRAB_RADIUS_PX = 18
// 跳轉後開始拖動的移動門檻
const JUMP_TO_DRAG_PX = 3
// 觸控：手指先動超過這個距離才判斷方向，橫向才開始拖動、直向交給頁面捲動（避免捲動設定頁時誤改）
const TOUCH_SLOP_PX = 6

interface DragSession {
  pointerId: number
  startX: number
  startRawProgress: number
  trackLeft: number
  travelWidth: number
  grabMode: 'thumb' | 'track'
  activeStopIndex: number
  lastEmittedValue: string | number
}

/**
 * [component] Slider component
 * 與開關同系列的膠囊拉桿：凸起的滑塊，按下時往下壓並進入拖動狀態；
 * 未設檔位時可完全自由拖動，設有檔位時拖動會自然吸附在各檔位上。
 */
function Slider<T extends string | number>(
  props: SteppedSliderProps<T>,
): React.ReactElement
function Slider(props: ContinuousSliderProps): React.ReactElement
function Slider<T extends string | number = string>(
  props: SliderProps<T>,
): React.ReactElement {
  const {
    label,
    disabled = false,
    className,
    magneticStrength = DEFAULT_MAGNETIC_STRENGTH,
    showFill = true,
    commitOnRelease = false,
    sound = true,
  } = props

  const isStepped = Array.isArray(props.options) && props.options.length >= 2
  const options = isStepped ? props.options : null
  const stopCount = options ? options.length : 0

  const min = isStepped ? 0 : (props.min ?? 0)
  const max = isStepped ? 1 : (props.max ?? 100)
  const range = Math.max(1e-6, max - min)

  // 從受控 props 計算靜止狀態的進度與檔位索引
  const controlledIndex = options
    ? Math.max(
        0,
        options.findIndex((o) => o.value === props.value),
      )
    : -1
  const controlledProgress = options
    ? stopIndexToProgress(controlledIndex, stopCount)
    : clamp01(((props.value as number) - min) / range)

  const containerRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragSession | null>(null)
  // 觸控按下後還沒判斷方向（還沒開始拖動、也還沒改值）
  const pendingTouchRef = useRef<{
    pointerId: number
    x: number
    y: number
  } | null>(null)

  const [dragging, setDragging] = useState(false)
  // 觸控按住但還沒判斷方向：滑塊先凸起，讓手指知道按到了
  const [pressed, setPressed] = useState(false)
  const [jumping, setJumping] = useState(false)
  const [dragVisualProgress, setDragVisualProgress] =
    useState(controlledProgress)
  const [previewStopIndex, setPreviewStopIndex] = useState(controlledIndex)

  const maybePlayDetent = (ratio: number): void => {
    if (!sound) return
    if (containerRef.current?.closest('[data-sound="none"]')) return
    playDetentSound(ratio)
  }

  const emitSteppedValue = (index: number): void => {
    if (!options) return
    const next = options[index]
    if (!next) return
    ;(props.onChange as (v: T) => void)(next.value)
  }

  const emitContinuousValue = (progress: number): void => {
    const raw = min + clamp01(progress) * range
    ;(props.onChange as (v: number) => void)(raw)
  }

  const toVisualProgress = (rawProgress: number): number =>
    options
      ? applyMagneticSnap(rawProgress, stopCount, magneticStrength)
      : clamp01(rawProgress)

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (disabled) return
    if (e.pointerType !== 'touch' && e.button !== 0) return

    // 觸控先記下位置，等手指移動方向（或放開）再決定是拖動、點選還是捲動頁面
    if (e.pointerType === 'touch') {
      pendingTouchRef.current = {
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
      }
      setPressed(true)
      return
    }
    beginDrag(e.pointerId, e.clientX, true)
  }

  /** 開始拖動：判斷抓住圓鈕或點在軌道上（點軌道直接跳到該處／最近檔位）。 */
  const beginDrag = (
    pointerId: number,
    clientX: number,
    capture: boolean,
  ): void => {
    const track = trackRef.current
    if (!track) return

    const rect = track.getBoundingClientRect()
    const travelWidth = Math.max(1, rect.width - TRACK_CENTER_INSET_PX * 2)
    const thumbCenterX =
      rect.left + TRACK_CENTER_INSET_PX + controlledProgress * travelWidth
    const isGrabbingThumb =
      Math.abs(clientX - thumbCenterX) <= THUMB_GRAB_RADIUS_PX

    const rawFromPointer = clamp01(
      (clientX - (rect.left + TRACK_CENTER_INSET_PX)) / travelWidth,
    )
    const startRawProgress = isGrabbingThumb
      ? controlledProgress
      : rawFromPointer

    const nextStopIndex = options
      ? getNearestStopIndex(startRawProgress, stopCount)
      : -1

    dragRef.current = {
      pointerId,
      startX: clientX,
      startRawProgress,
      trackLeft: rect.left,
      travelWidth,
      grabMode: isGrabbingThumb ? 'thumb' : 'track',
      activeStopIndex: options ? nextStopIndex : -1,
      lastEmittedValue: props.value,
    }

    if (capture) track.setPointerCapture?.(pointerId)
    setDragging(true)
    setJumping(!isGrabbingThumb)

    if (!isGrabbingThumb) {
      // 點擊軌道其他位置：順滑移向該處（有檔位則直接對齊目標檔位）
      const targetVisual = options
        ? stopIndexToProgress(nextStopIndex, stopCount)
        : rawFromPointer
      setDragVisualProgress(targetVisual)
      if (options) {
        setPreviewStopIndex(nextStopIndex)
        if (nextStopIndex !== controlledIndex) {
          maybePlayDetent(stopIndexToProgress(nextStopIndex, stopCount))
          if (!commitOnRelease) {
            dragRef.current.lastEmittedValue = options[nextStopIndex].value
            emitSteppedValue(nextStopIndex)
          }
        }
      } else if (!commitOnRelease) {
        const nextNum = min + rawFromPointer * range
        dragRef.current.lastEmittedValue = nextNum
        emitContinuousValue(rawFromPointer)
      }
    } else {
      setDragVisualProgress(controlledProgress)
      if (options) setPreviewStopIndex(controlledIndex)
    }
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const pending = pendingTouchRef.current
    if (pending && pending.pointerId === e.pointerId) {
      const dx = e.clientX - pending.x
      const dy = e.clientY - pending.y
      if (Math.max(Math.abs(dx), Math.abs(dy)) < TOUCH_SLOP_PX) return
      pendingTouchRef.current = null
      setPressed(false)
      // 直向：交給頁面捲動（瀏覽器接手後會送 pointercancel）
      if (Math.abs(dy) >= Math.abs(dx)) return
      beginDrag(e.pointerId, pending.x, true)
    }

    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return

    const dx = e.clientX - drag.startX
    if (jumping && Math.abs(dx) >= JUMP_TO_DRAG_PX) {
      setJumping(false)
    }

    const rawProgress =
      drag.grabMode === 'thumb'
        ? clamp01(drag.startRawProgress + dx / drag.travelWidth)
        : clamp01(
            (e.clientX - (drag.trackLeft + TRACK_CENTER_INSET_PX)) /
              drag.travelWidth,
          )

    setDragVisualProgress(toVisualProgress(rawProgress))

    if (options) {
      const nextStopIndex = getNearestStopIndex(rawProgress, stopCount)
      if (nextStopIndex !== drag.activeStopIndex) {
        drag.activeStopIndex = nextStopIndex
        setPreviewStopIndex(nextStopIndex)
        maybePlayDetent(stopIndexToProgress(nextStopIndex, stopCount))
        if (!commitOnRelease) {
          const nextVal = options[nextStopIndex].value
          if (nextVal !== drag.lastEmittedValue) {
            drag.lastEmittedValue = nextVal
            emitSteppedValue(nextStopIndex)
          }
        }
      }
    } else if (!commitOnRelease) {
      const nextNum = min + rawProgress * range
      drag.lastEmittedValue = nextNum
      emitContinuousValue(rawProgress)
    }
  }

  const finishDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ): void => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    dragRef.current = null

    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }

    setDragging(false)
    setJumping(false)

    if (cancelled) return

    if (options) {
      const finalIndex = drag.activeStopIndex
      const finalValue = options[finalIndex]?.value
      if (finalValue !== undefined && finalValue !== drag.lastEmittedValue) {
        emitSteppedValue(finalIndex)
      }
    } else if (commitOnRelease) {
      const rawProgress =
        drag.grabMode === 'thumb'
          ? clamp01(
              drag.startRawProgress +
                (e.clientX - drag.startX) / drag.travelWidth,
            )
          : clamp01(
              (e.clientX - (drag.trackLeft + TRACK_CENTER_INSET_PX)) /
                drag.travelWidth,
            )
      const finalNum = min + rawProgress * range
      if (finalNum !== drag.lastEmittedValue) {
        emitContinuousValue(rawProgress)
      }
    }
  }

  const selectStop = (index: number): void => {
    if (disabled || !options) return
    const clamped = Math.min(stopCount - 1, Math.max(0, index))
    if (clamped === controlledIndex) return
    maybePlayDetent(stopIndexToProgress(clamped, stopCount))
    emitSteppedValue(clamped)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (disabled) return

    if (options) {
      let nextIndex: number | null = null
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        nextIndex = controlledIndex + 1
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        nextIndex = controlledIndex - 1
      } else if (e.key === 'Home') {
        nextIndex = 0
      } else if (e.key === 'End') {
        nextIndex = stopCount - 1
      }
      if (nextIndex !== null) {
        e.preventDefault()
        selectStop(nextIndex)
      }
      return
    }

    const stepSize = props.step ?? range / 10
    const current = props.value as number
    let nextVal: number | null = null
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      nextVal = Math.min(max, current + stepSize)
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      nextVal = Math.max(min, current - stepSize)
    } else if (e.key === 'Home') {
      nextVal = min
    } else if (e.key === 'End') {
      nextVal = max
    }
    if (nextVal !== null && nextVal !== current) {
      e.preventDefault()
      ;(props.onChange as (v: number) => void)(nextVal)
    }
  }

  const visualProgress = dragging ? dragVisualProgress : controlledProgress
  const activeIndex = options
    ? dragging
      ? previewStopIndex
      : controlledIndex
    : -1
  const hasLabels = Boolean(options?.some((o) => Boolean(o.label)))

  const rootClasses = [
    'slider-control',
    disabled ? 'is-disabled' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  const trackClasses = [
    'slider-track',
    dragging ? 'is-dragging' : '',
    pressed ? 'is-pressed' : '',
    jumping ? 'is-jumping' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div ref={containerRef} className={rootClasses}>
      <div
        ref={trackRef}
        className={trackClasses}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-disabled={disabled || undefined}
        aria-valuemin={options ? 0 : min}
        aria-valuemax={options ? stopCount - 1 : max}
        aria-valuenow={options ? activeIndex : (props.value as number)}
        aria-valuetext={
          options
            ? (options[activeIndex]?.label ??
              String(options[activeIndex]?.value ?? ''))
            : undefined
        }
        style={{ '--pill-progress': visualProgress } as React.CSSProperties}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => {
          // 觸控點一下沒有移動：當成點選該處（同滑鼠點擊軌道）
          const pending = pendingTouchRef.current
          if (pending && pending.pointerId === e.pointerId) {
            pendingTouchRef.current = null
            setPressed(false)
            beginDrag(e.pointerId, pending.x, false)
          }
          finishDrag(e, false)
        }}
        onPointerCancel={(e) => {
          pendingTouchRef.current = null
          setPressed(false)
          finishDrag(e, true)
        }}
        onKeyDown={handleKeyDown}
        onContextMenu={(e) => e.preventDefault()}
      >
        {showFill && (
          <span className="slider-track-bg" aria-hidden="true">
            <span className="slider-fill" />
          </span>
        )}

        {options && (
          <span className="slider-detents" aria-hidden="true">
            {options.map((stop, index) => {
              const p = stopIndexToProgress(index, stopCount)
              const isFilled =
                showFill &&
                (visualProgress >= 0.98 ||
                  (visualProgress > 0.08 && p < visualProgress))
              const isActive = index === activeIndex
              return (
                <span
                  key={String(stop.value)}
                  className={`slider-detent${isFilled ? ' is-filled' : ''}${
                    isActive ? ' is-active' : ''
                  }`}
                  style={{
                    left: `calc(${2 + THUMB_HALF_PX}px + (100% - ${2 * (2 + THUMB_HALF_PX)}px) * ${p})`,
                  }}
                />
              )
            })}
          </span>
        )}

        <span className="slider-thumb-rail" aria-hidden="true">
          <span className="slider-thumb-carrier">
            <span className="slider-thumb" />
          </span>
        </span>
      </div>

      {options && hasLabels && (
        <div className="slider-labels" aria-hidden="true">
          {options.map((stop, index) => {
            const p = stopIndexToProgress(index, stopCount)
            const posClass =
              index === 0
                ? 'is-first'
                : index === stopCount - 1
                  ? 'is-last'
                  : 'is-middle'
            const isActive = index === activeIndex
            return (
              <button
                key={String(stop.value)}
                type="button"
                tabIndex={-1}
                disabled={disabled}
                data-sound="none"
                className={`slider-label ${posClass}${
                  isActive ? ' is-active' : ''
                }`}
                style={
                  posClass === 'is-middle'
                    ? {
                        left: `calc(${TRACK_CENTER_INSET_PX}px + (100% - ${2 * TRACK_CENTER_INSET_PX}px) * ${p})`,
                      }
                    : undefined
                }
                onClick={() => selectStop(index)}
              >
                {stop.label}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default Slider
