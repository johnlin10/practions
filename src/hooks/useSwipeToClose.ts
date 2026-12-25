import { useEffect, useRef, type RefObject } from 'react'

// 拉超過這個距離（畫面實際移動的 px）放開就關閉
const CLOSE_DISTANCE = 120
// 或是往下甩得夠快（px/ms），拉的距離短也關閉
const CLOSE_VELOCITY = 0.5
// 手指移動超過這個距離才判斷是不是往下拉，避免點擊時誤觸
const START_SLOP = 8
// 畫面跟著手指移動的比例，有一點阻力
const DAMPING = 0.7
// 吸附在頂端的標題區（含延伸到左右邊緣的遮擋），取頁面上第一個：從這裡往下拉，不管捲到哪裡都能關閉
const HEADER = '.single-history-header, h1, h2'
const SPRING_BACK = 'transform 0.35s cubic-bezier(0.23, 1, 0.32, 1)'

/**
 * 從底部滑入的頁面：從頂端標題列，或捲到最上面時從任何地方往下拉，整頁跟著手指移動，拉夠了放開就關閉，不夠就彈回。
 * springBack：放開後頁面先彈回原位再呼叫 onClose，用在關閉前要先詢問的時候（有未儲存的內容）。
 * 頁面要自己用 overscroll-behavior-y: none 關掉 Safari 的下拉重新整理與回彈（見 App.scss）。
 */
export function useSwipeToClose(
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
  enabled = true,
  springBack = false,
): void {
  // 每次 render 的 onClose 都是新的函式，放在 ref 裡，手勢監聽不用重新綁定
  const onCloseRef = useRef(onClose)
  const springBackRef = useRef(springBack)
  useEffect(() => {
    onCloseRef.current = onClose
    springBackRef.current = springBack
  })

  useEffect(() => {
    if (!enabled) return
    let startX = 0
    let startY = 0
    let startTime = 0
    // idle：沒在拉；pending：剛按下還沒判斷方向；dragging：整頁跟著手指
    let state: 'idle' | 'pending' | 'dragging' = 'idle'
    let offset = 0
    let inHeader = false
    let springTimer = 0

    const onStart = (e: TouchEvent): void => {
      const target = e.target as Element
      const header = ref.current?.querySelector(HEADER)
      // 還沒吸附時，標題上方的空白也算；按在按鈕上不算，點擊時手指稍微滑動才不會被擋掉
      inHeader =
        !!header &&
        (header.contains(target) ||
          (e.touches[0].clientY < header.getBoundingClientRect().top &&
            !target.closest('button, a')))
      // 彈窗、輸入框裡的觸控不算；已經往下捲了，標題列以外就是一般捲動
      if (
        e.touches.length > 1 ||
        (window.scrollY > 0 && !inHeader) ||
        target.closest('dialog, input, textarea')
      ) {
        state = 'idle'
        return
      }
      startX = e.touches[0].clientX
      startY = e.touches[0].clientY
      state = 'pending'
    }

    const onMove = (e: TouchEvent): void => {
      const el = ref.current
      if (state === 'idle' || !el) return
      const dx = e.touches[0].clientX - startX
      const dy = e.touches[0].clientY - startY
      if (state === 'pending') {
        // 捲動後從標題列往下拉：瀏覽器一開始捲動就攔不住了，還沒判斷完就要先擋下
        if (inHeader && window.scrollY > 0 && dy > Math.abs(dx))
          e.preventDefault()
        if (Math.abs(dx) < START_SLOP && Math.abs(dy) < START_SLOP) return
        // 往上或橫向：交給一般捲動
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
          state = 'idle'
          return
        }
        state = 'dragging'
        startY = e.touches[0].clientY
        startTime = e.timeStamp
        clearTimeout(springTimer)
        el.style.transition = 'none'
        // 頁面有 transform 時，固定在畫面上的元素（把手、關閉按鈕）改以頁面頂端為準，要補上捲動的距離；
        // 捲到標題上方的內容也會跟著往下露出來，裁掉
        const scroll = Math.max(0, window.scrollY)
        el.style.setProperty('--sheet-scroll', `${scroll}px`)
        el.style.clipPath = scroll > 0 ? `inset(${scroll}px 0 0)` : ''
      }
      e.preventDefault()
      offset = Math.max(0, e.touches[0].clientY - startY) * DAMPING
      el.style.transform = `translateY(${offset}px)`
    }

    const onEnd = (e: TouchEvent): void => {
      const el = ref.current
      if (state !== 'dragging' || !el) {
        state = 'idle'
        return
      }
      state = 'idle'
      const velocity = offset / DAMPING / Math.max(1, e.timeStamp - startTime)
      const fling = velocity > CLOSE_VELOCITY && offset > 24
      const closing =
        e.type === 'touchend' && (offset > CLOSE_DISTANCE || fling)
      if (closing && !springBackRef.current) {
        // 保留目前的位移，關閉轉場從這裡接著往下滑出。轉場拍下的整個畫面會包含頁面上方空出來的地方，
        // 滑出時要裁掉，不然會蓋住底下的列表（App.scss 的 .sheet-swipe-closing）
        const root = document.documentElement
        root.style.setProperty('--sheet-offset', `${offset}px`)
        root.classList.add('sheet-swipe-closing')
        const clear = (event: AnimationEvent): void => {
          if (event.animationName !== 'sheet-out') return
          root.style.removeProperty('--sheet-offset')
          root.classList.remove('sheet-swipe-closing')
          root.removeEventListener('animationend', clear)
        }
        root.addEventListener('animationend', clear)
        onCloseRef.current()
        return
      }
      el.style.transition = SPRING_BACK
      el.style.transform = 'translateY(0)'
      // 位移是 0 時不會觸發 transitionend，用計時器收尾
      springTimer = window.setTimeout(() => {
        el.style.transition = ''
        el.style.transform = ''
        el.style.clipPath = ''
        el.style.removeProperty('--sheet-scroll')
      }, 350)
      if (closing) onCloseRef.current()
    }

    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend', onEnd)
    window.addEventListener('touchcancel', onEnd)
    return () => {
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onEnd)
    }
  }, [ref, enabled])
}
