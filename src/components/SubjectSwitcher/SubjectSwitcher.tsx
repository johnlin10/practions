import React, { useState } from 'react'
import { useLocation } from 'react-router-dom'
import Modal from '@/components/Modal/Modal'
import MasteryBar, { MasteryPercent } from '@/components/MasteryBar/MasteryBar'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import {
  setActiveSubject,
  useActiveSubject,
  useEnrollment,
} from '@/data/enrollmentStore'
import { findSubject } from '@/data/subjects'
import { masteryPercent, useMastery } from '@/data/mastery'
import { countLabel, isSubjectLocked } from '@/pages/Bank/utils/bankHelpers'
import { getJoinedBank } from '@/data/customBankStore'
import { isCustomBankId } from '@/schemas/custom-bank'
import './SubjectSwitcher.scss'

/**
 * [component] SubjectSwitcher
 * 測驗、練習、題庫頁頂部共用的當前題庫切換膠囊與切換彈窗
 */
function SubjectSwitcher(): React.ReactElement | null {
  const slideTo = useSlideNavigate()
  const { pathname } = useLocation()
  const enrollment = useEnrollment()
  const active = useActiveSubject()
  const mastery = useMastery()
  const [open, setOpen] = useState(false)

  if (!active) return null

  const locked = isSubjectLocked(active)

  const handleSelect = (id: string): void => {
    setActiveSubject(id)
    setOpen(false)
  }

  return (
    <div className="subject-switcher-bar">
      <button
        type="button"
        className={`subject-switcher-pill${locked ? ' locked' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        {locked && (
          <span
            className="material-symbols-rounded subject-switcher-lock"
            aria-hidden="true"
          >
            lock
          </span>
        )}
        <span className="subject-switcher-name">{active.name}</span>
        <span
          className="material-symbols-rounded subject-switcher-arrow"
          aria-hidden="true"
        >
          expand_more
        </span>
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="切換題庫"
        actions={
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              slideTo('/subjects', 'up', { state: { from: pathname } })
            }}
          >
            管理我的題庫
          </button>
        }
      >
        <div className="subject-switcher-list">
          {enrollment.enrolled.map((id) => {
            const item = findSubject(id)
            if (!item) return null
            const isCurrent = item.id === active.id
            const itemLocked = isSubjectLocked(item)
            const itemMastery = mastery.get(item.id)
            return (
              <button
                key={item.id}
                type="button"
                className={`switcher-item${isCurrent ? ' active' : ''}`}
                aria-current={isCurrent ? 'true' : undefined}
                onClick={() => handleSelect(item.id)}
              >
                <div className="switcher-item-main">
                  <span className="switcher-item-title">
                    {itemLocked && (
                      <span
                        className="material-symbols-rounded switcher-item-lock"
                        aria-hidden="true"
                      >
                        lock
                      </span>
                    )}
                    {item.name}
                  </span>
                  {itemMastery ? (
                    <span className="switcher-item-mastery">
                      <MasteryBar percent={masteryPercent(itemMastery)} />
                      <MasteryPercent percent={masteryPercent(itemMastery)} />
                    </span>
                  ) : (
                    <span className="switcher-item-meta">
                      {isCustomBankId(item.id) &&
                        (getJoinedBank(item.id) ? '分享 · ' : '自訂 · ')}
                      {countLabel(item)}
                    </span>
                  )}
                </div>
                {isCurrent && (
                  <span
                    className="material-symbols-rounded switcher-item-check"
                    aria-hidden="true"
                  >
                    check
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </Modal>
    </div>
  )
}

export default SubjectSwitcher
