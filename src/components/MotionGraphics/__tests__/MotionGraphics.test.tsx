import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import {
  CompleteEmblem,
  FeedbackBadge,
  MasteryEmblem,
  PerfectEmblem,
  PreparingEmblem,
  RetryEmblem,
  StreakFlame,
} from '../index'

describe('MotionGraphics（2D 向量動效系統）', () => {
  it('連對火焰採用單色剪影＋負空間遮罩，並依連對階數切換 warm / hot / blazing 與火星粒子', () => {
    const { container, rerender } = render(
      <StreakFlame streak={3} surgeKey={1} />,
    )
    expect(container.querySelector('.mg-flame.warm')).not.toBeNull()
    expect(container.querySelector('.mg-flame-cutout')).not.toBeNull()
    expect(container.querySelectorAll('.mg-flame-ember')).toHaveLength(0)

    rerender(<StreakFlame streak={6} surgeKey={2} />)
    expect(container.querySelector('.mg-flame.hot')).not.toBeNull()
    expect(container.querySelectorAll('.mg-flame-ember')).toHaveLength(2)

    rerender(<StreakFlame streak={12} surgeKey={3} />)
    expect(container.querySelector('.mg-flame.blazing')).not.toBeNull()
    expect(container.querySelectorAll('.mg-flame-ember')).toHaveLength(2)
  })

  it('同頁平鋪多個 2D 圖章與火焰時 SVG mask ID 唯一不衝突，且無光澤弧線殘留', () => {
    const { container } = render(
      <div>
        <StreakFlame streak={3} />
        <StreakFlame streak={8} />
        <CompleteEmblem variant="practice" full />
        <CompleteEmblem variant="review" full />
        <RetryEmblem />
        <PerfectEmblem variant="practice" />
        <PerfectEmblem variant="review" />
        <PreparingEmblem variant="practice" />
        <PreparingEmblem variant="review" />
        <FeedbackBadge correct />
        <FeedbackBadge correct={false} />
      </div>,
    )

    const masks = Array.from(container.querySelectorAll('mask'))
    const ids = masks.map((el) => el.getAttribute('id'))
    expect(ids.length).toBe(2)
    expect(new Set(ids).size).toBe(2)
    expect(container.querySelector('.mg-complete-bevel')).toBeNull()
    expect(container.querySelector('.mg-complete-sheen')).toBeNull()
    expect(container.querySelector('.mg-perfect-inner-star-core')).toBeNull()
    expect(container.querySelectorAll('.mg-perfect-charge-node')).toHaveLength(
      12,
    )
  })

  it('掌握度獎章依 surging 與 complete 切換狀態類別與圖示', () => {
    const { container, rerender } = render(
      <MasteryEmblem beforeRatio={0.2} afterRatio={0.35} surging={false} />,
    )
    expect(container.querySelector('.mg-mastery-emblem')).not.toBeNull()
    expect(container.querySelector('.mg-mastery-emblem.surging')).toBeNull()
    expect(container.querySelector('.mg-mastery-ring-progress')).toBeNull()

    rerender(
      <MasteryEmblem
        beforeRatio={0.2}
        afterRatio={1}
        surging
        complete
      />,
    )
    expect(
      container.querySelector('.mg-mastery-emblem.surging.complete'),
    ).not.toBeNull()
  })
})
