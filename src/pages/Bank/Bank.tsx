import React, { useEffect, useState } from 'react'
import { useMatch, useOutlet } from 'react-router-dom'
import SlideLink from '@/components/SlideLink/SlideLink'
import './Bank.scss'

// components
import MasteryBar, {
  MasteryPercent,
} from '../../components/MasteryBar/MasteryBar'

// data
import { subjects } from '../../data/subjects'
import { masteryPercent, useMastery } from '../../data/mastery'
import {
  subjectGroups,
  SubjectGroup,
  groupSubjects,
} from '../../data/subject-groups'

// utils
import {
  isSubjectLocked,
  getLockStatus,
  formatLockTime,
} from './utils/bankHelpers'
import { usePageMeta } from '@/hooks/usePageMeta'
import {
  BANK_TITLE,
  BANK_DESCRIPTION,
  bankTitle,
  bankDescription,
} from './meta'

const subjectSections = groupSubjects(Object.values(subjects))

/**
 * [page] Bank page
 * 題庫頁面，顯示所有可用的科目
 */
function Bank(): React.ReactElement {
  // 開啟題庫時只顯示題目頁（整頁捲動，不疊在列表上）
  const outlet = useOutlet()
  // 標題與描述在這裡統一設定：子頁的 effect 比這裡先跑，分開設會被列表的蓋掉
  const opened = subjects[useMatch('/bank/:subjectId')?.params.subjectId ?? '']
  usePageMeta(
    opened ? bankTitle(opened) : BANK_TITLE,
    opened ? bankDescription(opened) : BANK_DESCRIPTION,
  )
  // 當前時間
  const [currentTime, setCurrentTime] = useState<Date>(new Date())
  // 各題庫的掌握度（沒做過的題庫沒有）
  const mastery = useMastery()

  // 更新當前時間
  useEffect(() => {
    // 設置當前時間
    setCurrentTime(new Date())
    // 每 10 秒更新一次當前時間
    const intervalId = setInterval(() => {
      setCurrentTime(new Date())
    }, 10000)
    // 清除定時器
    return () => clearInterval(intervalId)
  }, [])

  if (outlet) return outlet

  return (
    <>
      <div className="page">
        <div className="page-container">
          <h1>題庫</h1>
          <div className="subjects-section">
            <div className="subjects-grid">
              {subjectSections.map(({ group, subjects: members }) => {
                const cards = members.map((subject) => {
                  const locked = isSubjectLocked(subject)
                  const lockStatus = getLockStatus(subject, currentTime)
                  const cardClassName = `subject-card no-style${
                    locked ? ' locked' : ''
                  }`
                  const subjectMastery = mastery.get(subject.id)
                  const cardContent = (
                    <>
                      {/* 題庫名稱與下方的掌握度（沒做過的題庫只有名稱） */}
                      <div className="subject-title">
                        <p className="subject-name">
                          {locked && (
                            <span className="material-symbols-rounded">
                              lock
                            </span>
                          )}
                          {subject.name}
                        </p>
                        {subjectMastery && (
                          <div className="subject-mastery">
                            <MasteryBar
                              percent={masteryPercent(subjectMastery)}
                            />
                            <p>
                              掌握度{' '}
                              <MasteryPercent
                                percent={masteryPercent(subjectMastery)}
                              />
                            </p>
                          </div>
                        )}
                      </div>

                      <p>
                        {subject.lockTime && lockStatus.status !== 'none' && (
                          <span
                            className={`lock-time ${locked ? 'locked' : ''}`}
                          >
                            {lockStatus.text}{' '}
                            {lockStatus.time &&
                              formatLockTime(lockStatus.time)}{' '}
                          </span>
                        )}
                        {subject.questions.length} 題
                      </p>
                    </>
                  )

                  // 鎖定的科目渲染為不可點的 div，取代原本 to="" 的無效導航 hack
                  return locked ? (
                    <div
                      key={subject.id}
                      className={cardClassName}
                      aria-disabled="true"
                    >
                      {cardContent}
                    </div>
                  ) : (
                    <SlideLink
                      key={subject.id}
                      className={cardClassName}
                      to={`/bank/${subject.id}`}
                      direction="up"
                    >
                      {cardContent}
                    </SlideLink>
                  )
                })

                if (!group) return cards
                const { title, showTitle = true }: SubjectGroup =
                  subjectGroups[group]
                return (
                  <div
                    key={group}
                    className={`subject-group${showTitle ? ' has-title' : ''}`}
                  >
                    {showTitle && <h5>{title}</h5>}
                    {cards}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

export default Bank
