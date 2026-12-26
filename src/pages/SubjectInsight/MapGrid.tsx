import React from 'react'
import { playDetentSound } from '@/utils/sound'

export interface MapGridCell {
  id: string | number
  label: string
  className: string
  style?: React.CSSProperties
}

/**
 * [component] MapGrid
 * 題目地圖與單字地圖的格子：每題（每個單字）一格，按住滑動可以切換，點錯格子直接滑過去。
 */
function MapGrid({
  cells,
  picked,
  onPick,
  visible,
  label,
}: {
  cells: MapGridCell[]
  picked: number
  onPick: (index: number) => void
  // 篩選後還能選的格子，其餘變淡
  visible: (index: number) => boolean
  label: string
}): React.ReactElement {
  // 按住滑動時選取手指下的那一格；滑到新的一格時發出卡位聲（按下那一下由全站按鈕音效負責）
  const scrub = (
    e: React.PointerEvent<HTMLDivElement>,
    sound: boolean,
  ): void => {
    const found = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>('.insight-cell')?.dataset.index
    if (found === undefined) return
    const index = Number(found)
    if (index === picked || !visible(index)) return
    onPick(index)
    if (sound) playDetentSound(index / Math.max(1, cells.length - 1))
  }

  // 格子大小依題數調整，讓地圖高度差不多
  const size =
    cells.length > 600
      ? 9
      : cells.length > 300
        ? 11
        : cells.length > 60
          ? 13
          : 22

  return (
    <div
      className={`insight-map-grid size-${size}`}
      aria-label={label}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        scrub(e, false)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e, true)
      }}
    >
      {cells.map((cell, index) => (
        <button
          key={cell.id}
          type="button"
          data-index={index}
          className={`insight-cell ${cell.className}${index === picked ? ' picked' : ''}${visible(index) ? '' : ' dim'}`}
          style={cell.style}
          aria-label={cell.label}
          aria-current={index === picked || undefined}
          tabIndex={index === picked ? 0 : -1}
          onKeyDown={(e) => {
            const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
            if (!step) return
            e.preventDefault()
            let next = index + step
            while (next >= 0 && next < cells.length && !visible(next))
              next += step
            if (next < 0 || next >= cells.length) return
            onPick(next)
            e.currentTarget.parentElement
              ?.querySelector<HTMLElement>(`[data-index="${next}"]`)
              ?.focus()
          }}
        />
      ))}
    </div>
  )
}

export default MapGrid
