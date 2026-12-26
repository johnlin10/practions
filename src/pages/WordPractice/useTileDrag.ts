import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { moveTile } from '@/data/wordPractice'

// 移動超過這個距離才算拖動，否則是點選
const DRAG_START_PX = 6
// 離格子多遠以內放開，仍算放進那一格
const DROP_MARGIN_PX = 44

interface Drag {
  choice: number
  over: number | null
  text: string
  width: number
  height: number
}

type Filled = (number | null)[]

/**
 * 字母方塊的拖動：拖到格子放入或調整順序，從格子拖到外面則移除。
 * 拖動中 view 就是放開後的樣子；格子需標上 data-gap，已填的格子標上 data-choice。
 */
export function useTileDrag(
  filled: Filled,
  setFilled: (update: (filled: Filled) => Filled) => void,
  { insert, locked }: { insert: boolean; locked: boolean },
) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const lineRef = useRef<HTMLDivElement>(null)
  const ghostRef = useRef<HTMLDivElement | null>(null)
  // 每個方塊上次的位置（相對於格子列），換位置時從那裡滑過去
  const places = useRef(new Map<number, { x: number; y: number }>())
  const ghostAt = useRef('')
  const moved = useRef(false)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  const drop = (list: Filled, { choice, over }: Drag): Filled =>
    over === null
      ? list.map((c) => (c === choice ? null : c))
      : moveTile(list, choice, over, insert)
  const view = drag ? drop(filled, drag) : filled

  /** 記住方塊目前在畫面上的位置，放進格子時從這裡滑過去。 */
  const comeFrom = (choice: number, { left, top }: DOMRect): void => {
    const line = lineRef.current?.getBoundingClientRect()
    if (line)
      places.current.set(choice, { x: left - line.left, y: top - line.top })
  }

  const order = view.join()
  useLayoutEffect(() => {
    const next = new Map<number, { x: number; y: number }>()
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    lineRef.current
      ?.querySelectorAll<HTMLElement>('[data-choice]')
      .forEach((el) => {
        const choice = Number(el.dataset.choice)
        const at = { x: el.offsetLeft, y: el.offsetTop }
        next.set(choice, at)
        const from = places.current.get(choice)
        if (still || !from || choice === drag?.choice) return
        const x = from.x - at.x
        const y = from.y - at.y
        if (Math.abs(x) + Math.abs(y) < 1) return
        el.animate?.(
          [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }],
          { duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
        )
      })
    places.current = next
  }, [order, drag?.choice])

  const start = (event: React.PointerEvent, choice: number): void => {
    moved.current = false
    if (locked || stop.current || event.button !== 0) return
    const { pointerId, clientX, clientY } = event
    const source = event.currentTarget as HTMLElement
    const box = source.getBoundingClientRect()
    const gaps = [
      ...(lineRef.current?.querySelectorAll<HTMLElement>('[data-gap]') ?? []),
    ].map((el) => el.getBoundingClientRect())
    let current: Drag | null = null

    const move = (e: PointerEvent): void => {
      if (e.pointerId !== pointerId) return
      const dx = e.clientX - clientX
      const dy = e.clientY - clientY
      if (!current && Math.hypot(dx, dy) < DRAG_START_PX) return
      moved.current = true
      ghostAt.current = `translate(${box.left + dx}px, ${box.top + dy}px)`
      if (ghostRef.current) ghostRef.current.style.transform = ghostAt.current

      const x = box.left + dx + box.width / 2
      const y = box.top + dy + box.height / 2
      let over: number | null = null
      let best = Infinity
      gaps.forEach((gap, i) => {
        const outX = Math.max(gap.left - x, x - gap.right, 0)
        const outY = Math.max(gap.top - y, y - gap.bottom, 0)
        if (outX > DROP_MARGIN_PX || outY > DROP_MARGIN_PX) return
        const distance = Math.hypot(
          x - (gap.left + gap.right) / 2,
          // 分成多行時先看在哪一行
          (y - (gap.top + gap.bottom) / 2) * 2,
        )
        if (distance < best) {
          best = distance
          over = i
        }
      })
      if (current && current.over === over) return
      current = {
        choice,
        over,
        text: source.textContent ?? '',
        width: box.width,
        height: box.height,
        ...(current && { text: current.text }),
      }
      setDrag(current)
    }
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== pointerId) return
      stop.current?.()
      if (!current) return
      // 只擋緊接著的那一次點擊，之後鍵盤與螢幕閱讀器的點選照常
      setTimeout(() => (moved.current = false), 100)
      const last = current
      if (ghostRef.current)
        comeFrom(choice, ghostRef.current.getBoundingClientRect())
      if (e.type === 'pointerup') setFilled((list) => drop(list, last))
      setDrag(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    stop.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      stop.current = null
    }
  }

  return {
    view,
    drag,
    lineRef,
    comeFrom,
    start,
    /** 拖動結束時瀏覽器可能再送出一次點擊，不能當成點選。 */
    isClick: (): boolean => !moved.current,
    ghostProps: {
      ref: (el: HTMLDivElement | null) => {
        ghostRef.current = el
        if (el) el.style.transform = ghostAt.current
      },
    },
  }
}
