import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { useEnrollment, useEnrollmentReady } from '@/data/enrollmentStore'
import { finishTour, useTourPending } from '@/data/tourStore'
import './Tour.scss'

interface TourStep {
  // 要照亮的元件，可以是一組（導覽列的三組、題庫列表的每一列、選單底部的兩顆按鈕）；
  // 元件本身浮到暗層上面，保持原樣
  target: string
  title: string
  body: string
  // 這一步要打開題庫切換選單
  inSwitcher?: boolean
  // 點亮起的元件等同下一步
  clickNext?: boolean
}

const SWITCHER = '.subject-switcher-bar dialog[open]'
const STEPS: TourStep[] = [
  {
    target: '.navigate.show .nav-group',
    title: '導覽列分成三組',
    body: '左邊是首頁，右邊是個人，中間一組是測驗、練習與題庫。',
  },
  {
    target: '.navigate.show .nav-group.workspace',
    title: '測驗、練習、題庫用同一個題庫',
    body: '這三頁顯示的都是你目前選的題庫：測驗它的題目、練習它的錯題、瀏覽它的題目與答案。',
  },
  {
    target: '.subject-switcher-pill',
    title: '在左上角切換題庫',
    body: '測驗、練習、題庫三頁的左上角都有這顆按鈕，點它就能換成另一個題庫，三頁會一起換。',
    clickNext: true,
  },
  {
    target: `${SWITCHER} .switcher-item`,
    title: '點一下就換到這個題庫',
    body: '這裡列出你加入的題庫和各自的掌握度，打勾的是目前的題庫。',
    inSwitcher: true,
  },
  {
    target: `${SWITCHER} .modal-actions > button`,
    title: '題庫管理也在這裡',
    body: '加入新題庫、封存或移除不用的題庫，都從這個選單進入。設定頁也能進入「我的題庫」。',
    inSwitcher: true,
  },
]

// 只在這三頁的第一層出現：左上角有題庫切換鈕，下方有導覽列
const WORKSPACE = new Set(['/quiz', '/practice', '/bank'])
const GAP = 14
const CARD_MAX = 380
const EDGE = 18

interface Box {
  left: number
  top: number
  width: number
  height: number
}

interface Layout {
  // 照亮的元件（多個就取外框）
  spot: Box
  // 說明卡片要避開的範圍
  avoid: Box
  // 說明卡片的高度（上一幀量到的）
  cardHeight: number
}

function measure(step: TourStep): Layout | null {
  const els = [...document.querySelectorAll<HTMLElement>(step.target)]
  if (els.length === 0) return null
  const rects = els.map((el) => el.getBoundingClientRect())
  const left = Math.min(...rects.map((r) => r.left))
  const top = Math.min(...rects.map((r) => r.top))
  const right = Math.max(...rects.map((r) => r.right))
  const bottom = Math.max(...rects.map((r) => r.bottom))
  const spot = { left, top, width: right - left, height: bottom - top }
  // 選單裡的步驟：說明卡片放在整個選單外面，不要蓋住選單。
  // 用 offset 量選單「動畫結束後」的位置：開啟動畫中選單一直在縮放，
  // 選單又在畫面正中間，照動畫中的大小算，卡片會在上下兩側之間來回跳
  const menu = step.inSwitcher
    ? document.querySelector<HTMLElement>(SWITCHER)
    : null
  const avoid = menu
    ? {
        left: menu.offsetLeft,
        top: menu.offsetTop,
        width: menu.offsetWidth,
        height: menu.offsetHeight,
      }
    : spot
  const cardHeight =
    document.querySelector<HTMLElement>('.tour .tour-card')?.offsetHeight ?? 0
  return { spot, avoid, cardHeight }
}

// 真的元件浮到暗層上面（Tour.scss），選單裡的步驟另外把選單本身調暗
function mark(el: Element, name: string): void {
  if (!el.hasAttribute(name)) el.setAttribute(name, '')
}

function lift(step: TourStep): void {
  const targets = [...document.querySelectorAll(step.target)]
  targets.forEach((el) => mark(el, 'data-tour-lift'))
  // 導覽列自成一層（z-index 1000），裡面的元件浮不出來：整條導覽列浮上來，沒指到的組別自己變暗
  const nav = targets[0]?.closest('.navigate')
  if (nav) {
    mark(nav, 'data-tour-nav')
    nav.querySelectorAll('.nav-group').forEach((group) => {
      if (!targets.includes(group)) mark(group, 'data-tour-shade')
    })
  }
  const menu = step.inSwitcher && document.querySelector(SWITCHER)
  if (menu && !menu.hasAttribute('data-tour-dim'))
    menu.setAttribute('data-tour-dim', '')
}

function unlift(): void {
  document
    .querySelectorAll('[data-tour-lift]')
    .forEach((el) => el.removeAttribute('data-tour-lift'))
  for (const name of ['data-tour-dim', 'data-tour-nav', 'data-tour-shade']) {
    document
      .querySelectorAll(`[${name}]`)
      .forEach((el) => el.removeAttribute(name))
  }
}

function closeSwitcher(): void {
  // 照 Esc 的路徑關閉，讓題庫切換鈕自己播放關閉動畫、更新狀態
  document.querySelector(SWITCHER)?.dispatchEvent(new Event('cancel'))
}

/**
 * [component] Tour
 * 4.0 新功能導覽：題庫建好、人走進測驗、練習或題庫頁時出現一次，聚光燈依序照亮導覽列與題庫切換鈕。
 * 說明卡片是 showModal 的 <dialog>：題庫切換選單也是，要疊在它上面才按得到。
 * 變暗的那層不在這個 dialog 裡：頁面上的步驟放在 body（top layer 底下），元件才能浮到它上面；
 * 選單裡的步驟由選單自己變暗（Tour.scss 的 [data-tour-dim]）。
 */
function Tour(): React.ReactElement | null {
  const pending = useTourPending()
  const ready = useEnrollmentReady()
  const enrollment = useEnrollment()
  const { pathname } = useLocation()
  const [index, setIndex] = useState(-1)
  // 上一步在哪：進度點從那一格縮回去
  const [from, setFrom] = useState(-1)
  const [layout, setLayout] = useState<Layout | null>(null)
  const ref = useRef<HTMLDialogElement>(null)
  const step = index >= 0 ? STEPS[index] : null

  const eligible =
    pending &&
    ready &&
    enrollment.enrolled.length > 0 &&
    WORKSPACE.has(pathname)

  // 等畫面上沒有其他彈窗（條款更新、有新版本、確認框）、導覽列與切換鈕都出現了才開始
  useEffect(() => {
    if (index >= 0 || !eligible) return
    const timer = window.setInterval(() => {
      if (document.querySelector('dialog[open]')) return
      if (!document.querySelector('.navigate.show .nav-group.workspace')) return
      if (!document.querySelector('.subject-switcher-pill')) return
      window.scrollTo(0, 0)
      setIndex(0)
    }, 800)
    return () => window.clearInterval(timer)
  }, [eligible, index])

  // 每一步都重新 showModal，疊到剛打開的題庫切換選單上面
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (index < 0) {
      if (dialog.open) dialog.close()
      return
    }
    if (dialog.open) dialog.close()
    dialog.showModal()
  }, [index])

  // 位置跟著元件走（選單的開啟動畫、導覽列滑入、旋轉螢幕）
  // layout effect：換步時在畫面更新前就量好，卡片不會先停在上一步的位置一格
  // ponytail: 每一幀量一次，只有這幾個元素，導覽期間才跑
  useLayoutEffect(() => {
    if (!step) return
    let frame = 0
    let last = ''
    const tick = (): void => {
      // 選單的列表在打開之後才出現，每一幀補上
      lift(step)
      const next = measure(step)
      const key = JSON.stringify(next)
      if (key !== last) {
        last = key
        setLayout(next)
      }
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => {
      cancelAnimationFrame(frame)
      unlift()
    }
  }, [step])

  const goTo = (next: number): void => {
    const show = (): void => {
      setFrom(index)
      setIndex(next)
    }
    const wantSwitcher = Boolean(STEPS[next]?.inSwitcher)
    const switcherOpen = Boolean(document.querySelector(SWITCHER))
    if (wantSwitcher && !switcherOpen) {
      // 選單 showModal 之後、畫面更新之前就換步：導覽立刻疊回選單上面、選單立刻變暗，不會閃一下
      const observer = new MutationObserver(() => {
        if (!document.querySelector(SWITCHER)) return
        observer.disconnect()
        lift(STEPS[next])
        flushSync(show)
      })
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ['open'],
        subtree: true,
      })
      window.setTimeout(() => observer.disconnect(), 1000)
      ;(
        document.querySelector('.subject-switcher-pill') as HTMLElement | null
      )?.click()
      return
    }
    if (!wantSwitcher && switcherOpen) closeSwitcher()
    show()
  }

  const end = (): void => {
    closeSwitcher()
    finishTour()
    setIndex(-1)
  }

  if (!step) return <dialog ref={ref} className="tour" aria-hidden="true" />

  const last = index === STEPS.length - 1
  const vw = window.innerWidth
  const vh = window.innerHeight
  const cardWidth = Math.min(vw - EDGE * 2, CARD_MAX)
  let cardStyle: React.CSSProperties = { visibility: 'hidden' }
  let arrowLeft = 0
  let below = true
  // 卡片是不是貼著亮起的元件（才畫箭頭）
  let attached = !step.inSwitcher
  if (layout) {
    const { spot, avoid, cardHeight } = layout
    const centerX = spot.left + spot.width / 2
    const left = Math.min(
      Math.max(centerX - cardWidth / 2, EDGE),
      vw - EDGE - cardWidth,
    )
    const avoidBottom = avoid.top + avoid.height
    below = vh - avoidBottom >= avoid.top
    // 選單裡的步驟：卡片固定在畫面底部，不跟著選單位置跑；
    // 題庫多、選單變高時，亮起的按鈕會落在卡片底下，這時改貼在按鈕正上方
    const coversSpot = spot.top + spot.height > vh - EDGE - cardHeight - GAP
    const fitsAbove = spot.top > EDGE + cardHeight + GAP + 48
    if (step.inSwitcher && coversSpot && fitsAbove) {
      attached = true
      below = false
    }
    cardStyle = step.inSwitcher
      ? attached
        ? { left, width: cardWidth, bottom: vh - spot.top + GAP }
        : {
            left,
            width: cardWidth,
            bottom: `calc(env(safe-area-inset-bottom) + ${EDGE}px)`,
          }
      : below
        ? { left, width: cardWidth, top: avoidBottom + GAP }
        : { left, width: cardWidth, bottom: vh - avoid.top + GAP }
    arrowLeft = Math.min(Math.max(centerX - left - 9, 18), cardWidth - 36)
  }

  return (
    <dialog
      ref={ref}
      className="tour"
      aria-labelledby="tour-title"
      // Esc 等同略過
      onCancel={(e) => {
        e.preventDefault()
        end()
      }}
    >
      {/* 頁面上的步驟：暗層放在 body，亮起的元件浮到它上面 */}
      {layout &&
        !step.inSwitcher &&
        createPortal(
          <div className="tour-dim" aria-hidden="true" />,
          document.body,
        )}
      {/* 這個 dialog 擋住了頁面，點亮起的元件要靠這塊透明的區域接 */}
      {layout && step.clickNext && (
        <div
          className="tour-hit"
          style={layout.spot}
          onClick={() => goTo(index + 1)}
          aria-hidden="true"
        />
      )}
      <div className="tour-card" style={cardStyle}>
        {/* 選單裡的步驟只在箭頭的方向對準亮起的元件時才畫箭頭 */}
        {attached && (
          <span
            className={`tour-arrow ${below ? 'up' : 'down'}`}
            style={{ left: arrowLeft }}
            aria-hidden="true"
          />
        )}
        <div className="tour-head">
          <span
            className="tour-dots"
            aria-label={`第 ${index + 1} 步，共 ${STEPS.length} 步`}
          >
            {STEPS.map((_, i) => (
              <span
                key={i}
                className={
                  i === index ? 'active' : i === from ? 'leaving' : undefined
                }
              />
            ))}
          </span>
          <button type="button" className="tour-skip" onClick={end}>
            略過
          </button>
        </div>
        <h2 id="tour-title">{step.title}</h2>
        <p>{step.body}</p>
        <div className="tour-actions">
          {index > 0 && (
            <button type="button" onClick={() => goTo(index - 1)}>
              上一步
            </button>
          )}
          <button
            type="button"
            className="tour-next"
            onClick={() => (last ? end() : goTo(index + 1))}
          >
            {last ? '開始使用' : '下一步'}
          </button>
        </div>
      </div>
    </dialog>
  )
}

export default Tour
