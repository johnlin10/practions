import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { useEnrollment, useEnrollmentReady } from '@/data/enrollmentStore'
import { finishTour, useTourPending } from '@/data/tourStore'
import './Tour.scss'

interface TourStep {
  // 要照亮的元素；元件可以是一組（題庫列表的每一列、選單底部的兩顆按鈕）
  target: string
  // 區塊：遮罩挖空加白框；元件：真的元件浮到暗層上面，保持原樣
  kind: 'region' | 'component'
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
    target: '.navigate.show .navigate-links',
    kind: 'region',
    title: '導覽列重新分組',
    body: '導覽列改成三組：左邊是首頁，右邊是個人，中間一組是測驗、練習與題庫。',
  },
  {
    target: '.navigate.show .nav-group.workspace',
    kind: 'region',
    title: '測驗、練習、題庫用同一個題庫',
    body: '這三頁顯示的都是你目前選的題庫：測驗它的題目、練習它的錯題、瀏覽它的題目與答案。',
  },
  {
    target: '.subject-switcher-pill',
    kind: 'component',
    title: '在左上角切換題庫',
    body: '測驗、練習、題庫三頁的左上角都有這顆按鈕，點它就能換成另一個題庫，三頁會一起換。',
    clickNext: true,
  },
  {
    target: `${SWITCHER} .switcher-item`,
    kind: 'component',
    title: '點一下就換到這個題庫',
    body: '這裡列出你加入的題庫和各自的掌握度，打勾的是目前的題庫。',
    inSwitcher: true,
  },
  {
    target: `${SWITCHER} .modal-actions > button`,
    kind: 'component',
    title: '題庫管理也在這裡',
    body: '加入新題庫、封存或移除不用的題庫，都從這個選單進入。設定頁的「我的題庫」也還在。',
    inSwitcher: true,
  },
]

// 只在這三頁的第一層出現：左上角有題庫切換鈕，下方有導覽列
const WORKSPACE = new Set(['/quiz', '/practice', '/bank'])
const REGION_PAD = 6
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
  // 照亮的範圍：區塊含留白，元件是元件本身（多個就取外框）
  spot: Box
  // 區塊的圓角（元件不挖洞，用不到）
  radius: number
  // 說明卡片要避開的範圍
  avoid: Box
}

function box(r: DOMRect): Box {
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

function measure(step: TourStep): Layout | null {
  const els = [...document.querySelectorAll<HTMLElement>(step.target)]
  if (els.length === 0) return null
  const rects = els.map((el) => el.getBoundingClientRect())
  const left = Math.min(...rects.map((r) => r.left))
  const top = Math.min(...rects.map((r) => r.top))
  const right = Math.max(...rects.map((r) => r.right))
  const bottom = Math.max(...rects.map((r) => r.bottom))
  const pad = step.kind === 'region' ? REGION_PAD : 0
  const spot = {
    left: left - pad,
    top: top - pad,
    width: right - left + pad * 2,
    height: bottom - top + pad * 2,
  }
  const radius =
    (parseFloat(getComputedStyle(els[0]).borderTopLeftRadius) || 0) + pad
  // 選單裡的步驟：說明卡片放在整個選單外面，不要蓋住選單
  const menu = step.inSwitcher && document.querySelector(SWITCHER)
  const avoid = menu ? box(menu.getBoundingClientRect()) : spot
  return { spot, radius, avoid }
}

// 整面變暗、挖掉圓角矩形的洞（evenodd：內圈不填）
function holePath(
  { left: x, top: y, width: w, height: h }: Box,
  radius: number,
): string {
  const r = Math.min(radius, w / 2, h / 2)
  const vw = window.innerWidth
  const vh = window.innerHeight
  const arc = (ex: number, ey: number): string => `A${r} ${r} 0 0 1 ${ex} ${ey}`
  return (
    `path(evenodd, "M0 0H${vw}V${vh}H0Z` +
    `M${x + r} ${y}H${x + w - r}${arc(x + w, y + r)}V${y + h - r}${arc(x + w - r, y + h)}` +
    `H${x + r}${arc(x, y + h - r)}V${y + r}${arc(x + r, y)}Z")`
  )
}

// 元件步驟：真的元件浮到暗層上面（Tour.scss），選單裡的步驟另外把選單本身調暗
function lift(step: TourStep): void {
  document.querySelectorAll(step.target).forEach((el) => {
    if (!el.hasAttribute('data-tour-lift'))
      el.setAttribute('data-tour-lift', '')
  })
  const menu = step.inSwitcher && document.querySelector(SWITCHER)
  if (menu && !menu.hasAttribute('data-tour-dim'))
    menu.setAttribute('data-tour-dim', '')
}

function unlift(): void {
  document
    .querySelectorAll('[data-tour-lift]')
    .forEach((el) => el.removeAttribute('data-tour-lift'))
  document
    .querySelectorAll('[data-tour-dim]')
    .forEach((el) => el.removeAttribute('data-tour-dim'))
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
  // ponytail: 每一幀量一次，只有這幾個元素，導覽期間才跑
  useEffect(() => {
    if (!step) return
    let frame = 0
    let last = ''
    const tick = (): void => {
      // 選單的列表在打開之後才出現，每一幀補上
      if (step.kind === 'component') lift(step)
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
  if (layout) {
    const { spot, avoid } = layout
    const centerX = spot.left + spot.width / 2
    const left = Math.min(
      Math.max(centerX - cardWidth / 2, EDGE),
      vw - EDGE - cardWidth,
    )
    const avoidBottom = avoid.top + avoid.height
    below = vh - avoidBottom >= avoid.top
    cardStyle = below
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
      {/* 頁面上的步驟：暗層放在 body；區塊挖洞，元件不挖洞而是自己浮上來 */}
      {layout &&
        !step.inSwitcher &&
        createPortal(
          <div
            className="tour-dim"
            style={
              step.kind === 'region'
                ? { clipPath: holePath(layout.spot, layout.radius) }
                : undefined
            }
            aria-hidden="true"
          />,
          document.body,
        )}
      {layout && step.kind === 'region' && (
        <div
          className="tour-frame"
          style={{ ...layout.spot, borderRadius: layout.radius }}
          aria-hidden="true"
        />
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
        {!step.inSwitcher && (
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
